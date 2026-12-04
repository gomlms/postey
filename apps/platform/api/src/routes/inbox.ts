/** Inbox product API: addresses, stored inbound mail, and replies.
 *  Replies deliver inline through the EMAIL binding and are recorded in the
 *  outbound messages log like any send. */
import { Hono } from 'hono';
import { z } from 'zod';
import { validate } from '../lib/validate';
import {
  newId,
  notifyInboxHub,
  replyThreadHeaders,
  pageLimit,
  contentDisposition,
} from '@postey/shared';
import { purgeAddresses, memberMailboxes } from '../lib/inbox-purge';
import { canOpenAddress, canSeeFrom, mailScope, scopeSql } from '../lib/access';
import type { Bindings, Variables } from '../types';

const app = new Hono<{ Bindings: Bindings; Variables: Variables }>();

/** Attachment manifest entry inside an inbound body JSON (inbox/<id>.json);
 *  blobs live at inbox/<id>/att/<n>, written by the inbound worker. */
interface InboxAttachment {
  key: string;
  filename: string;
  type: string;
  size: number;
  disposition: string;
  content_id: string | null;
}

/* ── addresses ───────────────────────────────────────────────────── */

/* The sidebar's address list. `has_unread` is an EXISTS probe into the
 * partial index of unread rows (0006), so the cost does not grow with the
 * inbox. No per-address message totals here: they scan every stored
 * message and only one confirmation dialog wants them (see the :id route). */
app.get('/inbox/addresses', async (c) => {
  /* A member gets only their own mailbox and the inboxes shared with them.
   * An admin gets every address, but members' own mailboxes come back
   * marked private (no unread flag): their mail isn't the admin's to read. */
  const scope = await mailScope(c);
  const member = scope.mode === 'only';
  const rows = await c.env.DB.prepare(
    `SELECT a.id, a.local_part, a.domain_id, d.name AS domain_name, d.status AS domain_status,
            a.created_at,
            EXISTS (SELECT 1 FROM inbox_messages m WHERE m.address_id = a.id AND m.read_at IS NULL) AS has_unread,
            (SELECT u.email FROM users u WHERE u.email = lower(a.local_part || '@' || d.name) AND u.role = 'member') AS owner_email
     FROM inbox_addresses a JOIN domains d ON d.id = a.domain_id
     WHERE ?1 IS NULL OR a.id IN (SELECT value FROM json_each(?1))
     ORDER BY d.name, a.local_part`
  )
    .bind(member ? JSON.stringify(scope.addressIds) : null)
    .all<{ id: string; owner_email: string | null } & Record<string, unknown>>();
  // Who else can open each shared inbox ("Shared with Alex, Kai").
  const people = (
    await c.env.DB.prepare(
      `SELECT x.address_id, u.email FROM inbox_access x JOIN users u ON u.id = x.user_id
       WHERE ?1 IS NULL OR x.address_id IN (SELECT value FROM json_each(?1))`
    )
      .bind(member ? JSON.stringify(scope.addressIds) : null)
      .all<{ address_id: string; email: string }>()
  ).results;
  return c.json({
    data: rows.results.map((r) => ({
      ...r,
      ...(!member && scope.addressIds.includes(r.id) ? { private: true, has_unread: 0 } : {}),
      shared_with: r.owner_email
        ? []
        : people.filter((p) => p.address_id === r.id).map((p) => p.email),
    })),
  });
});

/** One address with its stored-message total, for the remove confirmation. */
app.get('/inbox/addresses/:id', async (c) => {
  const row = await c.env.DB.prepare(
    `SELECT a.id, a.local_part, a.domain_id, d.name AS domain_name, a.created_at,
            (SELECT COUNT(*) FROM inbox_messages m WHERE m.address_id = a.id) AS message_count
     FROM inbox_addresses a JOIN domains d ON d.id = a.domain_id
     WHERE a.id = ?`
  )
    .bind(c.req.param('id'))
    .first();
  if (!row) return c.json({ error: 'Not found' }, 404);
  return c.json({ data: row });
});

app.post(
  '/inbox/addresses',
  validate(
    'json',
    z.object({
      domain_id: z.string().min(1),
      local_part: z
        .string()
        .regex(/^[a-z0-9](?:[a-z0-9._+-]{0,62}[a-z0-9])?$/i, 'Invalid local part'),
    })
  ),
  async (c) => {
    const { domain_id, local_part } = c.req.valid('json');
    const domain = await c.env.DB.prepare('SELECT id, name, status FROM domains WHERE id = ?')
      .bind(domain_id)
      .first<{ id: string; name: string; status: string }>();
    if (!domain) return c.json({ error: 'Domain not found' }, 404);
    // No gate on routing: an address is how receiving is turned on for a
    // domain, and the domain's page then shows the Cloudflare steps until
    // mail for it reaches Postey. Until then nothing can arrive, so nothing
    // is lost.
    if (/^postey-(probe|verify)/i.test(local_part)) {
      return c.json(
        { error: 'postey-probe@ and postey-verify@ are reserved for verification' },
        409
      );
    }
    const id = newId('adr');
    try {
      await c.env.DB.prepare(
        'INSERT INTO inbox_addresses (id, domain_id, local_part, created_at) VALUES (?, ?, ?, ?)'
      )
        .bind(id, domain.id, local_part.toLowerCase(), Date.now())
        .run();
    } catch (err) {
      if (err instanceof Error && /UNIQUE/i.test(err.message)) {
        return c.json({ error: `${local_part}@${domain.name} already exists` }, 409);
      }
      throw err;
    }
    return c.json({ data: { id, address: `${local_part.toLowerCase()}@${domain.name}` } });
  }
);

app.delete('/inbox/addresses/:id', async (c) => {
  const owners = await memberMailboxes(c.env, { addressId: c.req.param('id') });
  if (owners.length) {
    return c.json(
      { error: `${owners[0]} is someone's sign-in mailbox. Remove that member first.` },
      409
    );
  }
  // Stored bodies AND their attachment blobs go with the address.
  await purgeAddresses(c.env, { addressId: c.req.param('id') });
  return c.json({ data: { ok: true } });
});

