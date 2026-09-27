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
