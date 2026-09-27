/**
 * Email Sending event consumer - delivery truth.
 *
 * Cloudflare pushes lifecycle events (delivered / deferred / bounced /
 * failed / rejected / complained) for every message onto the instance's
 * events queue via a Queues event subscription. This consumer joins them
 * back to our messages, upgrades 'sent' (accepted by Cloudflare) into real
 * outcomes, feeds hard bounces and complaints into the suppression list,
 * and fires truthful outbound webhooks.
 *
 * Events are at-least-once: each carries an eventId we use as the
 * message_events primary key, so replays dedupe on the UNIQUE constraint.
 */
import {
  isWebhookJob,
  newId,
  processWebhookJob,
  type EventType,
  type WebhookJobMessage,
} from '@postey/shared';
import type { Bindings } from './types';
import { dispatchWebhooks } from './deliver';

interface EmailSendingEvent {
  type?: string; // cf.email.sending.message.<kind>
  source?: { domain?: string };
  payload?: {
    eventId?: string;
    messageId?: string;
    sender?: string;
    recipient?: string;
    subject?: string;
    terminal?: boolean;
    delivery?: {
      status?: string;
      provider?: string;
      smtpStatusCode?: string;
      smtpResponse?: string;
    };
    bounce?: { type?: string };
  };
}

interface MatchedMessage {
  id: string;
  subject: string;
  from_email: string;
  tags_json: string | null;
}

const KIND_TO_EVENT: Record<string, EventType> = {
  delivered: 'delivered',
  deferred: 'deferred',
  bounced: 'bounced',
  failed: 'failed',
  rejected: 'rejected',
  complained: 'complained',
};

export async function handleEmailEvents(
  batch: MessageBatch<unknown>,
  env: Bindings,
  ctx: ExecutionContext
): Promise<void> {
  for (const msg of batch.messages) {
    // Nothing to process: acknowledge it rather than retry it into the
    // dead-letter queue.
    if (!msg.body || typeof msg.body !== 'object') {
      console.warn('queue message without a body, dropped', msg.id);
      msg.ack();
      continue;
    }
    // The same queue carries webhook jobs (see fanOutWebhook in shared).
    if (isWebhookJob(msg.body)) {
      try {
        await processWebhookJob(env.DB, msg as unknown as WebhookJobMessage);
      } catch (err) {
        console.error('webhook job failed:', err);
        msg.retry({ delaySeconds: 60 });
      }
      continue;
    }
    try {
      await handleOne(msg.body as EmailSendingEvent, env, ctx);
      msg.ack();
    } catch (err) {
      // After the consumer's last retry the event moves to the dead-letter
      // queue (<instance>-events-dlq), where it stays for inspection.
      console.error(`email event failed (attempt ${msg.attempts}):`, err);
      msg.retry({ delaySeconds: 60 });
    }
  }
}

/** Join an event to our message: provider id first (with and without the
 *  RFC 5322 angle brackets), then recipient+subject within a recent window. */
async function matchMessage(
  env: Bindings,
  ev: NonNullable<EmailSendingEvent['payload']>
): Promise<MatchedMessage | null> {
  const cols = 'id, subject, from_email, tags_json';
  if (ev.messageId) {
    const byId = await env.DB.prepare(
      `SELECT ${cols} FROM messages WHERE provider_message_id IN (?, ?, ?) LIMIT 1`
    )
      .bind(ev.messageId, `<${ev.messageId}>`, ev.messageId.replace(/^<|>$/g, ''))
      .first<MatchedMessage>();
    if (byId) return byId;
  }
  if (ev.recipient && ev.subject) {
    // Only when unambiguous: a templated subject ("Your login code") sent
    // to the same person twice must not land on the wrong message.
    const rows = (
      await env.DB.prepare(
        `SELECT m.id, m.subject, m.from_email, m.tags_json FROM messages m
         JOIN message_recipients r ON r.message_id = m.id
         WHERE r.address = ? AND m.subject = ? AND m.created_at > ?
         ORDER BY m.created_at DESC LIMIT 2`
      )
        .bind(ev.recipient.toLowerCase(), ev.subject, Date.now() - 72 * 3600 * 1000)
        .all<MatchedMessage>()
    ).results;
    return rows.length === 1 ? rows[0] : null;
  }
  return null;
}

