/**
 * Postey inbound worker - Email Routing handler.
 *
 * A zone's catch-all (or per-address rules) routes here. Every delivery
 * stamps the domain's receiving_seen_at - that is how Postey knows
 * receiving works. Then:
 *  0. Postey's own receiving test email is dropped.
 *  1. unsubscribe@<domain> (and List-Unsubscribe one-click posts routed as
 *     mail) suppress the sender for future sends.
 *  2. Mail to a REGISTERED inbox address (inbox_addresses) is parsed, stored
 *     (metadata in D1, body in R2), threaded to the outbound message it
 *     replies to via References headers, and announced with an
 *     email.reply.received webhook.
 *  3. Everything else is rejected so senders learn the mailbox is unattended.
 */
import PostalMime from 'postal-mime';
import { newId, notifyInboxHub, signWebhook, type WebhookEvent } from '@postey/shared';

type Bindings = {
  DB: D1Database;
  BODIES: R2Bucket;
  ENVIRONMENT: string;
  /** Dashboard worker's live-updates hub; absent until the wizard updates both workers. */
  INBOX_HUB?: DurableObjectNamespace;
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

    if (localPart === 'unsubscribe' || localPart.startsWith('unsubscribe+')) {
      await env.DB.prepare(
        'INSERT INTO suppressions (id, domain_id, address, reason, created_at) VALUES (?, NULL, ?, ?, ?) ON CONFLICT DO NOTHING'
      )
        .bind(newId('sup'), from, 'unsubscribe', Date.now())
        .run()
        .catch((err) => console.error('unsubscribe suppression failed:', err));
      return; // acknowledged; no forward for unsubscribe mail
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
      // A parse/store failure must not bounce real mail into the void
      // silently - reject with a retryable-looking message so the sender's
      // server retries later.
      console.error('inbound store failed:', err);
      message.setReject('Temporary processing failure, please retry');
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
  for (const ref of refIds) {
    const bare = ref.replace(/^<|>$/g, '');
    const hit = await env.DB.prepare(
      'SELECT id, thread_id FROM messages WHERE provider_message_id IN (?, ?, ?) LIMIT 1'
    )
      .bind(ref, `<${bare}>`, bare)
      .first<{ id: string; thread_id: string | null }>();
    if (hit) {
      parentId = hit.id;
      threadId = hit.thread_id ?? hit.id;
      break;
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
  await dispatchReplyWebhook(env, ctx, {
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
  });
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

/** Signed email.reply.received webhooks - same contract as the send worker's
 *  dispatcher (Postey-Signature HMAC of the raw body). */
async function dispatchReplyWebhook(
  env: Bindings,
  ctx: ExecutionContext,
  data: WebhookEvent['data']
): Promise<void> {
  const hooks = (
    await env.DB.prepare(
      'SELECT id, url, secret, events_json FROM webhooks WHERE enabled = 1'
    ).all<{
      id: string;
      url: string;
      secret: string;
      events_json: string;
    }>()
  ).results.filter((h) => {
    try {
      const events = JSON.parse(h.events_json) as string[];
      return events.includes('email.reply.received') || events.includes('*');
    } catch {
      return false;
    }
  });
  if (hooks.length === 0) return;

  const payload: WebhookEvent = {
    type: 'email.reply.received',
    created_at: new Date().toISOString(),
    data,
  };
  const body = JSON.stringify(payload);

  ctx.waitUntil(
    Promise.all(
      hooks.map(async (hook) => {
        let responseCode: number | null = null;
        let ok = false;
        for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
          try {
            const res = await fetch(hook.url, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Postey-Signature': await signWebhook(hook.secret, body),
                'Postey-Event': payload.type,
              },
              body,
              signal: AbortSignal.timeout(10_000),
            });
            responseCode = res.status;
            ok = res.ok;
          } catch {
            responseCode = null;
          }
          if (!ok && attempt < 3) await new Promise((r) => setTimeout(r, attempt * 2000));
        }
        await env.DB.prepare(
          'INSERT INTO webhook_deliveries (id, webhook_id, event_id, event_type, status, attempts, response_code, last_attempt_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        )
          .bind(
            newId('whd'),
            hook.id,
            newId('evt'),
            payload.type,
            ok ? 'delivered' : 'failed',
            ok ? 1 : 3,
            responseCode,
            Date.now()
          )
          .run()
          .catch(() => undefined);
      })
    )
  );
}
