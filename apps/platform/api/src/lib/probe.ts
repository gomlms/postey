/**
 * Receiving verification, "is this domain actually routing mail to the
 * inbound worker?", answered without credentials:
 *  - DNS (DoH): Email Routing puts route*.mx.cloudflare.net MX records on
 *    the domain. That proves routing is enabled, nothing more.
 *  - Self-probe: the instance emails postey-probe+<nonce>@domain and the
 *    inbound worker records the nonce when the catch-all delivers it,
 *    proving the whole MX → Email Routing → catch-all → worker → D1 path.
 * Probe state lives in the settings kv table, shared with the inbound
 * worker; a verified stamp persists until a new probe replaces it.
 */
import { randomHex } from '@postey/shared';
import type { Bindings } from '../types';

export const probeKey = (domainId: string): string => `receiving_probe:${domainId}`;

interface ProbeState {
  nonce: string;
  sent_at: number;
  received_at: number | null;
}

export interface ProbeView {
  status: 'none' | 'pending' | 'verified';
  sent_at?: number;
  received_at?: number;
}

export function parseProbe(json: string | null | undefined): ProbeView {
  if (!json) return { status: 'none' };
  try {
    const state = JSON.parse(json) as ProbeState;
    return state.received_at
      ? { status: 'verified', sent_at: state.sent_at, received_at: state.received_at }
      : { status: 'pending', sent_at: state.sent_at };
  } catch {
    return { status: 'none' };
  }
}

export async function readProbe(env: Bindings, domainId: string): Promise<ProbeView> {
  const row = await env.DB.prepare('SELECT value FROM settings WHERE key = ?')
    .bind(probeKey(domainId))
    .first<{ value: string }>();
  return parseProbe(row?.value);
}

/**
 * Sends one probe. The nonce is written BEFORE sending so the inbound
 * worker can never win the race; if the send is refused the previous state
 * (e.g. an old verified stamp) is restored.
 */
export async function sendProbe(
  env: Bindings,
  domain: { id: string; name: string }
): Promise<{ ok: true; probe: ProbeView } | { ok: false; error: string }> {
  if (!env.EMAIL) return { ok: false, error: 'This instance predates probes - run an update from postey.app.' };
  const prev = await env.DB.prepare('SELECT value FROM settings WHERE key = ?')
    .bind(probeKey(domain.id))
    .first<{ value: string }>();
  const state: ProbeState = { nonce: randomHex(8), sent_at: Date.now(), received_at: null };
  await env.DB.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  )
    .bind(probeKey(domain.id), JSON.stringify(state))
    .run();

  try {
    await env.EMAIL.send({
      to: [`postey-probe+${state.nonce}@${domain.name}`],
      from: `postey-probe@${domain.name}`,
      subject: `Postey receiving probe ${state.nonce}`,
      text: "Automated probe verifying that Email Routing delivers this domain's mail to the Postey inbound worker. It is consumed by the worker and never stored as mail.",
    });
  } catch (raw) {
    const err = raw as Error & { code?: string };
    if (prev) {
      await env.DB.prepare('UPDATE settings SET value = ? WHERE key = ?')
        .bind(prev.value, probeKey(domain.id))
        .run();
    } else {
      await env.DB.prepare('DELETE FROM settings WHERE key = ?').bind(probeKey(domain.id)).run();
    }
    return { ok: false, error: `Probe send failed - ${err.code ?? 'E_UNKNOWN'}: ${err.message ?? ''}` };
  }

  await env.DB.prepare(
    'INSERT INTO quota_usage (day, sent) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET sent = sent + 1'
  )
    .bind(new Date().toISOString().slice(0, 10))
    .run();
  return { ok: true, probe: { status: 'pending', sent_at: state.sent_at } };
}
