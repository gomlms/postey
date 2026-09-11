import { useEffect, useRef, useState, type ReactElement, type FormEvent, type ReactNode } from 'react';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, Copy, Check } from 'lucide-react';
import { api, fmtTime, fmtWhen } from '@/lib/api';
import { useInstanceConfig, type InstanceConfig } from '@/lib/instance';
import {
  Button,
  ConfirmDialog,
  Empty,
  ErrorNote,
  Field,
  FilterChip,
  Input,
  Modal,
  PageHeader,
  Skeleton,
  Table,
} from '@/lib/ui';

/* The setup checklist lives in the URL (`?setup=<id>`, or `new` for the
 * add screen), so a Cloudflare detour or a reload lands on the same view. */
interface DomainsSearch {
  setup?: string;
}

export const Route = createFileRoute('/domains')({
  validateSearch: (s: Record<string, unknown>): DomainsSearch =>
    typeof s.setup === 'string' ? { setup: s.setup } : {},
  component: DomainsPage,
});

interface DomainRow {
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
  probe: { status: 'none' | 'pending' | 'verified'; sent_at?: number; received_at?: number };
  /** Last verification send (proves the domain is onboarded in this account). */
  verify: { at: number; ok: boolean; to: string; error?: string } | null;
  setup: { receive: boolean; local_part: string | null; address_id: string | null; explicit: boolean };
  live: { routing_mx: boolean | null; events_seen: boolean | null };
  in_setup: boolean;
}

interface ZoneInfo {
  zone: string;
  is_subdomain: boolean;
  cloudflare_dns: boolean;
  apex_routing: boolean;
}

interface SetupDetail {
  domain: DomainRow;
  checks: { spf: boolean; dkim: boolean; mx: boolean } | null;
  zone: ZoneInfo | null;
}

/** A pending probe should land in seconds; after this it reads as a miss. */
const PROBE_WAIT_MS = 120_000;
const EVENTS =
  'message.delivered,message.deferred,message.bounced,message.failed,message.rejected,message.complained';

/* ── Cloudflare links and names ─────────────────────────────────────
 * Wizard-deployed instances know their account and name (v0.0.50+), so
 * links skip the account picker and land on the right zone's tab; older
 * ones fall back to the `?to=/:account/…` form and generic names. */

type CfLinks = {
  sending: string;
  routing: string;
  zone: (zoneId: string | null, tab: 'settings' | 'routing-rules') => string;
  inbound: string | null;
  queue: string | null;
};

function cloudflare(cfg: InstanceConfig | undefined): CfLinks {
  const acct = cfg?.accountId ?? null;
  const dash = (path: string): string =>
    acct
      ? `https://dash.cloudflare.com/${acct}/${path}`
      : `https://dash.cloudflare.com/?to=/:account/${path}`;
  return {
    sending: dash('email-service/sending'),
    routing: dash('email-service/routing'),
    zone: (zoneId, tab) =>
      zoneId ? dash(`email-service/routing/${zoneId}/${tab}`) : dash('email-service/routing'),
    inbound: cfg?.instance ? `${cfg.instance}-inbound` : null,
    queue: cfg?.instance ? `${cfg.instance}-events-queue` : null,
  };
}

const eventsCommand = (cf: CfLinks, d: DomainRow): string =>
  `npx wrangler@latest queues subscription create ${cf.queue ?? '<instance>-events-queue'} --source email.sending --zone-id ${d.zone_id ?? '<zone id>'} --domain ${d.name} --events ${EVENTS}`;

/* ── setup progress, shared by the row and the checklist ─────────── */

type Owner = 'you' | 'postey';
interface Milestone {
  key: 'sending' | 'verify' | 'routing' | 'catchall' | 'probe' | 'address';
  owner: Owner;
  done: boolean;
  /** Short "waiting on" wording for the row. */
  label: string;
}

function milestones(d: DomainRow): Milestone[] {
  const active = d.status === 'active';
  const verified = d.probe.status === 'verified';
  const list: Milestone[] = [
    { key: 'sending', owner: 'you', done: active || d.dns_ready === true, label: 'onboard to Email Sending' },
    {
      key: 'verify',
      owner: 'postey',
      done: active,
      label: d.verify && !d.verify.ok ? 'a test send Cloudflare refused' : 'the account-proving send',
    },
  ];
  if (d.setup.receive) {
    list.push(
      {
        key: 'routing',
        owner: 'you',
        done: verified || d.live.routing_mx === true,
        label: 'Email Routing for the domain',
      },
      { key: 'catchall', owner: 'you', done: verified, label: 'the catch-all in Cloudflare' },
      { key: 'probe', owner: 'postey', done: verified, label: 'the probe to arrive' }
    );
    if (d.setup.local_part) {
      list.push({
        key: 'address',
        owner: 'postey',
        done: Boolean(d.setup.address_id),
        label: `creating ${d.setup.local_part}@`,
      });
    }
  }
  return list;
}

/* ── capability pills (set-up domains) ───────────────────────────── */

type Tone = 'on' | 'ready' | 'off' | 'na';

const PILL_TONE: Record<Tone, { pill: string; dot: string }> = {
  on: { pill: 'bg-ok-soft text-ok', dot: 'bg-ok' },
  ready: { pill: 'bg-warn-soft text-warn', dot: 'bg-warn' },
  off: { pill: 'border border-line-soft bg-paper-deep text-ink-soft', dot: 'bg-line' },
  na: { pill: 'border border-line-soft text-ink-soft/70', dot: 'bg-line-soft' },
};

