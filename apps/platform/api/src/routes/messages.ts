import { pageLimit, contentDisposition, likeContains } from '@postey/shared';
/** Email log + overview stats. */
import { Hono } from 'hono';
import { lastBackup } from '../lib/backup';
import { canSeeFrom, mailScope, scopeSql } from '../lib/access';
import type { Bindings, Variables } from '../types';

const app = new Hono<{ Bindings: Bindings; Variables: Variables }>();

app.get('/overview', async (c) => {
  const now = Date.now();
  // The problem list names recipients: not for members' own mailboxes.
  const recent = scopeSql('from_email', await mailScope(c), 'email');
  const dayStart = new Date().toISOString().slice(0, 10);
  const since7d = now - 7 * 86_400_000;
  const since14d = now - 14 * 86_400_000;
  const [
    today,
    week,
    byStatus,
    suppressions,
    domains,
    daily,
    queued,
    lastSend,
    attention,
    suppressed7d,
  ] = await Promise.all([
    c.env.DB.prepare('SELECT sent, rejected FROM quota_usage WHERE day = ?')
      .bind(dayStart)
      .first<{ sent: number; rejected: number }>(),
    c.env.DB.prepare('SELECT COUNT(*) AS n FROM messages WHERE created_at > ?')
      .bind(since7d)
      .first<{ n: number }>(),
    c.env.DB.prepare(
      'SELECT status, COUNT(*) AS n FROM messages WHERE created_at > ? GROUP BY status'
    )
      .bind(since7d)
      .all<{ status: string; n: number }>(),
    c.env.DB.prepare('SELECT COUNT(*) AS n FROM suppressions').first<{ n: number }>(),
    c.env.DB.prepare('SELECT COUNT(*) AS n FROM domains WHERE status = ?')
      .bind('active')
      .first<{ n: number }>(),
    // Per-day send counts for the overview chart (UTC days).
    c.env.DB.prepare(
      `SELECT date(created_at / 1000, 'unixepoch') AS day, COUNT(*) AS n
         FROM messages WHERE created_at > ? GROUP BY day`
    )
      .bind(since14d)
      .all<{ day: string; n: number }>(),
    c.env.DB.prepare(
      "SELECT COUNT(*) AS n FROM messages WHERE status IN ('queued', 'sending', 'scheduled', 'deferred')"
    ).first<{ n: number }>(),
    c.env.DB.prepare('SELECT MAX(created_at) AS at FROM messages').first<{ at: number | null }>(),
    // Recent problem sends for the needs-attention panel.
    c.env.DB.prepare(
      `SELECT id, to_json, status, error_code, error_message, created_at
         FROM messages
         WHERE status IN ('bounced', 'failed', 'rejected', 'complained') AND created_at > ?
           AND ${recent.sql}
         ORDER BY created_at DESC LIMIT 5`
    )
      .bind(since7d, recent.bind)
      .all<{
        id: string;
        to_json: string;
        status: string;
        error_code: string | null;
        error_message: string | null;
        created_at: number;
      }>(),
    c.env.DB.prepare('SELECT COUNT(*) AS n FROM suppressions WHERE created_at > ?')
      .bind(since7d)
      .first<{ n: number }>(),
  ]);
  const backup = await lastBackup(c.env);
  return c.json({
    data: {
      sentToday: today?.sent ?? 0,
      rejectedToday: today?.rejected ?? 0,
      last7d: week?.n ?? 0,
      byStatus: Object.fromEntries(byStatus.results.map((r) => [r.status, r.n])),
      suppressions: suppressions?.n ?? 0,
      activeDomains: domains?.n ?? 0,
      daily: daily.results,
      queuedNow: queued?.n ?? 0,
      lastSendAt: lastSend?.at ?? null,
      attention: attention.results,
      suppressed7d: suppressed7d?.n ?? 0,
      lastBackupAt: backup?.at ?? null,
      backupFailed: backup?.failed ?? [],
    },
  });
});

/** Shared filter clauses for the email log ('m.'-prefixed columns). */
function messageFilters(c: { req: { query: (k: string) => string | undefined } }): {
  where: string[];
  binds: unknown[];
} {
  const where: string[] = [];
  const binds: unknown[] = [];
  const after = Number(c.req.query('after') ?? 0);
  if (after > 0) {
    where.push('m.created_at > ?');
    binds.push(after);
  }
  const domainId = c.req.query('domain_id');
  if (domainId) {
    where.push('m.domain_id = ?');
    binds.push(domainId);
  }
  const templateId = c.req.query('template_id');
  if (templateId) {
    where.push('m.template_id = ?');
    binds.push(templateId);
  }
  const q = c.req.query('q');
  if (q) {
    where.push(
      "(m.subject LIKE ? ESCAPE '\\' OR m.to_json LIKE ? ESCAPE '\\' OR m.from_email LIKE ? ESCAPE '\\')"
    );
    const pattern = likeContains(q);
    binds.push(pattern, pattern, pattern);
  }
  return { where, binds };
}

