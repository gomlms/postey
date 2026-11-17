/**
 * Everything Postey says about Cloudflare, in one place: the dashboard
 * links and the terminal commands for each setup step. Postey never calls
 * Cloudflare itself; these are for the person to open or paste.
 *
 * Commands use `cf`, Cloudflare's own CLI, and nothing else. Each was
 * checked with `--dry-run` against cf 1.0.0-beta.12.
 */
import type { InstanceConfig } from '@/lib/instance';

/* ── dashboard links ─────────────────────────────────────────────────
 * Wizard-deployed instances know their account and name (v0.0.50+), so
 * links skip the account picker and land on the right zone's tab; older
 * ones fall back to the `?to=/:account/…` form and generic names. */

const ZONE_TAB = {
  settings: 'settings',
  'catch-all': 'routing-rules/catch-all',
  'new-rule': 'routing-rules/new',
} as const;

export interface Cloudflare {
  sendingOnboard: string;
  routingOnboard: string;
  queues: string;
  /** A tab of one zone's Email Routing, or Email Routing itself when the
   *  zone ID isn't known. */
  zone: (zoneId: string | null, tab: keyof typeof ZONE_TAB) => string;
  /** This instance's inbound worker and events queue, when known. */
  inbound: string | null;
  queue: string | null;
}

export function cloudflare(cfg: InstanceConfig | undefined): Cloudflare {
  const acct = cfg?.accountId ?? null;
  const dash = (path: string): string =>
    acct
      ? `https://dash.cloudflare.com/${acct}/${path}`
      : `https://dash.cloudflare.com/?to=/:account/${path}`;
  return {
    sendingOnboard: dash('email-service/sending/onboarding'),
    routingOnboard: dash('email-service/routing/onboarding'),
    queues: dash('workers/queues'),
    zone: (zoneId, tab) =>
      zoneId
        ? dash(`email-service/routing/${zoneId}/${ZONE_TAB[tab]}`)
        : dash('email-service/routing'),
    inbound: cfg?.instance ? `${cfg.instance}-inbound` : null,
    queue: cfg?.instance ? `${cfg.instance}-events-queue` : null,
  };
}

/* ── terminal commands ───────────────────────────────────────────── */

export const CF = 'npx cf@latest';

/** The one-time sign-in every command below needs. */
export const cfLogin = `${CF} auth login`;

/** JSON for a `cf` flag, single-quoted for the shell. */
const json = (v: unknown): string => `'${JSON.stringify(v)}'`;

/** The delivery events Email Sending publishes. Postey wants all six. */
export const DELIVERY_EVENTS = [
  'message.delivered',
  'message.deferred',
  'message.bounced',
  'message.failed',
  'message.rejected',
  'message.complained',
] as const;

const toWorker = (worker: string | null): string =>
  json([{ type: 'worker', value: [worker ?? '<instance>-inbound'] }]);

export const commands = {
  /** Add a domain (apex or subdomain) to Email Sending. */
  sendingOnboard: (zone: string, name: string): string =>
    `${CF} email-sending subdomains create -z ${zone} --name ${name}`,

  /** Turn on Email Routing for a zone, or for one subdomain of it. */
  routingEnable: (zone: string, subdomain?: string): string =>
    `${CF} email-routing enable -z ${zone}${subdomain ? ` --name ${subdomain}` : ''}`,

  catchAllGet: (zone: string): string => `${CF} email-routing rules catch-all get -z ${zone}`,

  /** Send every unmatched address in the zone to the inbound worker. */
  catchAllToWorker: (zone: string, worker: string | null): string =>
    `${CF} email-routing rules catch-all update -z ${zone} --matchers ${json([{ type: 'all' }])} --actions ${toWorker(worker)} --enabled`,

  /** Send one address to the inbound worker (when the catch-all is taken). */
  ruleToWorker: (zone: string, address: string, worker: string | null): string =>
    `${CF} email-routing rules create -z ${zone} --matchers ${json([{ type: 'literal', field: 'to', value: address }])} --actions ${toWorker(worker)}`,

  /** Lists queues with their IDs: the subscription below takes an ID. */
  queuesList: `${CF} queues list`,

  /** Finds a zone's ID by its name. */
  zoneId: (zone: string): string => `${CF} zones list --name ${zone}`,

  /**
   * Subscribe the events queue to one sending domain's delivery events.
   * cf has no flags for the Email Sending source yet, so the request goes
   * in `--body`; the queue (and the zone, when Postey doesn't know it) are
   * IDs the person pastes in.
   */
  deliveryEvents: (name: string, zoneId: string | null): string =>
    `${CF} queues subscriptions create --body ${json({
      name: `postey-${name.replace(/\./g, '-')}`,
      enabled: true,
      source: { type: 'email.sending', zone_id: zoneId ?? 'ZONE_ID', domain: name },
      destination: { type: 'queues.queue', queue_id: 'QUEUE_ID' },
      events: DELIVERY_EVENTS,
    })}`,
};