function CapPill({
  tone,
  name,
  state,
  onClick,
}: {
  tone: Tone;
  name: string;
  state: string;
  onClick: () => void;
}): ReactElement {
  const t = PILL_TONE[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${name}: ${state}. Open setup`}
      className={`inline-flex items-center gap-1.5 rounded-full py-1 pl-2 pr-2 text-[11.5px] font-semibold transition hover:ring-2 hover:ring-current/30 ${t.pill}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${t.dot}`} />
      {name}
      <span className="font-mono text-[9.5px] font-bold uppercase tracking-[0.04em] opacity-80">
        {state}
      </span>
      <ChevronRight className="h-3 w-3 opacity-60" />
    </button>
  );
}

const sendingPill = (d: DomainRow): { tone: Tone; state: string } =>
  d.status === 'active'
    ? { tone: 'on', state: 'on' }
    : d.status === 'archived'
      ? { tone: 'off', state: 'archived' }
      : { tone: 'off', state: 'off' };

const inboxPill = (d: DomainRow): { tone: Tone; state: string } =>
  d.probe.status === 'verified'
    ? { tone: 'on', state: 'on' }
    : d.setup.receive
      ? { tone: 'ready', state: 'setting up' }
      : { tone: 'na', state: 'off' };

function RowProgress({ d, onOpen }: { d: DomainRow; onOpen: () => void }): ReactElement {
  const ms = milestones(d);
  const done = ms.filter(m => m.done).length;
  const next = ms.find(m => !m.done);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="grid gap-1.5 text-left"
      aria-label={`Setting up ${d.name}. Open checklist`}
    >
      <span className="flex w-[190px] max-w-full gap-[3px]">
        {ms.map(m => (
          <span
            key={m.key}
            className={`h-1 flex-1 rounded-full ${m.done ? 'bg-ok' : m === next ? 'bg-warn' : 'bg-line-soft'}`}
          />
        ))}
      </span>
      <span className="text-xs text-ink-soft">
        {done} of {ms.length}
        {next && (
          <>
            {' · '}
            <b className="font-semibold text-warn">
              waiting on {next.owner === 'you' ? 'you' : 'Postey'}:
            </b>{' '}
            {next.label}
          </>
        )}
      </span>
    </button>
  );
}

/* ── checklist pieces ────────────────────────────────────────────── */

type RowState = 'done' | 'live' | 'wait' | 'warn';

function Item({
  state,
  owner,
  title,
  right,
  children,
}: {
  state: RowState;
  owner: Owner | 'terminal';
  title: ReactNode;
  right?: ReactNode;
  children?: ReactNode;
}): ReactElement {
  return (
    <li className="grid grid-cols-[20px_minmax(0,1fr)_auto] items-start gap-2.5 border-b border-[#efe8dc] py-2.5 last:border-b-0">
      <span
        className={`mt-px grid h-[18px] w-[18px] place-items-center rounded-full font-mono text-[10px] font-bold ${
          state === 'done'
            ? 'bg-ok-soft text-ok'
            : state === 'warn'
              ? 'bg-bad-soft text-bad'
              : state === 'live'
                ? 'bg-warn-soft'
                : 'bg-paper-deep'
        }`}
      >
        {state === 'done' ? (
          '✓'
        ) : state === 'warn' ? (
          '!'
        ) : (
          <span
            className={`rounded-full ${
              state === 'live'
                ? 'h-1.5 w-1.5 animate-pulse bg-warn motion-reduce:animate-none'
                : 'h-[5px] w-[5px] bg-line'
            }`}
          />
        )}
      </span>
      <div className="min-w-0">
        <p
          className={`flex flex-wrap items-center gap-2 text-[13px] ${
            state === 'live' || state === 'warn'
              ? 'font-semibold'
              : state === 'wait'
                ? 'text-ink-soft/80'
                : ''
          }`}
        >
          {title}
          <span
            className={`rounded-md px-1.5 py-px font-mono text-[9.5px] font-bold uppercase tracking-[0.06em] ${
              owner === 'postey' ? 'bg-paper-deep text-ink-soft' : 'bg-warn-soft text-warn'
            }`}
          >
            {owner === 'postey' ? 'Postey' : owner === 'terminal' ? 'You · terminal' : 'You'}
          </span>
        </p>
        {state !== 'done' && children && (
          <div className="mt-1 grid min-w-0 grid-cols-[minmax(0,1fr)] justify-items-start gap-2 text-[11.5px] leading-relaxed text-ink-soft">
            {children}
          </div>
        )}
      </div>
      {right && (
        <span
          className={`mt-0.5 whitespace-nowrap font-mono text-[10.5px] ${
            state === 'done' ? 'text-ok' : state === 'warn' ? 'text-bad' : 'text-ink-soft'
          }`}
        >
          {right}
        </span>
      )}
    </li>
  );
}

function Group({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}): ReactElement {
  return (
    <div>
      <div className="mb-1.5 mt-4 flex justify-between gap-2 font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-ink-soft">
        <span>{title}</span>
        <span className="font-sans font-medium normal-case tracking-normal">{aside}</span>
      </div>
      <ul className="rounded-[12px] border border-line-soft bg-paper px-3.5">{children}</ul>
    </div>
  );
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }): ReactElement {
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

function Command({ text }: { text: string }): ReactElement {
  const [copied, setCopied] = useState(false);
  return (
    <span className="flex w-full min-w-0 items-center gap-2 rounded-[9px] bg-ink-deep py-1 pl-3 pr-1 font-mono text-[10.5px] text-cream">
      <span className="min-w-0 overflow-x-auto whitespace-nowrap py-0.5">{text}</span>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(text).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          });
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

const Path = ({ parts }: { parts: ReactNode[] }): ReactElement => (
  <span className="text-[12px] text-ink">
    {parts.map((p, i) => (
      <span key={i}>
        {i > 0 && <span className="px-1 text-ink-soft">›</span>}
        {p}
      </span>
    ))}
  </span>
);

const Caution = ({ children }: { children: ReactNode }): ReactElement => (
  <span className="rounded-lg bg-warn-soft px-2.5 py-1.5 text-[11.5px] text-[#6b4a00]">{children}</span>
);

const Worker = ({ name }: { name: string | null }): ReactElement => (
  <span className="rounded-md border border-dashed border-line bg-card px-1.5 font-mono text-[11px] text-ink">
    {name ?? 'your …-inbound worker'}
  </span>
);

/* ── the setup checklist ─────────────────────────────────────────── */

function SetupChecklist({ id, onClose }: { id: string; onClose: () => void }): ReactElement {
  const qc = useQueryClient();
  const cf = cloudflare(useInstanceConfig());
  const detail = useQuery({
    queryKey: ['domain-setup', id],
    queryFn: () => api.get<SetupDetail>(`/api/domains/${id}/setup`),
    refetchInterval: q => (q.state.data?.domain.in_setup === false ? false : 5000),
    refetchIntervalInBackground: true,
  });
  const refresh = (): void => {
    void qc.invalidateQueries({ queryKey: ['domain-setup', id] });
    void qc.invalidateQueries({ queryKey: ['domains'] });
    void qc.invalidateQueries({ queryKey: ['counts'] });
    void qc.invalidateQueries({ queryKey: ['inbox-addresses'] });
  };
  const probe = useMutation({
    mutationFn: () => api.post(`/api/inbox/receiving/${id}/probe`),
    onSettled: refresh,
  });
  const retry = useMutation({
    mutationFn: () => api.post(`/api/domains/${id}/activate`),
    onSettled: refresh,
  });
  const [local, setLocal] = useState('support');
  const receive = useMutation({
    mutationFn: (on: boolean) =>
      api.put(`/api/domains/${id}/setup`, {
        receive: on,
        local_part: on && local.trim() ? local.trim() : null,
      }),
    onSettled: refresh,
  });

  const d = detail.data?.domain;
  const zone = detail.data?.zone ?? null;
  const checks = detail.data?.checks ?? null;

  // Coming back from the Cloudflare tab with receiving unproven: send a
  // fresh probe right away instead of waiting for the next scheduled one.
  const lastReturnProbe = useRef(0);
  useEffect(() => {
    const onVisible = (): void => {
      if (document.visibilityState !== 'visible' || !d) return;
      const due =
        d.status === 'active' &&
        d.setup.receive &&
        d.probe.status !== 'verified' &&
        d.live.routing_mx === true &&
        Date.now() - (d.probe.sent_at ?? 0) > 60_000 &&
        Date.now() - lastReturnProbe.current > 60_000;
      if (due && !probe.isPending) {
        lastReturnProbe.current = Date.now();
        probe.mutate();
      } else {
        void detail.refetch();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [d, probe, detail]);

  if (!d) {
    return (
      <Modal title="Loading…" onClose={onClose}>
        <ErrorNote error={detail.error} />
        <div aria-busy className="space-y-2 py-2">
          <Skeleton className="h-3 w-48" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      </Modal>
    );
  }

  if (!d.in_setup) {
    return (
      <Receipt
        d={d}
        cf={cf}
        zone={zone}
        onClose={onClose}
        local={local}
        setLocal={setLocal}
        receiving={receive}
        onReceive={() => receive.mutate(true)}
      />
    );
  }

  const active = d.status === 'active';
  const verified = d.probe.status === 'verified';
  const refused = !active && d.verify !== null && !d.verify.ok;
  const zoneName = zone?.zone ?? d.zone_name ?? d.name;
  const sub = zoneName !== d.name;
  const label = sub ? d.name.slice(0, d.name.length - zoneName.length - 1) : d.name;
  const mx = verified || d.live.routing_mx === true;
  const probeMissed =
    d.probe.status === 'pending' && mx && Date.now() - (d.probe.sent_at ?? 0) > PROBE_WAIT_MS;
  const ms = milestones(d);
  const mine = ms.filter(m => m.owner === 'you');
  const found = checks ? [checks.spf, checks.dkim, checks.mx].filter(Boolean).length : null;
  const sendingDone = active || d.dns_ready === true;

  return (
    <Modal
      title={`Setting up ${d.name}`}
      sub="Leave this open or close it. It keeps going either way."
      onClose={onClose}
    >
      {zone && !zone.cloudflare_dns && (
        <p className="mt-3 rounded-[10px] bg-bad-soft px-3.5 py-2.5 text-[12.5px] text-[#7a1f16]">
          {zoneName} isn't on Cloudflare DNS. Email Service only works for domains whose DNS is on
          Cloudflare, so none of the steps below can complete until the zone moves.
        </p>
      )}

      <Group
        title="In Cloudflare · one visit"
        aside={`${mine.filter(m => m.done).length} of ${mine.length} done`}
      >
        <Item
          state={sendingDone ? 'done' : 'live'}
          owner="you"
          title={`Onboard ${d.name} to Email Sending`}
          right={sendingDone ? 'DKIM found' : found !== null ? `${found} of 3 records` : 'waiting'}
        >
          <Path
            parts={[
              <b key="a">Email Service</b>,
              <b key="b">Email Sending</b>,
              <b key="c">Onboard Domain</b>,
              <span key="d">
                pick <b>{d.name}</b>
              </span>,
              <b key="e">Done</b>,
            ]}
          />
          <Command text={`npx wrangler@latest email sending enable ${d.name}`} />
          <ExternalLink href={cf.sending}>Open Email Sending</ExternalLink>
        </Item>

        {d.setup.receive && (
          <Item
            state={mx ? 'done' : 'live'}
            owner="you"
            title={
              sub
                ? `Add ${label} to Email Routing under ${zoneName}`
                : `Onboard ${d.name} to Email Routing`
            }
            right={mx ? 'MX found' : 'waiting'}
          >
            {sub ? (
              <>
                <Path
                  parts={[
                    <b key="a">Email Routing</b>,
                    <b key="b">{zoneName}</b>,
                    <b key="c">Settings</b>,
                    <b key="d">Subdomains</b>,
                    <span key="e">
                      enter <b>{label}</b> and submit
                    </span>,
                  ]}
                />
                {zone && !zone.apex_routing && (
                  <Caution>
                    {zoneName} isn't on Email Routing yet, and Cloudflare may ask you to onboard it
                    first. That moves {zoneName}'s own MX records to Cloudflare. If {zoneName} gets
                    mail somewhere else today, check with whoever runs it first.
                  </Caution>
                )}
                <ExternalLink href={cf.zone(d.zone_id, 'settings')}>
                  Open {d.zone_id ? `${zoneName} settings` : 'Email Routing'}
                </ExternalLink>
              </>
            ) : (
              <>
                <Path
                  parts={[
                    <b key="a">Email Service</b>,
                    <b key="b">Email Routing</b>,
                    <b key="c">Onboard Domain</b>,
                    <span key="d">
                      pick <b>{d.name}</b>
                    </span>,
                    <b key="e">Done</b>,
                  ]}
                />
                <Command text={`npx wrangler@latest email routing enable ${d.name}`} />
                <Caution>
                  Routing replaces {d.name}'s MX records. If {d.name} already receives mail
                  somewhere else, that mail moves to Cloudflare. A subdomain avoids this.
                </Caution>
                <ExternalLink href={cf.routing}>Open Email Routing</ExternalLink>
              </>
            )}
          </Item>
        )}

        {d.setup.receive && (
          <Item
            state={verified ? 'done' : probeMissed ? 'warn' : mx ? 'live' : 'wait'}
            owner="you"
            title={probeMissed ? 'Mail reaches Cloudflare, but not Postey' : 'Catch-all → Send to a Worker'}
            right={
              verified
                ? 'proven by probe'
                : probeMissed
                  ? `no probe since ${fmtWhen(d.probe.sent_at)}`
                  : undefined
            }
          >
            {probeMissed && (
              <span>
                Cloudflare accepts mail for {d.name}, but the probe never reached{' '}
                <Worker name={cf.inbound} />. On {zoneName}'s Routing rules tab the catch-all is
                disabled, set to <b>Drop</b> or <b>Send to an email</b>, or points at another
                Worker.
              </span>
            )}
            <Path
              parts={[
                <b key="a">{zoneName}</b>,
                <b key="b">Routing rules</b>,
                <span key="c">
                  <b>Catch-all</b> row ⋯
                </span>,
                <b key="d">Edit</b>,
                <span key="e">
                  Action <b>Send to a Worker</b>
                </span>,
                <Worker key="w" name={cf.inbound} />,
                <b key="f">Save</b>,
              ]}
            />
            {sub && (
              <Caution>
                The catch-all belongs to {zoneName}, so its unmatched mail also comes to Postey and
                bounces. Explicit rules like hi@{zoneName} → Gmail keep working. If the catch-all
                already forwards somewhere you rely on, keep it and add one rule per Postey address
                instead: <b>Create routing rule</b> → {d.setup.local_part ?? 'support'}@{d.name} →{' '}
                <b>Send to a Worker</b>.
              </Caution>
            )}
            <span className="flex flex-wrap gap-2">
              <ExternalLink href={cf.zone(d.zone_id, 'routing-rules')}>
                Open {d.zone_id ? `${zoneName} routing rules` : 'Email Routing'}
              </ExternalLink>
              {probeMissed && active && (
                <Button variant="ghost" onClick={() => probe.mutate()} disabled={probe.isPending}>
                  {probe.isPending ? 'Sending…' : "I've fixed it · send again"}
                </Button>
              )}
            </span>
          </Item>
        )}

        <Item
          state={d.live.events_seen ? 'done' : 'wait'}
          owner="terminal"
          title="Subscribe delivery events"
          right={d.live.events_seen ? 'events arriving' : 'optional'}
        >
          <span>
            Without it the domain still sends, but statuses stop at "sent" and never show
            delivered or bounced.
            {!d.zone_id && <> The zone ID is on {zoneName}'s Overview page in Cloudflare.</>}
          </span>
          <Command text={eventsCommand(cf, d)} />
        </Item>
      </Group>

      <Group title="Postey · automatic" aside="proves each one">
        <Item
          state={active ? 'done' : refused ? 'warn' : d.dns_ready ? 'live' : 'wait'}
          owner="postey"
          title={refused ? 'Cloudflare refused a test send' : 'Cloudflare accepts a send from the domain'}
          right={active ? 'sending on' : refused ? 'refused' : undefined}
        >
          {refused ? (
            <>
              <span>
                The records exist, but this instance's account couldn't send from {d.name}
                {d.verify?.error ? ` (${d.verify.error})` : ''}. It's most likely onboarded in a
                different Cloudflare account. Onboard it in this one, then try again.
              </span>
              <Button variant="ghost" onClick={() => retry.mutate()} disabled={retry.isPending}>
                {retry.isPending ? 'Sending…' : 'Try again'}
              </Button>
            </>
          ) : (
            <span>
              Once DKIM is found, Postey sends one email from the domain to you. Cloudflare
              accepting it proves the domain is onboarded in <b>this</b> account.
            </span>
          )}
        </Item>
        {d.setup.receive && (
          <Item
            state={verified ? 'done' : mx && active ? 'live' : 'wait'}
            owner="postey"
            title="Probe reaches the inbox worker"
            right={
              verified
                ? fmtWhen(d.probe.received_at)
                : d.probe.status === 'pending'
                  ? 'waiting'
                  : undefined
            }
          >
            <span>
              {!active
                ? 'Waits for sending: the probe is a real email from the domain.'
                : mx
                  ? 'Sent automatically, and again when you come back to this tab.'
                  : 'Sent automatically once Email Routing is on.'}
            </span>
          </Item>
        )}
        {d.setup.receive && d.setup.local_part && (
          <Item
            state={d.setup.address_id ? 'done' : verified ? 'live' : 'wait'}
            owner="postey"
            title={`Create ${d.setup.local_part}@${d.name}`}
            right={d.setup.address_id ? 'created' : undefined}
          >
            <span>Created as soon as the probe lands.</span>
          </Item>
        )}
      </Group>

      {!d.setup.receive && (
        <ReceiveOffer
          d={d}
          local={local}
          setLocal={setLocal}
          busy={receive.isPending}
          onOn={() => receive.mutate(true)}
        />
      )}
      <ErrorNote error={probe.error ?? retry.error ?? receive.error} />

      <div className="mt-4 flex items-center justify-between gap-3">
        <span className="max-w-[38ch] text-[11px] leading-relaxed text-ink-soft">
          {mine.some(m => !m.done)
            ? 'Nothing to press here. Checks run every few seconds while this is open, and in the background while the dashboard is.'
            : 'Your part is done. Postey is finishing the rest.'}
        </span>
        <span className="flex gap-2">
          {d.setup.receive && !verified && (
            <Button variant="ghost" onClick={() => receive.mutate(false)} disabled={receive.isPending}>
              Make it send-only
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
        </span>
      </div>
    </Modal>
  );
}

function ReceiveOffer({
  d,
  local,
  setLocal,
  busy,
  onOn,
}: {
  d: DomainRow;
  local: string;
  setLocal: (s: string) => void;
  busy: boolean;
  onOn: () => void;
}): ReactElement {
  return (
    <div className="mt-4 grid gap-2.5 rounded-[12px] border border-line-soft bg-paper px-3.5 py-3">
      <div>
        <p className="text-[13px] font-semibold">Also receive email</p>
        <p className="text-xs text-ink-soft">
          Mail to this address lands in Postey's inbox. Adds the Email Routing steps.
        </p>
      </div>
      <form
        className="flex items-center gap-2"
        onSubmit={e => {
          e.preventDefault();
          onOn();
        }}
      >
        <span className="flex min-w-0 flex-1 items-center rounded-[10px] border border-line bg-card pr-3 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/15">
          <input
            id="setup-local-part"
            value={local}
            onChange={e => setLocal(e.target.value)}
            className="min-w-0 flex-1 bg-transparent px-3 py-1.5 font-mono text-[12.5px] text-ink outline-none"
          />
          <span className="shrink-0 font-mono text-[11px] text-ink-soft">@{d.name}</span>
        </span>
        <Button type="submit" variant="ghost" disabled={busy}>
          {busy ? 'Saving…' : 'Set up receiving'}
        </Button>
      </form>
    </div>
  );
}

function Receipt({
  d,
  cf,
  zone,
  onClose,
  onReceive,
  local,
  setLocal,
  receiving,
}: {
  d: DomainRow;
  cf: CfLinks;
  zone: ZoneInfo | null;
  onClose: () => void;
  onReceive: () => void;
  local: string;
  setLocal: (s: string) => void;
  receiving: { isPending: boolean; error: unknown };
}): ReactElement {
  const s = sendingPill(d);
  const i = inboxPill(d);
  const address =
    d.setup.address_id && d.setup.local_part ? `${d.setup.local_part}@${d.name}` : null;
  const archived = d.status === 'archived';
  const facts: [string, string][] = [
    ['Sending on', d.onboarded_at ? fmtTime(d.onboarded_at) : '-'],
    [
      'Account proven',
      d.verify?.ok ? `send to ${d.verify.to} accepted · ${fmtWhen(d.verify.at)}` : 'before proof sends existed',
    ],
    ...(d.probe.status === 'verified'
      ? ([['Receiving proven', `probe delivered · ${fmtWhen(d.probe.received_at)}`]] as [string, string][])
      : []),
    ['Zone', zone ? `${zone.zone}${zone.is_subdomain ? ' (subdomain)' : ''}` : (d.zone_name ?? '-')],
    ['Default from', d.default_from ?? 'not set'],
  ];
  return (
    <Modal
      title={d.name}
      sub={archived ? 'Archived. Unarchive it from the row to send again.' : 'Set up and running.'}
      onClose={onClose}
    >
      <div className="mt-3 grid gap-1.5">
        {address && <p className="font-mono text-[19px] font-bold tracking-tight">{address}</p>}
        <p className="text-xs text-ink-soft">
          {d.probe.status === 'verified'
            ? 'Receives into the inbox, and the domain sends through the API.'
            : 'Sends through the API.'}
        </p>
        <div className="mt-1 flex gap-1.5">
          {(
            [
              ['Sending', s],
              ['Inbox', i],
            ] as const
          ).map(([n, t]) => (
            <span
              key={n}
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-semibold ${PILL_TONE[t.tone].pill}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${PILL_TONE[t.tone].dot}`} />
              {n}
              <span className="font-mono text-[9.5px] font-bold uppercase tracking-[0.04em] opacity-80">
                {t.state}
              </span>
            </span>
          ))}
        </div>
      </div>
      <dl className="mt-4 rounded-[12px] border border-line-soft bg-paper px-3.5 text-xs">
        {facts.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 border-b border-[#efe8dc] py-2 last:border-b-0">
            <dt className="text-ink-soft">{k}</dt>
            <dd className="text-right font-mono text-[11px]">{v}</dd>
          </div>
        ))}
      </dl>

      {!archived && (
        <Group title="Optional">
          <Item
            state={d.live.events_seen ? 'done' : 'wait'}
            owner="terminal"
            title="Subscribe delivery events"
            right={d.live.events_seen ? 'events arriving' : 'not seen yet'}
          >
            <span>Without it, statuses for mail from {d.name} stop at "sent".</span>
            <Command text={eventsCommand(cf, d)} />
          </Item>
        </Group>
      )}

      {!archived && !d.setup.receive && (
        <ReceiveOffer
          d={d}
          local={local}
          setLocal={setLocal}
          busy={receiving.isPending}
          onOn={onReceive}
        />
      )}
      <ErrorNote error={receiving.error} />

      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Link
          to="/keys"
          className="rounded-[10px] border border-line bg-card px-4 py-2 text-[13.5px] font-medium text-ink transition hover:bg-paper"
        >
          Create an API key
        </Link>
        {d.setup.address_id ? (
          <Link
            to="/inbox"
            search={{ addr: d.setup.address_id }}
            className="rounded-[10px] bg-accent px-4 py-2 text-[13.5px] font-medium text-white transition hover:bg-accent-deep"
          >
            Open the inbox
          </Link>
        ) : (
          <Button onClick={onClose}>Done</Button>
        )}
      </div>
    </Modal>
  );
}