/**
 * Sends one dashboard message whose row is already inserted as 'sending'.
 * Only Cloudflare refusing it is a failure. Once it is accepted, bookkeeping
 * errors are logged, never reported: an error shown after an accepted send
 * invites a second click, and the mail would go out twice.
 */
async function sendRecorded(
  env: Bindings,
  id: string,
  mail: Parameters<NonNullable<Bindings['EMAIL']>['send']>[0]
): Promise<{ ok: true } | { ok: false; error: string }> {
  let response: { messageId?: string } | undefined;
  try {
    response = await env.EMAIL!.send(mail);
  } catch (raw) {
    const err = raw as Error & { code?: string };
    const code = err.code ?? 'E_UNKNOWN';
    const done = Date.now();
    const settle = (): Promise<unknown> =>
      env.DB.batch([
        env.DB.prepare(
          "UPDATE messages SET status = 'failed', error_code = ?, error_message = ?, completed_at = ? WHERE id = ?"
        ).bind(code, (err.message ?? '').slice(0, 500), done, id),
        env.DB.prepare(
          "UPDATE message_recipients SET status = 'failed', error = ?, updated_at = ? WHERE message_id = ?"
        ).bind(code, done, id),
      ]);
    // Nothing was sent: the row must not stay in 'sending'. One retry, then
    // the nightly sweep is the backstop.
    await settle().catch(async () => {
      await new Promise((r) => setTimeout(r, 500));
      await settle().catch((again) => console.error(`message ${id}: settling failed twice`, again));
    });
    return { ok: false, error: `${code}: ${err.message ?? 'send failed'}` };
  }
  const done = Date.now();
  try {
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE messages SET status = 'sent', provider_message_id = ?, sent_at = ?, completed_at = ? WHERE id = ?"
      ).bind(response?.messageId ?? null, done, done, id),
      env.DB.prepare(
        "UPDATE message_recipients SET status = 'sent', updated_at = ? WHERE message_id = ?"
      ).bind(done, id),
      env.DB.prepare(
        "INSERT INTO message_events (id, message_id, event, meta_json, created_at) VALUES (?, ?, 'sent', NULL, ?)"
      ).bind(newId('evt'), id, done),
      env.DB.prepare(
        'INSERT INTO quota_usage (day, sent) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET sent = sent + 1'
      ).bind(new Date(done).toISOString().slice(0, 10)),
    ]);
  } catch (err) {
    console.error(`message ${id}: accepted by Cloudflare, recording failed`, err);
  }
  return { ok: true };
}

/** Runs the send so it finishes even if the request is cancelled (a
 *  closed tab): its row is always settled, never left in 'sending'. */
function sendSettled(
  c: { executionCtx: { waitUntil(p: Promise<unknown>): void } },
  env: Bindings,
  id: string,
  mail: Parameters<NonNullable<Bindings['EMAIL']>['send']>[0]
): Promise<{ ok: true } | { ok: false; error: string }> {
  const sending = sendRecorded(env, id, mail);
  c.executionCtx.waitUntil(sending);
  return sending;
}

/* Dashboard sends carry a key per attempt, so a double click or a retried
 * request sends once. A failed attempt doesn't count: trying again sends. */
const attemptKey = z.string().min(8).max(100).optional();
/* Keys are per person: one person's key never replays another's send. */
const PRIOR_ATTEMPT = `SELECT id, status FROM messages
  WHERE api_key_id IS NULL AND idempotency_key = ? AND sent_by IS ? AND status != 'failed' LIMIT 1`;
/** Only when no unfinished attempt with the key exists - checked in the
 *  insert itself, so two requests at once can't both get in. */
const UNLESS_ATTEMPTED = `WHERE ? IS NULL OR NOT EXISTS (
  SELECT 1 FROM messages WHERE api_key_id IS NULL AND idempotency_key = ? AND sent_by IS ? AND status != 'failed')`;
const replayAttempt = (prior: { id: string; status: string }) =>
  prior.status === 'sending'
    ? {
        body: {
          error: 'This message is already being sent.',
          code: 'concurrent_idempotent_requests',
        },
        status: 409 as const,
      }
    : { body: { data: { id: prior.id } }, status: 200 as const };

/* ── messages ────────────────────────────────────────────────────── */

interface InboundListRow {
  id: string;
  root_id: string;
  address_id: string;
  from_email: string;
  from_name: string | null;
  to_email: string;
  subject: string;
  snippet: string | null;
  reply_to_message_id: string | null;
  read_at: number | null;
  created_at: number;
}

/* One row per CONVERSATION, Gmail-style. Every inbound row carries the id
 * of its thread root (thread_id, stamped at insert, backfilled by migration
 * 0005), so rows sharing a root collapse into one entry whose id IS the
 * root and the URL for a thread never changes as it grows. Newest 300
 * inbound mails per view are considered - plenty for a list that shows 50. */
const THREAD_SCAN = 300;
// Two statements rather than `(?1 IS NULL OR address_id = ?1)`, which
// SQLite can't serve from idx_inbox_messages_address.
const THREAD_COLS = `m.id, COALESCE(m.thread_id, m.id) AS root_id, m.address_id, m.from_email,
  m.from_name, m.to_email, m.subject, m.snippet, m.reply_to_message_id, m.read_at, m.created_at`;
// Mail of a removed address can outlive it briefly (large purges finish
// nightly): the EXISTS keeps it out of All mail. A primary-key lookup per row.
const THREAD_LIST_ALL = `SELECT ${THREAD_COLS} FROM inbox_messages m
  WHERE m.created_at <= ?
    AND EXISTS (SELECT 1 FROM inbox_addresses a WHERE a.id = m.address_id)
  ORDER BY m.created_at DESC LIMIT ?`;
