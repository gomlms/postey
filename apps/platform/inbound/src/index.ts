/**
 * Postey inbound worker - Email Routing handler.
 *
 * A zone's catch-all (or per-address rules) routes here. Every delivery
 * stamps the domain's receiving_seen_at - that is how Postey knows
 * receiving works. Then:
 *  1. Postey's own receiving test email is dropped.
 *  2. Mail to a REGISTERED inbox address (inbox_addresses) is parsed, stored
 *     (metadata in D1, body in R2), threaded to the outbound message it
 *     replies to via References headers, and announced with an
 *     email.reply.received webhook.
 *  3. Everything else is rejected so senders learn the mailbox is unattended.
 */
import PostalMime from 'postal-mime';
import {
  fanOutWebhook,
  newId,
  notifyInboxHub,
  type WebhookEvent,
  type WebhookJob,
} from '@postey/shared';

type Bindings = {
  DB: D1Database;
  BODIES: R2Bucket;
  ENVIRONMENT: string;
  /** Dashboard worker's live-updates hub; absent until the wizard updates both workers. */
  INBOX_HUB?: DurableObjectNamespace;
  /** Producer on the events queue for webhook jobs (see @postey/shared). */
  WEBHOOKS?: Queue<WebhookJob>;
};

export default {
  async email(
    message: ForwardableEmailMessage,
    env: Bindings,
    ctx: ExecutionContext
  ): Promise<void> {
    const to = message.to.toLowerCase();
    const from = message.from.toLowerCase();
    const [localPart, toDomain] = [to.split('@')[0], to.split('@')[1]];

    /* Any mail Email Routing hands us for a domain proves that domain's
     * MX -> routing -> catch-all (or rule) -> worker path. Stamp it before
     * anything else, so a rejected or dropped message still counts. */
    ctx.waitUntil(markReceiving(env, toDomain));

    /* Postey's receiving test email (lib/probe.ts in the api worker): sent
     * to a real inbox address with an X-Postey-Probe header, or to
     * postey-probe@ when the domain has none. Infrastructure, not inbox:
     * drop it. Never rejected, so a bounce can't advertise the scheme. */
    if (message.headers.has('x-postey-probe') || localPart.startsWith('postey-probe')) {
      return;
    }

    const address = await env.DB.prepare(
      `SELECT a.id, a.domain_id FROM inbox_addresses a
       JOIN domains d ON d.id = a.domain_id
       WHERE d.name = ? AND a.local_part = ?`
    )
      .bind(toDomain, localPart)
      .first<{ id: string; domain_id: string }>()
      .catch(() => null);
    if (!address) {
      message.setReject('This address is not monitored');
      return;
    }

    try {
      await storeInbound(message, env, ctx, { to, from, address });
    } catch (err) {
      // Never setReject here: it is a permanent SMTP error, so a D1 or R2
      // blip would bounce real mail for good. Throwing leaves the message
      // undelivered as a handler failure instead, which the sending server
      // can retry.
      console.error('inbound store failed:', err);
      throw err;
    }
  },
};