/* ── the add screen ──────────────────────────────────────────────── */

interface Inspect {
  name: string;
  zone: string | null;
  is_subdomain: boolean | null;
  cloudflare_dns: boolean | null;
  apex_routing: boolean | null;
  existing_id: string | null;
}

const HOST = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/i;

function AddDomain({
  onAdded,
  onClose,
}: {
  onAdded: (id: string) => void;
  onClose: () => void;
}): ReactElement {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [debounced, setDebounced] = useState('');
  const [receive, setReceive] = useState(true);
  const [local, setLocal] = useState('support');
  useEffect(() => {
    const t = setTimeout(() => setDebounced(name.trim().toLowerCase()), 400);
    return () => clearTimeout(t);
  }, [name]);
  const inspect = useQuery({
    queryKey: ['domain-inspect', debounced],
    queryFn: () => api.get<Inspect>(`/api/domains/inspect?name=${encodeURIComponent(debounced)}`),
    enabled: HOST.test(debounced),
    staleTime: 60_000,
  });
  const add = useMutation({
    mutationFn: () =>
      api.post<{ id: string }>('/api/domains', {
        name: name.trim().toLowerCase(),
        receive,
        local_part: receive && local.trim() ? local.trim().toLowerCase() : null,
      }),
    onSuccess: created => {
      void qc.invalidateQueries({ queryKey: ['domains'] });
      void qc.invalidateQueries({ queryKey: ['counts'] });
      onAdded(created.id);
    },
  });
  const typed = name.trim().toLowerCase();
  const f = HOST.test(debounced) && debounced === typed ? inspect.data : undefined;
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (typed) add.mutate();
  };
  const fact = (ok: boolean, text: string): ReactElement => (
    <span key={text} className={ok ? 'text-ink-soft' : 'text-warn'}>
      <b className={ok ? 'text-ok' : 'text-warn'}>{ok ? '✓' : '!'}</b> {text}
    </span>
  );
  return (
    <Modal
      title="Add a domain"
      sub="Postey checks everything it can on its own. You'll do a few things in Cloudflare."
      onClose={onClose}
    >
      <form onSubmit={submit} className="mt-4 space-y-3.5">
        <Field label="Domain">
          <Input
            autoFocus
            id="domain-name"
            placeholder="mail.example.com"
            className="font-mono text-[13px]"
            value={name}
            onChange={e => setName(e.target.value)}
          />
        </Field>
        <div className="-mt-1.5 flex min-h-[18px] flex-wrap gap-x-4 gap-y-1 text-[11.5px]">
          {inspect.isFetching && !f && <span className="text-ink-soft">Reading DNS…</span>}
          {f?.existing_id && fact(false, 'already added')}
          {f && f.zone === null && fact(false, "DNS doesn't answer for this name yet")}
          {f && f.zone !== null && [
            fact(
              Boolean(f.cloudflare_dns),
              f.cloudflare_dns ? 'Cloudflare DNS' : `${f.zone} isn't on Cloudflare DNS`
            ),
            fact(true, f.is_subdomain ? `subdomain of ${f.zone}` : 'zone apex'),
            ...(receive && f.is_subdomain && f.apex_routing
              ? [fact(false, `${f.zone} routing is on · the catch-all is shared`)]
              : []),
            ...(receive && !f.is_subdomain ? [fact(false, 'receiving here replaces its MX records')] : []),
          ]}
        </div>
        <div className="grid gap-2.5 rounded-[12px] border border-line-soft bg-paper px-3.5 py-3">
          <button
            type="button"
            role="switch"
            aria-checked={receive}
            onClick={() => setReceive(r => !r)}
            className="flex items-start gap-3 text-left"
          >
            <span
              aria-hidden
              className={`relative mt-0.5 h-[18px] w-8 shrink-0 rounded-full transition ${receive ? 'bg-ok' : 'bg-line'}`}
            >
              <span
                className={`absolute top-0.5 h-3.5 w-3.5 rounded-full bg-white transition ${receive ? 'left-4' : 'left-0.5'}`}
              />
            </span>
            <span>
              <span className="block text-[13px] font-semibold">Also receive email</span>
              <span className="block text-xs text-ink-soft">
                Mail to the address below lands in Postey's inbox. Turn off for a send-only domain.
              </span>
            </span>
          </button>
          {receive && (
            <span className="flex items-center rounded-[10px] border border-line bg-card pr-3 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/15">
              <input
                id="domain-local-part"
                value={local}
                onChange={e => setLocal(e.target.value)}
                placeholder="support"
                className="min-w-0 flex-1 bg-transparent px-3 py-1.5 font-mono text-[12.5px] text-ink outline-none placeholder:text-ink-soft/45"
              />
              <span className="shrink-0 font-mono text-[11px] text-ink-soft">
                @{typed || 'your-domain'}
              </span>
            </span>
          )}
        </div>
        <p className="text-xs text-ink-soft">
          Every domain sends. Receiving is proven with a real email from the domain.
        </p>
        <ErrorNote error={add.error} />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={add.isPending || !typed || Boolean(f?.existing_id)}>
            {add.isPending ? 'Adding…' : 'Add and set up'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/* ── page ──────────────────────────────────────────────────────────── */

function DomainsPage(): ReactElement {
  const qc = useQueryClient();
  const search = Route.useSearch();
  const navigate = useNavigate({ from: '/domains' });
  const domains = useQuery({
    queryKey: ['domains'],
    queryFn: () => api.get<DomainRow[]>('/api/domains'),
    // Loading the list advances every domain in setup, so keep loading it
    // while any is in progress.
    refetchInterval: q => (q.state.data?.some(d => d.in_setup) ? 30_000 : false),
  });
  /* Active and pending share one pill: a freshly added domain is pending,
   * and splitting them made it look like it vanished after "Add". */
  const [filter, setFilter] = useState<'current' | 'archived' | 'all'>('current');
  const [deleting, setDeleting] = useState<DomainRow | null>(null);
  const [archiving, setArchiving] = useState<DomainRow | null>(null);
  const [unarchiving, setUnarchiving] = useState<DomainRow | null>(null);

  /* After an action moves a domain between pills, follow it there and flash
   * its row so the eye lands on it. */
  const [spotlight, setSpotlight] = useState<string | null>(null);
  const spotlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const follow = (id: string, status: string): void => {
    setFilter(status === 'archived' ? 'archived' : 'current');
    if (spotlightTimer.current) clearTimeout(spotlightTimer.current);
    setSpotlight(id);
    spotlightTimer.current = setTimeout(() => setSpotlight(null), 3000);
  };
  useEffect(() => () => {
    if (spotlightTimer.current) clearTimeout(spotlightTimer.current);
  }, []);

  const refresh = async (): Promise<void> => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['domains'] }),
      qc.invalidateQueries({ queryKey: ['counts'] }),
    ]);
  };
  const archive = useMutation({
    mutationFn: async (id: string) => {
      await api.post(`/api/domains/${id}/archive`);
      await refresh();
      return id;
    },
    onSuccess: id => {
      setArchiving(null);
      follow(id, 'archived');
    },
  });
  const unarchive = useMutation({
    mutationFn: async (id: string) => {
      await api.post(`/api/domains/${id}/activate`);
      await refresh();
      return id;
    },
    onSuccess: id => {
      setUnarchiving(null);
      follow(id, 'active');
    },
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/api/domains/${id}`);
      await refresh();
    },
    onSuccess: () => setDeleting(null),
  });

  const all = domains.data ?? [];
  const current = all.filter(d => d.status === 'active' || d.status === 'pending');
  const archived = all.filter(d => d.status === 'archived');
  const visible = filter === 'all' ? all : filter === 'archived' ? archived : current;
  const settingUp = current.filter(d => d.in_setup).length;
  const busyId =
    (archive.isPending && archive.variables) ||
    (unarchive.isPending && unarchive.variables) ||
    (remove.isPending && remove.variables) ||
    null;

  const open = (id: string): void => void navigate({ search: { setup: id } });
  const close = (): void => {
    const row = all.find(d => d.id === search.setup);
    if (row) follow(row.id, row.status);
    void navigate({ search: {} });
  };

  const HEAD = ['Domain', 'Status', 'Added', ''];

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader
        title="Domains"
        sub="Every domain sends; each can also receive into the inbox. Setup happens on Cloudflare's side, and Postey checks each step as you go."
        action={
          <Button onClick={() => void navigate({ search: { setup: 'new' } })}>Add domain</Button>
        }
      />
      <ErrorNote error={archive.error ?? (deleting ? null : remove.error)} />

      <div className="flex flex-wrap items-center gap-1.5">
        <FilterChip
          active={filter === 'current'}
          onClick={() => setFilter('current')}
          label="Active & pending"
          count={current.length}
          dot={settingUp > 0 ? 'bg-warn' : 'bg-ok'}
        />
        <FilterChip
          active={filter === 'archived'}
          onClick={() => setFilter('archived')}
          label="Archived"
          count={archived.length}
          dot="bg-ink-soft"
        />
        <FilterChip
          active={filter === 'all'}
          onClick={() => setFilter('all')}
          label="All"
          count={all.length}
        />
        {filter === 'current' && settingUp > 0 && (
          <span className="ml-1 text-[11.5px] text-ink-soft">{settingUp} being set up</span>
        )}
      </div>

      {domains.isLoading ? (
        <Table head={HEAD}>
          {[0, 1, 2].map(i => (
            <tr key={i} aria-hidden>
              <td className="px-4 py-3.5">
                <Skeleton className="h-3.5 w-40" />
                <Skeleton className="mt-2 h-2.5 w-28" />
              </td>
              <td className="px-4 py-3.5">
                <span className="flex gap-1.5">
                  <Skeleton className="h-6 w-24 rounded-full" />
                  <Skeleton className="h-6 w-20 rounded-full" />
                </span>
              </td>
              <td className="px-4 py-3.5">
                <Skeleton className="h-2.5 w-16" />
              </td>
              <td className="px-4 py-3.5">
                <Skeleton className="ml-auto h-8 w-20 rounded-[10px]" />
              </td>
            </tr>
          ))}
        </Table>
      ) : visible.length ? (
        <Table head={HEAD}>
          {visible.map(d => {
            const s = sendingPill(d);
            const i = inboxPill(d);
            return (
              <tr
                key={d.id}
                aria-busy={busyId === d.id}
                className={`transition-[background-color,opacity] duration-700 ${
                  d.status === 'archived' ? 'opacity-70' : ''
                } ${busyId === d.id ? 'opacity-45' : ''} ${spotlight === d.id ? 'bg-accent-soft' : ''}`}
              >
                <td className="px-4 py-3">
                  <p className="text-[13px] font-semibold">{d.name}</p>
                  <p className="mt-0.5 font-mono text-[10.5px] text-ink-soft">
                    {d.in_setup && d.setup.local_part && !d.setup.address_id
                      ? `${d.setup.local_part}@ once ready`
                      : d.in_setup && !d.setup.receive
                        ? 'send only'
                        : (d.default_from ?? 'no default from')}
                  </p>
                </td>
                <td className="px-4 py-3">
                  {d.in_setup ? (
                    <RowProgress d={d} onOpen={() => open(d.id)} />
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      <CapPill
                        tone={s.tone}
                        name="Sending"
                        state={s.state}
                        onClick={() => (d.status === 'archived' ? setUnarchiving(d) : open(d.id))}
                      />
                      <CapPill tone={i.tone} name="Inbox" state={i.state} onClick={() => open(d.id)} />
                    </div>
                  )}
                </td>
                <td className="px-4 py-3 text-xs text-ink-soft" title={fmtTime(d.created_at)}>
                  {fmtWhen(d.created_at)}
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="flex items-center justify-end gap-2">
                    {d.in_setup && (
                      <Button variant="ghost" onClick={() => open(d.id)}>
                        Continue setup
                      </Button>
                    )}
                    {d.status === 'archived' && (
                      <Button variant="ghost" onClick={() => setUnarchiving(d)}>
                        Unarchive
                      </Button>
                    )}
                    {d.status === 'active' && !d.in_setup && (
                      <Button variant="ghost" onClick={() => setArchiving(d)}>
                        Archive
                      </Button>
                    )}
                    {d.status !== 'active' && (
                      <Button
                        variant="danger"
                        onClick={() => {
                          remove.reset();
                          setDeleting(d);
                        }}
                      >
                        Delete
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </Table>
      ) : (
        <Empty>
          {filter === 'all'
            ? 'No domains yet.'
            : filter === 'archived'
              ? 'No archived domains.'
              : 'No active or pending domains.'}
        </Empty>
      )}

      {search.setup === 'new' && <AddDomain onAdded={id => open(id)} onClose={close} />}
      {search.setup && search.setup !== 'new' && (
        <SetupChecklist id={search.setup} onClose={close} />
      )}

      {deleting && (
        <ConfirmDialog
          title={`Delete ${deleting.name}?`}
          sub="This cannot be undone."
          confirmLabel="Delete domain"
          confirmWord={deleting.name}
          busy={remove.isPending}
          onConfirm={() => remove.mutate(deleting.id)}
          onCancel={() => setDeleting(null)}
        >
          <p className="text-[12.5px] leading-relaxed text-ink-soft">
            The domain is unregistered from this instance and sending from{' '}
            <code className="font-mono">@{deleting.name}</code> stops immediately. A domain with
            send history can't be deleted - archive it instead.
          </p>
          {(deleting.key_count > 0 || deleting.template_count > 0 || deleting.address_count > 0) && (
            <ul className="mt-3 space-y-1 rounded-[10px] bg-bad-soft px-3.5 py-3 text-xs leading-relaxed text-[#7a1f16]">
              {deleting.key_count > 0 && (
                <li>
                  • {deleting.key_count} API key{deleting.key_count > 1 ? 's' : ''} scoped to this
                  domain will be revoked
                </li>
              )}
              {deleting.template_count > 0 && (
                <li>
                  • {deleting.template_count} scoped template
                  {deleting.template_count > 1 ? 's' : ''} become shared
                </li>
              )}
              {deleting.address_count > 0 && (
                <li>
                  • {deleting.address_count} inbox address{deleting.address_count > 1 ? 'es' : ''}{' '}
                  stop receiving
                </li>
              )}
              <li>• Suppressions scoped to this domain are removed</li>
            </ul>
          )}
          <p className="mt-2.5 text-[11.5px] leading-relaxed text-ink-soft">
            Cloudflare's Email Sending onboarding and DNS records stay untouched - re-adding the
            domain later picks them right back up.
          </p>
          <ErrorNote error={remove.error} />
        </ConfirmDialog>
      )}

      {archiving && (
        <ConfirmDialog
          title={`Archive ${archiving.name}?`}
          sub="Reversible - unarchive any time."
          confirmLabel="Archive domain"
          danger={false}
          busy={archive.isPending}
          onConfirm={() => archive.mutate(archiving.id)}
          onCancel={() => setArchiving(null)}
        >
          <p className="text-[12.5px] leading-relaxed text-ink-soft">
            Sending from <code className="font-mono">@{archiving.name}</code> stops immediately -
            the API rejects new sends for it. The email history, scoped keys, and templates stay
            exactly as they are, and unarchiving re-verifies DNS and turns sending back on.
          </p>
        </ConfirmDialog>
      )}

      {unarchiving && (
        <ConfirmDialog
          title={`Unarchive ${unarchiving.name}?`}
          sub="Re-verifies the onboarding records, then turns sending back on."
          confirmLabel="Unarchive domain"
          danger={false}
          busy={unarchive.isPending}
          onConfirm={() => unarchive.mutate(unarchiving.id)}
          onCancel={() => {
            unarchive.reset();
            setUnarchiving(null);
          }}
        >
          <p className="text-[12.5px] leading-relaxed text-ink-soft">
            Sending from <code className="font-mono">@{unarchiving.name}</code> resumes as soon as
            Cloudflare accepts a test send from it. Keys, templates and the email history were
            never touched.
          </p>
          <ErrorNote error={unarchive.error} />
        </ConfirmDialog>
      )}
    </div>
  );
}
