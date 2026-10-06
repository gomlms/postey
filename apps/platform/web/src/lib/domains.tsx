/**
 * Shared by the Domains list and a domain's page: the row shape, where each
 * capability (Sending, Receiving) stands, Cloudflare deep links, and the
 * archive / unarchive / delete actions with their confirmations.
 */
import { useState, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Copy } from 'lucide-react';
import { api } from '@/lib/api';
import type { InstanceConfig } from '@/lib/instance';
import { Button, ConfirmDialog, ErrorNote, Segmented, useCopy } from '@/lib/ui';

export interface DomainRow {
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
  /** cf-bounce DKIM found. */
  dns_ready: boolean | null;
  /** Last sending test email (proves the domain is onboarded in this account). */
  verify: { at: number; ok: boolean; to: string; error?: string } | null;
  receiving: {
    /** off: no addresses. setup: addresses, no mail has reached Postey yet.
     *  on: mail for the domain has reached Postey. */
    state: 'off' | 'setup' | 'on';
    seen_at: number | null;
    mx: boolean | null;
    test: { sent_at: number | null; to: string | null; auto: number };
    test_missing: boolean;
  };
  events_seen: boolean | null;
  in_setup: boolean;
}

/** A test email should land in seconds. */
export const TEST_WAIT_MS = 120_000;

/* ── where each capability stands ──────────────────────────────────── */

export type LaneTone = 'on' | 'you' | 'checking' | 'bad' | 'off';

/** Where one capability stands, in words a first-time user reads right:
 *  On, Off, Needs setup, Checking…, Not working, Archived. */
export interface Lane {
  tone: LaneTone;
  label: string;
}

export const refused = (d: DomainRow): boolean =>
  d.status === 'pending' && d.dns_ready === true && d.verify !== null && !d.verify.ok;

/** Sending was on until Cloudflare refused a send (the send worker then
 *  moves the domain back to pending). */
export const stopped = (d: DomainRow): boolean => d.status === 'pending' && d.onboarded_at !== null;

export function sendingLane(d: DomainRow): Lane {
  if (d.status === 'archived') return { tone: 'off', label: 'Archived' };
  if (d.status === 'active') return { tone: 'on', label: 'On' };
  if (refused(d) || (stopped(d) && !d.dns_ready)) return { tone: 'bad', label: 'Not working' };
  if (d.dns_ready) return { tone: 'checking', label: 'Checking…' };
  return { tone: 'you', label: 'Needs setup' };
}

/** A receiving test email is on its way right now. */
export const testInFlight = (d: DomainRow): boolean =>
  d.receiving.test.sent_at !== null &&
  !d.receiving.test_missing &&
  (d.receiving.seen_at ?? 0) < d.receiving.test.sent_at &&
  Date.now() - d.receiving.test.sent_at < TEST_WAIT_MS;

export function receivingLane(d: DomainRow): Lane {
  const r = d.receiving;
  if (r.state === 'off') return { tone: 'off', label: 'Off' };
  if (r.test_missing) return { tone: 'bad', label: 'Not working' };
  if (r.state === 'on')
    return {
      tone: 'on',
      label: `On · ${d.address_count} address${d.address_count === 1 ? '' : 'es'}`,
    };
  if (r.mx === true && testInFlight(d)) return { tone: 'checking', label: 'Checking…' };
  return { tone: 'you', label: 'Needs setup' };
}

/**
 * The one thing to do next for a domain, for the list: what is broken
 * first, then how much setup is left. Null when nothing needs you.
 */
export function nextStep(d: DomainRow): { bad: boolean; text: string } | null {
  if (d.status === 'archived') return null;
  if (refused(d))
    return { bad: true, text: "Cloudflare won't send from it · check which account it's in" };
  if (stopped(d) && !d.dns_ready)
    return { bad: true, text: 'Sending stopped · add it to Email Sending in Cloudflare again' };
  if (d.receiving.test_missing)
    return { bad: true, text: "Mail isn't reaching Postey · check Cloudflare" };
  const r = d.receiving;
  const left = [
    d.status === 'pending' && !d.dns_ready && 'add it to Email Sending in Cloudflare',
    r.state === 'setup' && r.mx !== true && 'turn on Email Routing in Cloudflare',
    r.state === 'setup' && !testInFlight(d) && 'send its mail to Postey in Cloudflare',
  ].filter((s): s is string => Boolean(s));
  if (left.length > 1)
    return { bad: false, text: `Finish setup in Cloudflare · ${left.length} steps` };
  if (left.length === 1) return { bad: false, text: `One step left: ${left[0]}` };
  return null;
}

