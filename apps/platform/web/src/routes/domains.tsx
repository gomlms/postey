import { useEffect, useRef, useState, type ReactElement, type FormEvent, type ReactNode } from 'react';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import { api, fmtTime, fmtWhen } from '@/lib/api';
import { type ReceivingStatus } from '@/lib/receiving';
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

/* The setup wizard lives in the URL so a Cloudflare detour, a reload or a
 * link from a pill all land on the same step. `setup` is a domain id or
 * 'new'; `inbox: false` means the person chose not to set up the inbox now. */
type WizardStep = 'use' | 'sending' | 'inbox' | 'done';
interface DomainsSearch {
  setup?: string;
  step?: WizardStep;
  inbox?: boolean;
}
const STEPS: WizardStep[] = ['use', 'sending', 'inbox', 'done'];

export const Route = createFileRoute('/domains')({
  validateSearch: (s: Record<string, unknown>): DomainsSearch => ({
    ...(typeof s.setup === 'string' ? { setup: s.setup } : {}),
    ...(typeof s.step === 'string' && (STEPS as string[]).includes(s.step)
      ? { step: s.step as WizardStep }
      : {}),
    ...(s.inbox === false || s.inbox === 'false' ? { inbox: false } : {}),
  }),
  component: DomainsPage,
});

interface DomainRow {
  id: string;
  name: string;
  status: string;
  default_from: string | null;
  onboarded_at: number | null;
  created_at: number;
  key_count: number;
  template_count: number;
  address_count: number;
  /** Live cf-bounce DNS check: true = onboarded in Cloudflare, false = not yet. */
  dns_ready: boolean | null;
  /** Receiving probe, from the list join - no DNS lookup involved. */
  probe: { status: 'none' | 'pending' | 'verified'; sent_at?: number; received_at?: number };
  /** Last verification send (proves the domain is onboarded in this account). */
  verify: { at: number; ok: boolean; to: string; error?: string } | null;
}

const CF_SENDING = 'https://dash.cloudflare.com/?to=/:account/email-service/sending';
const CF_ROUTING = 'https://dash.cloudflare.com/?to=/:account/:zone/email/routing';

/* ── capability pills ──────────────────────────────────────────────
 * Each domain has two independent capabilities. The pill says whether it
 * is on, and opens the wizard at the step that turns it on. */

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

const sendingPill = (d: DomainRow): { tone: Tone; state: string } => {
  if (d.status === 'active') return { tone: 'on', state: 'on' };
  if (d.status === 'archived') return { tone: 'off', state: 'archived' };
  if (d.dns_ready === true) return { tone: 'ready', state: 'DNS ready' };
  if (d.dns_ready === null) return { tone: 'off', state: 'checking' };
  return { tone: 'off', state: 'off' };
};

const inboxPill = (d: DomainRow): { tone: Tone; state: string } => {
  if (d.probe.status === 'verified') return { tone: 'on', state: 'on' };
  if (d.status !== 'active') return { tone: 'na', state: 'needs sending' };
  if (d.probe.status === 'pending') return { tone: 'ready', state: 'probe sent' };
  return { tone: 'off', state: 'off' };
};

/* ── step list shared by the wizard steps ────────────────────────── */

type StepState = 'done' | 'todo' | 'wait';

function Step({
  n,
  state,
  title,
  hint,
  right,
  rightOk,
  children,
}: {
  n: number;
  state: StepState;
  title: ReactNode;
  hint?: ReactNode;
  right?: ReactNode;
  rightOk?: boolean;
  children?: ReactNode;
}): ReactElement {
  return (
    <li
      className={`flex items-start gap-2.5 border-b border-[#efe8dc] py-2.5 last:border-b-0 ${
        state === 'wait' ? 'text-ink-soft/70' : 'text-ink'
      }`}
    >
      <span
        className={`mt-px flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full font-mono text-[9.5px] font-bold ${
          state === 'done'
            ? 'bg-ok-soft text-ok'
            : state === 'todo'
              ? 'bg-warn text-white'
              : 'bg-paper-deep text-ink-soft'
        }`}
      >
        {state === 'done' ? '✓' : n}
      </span>
      <div className="min-w-0 flex-1">
        <p className={`text-[13px] ${state === 'todo' ? 'font-semibold' : ''}`}>{title}</p>
        {hint && <p className="mt-0.5 text-[11.5px] leading-relaxed text-ink-soft">{hint}</p>}
        {children && <div className="mt-2 flex flex-wrap items-center gap-2">{children}</div>}
      </div>
      {right && (
        <span
          className={`mt-0.5 shrink-0 font-mono text-[10.5px] ${rightOk ? 'text-ok' : 'text-ink-soft'}`}
        >
          {right}
        </span>
      )}
    </li>
  );
}

