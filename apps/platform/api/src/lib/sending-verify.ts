/**
 * Proof that a domain is onboarded to Email Sending in THIS Cloudflare
 * account, with no API token: the send binding only accepts mail from
 * domains onboarded to the account that owns the worker, so one real send
 * is the check. DNS (lib/dns.ts) says "someone onboarded this domain";
 * this says "we can send from it". The email goes to the signed-in user,
 * which doubles as a deliverability check they can see.
 */
import type { Bindings } from '../types';

export interface VerifyState {
  at: number;
  ok: boolean;
  to: string;
  error?: string;
}

export const verifyKey = (domainId: string): string => `sending_verify:${domainId}`;

/** Failed attempts are not retried by the list for this long; the wizard's
 *  "Try again" and Unarchive go through POST /activate, which always tries. */
export const VERIFY_RETRY_MS = 10 * 60_000;

export function parseVerify(json: string | null | undefined): VerifyState | null {
  if (!json) return null;
  try {
    return JSON.parse(json) as VerifyState;
  } catch {
    return null;
  }
}

async function save(env: Bindings, domainId: string, state: VerifyState): Promise<void> {
  await env.DB.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  )
    .bind(verifyKey(domainId), JSON.stringify(state))
    .run();
}

/**
 * Sends the verification email and records the outcome. Instances without
 * the send binding (deployed before v0.0.27) cannot prove the account, so
 * they fall back to DNS-only activation, which is what they had before.
 */
export async function verifySendingByMail(
  env: Bindings,
  domain: { id: string; name: string },
  to: string
): Promise<VerifyState> {
  const at = Date.now();
  if (!env.EMAIL) {
    const state: VerifyState = { at, ok: true, to, error: 'no send binding - DNS only' };
    await save(env, domain.id, state);
    return state;
  }
  try {
    await env.EMAIL.send({
      to: [to],
      from: `postey-verify@${domain.name}`,
      subject: `${domain.name} is ready to send`,
      text:
        `Cloudflare accepted this email from ${domain.name}, which means the domain is ` +
        `onboarded to Email Sending in this instance's account. Sending is now on.\n\n` +
        `This is the one-time verification Postey sends when a domain is activated.`,
    });
  } catch (raw) {
    const err = raw as Error & { code?: string };
    const state: VerifyState = {
      at,
      ok: false,
      to,
      error: `${err.code ?? 'E_UNKNOWN'}: ${err.message ?? 'send refused'}`,
    };
    await save(env, domain.id, state);
    return state;
  }
  await env.DB.prepare(
    'INSERT INTO quota_usage (day, sent) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET sent = sent + 1'
  )
    .bind(new Date(at).toISOString().slice(0, 10))
    .run();
  const state: VerifyState = { at, ok: true, to };
  await save(env, domain.id, state);
  return state;
}
