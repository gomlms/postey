/**
 * Single-operator auth: PBKDF2 password hashes, DB-backed sessions, and the
 * claim flow that secures the first sign-up on a freshly provisioned instance
 * (predictable workers.dev hostnames must not be claimable by whoever finds
 * them first - the wizard mints CLAIM_TOKEN and hands it to the deployer).
 */
import type { Context, Next } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { newId, randomHex } from '@postey/shared';
import type { Bindings, Variables, SessionUser } from '../types';

/* Sessions: the cookie holds a random token; the database holds only its
 * SHA-256, so a leaked sessions table can't be replayed as cookies. The
 * __Host- prefix pins the cookie to this exact origin over HTTPS (plain
 * http in local dev can't use it). A session ends after 7 days unused, and
 * never lasts past 30 days from sign-in. */
const LEGACY_COOKIE = 'postey_session';
const cookieName = (c: Ctx): string =>
  c.env.ENVIRONMENT === 'development' ? LEGACY_COOKIE : '__Host-postey_session';
const SESSION_MAX_MS = 30 * 24 * 3600 * 1000;
const SESSION_IDLE_MS = 7 * 24 * 3600 * 1000;
/** Extend the idle window at most this often, not on every request. */
const SESSION_TOUCH_MS = 3600 * 1000;
const PBKDF2_ITERATIONS = 100_000;

type Ctx = Context<{ Bindings: Bindings; Variables: Variables }>;

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const bits = await derive(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${hex(salt)}$${hex(new Uint8Array(bits))}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, iterStr, saltHex, hashHex] = stored.split('$');
  if (scheme !== 'pbkdf2') return false;
  const salt = fromHex(saltHex);
  const bits = await derive(password, salt, Number(iterStr));
  return timingSafeEqual(hex(new Uint8Array(bits)), hashHex);
}

async function derive(
  password: string,
  salt: Uint8Array,
  iterations: number
): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  return crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    key,
    256
  );
}

const hex = (bytes: Uint8Array): string =>
  [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (s: string): Uint8Array =>
  new Uint8Array((s.match(/.{2}/g) ?? []).map((b) => parseInt(b, 16)));

export function timingSafeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0 && x.length > 0;
}

const sessionKey = async (token: string): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return `h_${hex(new Uint8Array(digest))}`;
};

function setSessionCookie(c: Ctx, token: string): void {
  setCookie(c, cookieName(c), token, {
    path: '/',
    httpOnly: true,
    secure: c.env.ENVIRONMENT !== 'development',
    sameSite: 'Lax',
    maxAge: SESSION_MAX_MS / 1000,
  });
}

/** The session token from the request, and whether it came in under the
 *  pre-__Host- cookie name (reissued under the new one when it did). */
function readToken(c: Ctx): { token: string; legacy: boolean } | null {
  const current = getCookie(c, cookieName(c));
  if (current) return { token: current, legacy: false };
  const old = getCookie(c, LEGACY_COOKIE);
  return old ? { token: old, legacy: true } : null;
}

function clearSessionCookies(c: Ctx): void {
  deleteCookie(c, cookieName(c), { path: '/', secure: c.env.ENVIRONMENT !== 'development' });
  deleteCookie(c, LEGACY_COOKIE, { path: '/' });
}

export async function createSession(c: Ctx, userId: string): Promise<void> {
  const token = `ses_${randomHex(24)}`;
  const now = Date.now();
  await c.env.DB.prepare(
    'INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
  )
    .bind(await sessionKey(token), userId, now + SESSION_IDLE_MS, now)
    .run();
  setSessionCookie(c, token);
}

/* ── sign-in throttling ─────────────────────────────────────────────
 * Sign-in attempts are counted per IP and per email+IP in the settings
 * table over a 15-minute window. An attempt is counted BEFORE the password
 * is checked, in one atomic upsert, so parallel guesses can't all slip in
 * under the limit. Past the limit, sign-in answers 429 without checking the
 * password - guessing costs the attacker time, not this worker PBKDF2 runs.
 * There is deliberately no per-email-only block: anyone who knows the
 * operator's email could otherwise keep them locked out from anywhere. */
const LOGIN_WINDOW_MS = 15 * 60_000;
const LOGIN_LIMIT = { ip: 20, emailIp: 10 } as const;

const attemptKeys = (ip: string, email: string): { ip: string; emailIp: string } => ({
  ip: `login_fail:ip:${ip}`,
  emailIp: `login_fail:email_ip:${email}|${ip}`,
});

/** Counts one attempt against `key` and returns the window's count and start.
 *  A window older than LOGIN_WINDOW_MS starts over at 1. */
async function countAttempt(
  env: Bindings,
  key: string,
  now: number
): Promise<{ n: number; first: number }> {
  const row = await env.DB.prepare(
    `INSERT INTO settings (key, value) VALUES (?1, json_object('n', 1, 'first', ?2))
     ON CONFLICT(key) DO UPDATE SET value = CASE
       WHEN ?2 - CAST(json_extract(settings.value, '$.first') AS INTEGER) >= ?3
         THEN json_object('n', 1, 'first', ?2)
       ELSE json_set(settings.value, '$.n', CAST(json_extract(settings.value, '$.n') AS INTEGER) + 1)
     END
     RETURNING CAST(json_extract(value, '$.n') AS INTEGER) AS n,
               CAST(json_extract(value, '$.first') AS INTEGER) AS first`
  )
    .bind(key, now, LOGIN_WINDOW_MS)
    .first<{ n: number; first: number }>();
  return row ?? { n: 1, first: now };
}

/** Counts this sign-in attempt. Returns the minutes until sign-in is allowed
 *  again when it is over a limit, or 0 when it may go ahead. */