function StepList({ children }: { children: ReactNode }): ReactElement {
  return (
    <ul className="rounded-[12px] border border-line-soft bg-paper px-3.5 py-0.5">{children}</ul>
  );
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }): ReactElement {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 rounded-[10px] border border-line bg-card px-3 py-1.5 text-[12px] font-medium text-ink transition hover:bg-paper"
    >
      {children} ↗
    </a>
  );
}

/* ── wizard chrome ─────────────────────────────────────────────────
 * The progress bar is the only navigation. A dashed segment is a step
 * that was passed without finishing - the pill on the row reopens it. */

type SegState = 'done' | 'cur' | 'todo' | 'skip';

function Progress({ segs }: { segs: { label: string; state: SegState }[] }): ReactElement {
  return (
    <ol className="mb-5 mt-4 flex gap-1" aria-label="Setup steps">
      {segs.map(s => (
        <li key={s.label} className="relative flex-1" aria-current={s.state === 'cur' ? 'step' : undefined}>
          <span
            className={`block h-[3px] rounded-full ${
              s.state === 'done'
                ? 'bg-ok'
                : s.state === 'cur'
                  ? 'bg-accent'
                  : s.state === 'skip'
                    ? 'bg-[repeating-linear-gradient(90deg,var(--color-warn)_0_4px,transparent_4px_7px)]'
                    : 'bg-line-soft'
            }`}
          />
          <span
            className={`mt-1.5 block font-mono text-[9.5px] font-bold uppercase tracking-[0.04em] ${
              s.state === 'cur' ? 'text-ink' : 'text-ink-soft'
            }`}
          >
            {s.label}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Foot({ note, children }: { note?: ReactNode; children: ReactNode }): ReactElement {
  return (
    <div className="mt-4 flex items-center justify-between gap-3">
      <span className="max-w-[30ch] text-[11px] leading-relaxed text-ink-soft">{note}</span>
      <span className="flex shrink-0 flex-wrap justify-end gap-2">{children}</span>
    </div>
  );
}

/* ── step: domain (add) ──────────────────────────────────────────── */

function DomainStep({
  onAdded,
  onCancel,
}: {
  onAdded: (created: { id: string; name: string; status: string }) => void;
  onCancel: () => void;
}): ReactElement {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const add = useMutation({
    mutationFn: async () => {
      const created = await api.post<{ id: string; name: string; status: string }>('/api/domains', {
        name,
      });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['domains'] }),
        qc.invalidateQueries({ queryKey: ['counts'] }),
      ]);
      return created;
    },
    onSuccess: onAdded,
  });
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (name) add.mutate();
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Domain">
        <Input
          autoFocus
          placeholder="mail.example.com"
          className="font-mono text-[13px]"
          value={name}
          onChange={e => setName(e.target.value)}
        />
      </Field>
      <p className="text-xs leading-relaxed text-ink-soft">
        A subdomain you can dedicate to mail is best. Nothing changes in Cloudflare yet: the next
        steps check its DNS while you do the Cloudflare side in the dashboard.
      </p>
      <ErrorNote error={add.error} />
      <Foot>
        <Button variant="ghost" type="button" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={add.isPending || !name}>
          {add.isPending ? 'Adding…' : 'Add domain →'}
        </Button>
      </Foot>
    </form>
  );
}

/* ── step: use ───────────────────────────────────────────────────── */

