/**
 * Postey dashboard worker: session-authenticated API + the dashboard SPA
 * assets. The public send API is a separate worker (send); this one never
 * accepts API keys - only browser sessions.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import { validate } from './lib/validate';
import type { Bindings, Variables } from './types';
import {
  claim,
  createSession,
  destroySession,
  isClaimed,
  requireAuth,
  sessionUser,
  verifyPassword,
} from './lib/auth';
import { resourcesRoute } from './routes/resources';
import { domainsRoute } from './routes/domains';
import { messagesRoute } from './routes/messages';
import { inboxRoute } from './routes/inbox';
import { runBackup } from './lib/backup';

export { InboxHub } from './lib/inbox-hub';

const app = new Hono<{ Bindings: Bindings; Variables: Variables }>();

app.get('/', (c) => c.json({ name: 'postey-api', status: 'ok' }));
app.get('/health', (c) => c.json({ status: 'ok', timestamp: new Date().toISOString() }));
app.get('/api/health', (c) => c.json({ status: 'ok', timestamp: new Date().toISOString() }));

/* Login-page switch: first-run claim screen vs sign-in. Mirrors Traks: says
 * nothing about who may claim; the code is enforced server-side only. */
app.get('/api/claim-status', async (c) => {
  const claimed = await isClaimed(c.env);
  return c.json({ claimed, needsCode: !claimed && Boolean(c.env.CLAIM_TOKEN) });
});

app.get('/api/config', (c) =>
  c.json({
    sendUrl: c.env.SEND_URL ?? null,
    sendingDomain: c.env.SENDING_DOMAIN ?? null,
    version: c.env.POSTEY_VERSION ?? null,
    deployInstanceId: c.env.DEPLOY_INSTANCE_ID ?? null,
    /* Stamped by the deploy engine so setup links land on the right
     * Cloudflare page and commands name the right resources. */
    accountId: c.env.CF_ACCOUNT_ID ?? null,
    instance: c.env.POSTEY_INSTANCE ?? null,
  })
);

/* ── auth ────────────────────────────────────────────────────────── */

app.post(
  '/api/auth/claim',
  validate(
    'json',
    z.object({
      code: z.string().max(128).optional(),
      email: z.string().email(),
      password: z.string().min(1).max(256),
    })
  ),
  async (c) => {
    const result = await claim(c, c.req.valid('json'));
    if (!result.ok) return c.json({ error: result.error }, result.status);
    return c.json({ data: { ok: true } });
  }
);

app.post(
  '/api/auth/login',
  validate('json', z.object({ email: z.string().email(), password: z.string().max(256) })),
  async (c) => {
    const { email, password } = c.req.valid('json');
    const user = await c.env.DB.prepare('SELECT id, password_hash FROM users WHERE email = ?')
      .bind(email.toLowerCase())
      .first<{ id: string; password_hash: string }>();
    // Same error either way - never reveal which half was wrong.
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      return c.json({ error: 'Invalid email or password' }, 401);
    }
    await createSession(c, user.id);
    return c.json({ data: { ok: true } });
  }
);

app.post('/api/auth/logout', async (c) => {
  await destroySession(c);
  return c.json({ data: { ok: true } });
});

app.get('/api/me', async (c) => {
  const user = await sessionUser(c);
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  return c.json({ data: user });
});

/* ── authenticated dashboard API ─────────────────────────────────── */

app.use('/api/*', requireAuth);

/* Live inbox updates: the browser's WebSocket is handed to the instance's
 * InboxHub object. Session-authenticated like everything else under /api. */
app.get('/api/inbox/live', (c) => {
  if (!c.env.INBOX_HUB) {
    return c.json({ error: 'Live updates need an update from postey.app.' }, 501);
  }
  if (c.req.header('Upgrade')?.toLowerCase() !== 'websocket') {
    return c.json({ error: 'Expected WebSocket upgrade' }, 426);
  }
  const stub = c.env.INBOX_HUB.get(c.env.INBOX_HUB.idFromName('inbox'));
  return stub.fetch(new Request('https://inbox-hub/connect', c.req.raw));
});

const routes = app
  .route('/api', messagesRoute)
  .route('/api', domainsRoute)
  .route('/api', resourcesRoute)
  .route('/api', inboxRoute);

/* Unmatched non-API paths are SPA routes: serve the assets fallback. */
app.notFound((c) => {
  if (!c.req.path.startsWith('/api/') && c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.json({ error: 'Not found' }, 404);
});
app.onError((err, c) => {
  console.error('Unhandled error:', err);
  return c.json({ error: 'Internal server error' }, 500);
});

export type AppType = typeof routes;

export default {
  fetch: app.fetch,
  /* Nightly backup (cron set by the wizard; see lib/backup.ts). */
  scheduled(_event: ScheduledEvent, env: Bindings, ctx: ExecutionContext): void {
    ctx.waitUntil(
      runBackup(env)
        .then((s) => console.log(`backup ${s.date}: ${JSON.stringify(s.rows)}`))
        .catch((err) => console.error('backup failed:', err))
    );
  },
};