// A member's All mail: only the mailboxes they may open.
const THREAD_LIST_MINE = `SELECT ${THREAD_COLS} FROM inbox_messages m
  WHERE m.created_at <= ? AND m.address_id IN (SELECT value FROM json_each(?))
  ORDER BY m.created_at DESC LIMIT ?`;
// An admin's All mail: everything but members' own mailboxes.
const THREAD_LIST_NOT_PRIVATE = `SELECT ${THREAD_COLS} FROM inbox_messages m
  WHERE m.created_at <= ? AND m.address_id NOT IN (SELECT value FROM json_each(?))
    AND EXISTS (SELECT 1 FROM inbox_addresses a WHERE a.id = m.address_id)
  ORDER BY m.created_at DESC LIMIT ?`;
const THREAD_LIST_ADDRESS = `SELECT ${THREAD_COLS} FROM inbox_messages m
  WHERE m.address_id = ? AND m.created_at <= ? ORDER BY m.created_at DESC LIMIT ?`;

const stripReply = (subject: string): string => subject.replace(/^\s*((re|fwd?|fw)\s*:\s*)+/i, '');

app.get('/inbox/messages', async (c) => {
  const addressId = c.req.query('address_id') || null;
  const scope = await mailScope(c);
  if (addressId && !(await canOpenAddress(c, addressId))) {
    return c.json({ error: 'Not found' }, 404);
  }
  const limit = pageLimit(c.req.query('limit'), 50, 100);
  // "Load older": only mail before this time. A thread can reappear on a
  // later page (its older messages); the dashboard keeps the first copy.
  const before = Number(c.req.query('before')) || Date.now() + 60_000;
  const inbound = await (
    addressId
      ? c.env.DB.prepare(THREAD_LIST_ADDRESS).bind(addressId, before, THREAD_SCAN)
      : c.env.DB.prepare(
          scope.mode === 'only'
            ? THREAD_LIST_MINE
            : scope.addressIds.length
              ? THREAD_LIST_NOT_PRIVATE
              : THREAD_LIST_ALL
        ).bind(
          ...(scope.mode === 'only' || scope.addressIds.length
            ? [before, JSON.stringify(scope.addressIds), THREAD_SCAN]
            : [before, THREAD_SCAN])
        )
  ).all<InboundListRow>();

  /* Our replies inside these threads: they move a thread's "last activity"
   * and tell the list whether the ball is in our court or theirs. */
  const inboundIds = inbound.results.map((r) => r.id);
  const ourReplies = new Map<string, { created_at: number; status: string }>();
  const slices: string[][] = [];
  for (let i = 0; i < inboundIds.length; i += 50) slices.push(inboundIds.slice(i, i + 50));
  const replyRows = await Promise.all(
    slices.map((slice) =>
      c.env.DB.prepare(
        `SELECT in_reply_to_inbox_id AS inb, created_at, status FROM messages
         WHERE in_reply_to_inbox_id IN (${slice.map(() => '?').join(', ')})`
      )
        .bind(...slice)
        .all<{ inb: string; created_at: number; status: string }>()
    )
  );
  for (const rs of replyRows) {
    for (const r of rs.results) {
      const prev = ourReplies.get(r.inb);
      if (!prev || Number(r.created_at) > prev.created_at) {
        ourReplies.set(r.inb, { created_at: Number(r.created_at), status: r.status });
      }
    }
  }

  interface ThreadRow {
    id: string;
    address_id: string;
    from_email: string;
    from_name: string | null;
    to_email: string;
    subject: string;
    snippet: string | null;
    reply_to_message_id: string | null;
    read_at: number | null;
    created_at: number;
    status: string | null;
    direction: 'inbound' | 'outbound';
    thread_count: number;
    last_kind: 'inbound' | 'outbound';
  }
  const threads = new Map<string, ThreadRow & { oldest_subject: string; oldest_at: number }>();
  for (const r of inbound.results) {
    // Rows arrive newest-first, so the first one seen per root is the latest inbound.
    const at = Number(r.created_at);
    const reply = ourReplies.get(r.id);
    const existing = threads.get(r.root_id);
    if (!existing) {
      threads.set(r.root_id, {
        id: r.root_id,
        address_id: r.address_id,
        from_email: r.from_email,
        from_name: r.from_name,
        to_email: r.to_email,
        subject: r.subject,
        snippet: r.snippet,
        reply_to_message_id: r.reply_to_message_id,
        read_at: r.read_at,
        created_at: reply && reply.created_at > at ? reply.created_at : at,
        status: null,
        direction: 'inbound',
        thread_count: 1 + (reply ? 1 : 0),
        last_kind: reply && reply.created_at > at ? 'outbound' : 'inbound',
        oldest_subject: r.subject,
        oldest_at: at,
      });
      continue;
    }
    existing.thread_count += 1 + (reply ? 1 : 0);
    if (r.read_at === null) existing.read_at = null;
    if (at < existing.oldest_at) {
      existing.oldest_at = at;
      existing.oldest_subject = r.subject;
    }
  }
  const threadRows: ThreadRow[] = [...threads.values()].map(
    ({ oldest_subject, oldest_at: _o, ...t }) => ({
      ...t,
      // A thread we started shows the original subject, not "Re: Re: ..."
      subject:
        t.id.startsWith('msg') || t.thread_count > 1
          ? stripReply(oldest_subject) || oldest_subject
          : oldest_subject,
    })
  );

  /* Threads STARTED from the Inbox (dashboard-composed: api_key_id NULL, not
   * a reply) show as sent rows until the first answer arrives - after that
   * the thread row (rooted at this same id) represents the conversation. */
  const sentScope = scopeSql('a.id', scope, 'id');
  const sentFilter = addressId ? 'AND a.id = ?' : `AND ${sentScope.sql}`;
  const sentRows = await c.env.DB.prepare(
    `SELECT m.id, a.id AS address_id, m.from_email, m.to_json, m.subject, m.status, m.created_at
     FROM messages m
     JOIN domains d ON d.id = m.domain_id
     JOIN inbox_addresses a ON a.domain_id = d.id AND m.from_email = a.local_part || '@' || d.name
     WHERE m.api_key_id IS NULL AND m.in_reply_to_inbox_id IS NULL ${sentFilter}
       AND m.created_at <= ?
       AND NOT EXISTS (SELECT 1 FROM inbox_messages im WHERE im.reply_to_message_id = m.id)
     ORDER BY m.created_at DESC LIMIT ?`
  )
    .bind(...(addressId ? [addressId, before, limit] : [sentScope.bind, before, limit]))
    .all<{
      id: string;
      address_id: string;
      from_email: string;
      to_json: string;
      subject: string;
      status: string;
      created_at: number;
    }>();

  const rows: ThreadRow[] = [
    ...threadRows,
    ...sentRows.results
      .filter((r) => !threads.has(r.id))
      .map((r) => ({
        id: r.id,
        address_id: r.address_id,
        from_email: r.from_email,
        from_name: null,
        to_email: (JSON.parse(r.to_json || '[]') as string[])[0] ?? '',
        subject: r.subject,
        snippet: null,
        reply_to_message_id: null,
        read_at: r.created_at, // sent rows are never "unread"
        created_at: r.created_at,
        status: r.status,
        direction: 'outbound' as const,
        thread_count: 1,
        last_kind: 'outbound' as const,
      })),
  ]
    .sort((a, b) => Number(b.created_at) - Number(a.created_at))
    .slice(0, limit);
  /* Next page. When the page was cut at `limit`, continue from the last
   * row shown (conversations cut off below it come back, plus some already
   * shown, which the dashboard drops). When the scan itself was full,
   * continue below the oldest message scanned. The cursor always moves
   * back in time, so paging ends. */
  /* The cursor is inclusive: the next page starts AT the last row's
   * millisecond, so mail sharing it with the page boundary isn't skipped.
   * Rows repeated that way are dropped by the dashboard, which keeps the
   * first copy of each conversation. */
  let nextBefore: number | null = null;
  if (rows.length === limit) nextBefore = Number(rows[rows.length - 1].created_at);
  if (inbound.results.length === THREAD_SCAN) {
    const oldest = Math.min(...inbound.results.map((r) => Number(r.created_at)));
    nextBefore = nextBefore === null ? oldest : Math.max(Math.min(nextBefore, before - 1), oldest);
  }
  if (nextBefore !== null && nextBefore >= before) nextBefore = before - 1;
  return c.json({ data: rows, next_before: nextBefore });
});