function UseStep({
  d,
  inboxOn,
  onChange,
  onContinue,
}: {
  d: DomainRow;
  inboxOn: boolean;
  onChange: (on: boolean) => void;
  onContinue: () => void;
}): ReactElement {
  // Both tiles read the same way: green switch = on. The selected tile is
  // the raised one; the accent stays for actions, not for state.
  const opt = (sel: boolean): string =>
    `flex w-full items-start gap-3 rounded-[12px] border px-3.5 py-3 text-left transition ${
      sel ? 'border-line bg-card' : 'border-line-soft bg-paper'
    }`;
  const toggle = (on: boolean, locked: boolean): ReactElement => (
    <span
      aria-hidden
      className={`relative mt-0.5 h-[18px] w-8 shrink-0 rounded-full transition ${
        on || locked ? 'bg-ok' : 'bg-line'
      }`}
    >
      <span
        className={`absolute top-0.5 h-3.5 w-3.5 rounded-full bg-white transition ${on || locked ? 'left-4' : 'left-0.5'}`}
      />
    </span>
  );
  return (
    <div className="space-y-2">
      <div className={opt(true)} aria-disabled>
        {toggle(true, true)}
        <div>
          <p className="text-[13px] font-semibold">
            Send email{' '}
            <span className="ml-1 font-mono text-[9.5px] font-bold uppercase tracking-[0.04em] text-ok">
              always
            </span>
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-ink-soft">
            API sends, templates, replies from the inbox. Every domain on Postey sends; this is
            the part Cloudflare's Email Sending onboarding turns on.
          </p>
        </div>
      </div>
      <button
        type="button"
        className={opt(inboxOn)}
        onClick={() => onChange(!inboxOn)}
        role="switch"
        aria-checked={inboxOn}
      >
        {toggle(inboxOn, false)}
        <div>
          <p className="text-[13px] font-semibold">Receive email into the Inbox</p>
          <p className="mt-0.5 text-xs leading-relaxed text-ink-soft">
            Addresses like <code className="font-mono">support@{d.name}</code> land in Postey's
            inbox. Needs sending on first: the verification is a real email the instance sends
            itself.
          </p>
        </div>
      </button>
      <Foot
        note={
          inboxOn
            ? 'Pick now, change any time from the pills on the row.'
            : 'Three steps then. The Inbox pill on the row starts inbox setup later.'
        }
      >
        <Button onClick={onContinue}>Continue →</Button>
      </Foot>
    </div>
  );
}

/* ── step: sending ───────────────────────────────────────────────── */

