/**
 * Server-driven domain setup. When a domain is added, what the person asked
 * for (receive mail or not, and the first address) is stored here, so the
 * server can finish the job by itself instead of waiting for button presses
 * in a browser wizard:
 *
 *   pending + DKIM found      → account-proving send → active
 *   active + receive + MX    → self-probe (at most every PROBE_EVERY_MS)
 *   probe delivered          → create the requested address
 *
 * Every step Postey cannot prove on its own (onboarding in Cloudflare,
 * Email Routing, the catch-all) stays a human step - Postey never touches a
 * domain's mail routing and holds no Cloudflare token.
 */
import { newId } from '@postey/shared';
import { routingDnsChecks, sendingDnsReady } from './dns';
import { parseProbe, sendProbe, type ProbeView } from './probe';
import {
  parseVerify,
  VERIFY_RETRY_MS,
  verifySendingByMail,
  type VerifyState,
} from './sending-verify';
import type { Bindings } from '../types';

export const setupKey = (domainId: string): string => `domain_setup:${domainId}`;

/** Unproven receiving path: one probe per domain per this interval. */
export const PROBE_EVERY_MS = 5 * 60_000;

export const RESERVED_LOCAL_PARTS = /^(unsubscribe|postey-probe|postey-verify)/i;
export const LOCAL_PART = /^[a-z0-9](?:[a-z0-9._+-]{0,62}[a-z0-9])?$/i;

interface SetupRecord {
  receive: boolean;
  local_part: string | null;
  address_id: string | null;
  at: number;
}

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
  probe: ProbeView;
  verify: VerifyState | null;
  setup: {
    receive: boolean;
    local_part: string | null;
    address_id: string | null;
    /** False for domains added before setup records existed. */
    explicit: boolean;
  };
  live: {
    /** The domain's MX points at Email Routing (checked while unproven). */
    routing_mx: boolean | null;
    /** A delivery event has been recorded for mail from this domain. */
    events_seen: boolean | null;
  };
  in_setup: boolean;
}

type Row = Record<string, unknown> & {
  id: string;
  name: string;
  status: string;
  probe_json: string | null;
  verify_json: string | null;
  setup_json: string | null;
};

export const DOMAIN_SELECT = `SELECT d.*,
       (SELECT COUNT(*) FROM api_keys k WHERE k.domain_id = d.id AND k.revoked_at IS NULL) AS key_count,
       (SELECT COUNT(*) FROM templates t WHERE t.domain_id = d.id) AS template_count,
       (SELECT COUNT(*) FROM inbox_addresses a WHERE a.domain_id = d.id) AS address_count,
       p.value AS probe_json,
       v.value AS verify_json,
       s.value AS setup_json
     FROM domains d
     LEFT JOIN settings p ON p.key = 'receiving_probe:' || d.id
     LEFT JOIN settings v ON v.key = 'sending_verify:' || d.id
     LEFT JOIN settings s ON s.key = 'domain_setup:' || d.id`;

function parseSetup(json: string | null): SetupRecord | null {
  if (!json) return null;
  try {
    return JSON.parse(json) as SetupRecord;
  } catch {
    return null;
  }
}

export function inSetup(v: DomainView): boolean {
  if (v.status === 'archived') return false;
  if (v.status === 'pending') return true;
  if (!v.setup.receive) return false;
  if (v.probe.status !== 'verified') return true;
  return Boolean(v.setup.local_part && !v.setup.address_id);
}

export function toView(r: Row): DomainView {
  const probe = parseProbe(r.probe_json);
  const record = parseSetup(r.setup_json);
  const addressCount = Number(r.address_count ?? 0);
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
    address_count: addressCount,
    dns_ready: r.status === 'active' ? true : null,
    probe,
    verify: parseVerify(r.verify_json),
    setup: record
      ? {
          receive: record.receive,
          local_part: record.local_part,
          address_id: record.address_id,
          explicit: true,
        }
      : {
          // Domains from before setup records: receiving counts as wanted
          // once it has been proven or an address exists.
          receive: probe.status === 'verified' || addressCount > 0,
          local_part: null,
          address_id: null,
          explicit: false,
        },
    live: { routing_mx: null, events_seen: null },
    in_setup: false,
  };
  v.in_setup = inSetup(v);
  return v;
}

export async function writeSetup(
  env: Bindings,
  domainId: string,
  record: Omit<SetupRecord, 'at'>
): Promise<void> {
  await env.DB.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  )
    .bind(setupKey(domainId), JSON.stringify({ ...record, at: Date.now() }))
    .run();
}

/** Creates the requested address, or finds it if it already exists. */
async function ensureAddress(
  env: Bindings,
  domainId: string,
  localPart: string
): Promise<string | null> {
  const local = localPart.toLowerCase();
  await env.DB.prepare(
    `INSERT INTO inbox_addresses (id, domain_id, local_part, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(domain_id, local_part) DO NOTHING`
  )
    .bind(newId('adr'), domainId, local, Date.now())
    .run();
  const row = await env.DB.prepare(
    'SELECT id FROM inbox_addresses WHERE domain_id = ? AND local_part = ?'
  )
    .bind(domainId, local)
    .first<{ id: string }>();
  return row?.id ?? null;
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
    if (ready && opts.userEmail && !cooling) {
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

  // MX is checked while sending is still pending too, so the Email Routing
  // step can be ticked off in the same Cloudflare visit; the probe itself is
  // a real email from the domain and waits for sending.
  if (v.status !== 'archived' && v.setup.receive && v.probe.status !== 'verified') {
    const mx = (await routingDnsChecks(v.name)).mx;
    v.live.routing_mx = mx;
    const due = v.probe.status === 'none' || now - (v.probe.sent_at ?? 0) > PROBE_EVERY_MS;
    if (v.status === 'active' && mx && due && env.EMAIL) {
      const result = await sendProbe(env, { id: v.id, name: v.name });
      if (result.ok) v.probe = result.probe;
    }
  } else if (v.probe.status === 'verified') {
    v.live.routing_mx = true;
  }

  if (
    v.status === 'active' &&
    v.probe.status === 'verified' &&
    v.setup.local_part &&
    !v.setup.address_id
  ) {
    const addressId = await ensureAddress(env, v.id, v.setup.local_part);
    if (addressId) {
      v.setup.address_id = addressId;
      v.address_count = Math.max(v.address_count, 1);
      await writeSetup(env, v.id, {
        receive: v.setup.receive,
        local_part: v.setup.local_part,
        address_id: addressId,
      });
    }
  }

  v.live.events_seen = v.status === 'active' ? await eventsSeen(env, v.id) : false;
  v.in_setup = inSetup(v);
  return v;
}
