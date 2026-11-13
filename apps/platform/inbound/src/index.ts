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
  isMemberMailbox,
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

/** Email Routing's own per-message limit. */
const MAX_RAW_BYTES = 25 * 1024 * 1024;
/** Attachments stored per message (inbox/<id>/att/0..19). */
const MAX_ATTACHMENTS = 20;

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
     * drop it - but only when the nonce is one Postey sent, so a forged
     * header can't make real mail vanish. Never rejected, so a bounce
     * can't advertise the scheme. */
    if (localPart.startsWith('postey-probe')) return;
    const probeNonce = message.headers.get('x-postey-probe');
    if (probeNonce && (await isOurProbe(env, toDomain, probeNonce))) return;

    /* support+billing@ lands in support@ when there is no exact address.
     * A query error must throw, not read as "no such address": rejecting is
     * a permanent bounce, while a thrown error lets the sender retry. */
    const findAddress = (local: string) =>
      env.DB.prepare(
        `SELECT a.id, a.domain_id FROM inbox_addresses a
         JOIN domains d ON d.id = a.domain_id
         WHERE d.name = ? AND a.local_part = ?`
      )
        .bind(toDomain, local)
        .first<{ id: string; domain_id: string }>();
    let address = await findAddress(localPart);
    if (!address && localPart.includes('+')) address = await findAddress(localPart.split('+')[0]);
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
  /* Email Routing caps messages at 25 MiB; anything claiming more is
   * refused before it's buffered and parsed in the worker's memory. */
  if (message.rawSize > MAX_RAW_BYTES) {
    message.setReject('Message too large (limit 25 MB)');
    return;
  }
  const parsed = await PostalMime.parse(message.raw);
  const now = Date.now();
  const id = newId('inb');

  /* A sending server that retries after a lost acknowledgement delivers the
   * same Message-ID again: keep one copy. */
  if (parsed.messageId) {
    const dup = await env.DB.prepare(
      'SELECT 1 AS ok FROM inbox_messages WHERE message_id_header = ? AND address_id = ? LIMIT 1'
    )
      .bind(parsed.messageId, meta.address.id)
      .first<{ ok: number }>();
    if (dup) return;
  }

  const text = parsed.text ?? null;
  const html = parsed.html ?? null;
  // The From header's address; the envelope sender (meta.from) is checked
  // alongside it, since forwarders rewrite one or the other.
  const senderHeader = parsed.from?.address?.toLowerCase() ?? meta.from;
  const snippet = snippetOf(text, html);

  /* Thread to the outbound send this replies to: any id in References /
   * In-Reply-To that matches a provider_message_id we recorded. */
  /* In-Reply-To first, then References newest-first: References lists the
   * thread oldest-first, so in a long thread the recent ids - the likeliest
   * to be ours - would otherwise be the ones cut by the limit of 10. */
  const refIds = [
    ...(parsed.inReplyTo ? [parsed.inReplyTo] : []),
    ...(parsed.references ? parsed.references.split(/\s+/).reverse() : []),
  ]
    .map((r) => r.trim())
    .filter(Boolean)
    .slice(0, 10);
  let parentId: string | null = null;
  // The thread root: the parent's thread if this is a reply, else this mail.
  let threadId = id;
  // One indexed lookup per table for every form of every reference (with
  // and without angle brackets). The earliest reference that matches wins,
  // so In-Reply-To beats older References. A match on our own send sets the
  // parent; a match on earlier received mail (a follow-up, a reply-all)
  // joins that thread.
  const forms = refIds.map((ref) => {
    const bare = ref.replace(/^<|>$/g, '');
    return [ref, `<${bare}>`, bare];
  });
  const keys = [...new Set(forms.flat())];
  if (keys.length) {
    const marks = keys.map(() => '?').join(', ');
    const [sent, received] = await Promise.all([
      /* Only sends from this domain whose recipients include the sender.
       * Message-IDs travel in every copy of a mail (forwards, leaks), so
       * matching any of them let anyone put mail into a thread - and into
       * the reply webhook's message_id, which integrations act on. */
      env.DB.prepare(
        `SELECT m.id, m.thread_id, m.provider_message_id AS ref FROM messages m
         WHERE m.provider_message_id IN (${marks}) AND m.domain_id = ?
           AND EXISTS (SELECT 1 FROM message_recipients r
                       WHERE r.message_id = m.id AND r.address IN (?, ?))`
      )
        .bind(...keys, meta.address.domain_id, senderHeader, meta.from)
        .all<{ id: string; thread_id: string | null; ref: string }>(),
      env.DB.prepare(
        `SELECT id, thread_id, message_id_header AS ref FROM inbox_messages
         WHERE message_id_header IN (${marks}) AND address_id = ?`
      )
        .bind(...keys, meta.address.id)
        .all<{ id: string; thread_id: string | null; ref: string }>(),
    ]);
    for (const f of forms) {
      const out = sent.results.find((h) => f.includes(h.ref));
      if (out) {
        parentId = out.id;
        threadId = out.thread_id ?? out.id;
        break;
      }
      const inb = received.results.find((h) => f.includes(h.ref));
      if (inb) {
        threadId = inb.thread_id ?? inb.id;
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
  const parts = parsed.attachments ?? [];
  if (parts.length > MAX_ATTACHMENTS) {
    // The manifest stays bounded; say so rather than dropping them silently.
    console.warn(
      `inbound ${id}: kept the first ${MAX_ATTACHMENTS} of ${parts.length} attachments`,
      parsed.messageId
    );
  }
  for (const [i, att] of parts.entries()) {
    if (i >= MAX_ATTACHMENTS) break;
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
      /* Storing the mail without one of its attachments would hand the
       * webhook an incomplete set with nothing to say so. Fail instead: the
       * sending server retries the whole message. */
      console.error(`inbound ${id}: attachment ${i} store failed`, err);
      await env.BODIES.delete(attachments.map((a) => a.key)).catch(() => undefined);
      throw err;
    }
  }

  const bodyKey = `inbox/${id}.json`;
  await env.BODIES.put(bodyKey, JSON.stringify({ html, text, attachments }));

  const fromEmail = parsed.from?.address?.toLowerCase() ?? meta.from;
  // Replies go to Reply-To when the sender set one (contact forms, help
  // desks, noreply@ senders).
  const replyTo = parsed.replyTo?.find((a) => a.address)?.address?.toLowerCase() ?? null;
  /* One statement: the row goes in only if no copy with the same
   * Message-ID is stored for this address. Two concurrent retries of one
   * message can both pass the check above; only one of them inserts here. */
  const messageIdHeader = parsed.messageId ?? null;
  let inserted = true;
  try {
    const res = await env.DB.prepare(
      `INSERT INTO inbox_messages (id, thread_id, address_id, domain_id, from_email, from_name, to_email,
         subject, snippet, body_r2_key, message_id_header, references_header,
         reply_to_message_id, reply_to_email, created_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
       WHERE ? IS NULL OR NOT EXISTS (
         SELECT 1 FROM inbox_messages WHERE message_id_header = ? AND address_id = ?
       )`
    )
      .bind(
        id,
        threadId,
        meta.address.id,
        meta.address.domain_id,
        fromEmail,
        parsed.from?.name || null,
        meta.to,
        parsed.subject ?? '(no subject)',
        snippet || null,
        bodyKey,
        messageIdHeader,
        parsed.references?.trim().slice(0, 4000) || null,
        parentId,
        replyTo && replyTo !== fromEmail ? replyTo : null,
        now,
        messageIdHeader,
        messageIdHeader,
        meta.address.id
      )
      .run();
    inserted = (res.meta.changes ?? 0) > 0;
  } catch (err) {
    // Nothing points at the objects written above; don't leave them behind.
    await env.BODIES.delete([bodyKey, ...attachments.map((a) => a.key)]).catch(() => undefined);
    throw err;
  }
  if (!inserted) {
    // A concurrent delivery of the same message stored it first.
    await env.BODIES.delete([bodyKey, ...attachments.map((a) => a.key)]).catch(() => undefined);
    return;
  }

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
  const webhookText =
    text ?? (html ? stripTags(html.slice(0, 256_000)).replace(/\s+/g, ' ').trim() : '');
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

/* [^<>]* rather than [^>]+: with no closing '>', the latter rescans to the
 * end of the string from every '<', which a hostile HTML-only mail can
 * turn into minutes of CPU. This one is linear. */
const stripTags = (html: string): string => html.replace(/<[^<>]*>/g, ' ');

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
    .replace(/<[^<>]*>/g, ' ')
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
  // The snippet needs the start of the mail only; a capped prefix keeps
  // hostile markup from costing CPU in the regexes below.
  const source = text ?? (html ? htmlToLines(html.slice(0, 64_000)) : '');
  return stripHistory(source).replace(/\s+/g, ' ').trim().slice(0, 160);
}

/** True when `nonce` is one of the last test emails Postey sent the domain. */
async function isOurProbe(env: Bindings, domainName: string, nonce: string): Promise<boolean> {
  try {
    const row = await env.DB.prepare(
      `SELECT s.value FROM settings s JOIN domains d ON s.key = 'receiving_probe:' || d.id
       WHERE d.name = ?`
    )
      .bind(domainName)
      .first<{ value: string }>();
    const nonces = row ? ((JSON.parse(row.value) as { nonces?: string[] }).nonces ?? []) : [];
    return nonces.includes(nonce.trim());
  } catch {
    return false;
  }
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
  // A member's own mailbox is private from admins: no webhooks for it.
  if (await isMemberMailbox(env.DB, (data as { to?: string }).to)) return;
  const payload: WebhookEvent = {
    type: 'email.reply.received',
    created_at: new Date().toISOString(),
    data,
  };
  await fanOutWebhook(env, ctx, payload.type, payload);
}