/* ── conversations ───────────────────────────────────────────────────
 * Dashboard flavor of the send worker's thread walker: any id in the
 * chain (msg_ or inb_) expands to the whole exchange, chronological,
 * bodies and attachments included. Reading marks inbound mail read. */

app.get('/inbox/conversations/:id', async (c) => {
  const seed = c.req.param('id');
  const seedRow = seed.startsWith('inb')
    ? await c.env.DB.prepare(
        'SELECT thread_id, address_id, NULL AS from_email FROM inbox_messages WHERE id = ?'
      )
        .bind(seed)
        .first<{ thread_id: string | null; address_id: string | null; from_email: string | null }>()
    : await c.env.DB.prepare(
        'SELECT thread_id, NULL AS address_id, from_email FROM messages WHERE id = ?'
      )
        .bind(seed)
        .first<{
          thread_id: string | null;
          address_id: string | null;
          from_email: string | null;
        }>();
  if (!seedRow) return c.json({ error: 'Not found' }, 404);
  // The message asked for must itself be one this person may see. The
  // scope is loaded once per request, so the check costs no extra query.
  const scope = await mailScope(c);
  const seedVisible = seed.startsWith('inb')
    ? await canOpenAddress(c, seedRow.address_id)
    : await canSeeFrom(c, seedRow.from_email);
  if (!seedVisible) return c.json({ error: 'Not found' }, 404);
  const outScope = scopeSql('from_email', scope, 'email');
  const inScope = scopeSql('address_id', scope, 'id');
  const threadId = seedRow.thread_id ?? seed;

  const loadBody = async (
    key: string | null
  ): Promise<{ html: string | null; text: string | null; attachments?: InboxAttachment[] }> => {
    if (!key) return { html: null, text: null };
    const obj = await c.env.BODIES.get(key).catch(() => null);
    if (!obj) return { html: null, text: null };
    try {
      return (await obj.json()) as {
        html: string | null;
        text: string | null;
        attachments?: InboxAttachment[];
      };
    } catch {
      return { html: null, text: null };
    }
  };

  /* A thread can span mailboxes (someone answers alex@'s mail by writing
   * to support@). Only messages of mailboxes this person may open show:
   * inbound by address, outbound by the address it was sent from. */
  // Both directions in one round trip.
  const [outRes, inRes] = await c.env.DB.batch<Record<string, unknown>>([
    c.env.DB.prepare(
      `SELECT id, from_email, to_json, subject, status, body_r2_key, created_at, sent_at, sent_by
       FROM messages WHERE thread_id = ? AND ${outScope.sql}
       ORDER BY created_at DESC LIMIT 50`
    ).bind(threadId, outScope.bind),
    c.env.DB.prepare(
      `SELECT id, address_id, from_email, from_name, reply_to_email, to_email, subject, body_r2_key,
              reply_to_message_id, read_at, created_at
       FROM inbox_messages WHERE thread_id = ? AND ${inScope.sql}
       ORDER BY created_at DESC LIMIT 50`
    ).bind(threadId, inScope.bind),
  ]);
  const outbound = outRes.results.reverse(); // the newest 50, oldest first
  const inbound = inRes.results.reverse(); // the newest 50, oldest first

  if (outbound.length + inbound.length === 0) return c.json({ error: 'Not found' }, 404);

  /* The newest 50 messages across BOTH directions, bodies loaded for those
   * only: windowing each table separately left gaps in the merged thread
   * and cost up to 100 R2 reads. */
  const newest = [
    ...outbound.map((r) => ({ kind: 'outbound' as const, r })),
    ...inbound.map((r) => ({ kind: 'inbound' as const, r })),
  ]
    .sort((x, y) => Number(y.r.created_at) - Number(x.r.created_at))
    .slice(0, 50);
  /* Which inbox address is "our side", and who is the counterpart? Looked
   * up while the bodies load from R2. */
  const firstInbound = inbound[0];
  const ourAddress = firstInbound
    ? (firstInbound.to_email as string)
    : ((outbound[0]?.from_email as string) ?? null);
  const addressRowP = ourAddress
    ? c.env.DB.prepare(
        `SELECT a.id FROM inbox_addresses a JOIN domains d ON d.id = a.domain_id
         WHERE lower(a.local_part || '@' || d.name) = lower(?)`
      )
        .bind(ourAddress)
        .first<{ id: string }>()
    : Promise.resolve(null);
  const entries = await Promise.all(
    newest.map(async ({ kind, r }) => {
      if (kind === 'outbound') {
        const body = await loadBody(r.body_r2_key as string | null);
        return {
          kind: 'outbound' as const,
          id: r.id as string,
          from: r.from_email as string,
          to: JSON.parse((r.to_json as string) ?? '[]') as string[],
          subject: r.subject as string,
          status: r.status as string,
          /** Who sent it from the dashboard or an inbox key ("Kai replied"). */
          sent_by: (r.sent_by as string | null) ?? null,
          text: body.text,
          html: body.html,
          attachments: (body.attachments ?? []).map(({ key: _k, ...meta }, index) => ({
            index,
            ...meta,
          })),
          created_at: r.created_at as number,
        };
      }
      const body = await loadBody(r.body_r2_key as string | null);
      return {
        kind: 'inbound' as const,
        id: r.id as string,
        from: r.from_email as string,
        from_name: r.from_name as string | null,
        /** Where a reply goes, when the sender set Reply-To. */
        reply_to: (r.reply_to_email as string | null) ?? null,
        to: [r.to_email as string],
        subject: r.subject as string,
        text: body.text,
        html: body.html,
        attachments: (body.attachments ?? []).map(({ key: _k, ...meta }, index) => ({
          index,
          ...meta,
        })),
        read_at: r.read_at as number | null,
        created_at: r.created_at as number,
      };
    })
  );
  entries.sort((a, b) => Number(a.created_at) - Number(b.created_at));

  const addressRow = await addressRowP;
  const counterpart = firstInbound
    ? (firstInbound.from_email as string)
    : ((JSON.parse((outbound[0]?.to_json as string) ?? '[]') as string[])[0] ?? null);

  // ?peek=1: shown without the reader choosing it (the Inbox opens the
  // newest conversation by itself) - don't mark it read.
  const unread = newest
    .filter(({ kind, r }) => kind === 'inbound' && !r.read_at)
    .map(({ r }) => r.id as string);
  /* The dashboard reads with ?peek=1 and marks read through POST
   * /inbox/read when the reader opens the thread; other callers still get
   * read-on-open. The write doesn't hold up the response. */
  if (unread.length > 0 && c.req.query('peek') !== '1') {
    c.executionCtx.waitUntil(
      c.env.DB.prepare(
        `UPDATE inbox_messages SET read_at = ? WHERE id IN (${unread.map(() => '?').join(', ')}) AND read_at IS NULL`
      )
        .bind(Date.now(), ...unread)
        .run()
        .catch(() => undefined)
    );
  }

  return c.json({
    data: {
      seed,
      subject: entries[0]?.subject ?? '(no subject)',
      our_address: ourAddress,
      address_id: addressRow?.id ?? null,
      counterpart,
      had_unread: unread.length > 0 && c.req.query('peek') !== '1',
      messages: entries,
    },
  });
});