const CHIP: Record<LaneTone, { chip: string; dot: string }> = {
  on: { chip: 'bg-ok-soft text-ok', dot: 'bg-ok' },
  you: { chip: 'bg-warn-soft text-warn', dot: 'bg-warn' },
  checking: {
    chip: 'bg-paper-deep text-ink-soft',
    dot: 'bg-ink-soft animate-pulse motion-reduce:animate-none',
  },
  bad: { chip: 'bg-bad-soft text-bad', dot: 'bg-bad' },
  off: { chip: 'border border-line-soft text-ink-soft', dot: 'bg-line' },
};

export function LaneChip({ lane }: { lane: Lane }): ReactElement {
  const t = CHIP[lane.tone];
  return (
    <span
      className={`inline-flex w-fit items-center gap-1.5 whitespace-nowrap rounded-full py-[3px] pl-2 pr-2.5 text-[11.5px] font-semibold ${t.chip}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${t.dot}`} />
      {lane.label}
    </span>
  );
}

/** A lane as a dot and its word, quieter than the chip, for table cells. */
export function LaneStatus({ lane }: { lane: Lane }): ReactElement {
  const t = CHIP[lane.tone];
  return (
    <span
      className={`inline-flex items-center gap-2 whitespace-nowrap text-[12.5px] ${
        lane.tone === 'bad'
          ? 'font-semibold text-bad'
          : lane.tone === 'you'
            ? 'font-semibold text-warn'
            : lane.tone === 'on'
              ? 'text-ink'
              : 'text-ink-soft'
      }`}
    >
      <span className={`h-[7px] w-[7px] shrink-0 rounded-full ${t.dot}`} />
      {lane.label}
    </span>
  );
}

/* ── Cloudflare links ────────────────────────────────────────────────
 * Wizard-deployed instances know their account and name (v0.0.50+), so
 * links skip the account picker and land on the right zone's tab; older
 * ones fall back to the `?to=/:account/…` form and generic names. */

export interface CfLinks {
  sendingOnboard: string;
  routingOnboard: string;
  queues: string;
  zone: (
    zoneId: string | null,
    tab: 'settings' | 'routing-rules' | 'catch-all' | 'new-rule'
  ) => string;
  inbound: string | null;
  queue: string | null;
}

const ZONE_TAB = {
  settings: 'settings',
  'routing-rules': 'routing-rules',
  'catch-all': 'routing-rules/catch-all',
  'new-rule': 'routing-rules/new',
} as const;

export function cloudflare(cfg: InstanceConfig | undefined): CfLinks {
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

/* ── small pieces for step instructions ──────────────────────────── */

/** A button or field name as Cloudflare labels it. */
export const Ui = ({ children }: { children: ReactNode }): ReactElement => (
  <b className="font-semibold text-ink">{children}</b>
);

/** A value to pick or type. */
export const Val = ({ children }: { children: ReactNode }): ReactElement => (
  <span className="rounded bg-paper-deep px-1 font-mono text-[11px] text-ink">{children}</span>
);

export const WorkerName = ({ name }: { name: string | null }): ReactElement => (
  <span className="rounded-md border border-dashed border-line bg-card px-1.5 font-mono text-[11px] text-ink">
    {name ?? 'your …-inbound worker'}
  </span>
);

export function Clicks({ items }: { items: ReactNode[] }): ReactElement {
  return (
    <ol className="grid list-decimal gap-1 pl-5 text-[12px] leading-relaxed text-ink marker:font-mono marker:text-[10.5px] marker:font-bold marker:text-ink-soft">
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ol>
  );
}

export function ExternalLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}): ReactElement {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex w-fit items-center gap-1 rounded-[9px] border border-line bg-card px-3 py-1 text-[12px] font-medium text-ink transition hover:bg-paper"
    >
      {children} ↗
    </a>
  );
}

