/**
 * The receiving test email. Receiving is proven by ANY mail reaching the
 * inbound worker for a domain (it stamps domains.receiving_seen_at), so this
 * is only a way to make such mail arrive without asking the person to send
 * one. It is a real send FROM the domain, so it needs sending to be on.
 *
 * It goes to the domain's first inbox address - the address the person set
 * up routing for - so both a catch-all and a per-address rule deliver it.
 * An X-Postey-Probe header tells the inbound worker to drop it instead of
 * storing it. Automatic sends are capped; the dashboard's "Send a test
 * email" button always sends.
 */
import { randomHex } from '@postey/shared';
import type { Bindings } from '../types';

export const probeKey = (domainId: string): string => `receiving_probe:${domainId}`;

/** Automatic test emails while receiving is unproven: at most this many,
 *  this far apart. After that only a click (or coming back to the tab)
 *  sends one, so an unfinished setup never mails in a loop. */
export const AUTO_PROBES = 4;
export const AUTO_PROBE_EVERY_MS = 5 * 60_000;

interface ProbeState {
  sent_at: number;
  to: string;
  /** Automatic sends since the last manual one. */
  auto: number;
  /** Nonces of the last few test emails. The inbound worker drops a mail
   *  carrying X-Postey-Probe only when its nonce is one of these, so a
   *  forged header can't make real mail disappear. */
  nonces?: string[];
}

export interface ProbeView {
  /** Last test email: when and to whom. */
  sent_at: number | null;
  to: string | null;
  auto: number;
  nonces: string[];
}

export function parseProbe(json: string | null | undefined): ProbeView {
  try {
    const s = json ? (JSON.parse(json) as Partial<ProbeState>) : null;
    return {
      sent_at: s?.sent_at ?? null,
      to: s?.to ?? null,
      auto: s?.auto ?? 0,
      nonces: s?.nonces ?? [],
    };
  } catch {
    return { sent_at: null, to: null, auto: 0, nonces: [] };
  }
}

/** Sends one test email to the domain's first address (or postey-probe@). */
export async function sendProbe(
  env: Bindings,
  domain: { id: string; name: string },
  opts: { auto: boolean; prev: ProbeView }
): Promise<{ ok: true; probe: ProbeView } | { ok: false; error: string }> {
  if (!env.EMAIL)
    return {
      ok: false,
      error: 'This instance predates test emails - run an update from postey.app.',
    };
  const first = await env.DB.prepare(
    'SELECT local_part FROM inbox_addresses WHERE domain_id = ? ORDER BY created_at LIMIT 1'
  )
    .bind(domain.id)
    .first<{ local_part: string }>();
  const to = `${first?.local_part ?? 'postey-probe'}@${domain.name}`;
  const nonce = randomHex(8);
  try {
    await env.EMAIL.send({
      to: [to],
      from: `postey-probe@${domain.name}`,
      subject: `Postey receiving test ${nonce}`,
      text:
        `Postey sent this to check that mail for ${domain.name} reaches it. ` +
        `Postey drops it on arrival; it is never stored as inbox mail.`,
      headers: { 'X-Postey-Probe': nonce },
    });
  } catch (raw) {
    const err = raw as Error & { code?: string };
    return {
      ok: false,
      error: `Test email refused - ${err.code ?? 'E_UNKNOWN'}: ${err.message ?? ''}`,
    };
  }
  const state: ProbeState = {
    sent_at: Date.now(),
    to,
    auto: opts.auto ? opts.prev.auto + 1 : 0,
    nonces: [nonce, ...opts.prev.nonces].slice(0, 5),
  };
  await env.DB.batch([
    env.DB.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    ).bind(probeKey(domain.id), JSON.stringify(state)),
    env.DB.prepare(
      'INSERT INTO quota_usage (day, sent) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET sent = sent + 1'
    ).bind(new Date(state.sent_at).toISOString().slice(0, 10)),
  ]);
  return { ok: true, probe: { ...state, nonces: state.nonces ?? [] } };
}