/* Marks received mail read: the dashboard calls this when the reader opens
 * a conversation (it fetches threads with ?peek=1, so hovering to preload
 * never marks anything). Only mail of mailboxes this person may open. */
app.post(
  '/inbox/read',
  validate('json', z.object({ ids: z.array(z.string().max(64)).min(1).max(50) })),
  async (c) => {
    const { ids } = c.req.valid('json');
    const scope = scopeSql('address_id', await mailScope(c), 'id');
    const res = await c.env.DB.prepare(
      `UPDATE inbox_messages SET read_at = ?
       WHERE id IN (SELECT value FROM json_each(?)) AND read_at IS NULL AND ${scope.sql}`
    )
      .bind(Date.now(), JSON.stringify(ids), scope.bind)
      .run();
    return c.json({ data: { marked: res.meta.changes ?? 0 } });
  }
);

app.get('/inbox/messages/:id', async (c) => {
  const row = await c.env.DB.prepare('SELECT * FROM inbox_messages WHERE id = ?')
    .bind(c.req.param('id'))
    .first<{
      id: string;
      address_id: string;
      from_email: string;
      from_name: string | null;
      to_email: string;
      subject: string;
      body_r2_key: string | null;
      message_id_header: string | null;
      reply_to_message_id: string | null;
      read_at: number | null;
      created_at: number;
    }>();
  if (!row || !(await canOpenAddress(c, row.address_id))) {
    return c.json({ error: 'Not found' }, 404);
  }

  const body = row.body_r2_key ? await c.env.BODIES.get(row.body_r2_key) : null;
  const content = body
    ? (((await body.json().catch(() => null)) as {
        html: string | null;
        text: string | null;
        attachments?: InboxAttachment[];
      } | null) ?? { html: null, text: null, attachments: [] })
    : { html: null, text: null, attachments: [] };

  /* Parent outbound send, for the thread view - only when it was sent from
   * a mailbox this person may see (it can be another mailbox's mail). */
  const parentRow = row.reply_to_message_id
    ? await c.env.DB.prepare(
        'SELECT id, subject, status, from_email, to_json, created_at, sent_at FROM messages WHERE id = ?'
      )
        .bind(row.reply_to_message_id)
        .first<{ from_email: string } & Record<string, unknown>>()
    : null;
  const parent = parentRow && (await canSeeFrom(c, parentRow.from_email)) ? parentRow : null;

  /* Replies we already sent from the dashboard to this inbound mail. */
  const ourReplies = await c.env.DB.prepare(
    `SELECT id, subject, status, created_at FROM messages WHERE in_reply_to_inbox_id = ? ORDER BY created_at`
  )
    .bind(row.id)
    .all()
    .catch(() => ({ results: [] }));

  if (!row.read_at) {
    await c.env.DB.prepare('UPDATE inbox_messages SET read_at = ? WHERE id = ?')
      .bind(Date.now(), row.id)
      .run();
  }

  return c.json({
    data: {
      ...row,
      read_at: row.read_at ?? Date.now(),
      html: content.html,
      text: content.text,
      attachments: (content.attachments ?? []).map(({ key: _key, ...meta }) => meta),
      parent,
      our_replies: ourReplies.results,
    },
  });
});