async function storeInbound(
  message: ForwardableEmailMessage,
  env: Bindings,
  ctx: ExecutionContext,
  meta: { to: string; from: string; address: { id: string; domain_id: string } }
): Promise<void> {
  const parsed = await PostalMime.parse(message.raw);
  const now = Date.now();
  const id = newId('inb');

  const text = parsed.text ?? null;
  const html = parsed.html ?? null;
  const snippet = snippetOf(text, html);

  /* Thread to the outbound send this replies to: any id in References /
   * In-Reply-To that matches a provider_message_id we recorded. */
  const refIds = [
    ...(parsed.inReplyTo ? [parsed.inReplyTo] : []),
    ...(parsed.references ? parsed.references.split(/\s+/) : []),
  ]
    .map((r) => r.trim())
    .filter(Boolean)
    .slice(0, 10);
  let parentId: string | null = null;
  // The thread root: the parent's thread if this is a reply, else this mail.
  let threadId = id;
  // One indexed lookup for every form of every reference (with and without
  // angle brackets); the earliest reference that matches wins, so
  // In-Reply-To beats older References.
  const forms = refIds.map((ref) => {
    const bare = ref.replace(/^<|>$/g, '');
    return [ref, `<${bare}>`, bare];
  });
  const keys = [...new Set(forms.flat())];
  if (keys.length) {
    const hits = (
      await env.DB.prepare(
        `SELECT id, thread_id, provider_message_id FROM messages
         WHERE provider_message_id IN (${keys.map(() => '?').join(', ')})`
      )
        .bind(...keys)
        .all<{ id: string; thread_id: string | null; provider_message_id: string }>()
    ).results;
    for (const f of forms) {
      const hit = hits.find((h) => f.includes(h.provider_message_id));
      if (hit) {
        parentId = hit.id;
        threadId = hit.thread_id ?? hit.id;
        break;
      }
    }
  }

  /* Attachments: blobs as separate R2 objects, manifest in the body JSON -
   * the same layout the send worker uses for outbound mail. Email Routing
   * caps messages at 25MB, so no extra size policing here. */
  const attachments: {
    key: string;
    filename: string;
    type: string;
    size: number;
    disposition: string;
    content_id: string | null;
  }[] = [];
  for (const [i, att] of (parsed.attachments ?? []).entries()) {
    if (i >= 20) break; // manifest stays bounded; 20 parts is already absurd
    const key = `inbox/${id}/att/${i}`;
    const content =
      typeof att.content === 'string' ? new TextEncoder().encode(att.content) : att.content;
    try {
      await env.BODIES.put(key, content, {
        httpMetadata: { contentType: att.mimeType || 'application/octet-stream' },
      });
      attachments.push({
        key,
        filename: att.filename || `attachment-${i + 1}`,
        type: att.mimeType || 'application/octet-stream',
        size: content.byteLength,
        disposition: att.disposition === 'inline' ? 'inline' : 'attachment',
        content_id: att.contentId?.replace(/^<|>$/g, '') ?? null,
      });
    } catch (err) {
      console.error(`attachment ${i} store failed:`, err);
    }
  }

  const bodyKey = `inbox/${id}.json`;
  await env.BODIES.put(bodyKey, JSON.stringify({ html, text, attachments }));

  await env.DB.prepare(
    `INSERT INTO inbox_messages (id, thread_id, address_id, domain_id, from_email, from_name, to_email,
       subject, snippet, body_r2_key, message_id_header, references_header,
       reply_to_message_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      threadId,
      meta.address.id,
      meta.address.domain_id,
      parsed.from?.address?.toLowerCase() ?? meta.from,
      parsed.from?.name || null,
      meta.to,
      parsed.subject ?? '(no subject)',
      snippet || null,
      bodyKey,
      parsed.messageId ?? null,
      parsed.references?.trim().slice(0, 4000) || null,
      parentId,
      now
    )
    .run();

  // Open dashboard tabs refresh their inbox; never blocks storing the mail.
  ctx.waitUntil(
    notifyInboxHub(env.INBOX_HUB, {
      type: 'inbox.message',
      id,
      address_id: meta.address.id,
      thread_id: threadId,
    })
  );

  /* Full-fidelity webhook: receivers get the parsed text (capped) and the
   * attachment manifest inline, so acting on a reply needs no fetch back.
   * html stays behind GET /api/replies/:id - it can be arbitrarily large. */
  const webhookText = text ?? (html ? stripTags(html).replace(/\s+/g, ' ').trim() : '');
  // After the insert, nothing may fail the handler: the mail is stored, so
  // an error here must not turn into a bounce (and a duplicate on resend).
  ctx.waitUntil(
    dispatchReplyWebhook(env, ctx, {
      reply_id: id,
      from: parsed.from?.address?.toLowerCase() ?? meta.from,
      to: meta.to,
      subject: parsed.subject ?? '(no subject)',
      ...(parentId ? { message_id: parentId } : {}),
      text: webhookText.slice(0, 20_000),
      ...(webhookText.length > 20_000 ? { text_truncated: true } : {}),
      attachments: attachments.map((a, index) => ({
        index,
        filename: a.filename,
        type: a.type,
        size: a.size,
      })),
    }).catch((err) => console.error('reply webhook failed:', err))
  );
}

const stripTags = (html: string): string => html.replace(/<[^>]+>/g, ' ');

/* ── snippet ─────────────────────────────────────────────────────────
 * The list row shows what the person typed, not the history their client
 * appended. Same markers the dashboard's email-view uses to fold quotes;
 * keep the two in sync. */
const HISTORY_MARKERS = [
  /^On\s.{4,160}\swrote:$/,
  /^-{2,}\s*Original Message\s*-{2,}$/i,
  /^_{8,}$/,
  /^(-{2,}\s*)?(Begin forwarded message|Forwarded message)\b/i,
];

/** Tags → newlines where they break lines, so line-based markers still fire. */
const htmlToLines = (html: string): string =>
  html
    .replace(/<(?:br|hr)\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|tr|li|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<blockquote[^>]*type="cite"[\s\S]*$/i, '')
    .replace(/<div[^>]*class="(?:gmail_quote|yahoo_quoted|moz-cite-prefix)"[\s\S]*$/i, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');

function stripHistory(body: string): string {
  const lines = body.replace(/\r\n?/g, '\n').split('\n');
  let idx = lines.findIndex(
    (l, i) =>
      HISTORY_MARKERS.some((re) => re.test(l.trim())) ||
      l.startsWith('>') ||
      // Apple Mail / Outlook forward header block: From: … Subject: within a few lines.
      (/^From:/i.test(l.trim()) && lines.slice(i, i + 6).some((n) => /^Subject:/i.test(n.trim())))
  );
  if (idx < 0) return body;
  const main = lines.slice(0, idx).join('\n').trim();
  return main || body;
}

function snippetOf(text: string | null, html: string | null): string {
  const source = text ?? (html ? htmlToLines(html) : '');
  return stripHistory(source).replace(/\s+/g, ' ').trim().slice(0, 160);
}

/** Record that mail for this domain reached the worker. Written at most
 *  once a minute per domain, so a burst of mail costs one row write. */
async function markReceiving(env: Bindings, domainName: string): Promise<void> {
  if (!domainName) return;
  const now = Date.now();
  try {
    await env.DB.prepare(
      `UPDATE domains SET receiving_seen_at = ?
       WHERE name = ? AND (receiving_seen_at IS NULL OR receiving_seen_at < ?)`
    )
      .bind(now, domainName, now - 60_000)
      .run();
  } catch (err) {
    console.error('receiving stamp failed:', err);
  }
}

/** email.reply.received webhooks - same fan-out and signing as the send
 *  worker's (fanOutWebhook in @postey/shared). */
async function dispatchReplyWebhook(
  env: Bindings,
  ctx: ExecutionContext,
  data: WebhookEvent['data']
): Promise<void> {
  const payload: WebhookEvent = {
    type: 'email.reply.received',
    created_at: new Date().toISOString(),
    data,
  };
  await fanOutWebhook(env, ctx, payload.type, payload);
}