function SendingStep({
  d,
  inboxOn,
  onSkip,
  onContinue,
}: {
  d: DomainRow;
  inboxOn: boolean;
  onSkip: () => void;
  onContinue: () => void;
}): ReactElement {
  const qc = useQueryClient();
  const active = d.status === 'active';
  const checks = useQuery({
    queryKey: ['domain-checks', d.id],
    queryFn: () =>
      api.get<{ spf: boolean; dkim: boolean; mx: boolean }>(`/api/domains/${d.id}/checks`),
    staleTime: 5_000,
    // People onboard in Cloudflare in another tab and come back: the step
    // should already be green. Polls until the domain is active.
    refetchInterval: active ? false : 10_000,
    refetchIntervalInBackground: true,
  });
  const c = checks.data;
  const found = c ? [c.spf, c.dkim, c.mx].filter(Boolean).length : null;
  // DKIM is the record a wildcard cannot fake; it is what the server gates on.
  const dnsReady = active || (c?.dkim ?? false);
  const onboarded = active || (found ?? 0) > 0;
  const refused = !active && d.verify !== null && !d.verify.ok;
  const retry = useMutation({
    mutationFn: async () => {
      await api.post(`/api/domains/${d.id}/activate`);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['domains'] });
      void qc.invalidateQueries({ queryKey: ['counts'] });
    },
  });

  // The list activates a pending domain the moment it sees the records;
  // refetch it as soon as this step sees them.
  useEffect(() => {
    if (!active && dnsReady) {
      void qc.invalidateQueries({ queryKey: ['domains'] });
      void qc.invalidateQueries({ queryKey: ['counts'] });
    }
  }, [active, dnsReady, qc]);

  const mark = (ok: boolean | undefined): string => (ok === undefined ? '' : ok ? ' ✓' : ' ✗');

  return (
    <div>
      <StepList>
        <Step
          n={1}
          state={onboarded ? 'done' : 'todo'}
          title="Onboard the domain in Cloudflare"
          hint={
            onboarded ? undefined : (
              <>
                Email Service → Email Sending → <b className="text-ink">Onboard domain</b> →{' '}
                {d.name}. Cloudflare writes and locks the three cf-bounce records itself; there is
                nothing to paste. CLI:{' '}
                <code className="font-mono">wrangler email sending enable {d.name}</code>
              </>
            )
          }
          right={
            onboarded ? (active && d.onboarded_at ? fmtWhen(d.onboarded_at) : 'records found') : undefined
          }
          rightOk={onboarded}
        >
          {!onboarded && <ExternalLink href={CF_SENDING}>Open Cloudflare</ExternalLink>}
        </Step>
        <Step
          n={2}
          state={dnsReady ? 'done' : onboarded ? 'todo' : 'wait'}
          title="DNS records found"
          hint={
            active && !c ? undefined : (
              <>
                cf-bounce TXT (SPF){mark(c?.spf)} · cf-bounce._domainkey (DKIM){mark(c?.dkim)} ·
                cf-bounce MX{mark(c?.mx)}
              </>
            )
          }
          right={
            active && !c
              ? '3 of 3'
              : checks.isFetching && found === null
                ? 'checking…'
                : found === null
                  ? undefined
                  : `${found} of 3`
          }
          rightOk={dnsReady}
        />
        <Step
          n={3}
          state={active ? 'done' : dnsReady ? 'todo' : 'wait'}
          title={
            active
              ? 'Sending is on'
              : refused
                ? 'Cloudflare refused a test send'
                : 'Cloudflare accepts a test send'
          }
          hint={
            active ? (
              <>
                {d.verify?.ok && !d.verify.error ? (
                  <>
                    Proven by an email from{' '}
                    <span className="font-mono text-ink">postey-verify@{d.name}</span> to{' '}
                    <span className="font-mono text-ink">{d.verify.to}</span>.{' '}
                  </>
                ) : null}
                Default from:{' '}
                <span className="font-mono text-ink">{d.default_from ?? 'not set'}</span>
              </>
            ) : refused ? (
              <>
                The records exist, but this instance's account could not send from {d.name}
                {d.verify?.error ? ` (${d.verify.error})` : ''}. That usually means the domain is
                onboarded in a different Cloudflare account. Onboard it in this one, then try
                again.
              </>
            ) : dnsReady ? (
              'Records found. Postey sends one email from this domain to you; if Cloudflare accepts it, the domain is onboarded in this account and sending turns on.'
            ) : (
              'Once the records are found, Postey sends one email from this domain to you. Cloudflare accepting it proves the domain is onboarded in this account. No button.'
            )
          }
          right={active && d.onboarded_at ? fmtWhen(d.onboarded_at) : refused ? 'refused' : undefined}
          rightOk={active}
        >
          {refused && (
            <Button variant="ghost" onClick={() => retry.mutate()} disabled={retry.isPending}>
              {retry.isPending ? 'Sending…' : 'Try again'}
            </Button>
          )}
        </Step>
      </StepList>
      <ErrorNote error={retry.error} />
      <Foot
        note={
          active
            ? 'To stop sending, archive the domain from the row.'
            : refused
              ? 'Sending stays off until a test send is accepted. Onboard the domain in this account, then Try again.'
              : 'You can leave this step. Postey keeps checking and turns sending on when the records appear, usually within minutes.'
        }
      >
        {!active && (
          <>
            {!dnsReady && (
              <Button
                variant="ghost"
                onClick={() => void qc.invalidateQueries({ queryKey: ['domain-checks', d.id] })}
                disabled={checks.isFetching}
              >
                {checks.isFetching ? 'Checking…' : 'Re-check DNS'}
              </Button>
            )}
            <Button variant="ghost" onClick={onSkip}>
              Skip for now
            </Button>
          </>
        )}
        <Button onClick={onContinue} disabled={!active}>
          {inboxOn ? 'Continue to Inbox →' : 'Finish'}
        </Button>
      </Foot>
    </div>
  );
}