// Per-status counts for the current filter set (status itself excluded, so the
// chips can always show every bucket).
app.get('/messages/status-counts', async (c) => {
  const { where, binds } = messageFilters(c);
  // Mail sent from a member's own mailbox isn't in an admin's log.
  const own = scopeSql('m.from_email', await mailScope(c), 'email');
  where.push(own.sql);
  binds.push(own.bind);
  const rows = await c.env.DB.prepare(
    `SELECT status, COUNT(*) AS n FROM messages m ${where.length ? `WHERE ${where.join(' AND ')}` : ''} GROUP BY status`
  )
    .bind(...binds)
    .all<{ status: string; n: number }>();
  return c.json({ data: Object.fromEntries(rows.results.map((r) => [r.status, r.n])) });
});

app.get('/messages', async (c) => {
  const limit = pageLimit(c.req.query('limit'), 50, 100);
  // Cursor = (created_at, id) of the last row shown. With the timestamp
  // alone, emails sent in the same millisecond vanished at a page boundary.
  // A non-numeric cursor starts from the newest instead of binding NaN.
  const rawBefore = Number(c.req.query('before'));
  const before = Number.isFinite(rawBefore) && rawBefore > 0 ? rawBefore : Date.now() + 60_000;
  const beforeId = c.req.query('before_id');
  const status = c.req.query('status');
  const { where, binds } = messageFilters(c);
  // Mail sent from a member's own mailbox isn't in an admin's log.
  const own = scopeSql('m.from_email', await mailScope(c), 'email');
  where.push(own.sql);
  binds.push(own.bind);
  if (beforeId) {
    where.unshift('(m.created_at < ? OR (m.created_at = ? AND m.id < ?))');
    binds.unshift(before, before, beforeId);
  } else {
    where.unshift('m.created_at < ?');
    binds.unshift(before);
  }
  if (status) {
    where.push('m.status = ?');
    binds.push(status);
  }
  binds.push(limit);
  const rows = await c.env.DB.prepare(
    `SELECT m.id, m.from_email, m.from_name, m.to_json, m.subject, m.status, m.error_code,
            m.template_id, m.created_at, m.completed_at, m.sent_by,
            (SELECT COUNT(*) FROM message_recipients r WHERE r.message_id = m.id) AS recipient_count
     FROM messages m WHERE ${where.join(' AND ')}
     ORDER BY m.created_at DESC, m.id DESC LIMIT ?`
  )
    .bind(...binds)
    .all();
  const results = rows.results as { created_at: number; id: string }[];
  const last = results.length === limit ? results[results.length - 1] : null;
  return c.json({
    data: results,
    nextBefore: last?.created_at ?? null,
    nextBeforeId: last?.id ?? null,
  });
});

app.get('/messages/:id', async (c) => {
  const id = c.req.param('id');
  const message = await c.env.DB.prepare('SELECT * FROM messages WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
  if (!message || !(await canSeeFrom(c, message.from_email as string))) {
    return c.json({ error: 'Not found' }, 404);
  }
  const [recipients, events] = await Promise.all([
    c.env.DB.prepare(
      'SELECT address, kind, status, error, updated_at FROM message_recipients WHERE message_id = ?'
    )
      .bind(id)
      .all(),
    c.env.DB.prepare(
      'SELECT event, address, meta_json, created_at FROM message_events WHERE message_id = ? ORDER BY created_at'
    )
      .bind(id)
      .all(),
  ]);
  let body: { html: string | null; text: string | null } | null = null;
  if (message.body_r2_key) {
    const obj = await c.env.BODIES.get(String(message.body_r2_key));
    // A damaged body object shows as no body, not a failed page.
    if (obj) {
      body = (await obj.json().catch(() => null)) as {
        html: string | null;
        text: string | null;
      } | null;
    }
  }
  return c.json({
    data: { ...message, recipients: recipients.results, events: events.results, body },
  });
});

/* Stream one stored attachment. The index addresses the manifest in the body
 * JSON, which supplies filename and content type. */
app.get('/messages/:id/attachments/:idx', async (c) => {
  const id = c.req.param('id');
  const idx = Number(c.req.param('idx'));
  if (!Number.isInteger(idx) || idx < 0 || idx > 9) return c.json({ error: 'Not found' }, 404);
  const message = await c.env.DB.prepare(
    'SELECT from_email, body_r2_key FROM messages WHERE id = ?'
  )
    .bind(id)
    .first<{ from_email: string; body_r2_key: string | null }>();
  // Members reach this only for mail sent from a mailbox they may open.
  if (!message?.body_r2_key || !(await canSeeFrom(c, message.from_email))) {
    return c.json({ error: 'Not found' }, 404);
  }
  const bodyObj = await c.env.BODIES.get(message.body_r2_key);
  if (!bodyObj) return c.json({ error: 'Not found' }, 404);
  const manifest = (
    (await bodyObj.json().catch(() => null)) as {
      attachments?: { key: string; filename: string; type: string }[];
    } | null
  )?.attachments?.[idx];
  if (!manifest) return c.json({ error: 'Not found' }, 404);
  const file = await c.env.BODIES.get(manifest.key);
  if (!file) return c.json({ error: 'Not found' }, 404);
  return new Response(file.body, {
    headers: {
      'Content-Type': manifest.type || 'application/octet-stream',
      'Content-Disposition': contentDisposition('attachment', manifest.filename),
      'Cache-Control': 'private, max-age=300',
    },
  });
});

export const messagesRoute = app;