/** Stream one inbound attachment - index addresses the manifest in the body
 *  JSON, same contract as the outbound /messages/:id/attachments/:idx. */
app.get('/inbox/messages/:id/attachments/:idx', async (c) => {
  const idx = Number(c.req.param('idx'));
  if (!Number.isInteger(idx) || idx < 0 || idx > 19) return c.json({ error: 'Not found' }, 404);
  const row = await c.env.DB.prepare(
    'SELECT address_id, body_r2_key FROM inbox_messages WHERE id = ?'
  )
    .bind(c.req.param('id'))
    .first<{ address_id: string; body_r2_key: string | null }>();
  if (!row?.body_r2_key || !(await canOpenAddress(c, row.address_id))) {
    return c.json({ error: 'Not found' }, 404);
  }
  const bodyObj = await c.env.BODIES.get(row.body_r2_key);
  if (!bodyObj) return c.json({ error: 'Not found' }, 404);
  const manifest = (
    (await bodyObj.json().catch(() => null)) as { attachments?: InboxAttachment[] } | null
  )?.attachments?.[idx];
  if (!manifest) return c.json({ error: 'Not found' }, 404);
  const file = await c.env.BODIES.get(manifest.key);
  if (!file) return c.json({ error: 'Not found' }, 404);
  // Only images may render in place (cid: references); anything else - HTML,
  // SVG, PDFs - downloads, so hostile mail can't render on this origin.
  const inline = manifest.disposition === 'inline' && /^image\/(?!svg)/i.test(manifest.type);
  return new Response(file.body, {
    headers: {
      'Content-Type': manifest.type || 'application/octet-stream',
      'Content-Disposition': contentDisposition(
        inline ? 'inline' : 'attachment',
        manifest.filename
      ),
      'Cache-Control': 'private, max-age=300',
      // Hostile mail must never script against the dashboard origin.
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
      'X-Content-Type-Options': 'nosniff',
    },
  });
});

/* ── outgoing attachments (compose + reply) ──────────────────────── */

/* 4 MiB decoded is ~5.6 MB of base64. Checked on the string, before any
 * decoding, so an oversized body is refused without being held in memory
 * twice. */
const MAX_BASE64 = Math.ceil((4 * 1024 * 1024) / 3) * 4;
const attachmentsInput = z
  .array(
    z.object({
      filename: z.string().min(1).max(255),
      content: z.string().min(1).max(MAX_BASE64, 'attachments exceed the 4 MiB total limit'),
      content_type: z.string().max(255).optional(),
    })
  )
  .max(10)
  .refine(
    (files) => files.reduce((sum, f) => sum + f.content.length, 0) <= MAX_BASE64,
    'Attachments exceed the 4 MiB total limit'
  )
  .optional();

interface DecodedFile {
  filename: string;
  type: string;
  bytes: Uint8Array;
}

/** Base64 → bytes with the send-side 4 MiB total cap. */
function decodeAttachments(
  input: { filename: string; content: string; content_type?: string }[] | undefined
): DecodedFile[] | { error: string } {
  const files: DecodedFile[] = [];
  let total = 0;
  for (const att of input ?? []) {
    let bytes: Uint8Array;
    try {
      bytes = Uint8Array.from(atob(att.content), (ch) => ch.charCodeAt(0));
    } catch {
      return { error: `${att.filename}: content is not valid base64` };
    }
    total += bytes.byteLength;
    if (total > 4 * 1024 * 1024) return { error: 'Attachments exceed the 4 MiB total limit' };
    files.push({
      filename: att.filename,
      type: att.content_type || 'application/octet-stream',
      bytes,
    });
  }
  return files;
}

/** Blobs beside the body, manifest inside it - the layout the email-log
 *  attachment routes already serve. */
async function storeAttachments(
  bodies: R2Bucket,
  messageId: string,
  files: DecodedFile[]
): Promise<InboxAttachment[]> {
  const manifest: InboxAttachment[] = [];
  for (const [i, f] of files.entries()) {
    const key = `bodies/${messageId}/att/${i}`;
    await bodies.put(key, f.bytes, { httpMetadata: { contentType: f.type } });
    manifest.push({
      key,
      filename: f.filename,
      type: f.type,
      size: f.bytes.byteLength,
      disposition: 'attachment',
      content_id: null,
    });
  }
  return manifest;
}

/* Mirror the send worker's proven shape EXACTLY: the real Email Service
 * requires disposition ('inline' | 'attachment') on every attachment -
 * omitting it fails with E_VALIDATION_ERROR (the local simulated binding
 * accepts anything, which is how this slipped through). */
const emailAttachments = (files: DecodedFile[]): object =>
  files.length
    ? {
        attachments: files.map((f) => ({
          content: f.bytes.buffer.slice(
            f.bytes.byteOffset,
            f.bytes.byteOffset + f.bytes.byteLength
          ) as ArrayBuffer,
          filename: f.filename,
          type: f.type,
          disposition: 'attachment',
        })),
      }
    : {};

/* ── compose ─────────────────────────────────────────────────────────
 * A fresh send from an inbox address - no thread history. Delivers the
 * same way replies do (inline through EMAIL, recorded in the outbound
 * log); answers thread back into the Inbox automatically because the
 * inbound worker matches References against provider_message_id. */