export async function takeLoginAttempt(env: Bindings, ip: string, email: string): Promise<number> {
  const keys = attemptKeys(ip, email);
  const now = Date.now();
  const [byIp, byEmailIp] = await Promise.all([
    countAttempt(env, keys.ip, now),
    countAttempt(env, keys.emailIp, now),
  ]);
  const over = [
    byIp.n > LOGIN_LIMIT.ip ? byIp : null,
    byEmailIp.n > LOGIN_LIMIT.emailIp ? byEmailIp : null,
  ].filter((f): f is { n: number; first: number } => f !== null);
  if (over.length === 0) return 0;
  const until = Math.max(...over.map((f) => f.first + LOGIN_WINDOW_MS));
  return Math.max(1, Math.ceil((until - now) / 60_000));
}

/** A successful sign-in clears its email+IP count. The IP count stays, so
 *  one valid account can't be used to reset guessing against others. */
export async function clearLoginAttempts(env: Bindings, ip: string, email: string): Promise<void> {
  await env.DB.prepare('DELETE FROM settings WHERE key = ?')
    .bind(attemptKeys(ip, email).emailIp)
    .run();
}

/* Compared against when the email is unknown, so a miss costs the same
 * PBKDF2 run as a wrong password and response time doesn't reveal which
 * emails exist. The hash is of a random password nobody knows. */
let dummyHash: Promise<string> | null = null;
export function unknownUserHash(): Promise<string> {
  dummyHash ??= hashPassword(crypto.randomUUID());
  return dummyHash;
}

/** Signs this user out on every device (the current cookie included). */
export async function destroyAllSessions(c: Ctx, userId: string): Promise<void> {
  await c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId).run();
  clearSessionCookies(c);
  // Open live-inbox sockets were authorized by the sessions just removed.
  if (c.env.INBOX_HUB) {
    const hub = c.env.INBOX_HUB.get(c.env.INBOX_HUB.idFromName('inbox'));
    await hub
      .fetch(new Request('https://inbox-hub/close-all', { method: 'POST' }))
      .catch(() => undefined);
  }
}

/** Nightly: expired sessions and stale sign-in counters. */
export async function sweepAuth(env: Bindings): Promise<void> {
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
    env.DB.prepare(
      "DELETE FROM settings WHERE key LIKE 'login_fail:%' AND CAST(json_extract(value, '$.first') AS INTEGER) < ?"
    ).bind(now - LOGIN_WINDOW_MS),
  ]);
}

export async function destroySession(c: Ctx): Promise<void> {
  const read = readToken(c);
  if (read) {
    await c.env.DB.prepare('DELETE FROM sessions WHERE id IN (?, ?)')
      .bind(await sessionKey(read.token), read.token)
      .run();
  }
  clearSessionCookies(c);
}

export async function sessionUser(c: Ctx): Promise<SessionUser | null> {
  const read = readToken(c);
  if (!read) return null;
  const key = await sessionKey(read.token);
  // Sessions created before hashing stored the token itself; the first use
  // moves such a row to the hashed id.
  const row = await c.env.DB.prepare(
    `SELECT s.id AS sid, u.id, u.email, s.expires_at, s.created_at
     FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id IN (?, ?)`
  )
    .bind(key, read.token)
    .first<{ sid: string; id: string; email: string; expires_at: number; created_at: number }>();
  const now = Date.now();
  if (!row || row.expires_at < now) return null;

  const expires = Math.min(row.created_at + SESSION_MAX_MS, now + SESSION_IDLE_MS);
  const touch = expires - row.expires_at > SESSION_TOUCH_MS || expires < row.expires_at;
  if (row.sid !== key || touch) {
    c.executionCtx.waitUntil(
      c.env.DB.prepare('UPDATE sessions SET id = ?, expires_at = ? WHERE id = ?')
        .bind(key, expires, row.sid)
        .run()
        .catch((err) => console.error('session refresh failed', err))
    );
  }
  if (read.legacy) setSessionCookie(c, read.token);
  return { id: row.id, email: row.email };
}

export async function requireAuth(
  c: Context<{ Bindings: Bindings; Variables: Variables }>,
  next: Next
): Promise<Response | void> {
  const user = await sessionUser(c as Ctx);
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  c.set('user', user);
  await next();
}

export async function isClaimed(env: Bindings): Promise<boolean> {
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
  return (row?.n ?? 0) > 0;
}

export async function claim(
  c: Ctx,
  input: { code?: string; email: string; password: string }
): Promise<{ ok: true } | { ok: false; error: string; status: 400 | 403 | 409 }> {
  if (await isClaimed(c.env)) {
    return { ok: false, error: 'This instance is already claimed. Sign in instead', status: 409 };
  }
  if (c.env.CLAIM_TOKEN && !timingSafeEqual(input.code ?? '', c.env.CLAIM_TOKEN)) {
    return { ok: false, error: 'Invalid claim code', status: 403 };
  }
  if (input.password.length < 10) {
    return { ok: false, error: 'Password must be at least 10 characters', status: 400 };
  }
  const userId = newId('usr');
  // Only while there is no user yet, checked in the insert itself: two
  // claims racing past isClaimed() above can't both create an operator.
  const res = await c.env.DB.prepare(
    `INSERT INTO users (id, email, password_hash, created_at)
     SELECT ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM users)`
  )
    .bind(userId, input.email.toLowerCase(), await hashPassword(input.password), Date.now())
    .run();
  if (!res.meta.changes) {
    return { ok: false, error: 'This instance is already claimed. Sign in instead', status: 409 };
  }
  await createSession(c, userId);
  return { ok: true };
}