async function handleOne(
  event: EmailSendingEvent,
  env: Bindings,
  ctx: ExecutionContext
): Promise<void> {
  const kind = event.type?.split('.').pop() ?? '';
  const mapped = KIND_TO_EVENT[kind];
  const payload = event.payload;
  if (!mapped || !payload) return; // unknown event shape - drop, never poison

  const message = await matchMessage(env, payload);
  if (!message) {
    console.warn(
      `email event ${kind} did not match a message`,
      payload.messageId,
      payload.recipient
    );
    return;
  }
  const recipient = payload.recipient?.toLowerCase() ?? null;
  const smtp = payload.delivery?.smtpResponse ?? payload.delivery?.smtpStatusCode ?? null;
  const now = Date.now();

  /* Dedupe on Cloudflare's eventId (at-least-once delivery). The event row,
   * the recipient's status and any suppression are written in ONE batch,
   * which D1 applies atomically: a failure leaves nothing behind, so the
   * queue's retry reprocesses the event instead of finding its dedupe row
   * and skipping a bounce that was never applied. */
  const eventRowId = payload.eventId ? `evt_cf_${payload.eventId}` : newId('evt');
  const seen = await env.DB.prepare('SELECT 1 AS ok FROM message_events WHERE id = ?')
    .bind(eventRowId)
    .first<{ ok: number }>();

  /* Per-recipient status. Complaints keep 'delivered' (the mail arrived). */
  const recipientStatus =
    mapped === 'delivered'
      ? 'delivered'
      : mapped === 'bounced'
        ? 'bounced'
        : mapped === 'failed'
          ? 'failed'
          : mapped === 'rejected'
            ? 'suppressed'
            : null;

  if (!seen) {
    const writes: D1PreparedStatement[] = [
      env.DB.prepare(
        'INSERT INTO message_events (id, message_id, address, event, meta_json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).bind(
        eventRowId,
        message.id,
        recipient,
        mapped,
        JSON.stringify({
          ...(smtp ? { smtp } : {}),
          ...(payload.delivery?.provider ? { provider: payload.delivery.provider } : {}),
          ...(payload.bounce?.type ? { bounce: payload.bounce.type } : {}),
        }),
        now
      ),
    ];
    if (recipient && recipientStatus) {
      writes.push(
        env.DB.prepare(
          'UPDATE message_recipients SET status = ?, error = ?, updated_at = ? WHERE message_id = ? AND address = ?'
        ).bind(recipientStatus, mapped === 'delivered' ? null : smtp, now, message.id, recipient)
      );
    }
    /* Suppression: dead addresses and complainers, instance-wide. */
    if (
      recipient &&
      (mapped === 'complained' || (mapped === 'bounced' && payload.bounce?.type !== 'soft'))
    ) {
      writes.push(
        env.DB.prepare(
          'INSERT INTO suppressions (id, domain_id, address, reason, source_message_id, created_at) VALUES (?, NULL, ?, ?, ?, ?) ON CONFLICT DO NOTHING'
        ).bind(
          newId('sup'),
          recipient,
          mapped === 'complained' ? 'complaint' : 'hard_bounce',
          message.id,
          now
        )
      );
    }
    try {
      await env.DB.batch(writes);
    } catch (err) {
      // A concurrent delivery of the same event won the insert; its batch
      // applied everything, so this one is a replay.
      if (!(err instanceof Error && /UNIQUE/i.test(err.message))) throw err;
      return;
    }
  }

  // Recomputed from the recipient rows, so running it again is harmless -
  // and a replay after a failed rollup finishes the job.
  if (recipient && recipientStatus) await rollUpMessageStatus(env, message.id, now);
  if (seen) return; // replay: its webhooks already went out

  /* Truthful webhooks for terminal outcomes; deferrals stay log-only. */
  if (mapped !== 'deferred') {
    await dispatchWebhooks(env, ctx, message, mapped, {
      ...(recipient ? { recipient } : {}),
      ...(smtp ? { detail: smtp } : {}),
    });
  }
}

/** All recipients settled → message status reflects the worst/best outcome. */
async function rollUpMessageStatus(env: Bindings, messageId: string, now: number): Promise<void> {
  const rows = (
    await env.DB.prepare(
      'SELECT status, COUNT(*) AS n FROM message_recipients WHERE message_id = ? GROUP BY status'
    )
      .bind(messageId)
      .all<{ status: string; n: number }>()
  ).results;
  const count = (s: string): number => rows.find((r) => r.status === s)?.n ?? 0;
  // Suppressed recipients were never sent to; they don't hold the message
  // back from 'delivered'.
  const total = rows.reduce((sum, r) => sum + r.n, 0) - count('suppressed');
  const delivered = count('delivered');
  const negative = count('bounced') + count('failed');
  let status: string | null = null;
  // Every recipient was refused by Cloudflare (rejected events land as
  // 'suppressed'): the message was never going to arrive.
  if (total === 0 && rows.length > 0) status = 'rejected';
  else if (total > 0 && delivered === total) status = 'delivered';
  else if (delivered > 0 && negative > 0) status = 'partial';
  else if (negative > 0 && count('sent') === 0 && count('queued') === 0) {
    status = count('bounced') > 0 ? 'bounced' : 'failed';
  }
  if (status) {
    await env.DB.prepare(
      /* 'sending' too: a send Cloudflare accepted whose recording failed
       * still gets its real outcome. So does one the nightly sweep marked
       * E_STUCK, which also drops that marker. SET reads the old row. */
      `UPDATE messages SET status = ?, completed_at = ?,
         error_code = CASE WHEN error_code = 'E_STUCK' THEN NULL ELSE error_code END,
         error_message = CASE WHEN error_code = 'E_STUCK' THEN NULL ELSE error_message END
       WHERE id = ? AND (status IN ('sent', 'sending', 'partial', 'delivered', 'bounced')
         OR (status = 'failed' AND error_code = 'E_STUCK'))`
    )
      .bind(status, now, messageId)
      .run();
  }
}