app.post(
  '/inbox/compose',
  validate(
    'json',
    z.object({
      address_id: z.string().min(1),
      to: z.array(z.string().email()).min(1).max(10),
      subject: z
        .string()
        .min(1)
        .max(998)
        .refine((v) => !/[\r\n\0]/.test(v), 'must not contain line breaks'),
      text: z.string().min(1).max(500_000),
      attachments: attachmentsInput,
      idempotency_key: attemptKey,
    })
  ),
  async (c) => {
    if (!c.env.EMAIL) {
      return c.json(
        { error: 'This instance predates compose - run an update from postey.app.' },
        501
      );
    }
    const input = c.req.valid('json');
    if (!(await canOpenAddress(c, input.address_id))) {
      return c.json({ error: 'Address not found' }, 404);
    }
    const address = await c.env.DB.prepare(
      `SELECT a.local_part, d.id AS d_id, d.name AS domain_name, d.status AS domain_status
       FROM inbox_addresses a JOIN domains d ON d.id = a.domain_id WHERE a.id = ?`
    )
      .bind(input.address_id)
      .first<{ local_part: string; d_id: string; domain_name: string; domain_status: string }>();
    if (!address) return c.json({ error: 'Address not found' }, 404);
    if (address.domain_status !== 'active') {
      return c.json({ error: `${address.domain_name} is not active - activate it to send` }, 409);
    }

    const recipients = [...new Set(input.to.map((t) => t.toLowerCase()))];
    const suppressed = await c.env.DB.prepare(
      `SELECT address FROM suppressions WHERE address IN (${recipients.map(() => '?').join(', ')})
       AND (domain_id IS NULL OR domain_id = ?) LIMIT 1`
    )
      .bind(...recipients, address.d_id)
      .first<{ address: string }>();
    if (suppressed) {
      return c.json({ error: `${suppressed.address} is on the suppression list` }, 409);
    }

    const files = decodeAttachments(input.attachments);
    if ('error' in files) return c.json({ error: files.error }, 422);

    const key = input.idempotency_key ?? null;
    if (key) {
      const prior = await c.env.DB.prepare(PRIOR_ATTEMPT)
        .bind(key, c.get('user')!.email)
        .first<{ id: string; status: string }>();
      if (prior) {
        const r = replayAttempt(prior);
        return c.json(r.body, r.status);
      }
    }

    const fromEmail = `${address.local_part}@${address.domain_name}`;
    const id = newId('msg');
    const now = Date.now();
    const bodyKey = `bodies/${id}.json`;
    const escapeHtml = (s: string): string =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const html = `<div style="font-family:-apple-system,Segoe UI,sans-serif;font-size:14px;line-height:1.6;white-space:pre-wrap">${escapeHtml(input.text)}</div>`;

    const manifest = await storeAttachments(c.env.BODIES, id, files);
    await c.env.BODIES.put(
      bodyKey,
      JSON.stringify({
        html,
        text: input.text,
        ...(manifest.length ? { attachments: manifest } : {}),
      })
    );

    const claimed = await c.env.DB.prepare(
      `INSERT INTO messages (id, thread_id, domain_id, api_key_id, from_email, from_name, to_json, reply_to,
         subject, body_r2_key, status, idempotency_key, sent_by, created_at)
       SELECT ?, ?, ?, NULL, ?, NULL, ?, ?, ?, ?, 'sending', ?, ?, ? ${UNLESS_ATTEMPTED}`
    )
      .bind(
        id,
        id,
        address.d_id,
        fromEmail,
        JSON.stringify(recipients),
        fromEmail,
        input.subject,
        bodyKey,
        key,
        c.get('user')!.email,
        now,
        key,
        key,
        c.get('user')!.email
      )
      .run();
    if (!claimed.meta.changes) {
      // A concurrent attempt with the same key got in first.
      await c.env.BODIES.delete([bodyKey, ...manifest.map((m) => m.key)]).catch(() => undefined);
      const prior = await c.env.DB.prepare(PRIOR_ATTEMPT)
        .bind(key, c.get('user')!.email)
        .first<{ id: string; status: string }>();
      const r = prior
        ? replayAttempt(prior)
        : { body: { error: 'Try again' }, status: 409 as const };
      return c.json(r.body, r.status);
    }
    await c.env.DB.batch([
      ...recipients.map((r) =>
        c.env.DB.prepare(
          "INSERT INTO message_recipients (message_id, address, kind, status, updated_at) VALUES (?, ?, 'to', 'queued', ?)"
        ).bind(id, r, now)
      ),
      c.env.DB.prepare(
        "INSERT INTO message_events (id, message_id, event, meta_json, created_at) VALUES (?, ?, 'queued', ?, ?)"
      ).bind(newId('evt'), id, JSON.stringify({ composed_from: input.address_id }), now),
    ]);
    // Other open tabs see the new sent thread without a reload.
    c.executionCtx.waitUntil(
      notifyInboxHub(c.env.INBOX_HUB, {
        type: 'inbox.message',
        id,
        address_id: input.address_id,
        thread_id: id,
      })
    );

    const sent = await sendSettled(c, c.env, id, {
      to: recipients,
      from: fromEmail,
      subject: input.subject,
      html,
      text: input.text,
      ...emailAttachments(files),
    });
    if (!sent.ok) return c.json({ error: sent.error }, 502);
    return c.json({ data: { id } });
  }
);

/* ── reply ───────────────────────────────────────────────────────── */

