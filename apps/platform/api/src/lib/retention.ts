/**
 * Nightly pruning of the two tables that only ever grow: each email's event
 * timeline and each webhook's delivery log. Fixed windows, not settings -
 * old enough that nobody debugs with them, short enough that D1 and the
 * nightly backup stay bounded. The emails themselves are never pruned.
 */
import type { Bindings } from '../types';

const DAY = 86_400_000;
/** Event timelines on the email page. */
export const EVENTS_KEEP_DAYS = 90;
/** Delivery history in a webhook's drawer. */
export const DELIVERIES_KEEP_DAYS = 30;
/** Rows per DELETE, and DELETEs per table per night: bounded work even
 *  on a first run over years of history (the rest goes the next night). */
const BATCH = 5000;
const MAX_BATCHES = 20;

async function pruneTable(
  env: Bindings,
  table: string,
  column: string,
  before: number
): Promise<number> {
  let removed = 0;
  for (let i = 0; i < MAX_BATCHES; i++) {
    const res = await env.DB.prepare(
      `DELETE FROM ${table} WHERE id IN (SELECT id FROM ${table} WHERE ${column} < ? LIMIT ${BATCH})`
    )
      .bind(before)
      .run();
    removed += res.meta.changes ?? 0;
    if ((res.meta.changes ?? 0) < BATCH) break;
  }
  return removed;
}

export async function pruneHistory(env: Bindings): Promise<{ events: number; deliveries: number }> {
  const now = Date.now();
  const events = await pruneTable(
    env,
    'message_events',
    'created_at',
    now - EVENTS_KEEP_DAYS * DAY
  );
  const deliveries = await pruneTable(
    env,
    'webhook_deliveries',
    'last_attempt_at',
    now - DELIVERIES_KEEP_DAYS * DAY
  );
  return { events, deliveries };
}

/** A send stays in 'sending' only while its request runs - seconds. One
 *  still there after this long lost its request mid-way (the worker was
 *  stopped, or recording Cloudflare's answer failed twice). */
const STUCK_AFTER_MS = 15 * 60_000;

/**
 * Nightly: marks sends stuck in 'sending' as failed with E_STUCK, so they
 * leave the Overview's in-flight count and the email log says what
 * happened. Cloudflare may have accepted them, so nothing is re-sent: a
 * retry with the same Idempotency-Key is refused (409), and a delivery
 * event that arrives later still sets the real outcome. A retry that
 * re-claimed an old failed send minutes ago has a fresh 'queued' event and
 * is left alone.
 */
export async function flagStuckSends(env: Bindings): Promise<number> {
  const now = Date.now();
  const cutoff = now - STUCK_AFTER_MS;
  const stuck = `SELECT m.id FROM messages m
    WHERE m.status = 'sending' AND m.created_at < ?1
      AND NOT EXISTS (SELECT 1 FROM message_events e WHERE e.message_id = m.id AND e.created_at >= ?1)
    LIMIT 500`;
  const ids = (await env.DB.prepare(stuck).bind(cutoff).all<{ id: string }>()).results.map(
    (r) => r.id
  );
  if (ids.length === 0) return 0;
  const list = ids.map(() => '?').join(', ');
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE messages SET status = 'failed', error_code = 'E_STUCK',
         error_message = 'The request stopped before Postey recorded Cloudflare''s answer. It may have been sent; check with the recipient before sending again.',
         completed_at = ?
       WHERE id IN (${list}) AND status = 'sending'`
    ).bind(now, ...ids),
    env.DB.prepare(
      `UPDATE message_recipients SET status = 'failed', error = 'E_STUCK', updated_at = ?
       WHERE message_id IN (${list}) AND status = 'queued'`
    ).bind(now, ...ids),
  ]);
  return ids.length;
}
