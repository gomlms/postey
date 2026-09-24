/**
 * Server-driven domain setup. Nothing about what the person wants is stored
 * separately; it is read from the data itself:
 *
 *   Sending    pending → (DKIM found) → test email to the signed-in user
 *              accepted → active. The send worker flips it back to pending
 *              if Cloudflare later refuses the domain.
 *   Receiving  on for a domain exactly when it has inbox addresses. Proven
 *              when any mail reaches the inbound worker for it
 *              (domains.receiving_seen_at). While unproven and routing's MX
 *              is present, Postey sends a few test emails to make that
 *              happen (lib/probe.ts).
 *
 * Every step Postey cannot prove on its own (onboarding in Cloudflare,
 * Email Routing, the catch-all) stays a human step - Postey never touches a
 * domain's mail routing and holds no Cloudflare token.
 */
import { routingDnsChecks, sendingDnsReady } from './dns';
import { AUTO_PROBE_EVERY_MS, AUTO_PROBES, parseProbe, sendProbe, type ProbeView } from './probe';
import {
  parseVerify,
  VERIFY_RETRY_MS,
  verifySendingByMail,
  type VerifyState,
} from './sending-verify';
import type { Bindings } from '../types';

/** A test email should land in seconds; after this it reads as a miss. */
export const PROBE_WAIT_MS = 120_000;

export interface DomainView {
  id: string;
  name: string;
  status: string;
  zone_id: string | null;
  zone_name: string | null;
  default_from: string | null;
  onboarded_at: number | null;
  created_at: number;
  key_count: number;
  template_count: number;
  address_count: number;
  /** cf-bounce DKIM found (pending domains only; active = true). */
  dns_ready: boolean | null;
  /** Last sending test email (proves the domain is onboarded in this account). */
  verify: VerifyState | null;
  receiving: {
    /** off: no addresses. setup: addresses, no mail has reached Postey yet.
     *  on: mail for the domain has reached Postey. */
    state: 'off' | 'setup' | 'on';
    /** Last time any mail for the domain reached the inbound worker. */
    seen_at: number | null;
    /** Email Routing's MX is on the domain (checked while in setup). */
    mx: boolean | null;
    /** Last receiving test email. */
    test: ProbeView;
    /** That test email was sent a while ago and nothing has arrived since. */
    test_missing: boolean;
  };
  /** A delivery event has been recorded for mail from this domain. */
  events_seen: boolean | null;
  in_setup: boolean;
}

type Row = Record<string, unknown> & {
  id: string;
  name: string;
  status: string;
  probe_json: string | null;
  verify_json: string | null;
};

export const DOMAIN_SELECT = `SELECT d.*,
       (SELECT COUNT(*) FROM api_keys k WHERE k.domain_id = d.id AND k.revoked_at IS NULL) AS key_count,
       (SELECT COUNT(*) FROM templates t WHERE t.domain_id = d.id) AS template_count,
       (SELECT COUNT(*) FROM inbox_addresses a WHERE a.domain_id = d.id) AS address_count,
       p.value AS probe_json,
       v.value AS verify_json
     FROM domains d
     LEFT JOIN settings p ON p.key = 'receiving_probe:' || d.id
     LEFT JOIN settings v ON v.key = 'sending_verify:' || d.id`;

function settle(v: DomainView): void {
  const r = v.receiving;
  r.state = v.address_count === 0 ? 'off' : r.seen_at ? 'on' : 'setup';
  r.test_missing =
    r.test.sent_at !== null &&
    Date.now() - r.test.sent_at > PROBE_WAIT_MS &&
    (r.seen_at ?? 0) < r.test.sent_at;
  v.in_setup = v.status === 'pending' || (v.status !== 'archived' && r.state === 'setup');
}

export function toView(r: Row): DomainView {
  const seen = (r.receiving_seen_at as number | null) ?? null;
  const v: DomainView = {
    id: r.id,
    name: r.name,
    status: r.status,
    zone_id: (r.zone_id as string | null) ?? null,
    zone_name: (r.zone_name as string | null) ?? null,
    default_from: (r.default_from as string | null) ?? null,
    onboarded_at: (r.onboarded_at as number | null) ?? null,
    created_at: Number(r.created_at),
    key_count: Number(r.key_count ?? 0),
    template_count: Number(r.template_count ?? 0),
    address_count: Number(r.address_count ?? 0),
    dns_ready: r.status === 'active' ? true : null,
    verify: parseVerify(r.verify_json),
    receiving: {
      state: 'off',
      seen_at: seen,
      mx: seen ? true : null,
      test: parseProbe(r.probe_json),
      test_missing: false,
    },
    events_seen: null,
    in_setup: false,
  };
  settle(v);
  return v;
}

/**
 * A short lease: true for exactly one caller per `key` within `ms`. The
 * list load and the domain page's poll can advance the same domain at the
 * same moment; without this both would send the verification or test
 * email.
 */
async function claimLease(env: Bindings, key: string, ms: number): Promise<boolean> {
  const now = Date.now();
  const res = await env.DB.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value
     WHERE CAST(settings.value AS INTEGER) < ?`
  )
    .bind(`lease:${key}`, String(now), now - ms)
    .run();
  return Boolean(res.meta.changes);
}

async function eventsSeen(env: Bindings, domainId: string): Promise<boolean> {
  const row = await env.DB.prepare(
    `SELECT 1 AS ok FROM messages
     WHERE domain_id = ? AND status IN ('delivered', 'bounced', 'deferred') LIMIT 1`
  )
    .bind(domainId)
    .first<{ ok: number }>();
  return Boolean(row);
}

/**
 * Moves one domain as far along as Postey can prove on its own. Mutates and
 * returns the view. `dkim` short-circuits the DNS lookup when the caller has
 * just done it.
 */
export async function advance(
  env: Bindings,
  v: DomainView,
  opts: { userEmail?: string; dkim?: boolean } = {}
): Promise<DomainView> {
  const now = Date.now();

  if (v.status === 'pending') {
    const ready = opts.dkim ?? (await sendingDnsReady(v.name));
    v.dns_ready = ready;
    const last = v.verify;
    const cooling = last !== null && !last.ok && now - last.at < VERIFY_RETRY_MS;
    if (ready && opts.userEmail && !cooling && (await claimLease(env, `verify:${v.id}`, 60_000))) {
      const result = await verifySendingByMail(env, { id: v.id, name: v.name }, opts.userEmail);
      v.verify = result;
      if (result.ok) {
        await env.DB.prepare(
          "UPDATE domains SET status = 'active', onboarded_at = ? WHERE id = ? AND status = 'pending'"
        )
          .bind(now, v.id)
          .run();
        v.status = 'active';
        v.onboarded_at = now;
        v.dns_ready = true;
      }
    }
  }

  // MX is checked while sending is still pending too, so both can be done in
  // one Cloudflare visit; the test email is a send from the domain, so it
  // waits for sending.
  const r = v.receiving;
  if (r.state === 'setup' && v.status !== 'archived') {
    r.mx = (await routingDnsChecks(v.name)).mx;
    const due =
      r.test.sent_at === null ||
      (r.test.auto < AUTO_PROBES && now - r.test.sent_at > AUTO_PROBE_EVERY_MS);
    if (v.status === 'active' && r.mx && due && (await claimLease(env, `probe:${v.id}`, 60_000))) {
      const sent = await sendProbe(env, { id: v.id, name: v.name }, { auto: true, prev: r.test });
      if (sent.ok) r.test = sent.probe;
    }
  }

  v.events_seen = v.status === 'active' ? await eventsSeen(env, v.id) : false;
  settle(v);
  return v;
}