app.post(
  '/inbox/messages/:id/reply',
  validate(
    'json',
    z.object({
      html: z.string().max(500_000).nullish(),
      text: z.string().max(500_000).nullish(),
      attachments: attachmentsInput,
      idempotency_key: attemptKey,
    })
  ),
  async (c) => {
    if (!c.env.EMAIL) {
      return c.json(
        { error: 'This instance predates replies - run an update from postey.app.' },
        501
      );
    }
    const input = c.req.valid('json');
    if (!input.html && !input.text) return c.json({ error: 'A reply body is required' }, 422);

    const inbound = await c.env.DB.prepare(
      `SELECT m.id, m.thread_id, m.address_id, m.from_email, m.reply_to_email, m.subject,
              m.message_id_header, m.references_header,
              p.provider_message_id AS parent_provider_message_id, a.local_part,
              d.id AS d_id, d.name AS domain_name, d.status AS domain_status
       FROM inbox_messages m
       JOIN inbox_addresses a ON a.id = m.address_id
       JOIN domains d ON d.id = a.domain_id
       LEFT JOIN messages p ON p.id = m.reply_to_message_id
       WHERE m.id = ?`
    )
      .bind(c.req.param('id'))
      .first<{
        id: string;
        thread_id: string | null;
        address_id: string;
        from_email: string;
        reply_to_email: string | null;
        subject: string;
        message_id_header: string | null;
        references_header: string | null;
        parent_provider_message_id: string | null;
        local_part: string;
        d_id: string;
        domain_name: string;
        domain_status: string;
      }>();
    if (!inbound || !(await canOpenAddress(c, inbound.address_id))) {
      return c.json({ error: 'Not found' }, 404);
    }
    if (inbound.domain_status !== 'active') {
      return c.json({ error: `${inbound.domain_name} is not active - activate it to reply` }, 409);
    }

    // Replies go to Reply-To when the sender set one (contact forms,
    // help desks, noreply@ senders).
    const recipient = inbound.reply_to_email ?? inbound.from_email;
    const suppressed = await c.env.DB.prepare(
      'SELECT 1 FROM suppressions WHERE address = ? AND (domain_id IS NULL OR domain_id = ?) LIMIT 1'
    )
      .bind(recipient, inbound.d_id)
      .first();
    if (suppressed) {
      return c.json({ error: `${recipient} is on the suppression list` }, 409);
    }

    const fromEmail = `${inbound.local_part}@${inbound.domain_name}`;
    // The received subject can decode to text with line breaks: fold them.
    const original = inbound.subject.replace(/[\r\n\0]+/g, ' ');
    const subject = /^re:/i.test(original) ? original : `Re: ${original}`;
    const threadHeaders = replyThreadHeaders(inbound);
    const id = newId('msg');
    const now = Date.now();
    const bodyKey = `bodies/${id}.json`;
    /* Plain-text composer, but recipients' clients get a clean HTML part too. */
    const escapeHtml = (s: string): string =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const html =
      input.html ??
      (input.text
        ? `<div style="font-family:-apple-system,Segoe UI,sans-serif;font-size:14px;line-height:1.6;white-space:pre-wrap">${escapeHtml(input.text)}</div>`
        : null);
    const files = decodeAttachments(input.attachments);
    if ('error' in files) return c.json({ error: files.error }, 422);
    const key = input.idempotency_key ?? null;
    if (key) {
      const prior = await c.env.DB.prepare(PRIOR_ATTEMPT)
        .bind(key, c.get('user')!.email)
        .first<{ id: string; status: string }>();
      if (prior) {
        const r = replayAttempt(prior);
        return c.json(r.body, r.status);
      }
    }
    const manifest = await storeAttachments(c.env.BODIES, id, files);
    await c.env.BODIES.put(
      bodyKey,
      JSON.stringify({
        html,
        text: input.text ?? null,
        ...(manifest.length ? { attachments: manifest } : {}),
      })
    );

    const claimed = await c.env.DB.prepare(
      `INSERT INTO messages (id, thread_id, domain_id, api_key_id, from_email, from_name, to_json, reply_to,
         subject, body_r2_key, status, in_reply_to_inbox_id, idempotency_key, sent_by, created_at)
       SELECT ?, ?, ?, NULL, ?, NULL, ?, ?, ?, ?, 'sending', ?, ?, ?, ? ${UNLESS_ATTEMPTED}`
    )
      .bind(
        id,
        inbound.thread_id ?? inbound.id,
        inbound.d_id,
        fromEmail,
        JSON.stringify([recipient]),
        fromEmail,
        subject,
        bodyKey,
        inbound.id,
        key,
        c.get('user')!.email,
        now,
        key,
        key,
        c.get('user')!.email
      )
      .run();
    if (!claimed.meta.changes) {
      // A concurrent attempt with the same key got in first.
      await c.env.BODIES.delete([bodyKey, ...manifest.map((m) => m.key)]).catch(() => undefined);
      const prior = await c.env.DB.prepare(PRIOR_ATTEMPT)
        .bind(key, c.get('user')!.email)
        .first<{ id: string; status: string }>();
      const r = prior
        ? replayAttempt(prior)
        : { body: { error: 'Try again' }, status: 409 as const };
      return c.json(r.body, r.status);
    }
    await c.env.DB.batch([
      c.env.DB.prepare(
        "INSERT INTO message_recipients (message_id, address, kind, status, updated_at) VALUES (?, ?, 'to', 'queued', ?)"
      ).bind(id, recipient, now),
      c.env.DB.prepare(
        "INSERT INTO message_events (id, message_id, event, meta_json, created_at) VALUES (?, ?, 'queued', ?, ?)"
      ).bind(newId('evt'), id, JSON.stringify({ reply_to: inbound.id }), now),
    ]);
    c.executionCtx.waitUntil(
      notifyInboxHub(c.env.INBOX_HUB, {
        type: 'inbox.message',
        id,
        address_id: inbound.address_id,
        thread_id: inbound.thread_id ?? inbound.id,
      })
    );

    const sent = await sendSettled(c, c.env, id, {
      to: [recipient],
      from: fromEmail,
      subject,
      ...(html ? { html } : {}),
      ...(input.text ? { text: input.text } : {}),
      ...emailAttachments(files),
      ...(threadHeaders ? { headers: threadHeaders } : {}),
    });
    if (!sent.ok) return c.json({ error: sent.error }, 502);
    return c.json({ data: { id } });
  }
);

export const inboxRoute = app;