/* ── step: inbox ─────────────────────────────────────────────────── */

/** A pending probe should land in seconds; after this it reads as a miss. */
const PROBE_WAIT_MS = 120_000;

function InboxStep({
  d,
  onLater,
  onFinish,
}: {
  d: DomainRow;
  onLater: () => void;
  /** `addressId` is the address created here, if any. */
  onFinish: (addressId: string | null) => void;
}): ReactElement {
  const qc = useQueryClient();
  const active = d.status === 'active';
  const [started, setStarted] = useState(false);
  const [local, setLocal] = useState('');
  const [createdId, setCreatedId] = useState<string | null>(null);
  const receiving = useQuery({
    queryKey: ['receiving', d.id],
    queryFn: () => api.get<ReceivingStatus>(`/api/inbox/receiving/${d.id}`),
    enabled: active,
    refetchInterval: q => {
      const p = q.state.data?.probe;
      if (p?.status !== 'pending') return false;
      return Date.now() - (p.sent_at ?? 0) < PROBE_WAIT_MS ? 4000 : 15_000;
    },
    refetchIntervalInBackground: true,
  });
  const probe = useMutation({
    mutationFn: () => api.post(`/api/inbox/receiving/${d.id}/probe`),
    onSuccess: () => {
      setStarted(true);
      void qc.invalidateQueries({ queryKey: ['receiving', d.id] });
      void qc.invalidateQueries({ queryKey: ['domains'] });
    },
  });
  const create = useMutation({
    mutationFn: () =>
      api.post<{ id: string; address: string }>('/api/inbox/addresses', {
        domain_id: d.id,
        local_part: local.trim(),
      }),
    onSuccess: data => {
      setCreatedId(data.id);
      setLocal('');
      void qc.invalidateQueries({ queryKey: ['inbox-addresses'] });
      void qc.invalidateQueries({ queryKey: ['domains'] });
      void qc.invalidateQueries({ queryKey: ['counts'] });
    },
  });
  useEffect(() => {
    // The row's pill reads probe state from the list; keep it in step.
    if (receiving.data?.probe.status === 'verified' && d.probe.status !== 'verified') {
      void qc.invalidateQueries({ queryKey: ['domains'] });
    }
  }, [receiving.data?.probe.status, d.probe.status, qc]);

  const r = receiving.data;
  const p = r?.probe ?? d.probe;
  const mx = r ? r.dns.mx : null;
  const verified = p.status === 'verified';
  const waiting = p.status === 'pending' && Date.now() - (p.sent_at ?? 0) < PROBE_WAIT_MS;
  const hasAddress = d.address_count > 0 || createdId !== null;

  const probeHint = verified
    ? `Delivered ${fmtTime(p.received_at)}.`
    : waiting
      ? 'Probe in flight - this usually takes a few seconds.'
      : p.status === 'pending'
        ? `Sent ${fmtWhen(p.sent_at)}, not received. Fix step 2, then send again.`
        : active
          ? 'One real email the instance sends itself. If it lands, the whole MX → catch-all → worker path is proven.'
          : 'Waits for sending: the probe is a real send from this domain.';

  return (
    <div>
      <StepList>
        <Step
          n={1}
          state={mx === true ? 'done' : active ? 'todo' : 'wait'}
          title="Enable Email Routing"
          hint={
            mx === true
              ? undefined
              : `For the Cloudflare zone that holds ${d.name}. Cloudflare adds the MX records.`
          }
          right={!active ? undefined : mx === null ? 'checking…' : mx ? 'MX found' : 'MX not found'}
          rightOk={mx === true}
        >
          {mx !== true && <ExternalLink href={CF_ROUTING}>Open Email Routing</ExternalLink>}
        </Step>
        <Step
          n={2}
          state={verified ? 'done' : active && mx ? 'todo' : 'wait'}
          title="Catch-all → Send to a Worker"
          hint={
            verified ? undefined : (
              <>
                Email Routing → Routing rules → catch-all action →{' '}
                <b className="text-ink">Send to a Worker</b> → the{' '}
                <code className="font-mono">…-inbound</code> worker. Postey can't read this
                setting; the probe proves it.
              </>
            )
          }
          right={verified ? 'proven by probe' : undefined}
          rightOk={verified}
        >
          {!verified && active && mx === true && (
            <ExternalLink href={CF_ROUTING}>Open Email Routing</ExternalLink>
          )}
        </Step>
        <Step
          n={3}
          state={verified ? 'done' : active && mx ? 'todo' : 'wait'}
          title="Probe delivered to the worker"
          hint={probeHint}
          right={verified ? fmtWhen(p.received_at) : waiting ? 'waiting' : undefined}
          rightOk={verified}
        >
          {active && mx === true && !verified && (
            <Button onClick={() => probe.mutate()} disabled={probe.isPending || waiting}>
              {probe.isPending
                ? 'Sending…'
                : waiting
                  ? 'Waiting for probe…'
                  : p.status === 'pending' || started
                    ? 'Send probe again'
                    : 'Send test probe'}
            </Button>
          )}
          {active && verified && (
            <Button variant="ghost" onClick={() => probe.mutate()} disabled={probe.isPending}>
              {probe.isPending ? 'Sending…' : 'Re-verify'}
            </Button>
          )}
        </Step>
        <Step
          n={4}
          state={hasAddress ? 'done' : verified ? 'todo' : 'wait'}
          title={hasAddress ? 'Address created' : 'Create an address'}
          hint={
            hasAddress
              ? undefined
              : 'Unknown addresses keep bouncing, so the catch-all never becomes a spam trap.'
          }
          right={hasAddress ? `${Math.max(d.address_count, createdId ? 1 : 0)}` : undefined}
          rightOk={hasAddress}
        >
          {verified && (
            <form
              className="flex w-full items-center gap-2"
              onSubmit={e => {
                e.preventDefault();
                if (local.trim()) create.mutate();
              }}
            >
              <span className="flex min-w-0 flex-1 items-center rounded-[10px] border border-line bg-card pr-3 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/15">
                <input
                  id="wizard-local-part"
                  value={local}
                  onChange={e => setLocal(e.target.value)}
                  placeholder={hasAddress ? 'another address' : 'support'}
                  className="min-w-0 flex-1 bg-transparent px-3 py-1.5 font-mono text-[12.5px] text-ink outline-none placeholder:text-ink-soft/45"
                />
                <span className="shrink-0 font-mono text-[11px] text-ink-soft">@{d.name}</span>
              </span>
              <Button
                type="submit"
                variant={hasAddress ? 'ghost' : 'primary'}
                disabled={create.isPending || !local.trim()}
              >
                {create.isPending ? 'Creating…' : 'Create'}
              </Button>
            </form>
          )}
        </Step>
      </StepList>
      <ErrorNote error={probe.error ?? create.error} />
      <Foot
        note={
          !active
            ? 'Sending is not on yet, so steps 2 to 4 wait. Do this later from the Inbox pill.'
            : receiving.isFetching && !r
              ? 'Checking DNS…'
              : verified && hasAddress
                ? 'Mail to the address lands in the inbox.'
                : 'Checks re-run while this is open.'
        }
      >
        {!(verified && hasAddress) && (
          <Button variant="ghost" onClick={onLater}>
            Do this later
          </Button>
        )}
        <Button onClick={() => onFinish(createdId)} disabled={!(verified && hasAddress)}>
          {createdId ? 'Open the inbox →' : 'Finish'}
        </Button>
      </Foot>
    </div>
  );
}