export function Command({ text }: { text: string }): ReactElement {
  const { copied, copy } = useCopy();
  return (
    <span className="flex w-full min-w-0 items-center gap-2 rounded-[9px] bg-ink-deep py-1 pl-3 pr-1 font-mono text-[10.5px] text-cream">
      <span className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap py-0.5">{text}</span>
      <button
        type="button"
        onClick={() => {
          copy(text);
        }}
        className="flex shrink-0 items-center gap-1 rounded-md bg-white/15 px-2 py-1 font-sans text-[10px] font-semibold"
        aria-label="Copy command"
      >
        {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
        {copied ? 'Copied' : 'Copy'}
      </button>
    </span>
  );
}

/** A secondary way to do the same step, folded away. */
export function Alternative({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}): ReactElement {
  return (
    <details className="group w-full text-[11.5px]">
      <summary className="cursor-pointer font-medium text-ink-soft hover:text-ink group-open:mb-1.5">
        {label}
      </summary>
      <div className="grid gap-2">{children}</div>
    </details>
  );
}

/* ── dashboard or terminal ───────────────────────────────────────────
 * Every Cloudflare step can be done by clicking through the dashboard or by
 * pasting a command. The choice is one per browser, shared by every step
 * on the page, so picking Terminal once shows commands everywhere. */

export type Via = 'dashboard' | 'terminal';

const VIA_KEY = 'postey.setup-via';
const viaListeners = new Set<() => void>();

function readVia(): Via {
  try {
    return localStorage.getItem(VIA_KEY) === 'terminal' ? 'terminal' : 'dashboard';
  } catch {
    return 'dashboard';
  }
}

let via: Via = readVia();

function setVia(next: Via): void {
  via = next;
  try {
    localStorage.setItem(VIA_KEY, next);
  } catch {
    // Private windows: the choice lasts until reload.
  }
  viaListeners.forEach((l) => l());
}

export function useVia(): Via {
  return useSyncExternalStore(
    (l) => {
      viaListeners.add(l);
      return () => viaListeners.delete(l);
    },
    () => via
  );
}

/** `cf` (Cloudflare's CLI, in beta) covers every step but delivery tracking. */
export const CF = 'npx cf@latest';
export const WRANGLER = 'npx wrangler@latest';

/** JSON for a `cf` flag, single-quoted for the shell. */
export const json = (v: unknown): string => `'${JSON.stringify(v)}'`;

/** The page's Dashboard / Terminal switch. */
export function ViaSwitch(): ReactElement {
  const current = useVia();
  return (
    <Segmented
      options={['Dashboard', 'Terminal'] as const}
      value={current === 'terminal' ? 'Terminal' : 'Dashboard'}
      onChange={(v) => setVia(v === 'Terminal' ? 'terminal' : 'dashboard')}
    />
  );
}

/** Shows `terminal` when the page is switched to Terminal, else `dashboard`. */
export function Ways({
  dashboard,
  terminal,
}: {
  dashboard: ReactNode;
  terminal: ReactNode;
}): ReactElement {
  return <>{useVia() === 'terminal' ? terminal : dashboard}</>;
}

export const Caution = ({ children }: { children: ReactNode }): ReactElement => (
  <span className="rounded-lg bg-warn-soft px-2.5 py-1.5 text-[11.5px] text-[#6b4a00]">
    {children}
  </span>
);

export const Alert = ({ children }: { children: ReactNode }): ReactElement => (
  <span className="rounded-lg bg-bad-soft px-2.5 py-1.5 text-[11.5px] text-[#7a1f16]">
    {children}
  </span>
);

/* ── archive / unarchive / delete ────────────────────────────────── */

type Pending = { kind: 'archive' | 'unarchive' | 'delete'; d: DomainRow } | null;

/**
 * The row-level actions and their confirmations. `onDone` gets the domain
 * and the status it ended up in (`deleted` after a delete).
 */
export function DomainActions({
  d,
  onDone,
  onBusy,
}: {
  d: DomainRow;
  onDone?: (id: string, status: string) => void;
  onBusy?: (busy: boolean) => void;
}): ReactElement {
  const qc = useQueryClient();
  const [pending, setPending] = useState<Pending>(null);
  const run = useMutation({
    mutationFn: async (p: NonNullable<Pending>) => {
      onBusy?.(true);
      if (p.kind === 'archive') await api.post(`/api/domains/${p.d.id}/archive`);
      if (p.kind === 'unarchive') await api.post(`/api/domains/${p.d.id}/activate`);
      if (p.kind === 'delete') await api.delete(`/api/domains/${p.d.id}`);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['domains'] }),
        qc.invalidateQueries({ queryKey: ['counts'] }),
        qc.invalidateQueries({ queryKey: ['domain-setup', p.d.id] }),
        // A delete also removes the domain's inbox addresses and mail,
        // revokes its scoped keys and unscopes its templates.
        ...(p.kind === 'delete'
          ? ['inbox-addresses', 'inbox-messages', 'keys', 'templates'].map((key) =>
              qc.invalidateQueries({ queryKey: [key] })
            )
          : []),
      ]);
      return p;
    },
    onSettled: () => onBusy?.(false),
    onSuccess: (p) => {
      setPending(null);
      onDone?.(
        p.d.id,
        p.kind === 'archive' ? 'archived' : p.kind === 'unarchive' ? 'active' : 'deleted'
      );
    },
  });
  const open = (kind: NonNullable<Pending>['kind']): void => {
    run.reset();
    setPending({ kind, d });
  };
  const cancel = (): void => {
    run.reset();
    setPending(null);
  };

  return (
    <>
      <div className="flex items-center justify-end gap-2">
        {d.status === 'archived' && (
          <Button variant="ghost" onClick={() => open('unarchive')}>
            Unarchive
          </Button>
        )}
        {d.status === 'active' && (
          <Button variant="ghost" onClick={() => open('archive')}>
            Archive
          </Button>
        )}
        {d.status !== 'active' && (
          <Button variant="danger" onClick={() => open('delete')}>
            Delete
          </Button>
        )}
      </div>

      {pending?.kind === 'delete' && (
        <ConfirmDialog
          title={`Delete ${d.name}?`}
          sub="This cannot be undone."
          confirmLabel="Delete domain"
          confirmWord={d.name}
          busy={run.isPending}
          onConfirm={() => run.mutate(pending)}
          onCancel={cancel}
        >
          <p className="text-[12.5px] leading-relaxed text-ink-soft">
            The domain is unregistered from this instance and sending from{' '}
            <code className="font-mono">@{d.name}</code> stops immediately. A domain with send
            history can't be deleted - archive it instead.
          </p>
          {(d.key_count > 0 || d.template_count > 0 || d.address_count > 0) && (
            <ul className="mt-3 space-y-1 rounded-[10px] bg-bad-soft px-3.5 py-3 text-xs leading-relaxed text-[#7a1f16]">
              {d.key_count > 0 && (
                <li>
                  • {d.key_count} API key{d.key_count > 1 ? 's' : ''} scoped to this domain will be
                  revoked
                </li>
              )}
              {d.template_count > 0 && (
                <li>
                  • {d.template_count} scoped template{d.template_count > 1 ? 's' : ''} become
                  shared
                </li>
              )}
              {d.address_count > 0 && (
                <li>
                  • {d.address_count} inbox address{d.address_count > 1 ? 'es' : ''} and their
                  stored mail are deleted
                </li>
              )}
              <li>• Suppressions scoped to this domain are removed</li>
            </ul>
          )}
          <p className="mt-2.5 text-[11.5px] leading-relaxed text-ink-soft">
            Nothing changes in Cloudflare: onboarding, DNS records and routing rules stay as they
            are, and re-adding the domain later picks them right back up.
          </p>
          <ErrorNote error={run.error} />
        </ConfirmDialog>
      )}

      {pending?.kind === 'archive' && (
        <ConfirmDialog
          title={`Archive ${d.name}?`}
          sub="Reversible - unarchive any time."
          confirmLabel="Archive domain"
          danger={false}
          busy={run.isPending}
          onConfirm={() => run.mutate(pending)}
          onCancel={cancel}
        >
          <p className="text-[12.5px] leading-relaxed text-ink-soft">
            Sending from <code className="font-mono">@{d.name}</code> stops immediately - the API
            rejects new sends for it. The email history, scoped keys, and templates stay exactly as
            they are, and unarchiving proves the account again and turns sending back on.
            {d.address_count > 0 &&
              ` Receiving is separate: its ${d.address_count} inbox address${d.address_count > 1 ? 'es keep' : ' keeps'} receiving until you turn receiving off.`}
          </p>
          <ErrorNote error={run.error} />
        </ConfirmDialog>
      )}

      {pending?.kind === 'unarchive' && (
        <ConfirmDialog
          title={`Unarchive ${d.name}?`}
          sub="Re-verifies the onboarding records, then turns sending back on."
          confirmLabel="Unarchive domain"
          danger={false}
          busy={run.isPending}
          onConfirm={() => run.mutate(pending)}
          onCancel={cancel}
        >
          <p className="text-[12.5px] leading-relaxed text-ink-soft">
            Sending from <code className="font-mono">@{d.name}</code> resumes as soon as Cloudflare
            accepts a test send from it. Keys, templates and the email history were never touched.
          </p>
          <ErrorNote error={run.error} />
        </ConfirmDialog>
      )}
    </>
  );
}