/* ── step: done ──────────────────────────────────────────────────── */

function DoneStep({ d, onClose }: { d: DomainRow; onClose: () => void }): ReactElement {
  const s = sendingPill(d);
  const i = inboxPill(d);
  const pill = (name: string, t: { tone: Tone; state: string }): ReactElement => (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-semibold ${PILL_TONE[t.tone].pill}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${PILL_TONE[t.tone].dot}`} />
      {name}
      <span className="font-mono text-[9.5px] font-bold uppercase tracking-[0.04em] opacity-80">
        {t.state}
      </span>
    </span>
  );
  const allOn = d.status === 'active' && d.probe.status === 'verified';
  return (
    <div className="py-2 text-center">
      <p className="text-[32px] leading-none">✉</p>
      <h3 className="mt-3 text-[16px] font-semibold tracking-tight">{d.name} is added</h3>
      <p className="mx-auto mt-1 max-w-[46ch] text-xs leading-relaxed text-ink-soft">
        {allOn
          ? 'Sending and the inbox are both on.'
          : d.status === 'active'
            ? 'Sending is on. Come back to the inbox from the Inbox pill on the row.'
            : "Sending turns on by itself once Cloudflare's records appear. The pills on the row pick up where you left off."}
      </p>
      <div className="mt-4 flex justify-center gap-1.5">
        {pill('Sending', s)}
        {pill('Inbox', i)}
      </div>
      <div className="mt-5 flex justify-center">
        <Button onClick={onClose}>Back to domains</Button>
      </div>
    </div>
  );
}

/* ── the wizard ──────────────────────────────────────────────────── */

function SetupWizard({
  d,
  step,
  inboxOn,
  onClose,
  onSetStep,
  onSetInbox,
  onAdded,
  onOpenInbox,
}: {
  /** Null while adding (step 'domain'). */
  d: DomainRow | null;
  step: WizardStep | 'domain';
  inboxOn: boolean;
  onClose: () => void;
  onSetStep: (s: WizardStep) => void;
  onSetInbox: (on: boolean) => void;
  onAdded: (created: { id: string; name: string; status: string }) => void;
  onOpenInbox: (addressId: string) => void;
}): ReactElement {
  const labels: { key: WizardStep | 'domain'; label: string }[] = [
    { key: 'domain', label: 'Domain' },
    { key: 'use', label: 'Use' },
    { key: 'sending', label: 'Sending' },
    ...(inboxOn ? [{ key: 'inbox' as const, label: 'Inbox' }] : []),
  ];
  const order = labels.map(l => l.key);
  const at = step === 'done' ? order.length : order.indexOf(step);
  const achieved = (k: WizardStep | 'domain'): boolean =>
    k === 'domain' || k === 'use'
      ? d !== null
      : k === 'sending'
        ? d?.status === 'active'
        : d?.probe.status === 'verified' && (d?.address_count ?? 0) > 0;
  const segs = labels.map((l, i) => ({
    label: l.label,
    state: (i === at ? 'cur' : i < at ? (achieved(l.key) ? 'done' : 'skip') : 'todo') as SegState,
  }));

  const title =
    step === 'domain'
      ? 'Add a domain'
      : step === 'use'
        ? `What should ${d?.name} do?`
        : step === 'sending'
          ? d?.status === 'active'
            ? `Sending from ${d.name}`
            : 'Turn on sending'
          : step === 'inbox'
            ? d?.probe.status === 'verified'
              ? `Inbox for ${d.name}`
              : 'Receive email'
            : 'Done';
  const sub =
    step === 'domain'
      ? 'Registers the domain on this instance. Nothing changes in Cloudflare yet.'
      : step === 'use'
        ? 'Pick now, change any time from the pills on the row.'
        : step === 'sending'
          ? 'Cloudflare writes three DNS records when you onboard the domain. Postey watches for them.'
          : step === 'inbox'
            ? 'Four things have to be true for mail to land. Two are checks, one is a real email, one is yours.'
            : undefined;

  return (
    <Modal title={title} sub={sub} onClose={onClose}>
      <Progress segs={segs} />
      {step === 'domain' && <DomainStep onAdded={onAdded} onCancel={onClose} />}
      {step === 'use' && d && (
        <UseStep d={d} inboxOn={inboxOn} onChange={onSetInbox} onContinue={() => onSetStep('sending')} />
      )}
      {step === 'sending' && d && (
        <SendingStep
          d={d}
          inboxOn={inboxOn}
          onSkip={() => onSetStep(inboxOn ? 'inbox' : 'done')}
          onContinue={() => onSetStep(inboxOn ? 'inbox' : 'done')}
        />
      )}
      {step === 'inbox' && d && (
        <InboxStep
          d={d}
          onLater={() => onSetStep('done')}
          onFinish={id => (id ? onOpenInbox(id) : onSetStep('done'))}
        />
      )}
      {step === 'done' && d && <DoneStep d={d} onClose={onClose} />}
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
    // A pending domain flips to active server-side the first time the list
    // sees its records; keep looking while any domain is pending.
    refetchInterval: q => (q.state.data?.some(d => d.status === 'pending') ? 30_000 : false),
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

  // Mutations stay pending until the table has refetched, so buttons and
  // rows keep their busy state right up to the moment the list changes.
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
  const pendingCount = current.filter(d => d.status === 'pending').length;
  const busyId =
    (archive.isPending && archive.variables) ||
    (unarchive.isPending && unarchive.variables) ||
    (remove.isPending && remove.variables) ||
    null;

  /* Wizard state, all from the URL. The wizard reads the live row so a
   * refetch (activation, probe) updates the open step in place. */
  const wizardRow =
    search.setup && search.setup !== 'new' ? (all.find(d => d.id === search.setup) ?? null) : null;
  const wizardOpen = search.setup === 'new' || wizardRow !== null;
  const wizardStep: WizardStep | 'domain' =
    search.setup === 'new' ? 'domain' : (search.step ?? 'use');
  const inboxOn = search.inbox !== false;
  const openSetup = (id: string, step: WizardStep): void =>
    void navigate({ search: { setup: id, step } });
  const closeSetup = (): void => void navigate({ search: {} });

  const HEAD = ['Domain', 'Capabilities', 'Added', ''];

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader
        title="Domains"
        sub="Every domain sends; each can also receive into the inbox. Setup happens on Cloudflare's side, and the pills say where each one stands."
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
          dot={pendingCount > 0 ? 'bg-warn' : 'bg-ok'}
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
        {filter === 'current' && pendingCount > 0 && (
          <span className="ml-1 text-[11.5px] text-ink-soft">
            {pendingCount} waiting for Cloudflare onboarding
          </span>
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
                    {d.default_from ?? 'no default from'}
                  </p>
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1.5">
                    <CapPill
                      tone={s.tone}
                      name="Sending"
                      state={s.state}
                      onClick={() =>
                        d.status === 'archived' ? setUnarchiving(d) : openSetup(d.id, 'sending')
                      }
                    />
                    <CapPill
                      tone={i.tone}
                      name="Inbox"
                      state={i.state}
                      onClick={() => openSetup(d.id, 'inbox')}
                    />
                  </div>
                </td>
                <td className="px-4 py-3 text-xs text-ink-soft" title={fmtTime(d.created_at)}>
                  {fmtWhen(d.created_at)}
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="flex items-center justify-end gap-2">
                    {d.status === 'archived' && (
                      <Button variant="ghost" onClick={() => setUnarchiving(d)}>
                        Unarchive
                      </Button>
                    )}
                    {d.status === 'active' && (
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

      {wizardOpen && (
        <SetupWizard
          d={wizardRow}
          step={wizardStep}
          inboxOn={inboxOn}
          onClose={() => {
            if (wizardRow) follow(wizardRow.id, wizardRow.status);
            closeSetup();
          }}
          onSetStep={step => void navigate({ search: prev => ({ ...prev, step }) })}
          onSetInbox={on =>
            void navigate({ search: prev => ({ ...prev, inbox: on ? undefined : false }) })
          }
          onAdded={created => openSetup(created.id, 'use')}
          onOpenInbox={addressId => void navigate({ to: '/inbox', search: { addr: addressId } })}
        />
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
            Cloudflare's cf-bounce records are found. Keys, templates and the email history were
            never touched.
          </p>
          <ErrorNote error={unarchive.error} />
        </ConfirmDialog>
      )}
    </div>
  );
}
