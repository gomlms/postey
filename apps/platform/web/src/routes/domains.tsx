import { useEffect, useRef, useState, type ReactElement, type FormEvent, type ReactNode } from 'react';
import { createFileRoute, Link } from '@tanstack/react-router';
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

export const Route = createFileRoute('/domains')({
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
}

const CF_SENDING = 'https://dash.cloudflare.com/?to=/:account/email-service/sending';
const CF_ROUTING = 'https://dash.cloudflare.com/?to=/:account/:zone/email/routing';

/* ── capability pills ──────────────────────────────────────────────
 * Each domain has two independent capabilities. The pill says whether it
 * is on, and opens the modal that walks through turning it on. */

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

/* ── step list shared by both modals ─────────────────────────────── */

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
        {children && <div className="mt-2 flex flex-wrap gap-2">{children}</div>}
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

/* ── Sending modal ─────────────────────────────────────────────────
 * Onboarding DNS, the exact Cloudflare steps, and the activation itself
 * (unarchive re-verifies the same way). Also the read-only view of an
 * active domain's setup. */
function SendingModal({
  d,
  onClose,
  onActivated,
}: {
  d: DomainRow;
  onClose: () => void;
  /** Fires after the table has refetched with the domain active. */
  onActivated: () => void;
}): ReactElement {
  const qc = useQueryClient();
  const active = d.status === 'active';
  const unarchiving = d.status === 'archived';
  const checks = useQuery({
    queryKey: ['domain-checks', d.id],
    queryFn: () =>
      api.get<{ spf: boolean; dkim: boolean; mx: boolean }>(`/api/domains/${d.id}/checks`),
    staleTime: 10_000,
  });
  const activate = useMutation({
    mutationFn: async () => {
      await api.post(`/api/domains/${d.id}/activate`);
      await qc.invalidateQueries({ queryKey: ['domains'] });
    },
    onSuccess: () => {
      onClose();
      onActivated();
    },
  });
  const c = checks.data;
  const found = c ? [c.spf, c.dkim, c.mx].filter(Boolean).length : null;
  const dnsReady = found === 3;
  const onboarded = active || (found ?? 0) > 0;
  const doneCount = active ? 3 : (onboarded ? 1 : 0) + (dnsReady ? 1 : 0);
  const pill = sendingPill(d);

  return (
    <Modal
      title={`Sending from ${d.name}`}
      sub={
        <span className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2 py-px font-mono text-[9.5px] font-bold uppercase ${PILL_TONE[pill.tone].pill}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${PILL_TONE[pill.tone].dot}`} />
            {pill.state}
          </span>
          {active && d.onboarded_at ? `since ${fmtWhen(d.onboarded_at)}` : `${doneCount} of 3 steps`}
        </span>
      }
      onClose={onClose}
    >
      <div className="mt-4">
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
                  nothing to paste. CLI: <code className="font-mono">wrangler email sending enable {d.name}</code>
                </>
              )
            }
            right={onboarded ? (active && d.onboarded_at ? fmtWhen(d.onboarded_at) : 'records found') : undefined}
            rightOk={onboarded}
          >
            {!onboarded && <ExternalLink href={CF_SENDING}>Open Cloudflare</ExternalLink>}
          </Step>
          <Step
            n={2}
            state={dnsReady || active ? 'done' : onboarded ? 'todo' : 'wait'}
            title="DNS records found"
            hint={
              <>
                cf-bounce TXT (SPF){c && (c.spf ? ' ✓' : ' ✗')} · cf-bounce._domainkey (DKIM)
                {c && (c.dkim ? ' ✓' : ' ✗')} · cf-bounce MX{c && (c.mx ? ' ✓' : ' ✗')}
              </>
            }
            right={
              active && !c
                ? '3 of 3'
                : checks.isFetching
                  ? 'checking…'
                  : found === null
                    ? undefined
                    : `${found} of 3`
            }
            rightOk={dnsReady || (active && !c)}
          />
          <Step
            n={3}
            state={active ? 'done' : dnsReady ? 'todo' : 'wait'}
            title={unarchiving ? 'Verify & unarchive' : 'Verify & activate'}
            hint={
              active ? (
                <>
                  Default from:{' '}
                  <span className="font-mono text-ink">{d.default_from ?? 'not set'}</span>
                </>
              ) : (
                'Turns sending on for the domain.'
              )
            }
            right={active && d.onboarded_at ? fmtWhen(d.onboarded_at) : undefined}
            rightOk={active}
          />
        </StepList>

        <ErrorNote error={activate.error} />

        <div className="mt-4 flex items-center justify-between gap-3">
          <span className="text-[11px] leading-relaxed text-ink-soft">
            {active ? 'To stop sending, archive the domain from the row.' : 'Inbox unlocks once sending is on.'}
          </span>
          <span className="flex shrink-0 gap-2">
            <Button
              variant="ghost"
              onClick={() => void qc.invalidateQueries({ queryKey: ['domain-checks', d.id] })}
              disabled={checks.isFetching}
            >
              {checks.isFetching ? 'Checking…' : 'Re-check DNS'}
            </Button>
            {!active && (
              <Button onClick={() => activate.mutate()} disabled={activate.isPending || !dnsReady}>
                {activate.isPending
                  ? 'Verifying…'
                  : unarchiving
                    ? 'Verify & unarchive'
                    : 'Verify & activate'}
              </Button>
            )}
          </span>
        </div>
      </div>
    </Modal>
  );
}

/* ── Inbox modal ───────────────────────────────────────────────────
 * The five things that have to be true for mail to land in the Inbox,
 * with the live MX check and the probe in place. */

/** A pending probe should land in seconds; after this it reads as a miss. */
const PROBE_WAIT_MS = 120_000;

function InboxModal({ d, onClose }: { d: DomainRow; onClose: () => void }): ReactElement {
  const qc = useQueryClient();
  const active = d.status === 'active';
  const [started, setStarted] = useState(false);
  const receiving = useQuery({
    queryKey: ['receiving', d.id],
    queryFn: () => api.get<ReceivingStatus>(`/api/inbox/receiving/${d.id}`),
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
  const hasAddress = d.address_count > 0;
  const doneCount = [mx === true, active, verified, verified, hasAddress].filter(Boolean).length;
  const pill = inboxPill(d);

  const probeHint = verified
    ? `Delivered ${fmtTime(p.received_at)}.`
    : waiting
      ? 'Probe in flight - this usually takes a few seconds.'
      : p.status === 'pending'
        ? `Sent ${fmtWhen(p.sent_at)}, not received. Fix step 3, then send again.`
        : active
          ? 'One real email the instance sends itself. If it lands, the whole MX → catch-all → worker path is proven.'
          : 'Needs sending on first - the probe is a real send from this domain.';

  return (
    <Modal
      title={`Inbox for ${d.name}`}
      sub={
        <span className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2 py-px font-mono text-[9.5px] font-bold uppercase ${PILL_TONE[pill.tone].pill}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${PILL_TONE[pill.tone].dot}`} />
            {pill.state}
          </span>
          {verified && hasAddress
            ? `probe verified ${fmtWhen(p.received_at)} · ${d.address_count} address${d.address_count === 1 ? '' : 'es'}`
            : `${doneCount} of 5 steps`}
        </span>
      }
      onClose={onClose}
    >
      <div className="mt-4">
        <StepList>
          <Step
            n={1}
            state={mx === true ? 'done' : 'todo'}
            title="Enable Email Routing"
            hint={
              mx === true
                ? undefined
                : `For the Cloudflare zone that holds ${d.name}. Cloudflare adds the MX records. You can do this before sending is on.`
            }
            right={mx === null ? 'checking…' : mx ? 'MX found' : 'MX not found'}
            rightOk={mx === true}
          >
            {mx !== true && <ExternalLink href={CF_ROUTING}>Open Email Routing</ExternalLink>}
          </Step>
          <Step
            n={2}
            state={active ? 'done' : 'wait'}
            title="Sending is on"
            hint={active ? undefined : 'Turn on sending first; the probe in step 4 is a real send from this domain.'}
            right={active && d.onboarded_at ? fmtWhen(d.onboarded_at) : undefined}
            rightOk={active}
          />
          <Step
            n={3}
            state={verified ? 'done' : active && mx ? 'todo' : 'wait'}
            title="Catch-all → Send to a Worker"
            hint={
              verified ? undefined : (
                <>
                  Email Routing → Routing rules → catch-all action →{' '}
                  <b className="text-ink">Send to a Worker</b> → the <code className="font-mono">…-inbound</code>{' '}
                  worker. Postey can't read this setting; the probe proves it.
                </>
              )
            }
            right={verified ? 'proven by probe' : undefined}
            rightOk={verified}
          >
            {!verified && active && <ExternalLink href={CF_ROUTING}>Open Email Routing</ExternalLink>}
          </Step>
          <Step
            n={4}
            state={verified ? 'done' : active && mx ? 'todo' : 'wait'}
            title="Probe delivered to the worker"
            hint={probeHint}
            right={verified ? fmtWhen(p.received_at) : waiting ? 'waiting' : undefined}
            rightOk={verified}
          >
            {active && (
              <Button variant="ghost" onClick={() => probe.mutate()} disabled={probe.isPending || waiting}>
                {probe.isPending
                  ? 'Sending…'
                  : waiting
                    ? 'Waiting for probe…'
                    : verified
                      ? 'Re-verify'
                      : p.status === 'pending' || started
                        ? 'Send probe again'
                        : 'Send test probe'}
              </Button>
            )}
          </Step>
          <Step
            n={5}
            state={hasAddress ? 'done' : verified ? 'todo' : 'wait'}
            title="Create an address"
            hint={
              hasAddress
                ? undefined
                : 'Unknown addresses keep bouncing, so the catch-all never becomes a spam trap.'
            }
            right={hasAddress ? `${d.address_count}` : undefined}
            rightOk={hasAddress}
          >
            {!hasAddress && verified && (
              <Link
                to="/inbox"
                search={{ new: true }}
                className="inline-flex items-center rounded-[10px] bg-accent px-3 py-1.5 text-[12px] font-semibold text-white transition hover:bg-accent-deep"
              >
                Create an address
              </Link>
            )}
          </Step>
        </StepList>
        <ErrorNote error={probe.error} />
        <div className="mt-4 flex items-center justify-between gap-3">
          <span className="text-[11px] text-ink-soft">
            {receiving.isFetching ? 'Checking DNS…' : 'Checks re-run every time this opens.'}
          </span>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/* ── page ──────────────────────────────────────────────────────────── */

function DomainsPage(): ReactElement {
  const qc = useQueryClient();
  const domains = useQuery({
    queryKey: ['domains'],
    queryFn: () => api.get<DomainRow[]>('/api/domains'),
  });
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  /* Active and pending share one pill: a freshly added domain is pending,
   * and splitting them made it look like it vanished after "Add". */
  const [filter, setFilter] = useState<'current' | 'archived' | 'all'>('current');
  const [deleting, setDeleting] = useState<DomainRow | null>(null);
  const [archiving, setArchiving] = useState<DomainRow | null>(null);
  const [sendingFor, setSendingFor] = useState<string | null>(null);
  const [inboxFor, setInboxFor] = useState<string | null>(null);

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
  const add = useMutation({
    mutationFn: async () => {
      const created = await api.post<{ id: string; name: string; status: string }>('/api/domains', {
        name,
      });
      await refresh();
      return created;
    },
    onSuccess: created => {
      setName('');
      setAdding(false);
      follow(created.id, created.status);
    },
  });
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
  const remove = useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/api/domains/${id}`);
      await refresh();
    },
    onSuccess: () => setDeleting(null),
  });

  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (name) add.mutate();
  };

  const all = domains.data ?? [];
  const current = all.filter(d => d.status === 'active' || d.status === 'pending');
  const archived = all.filter(d => d.status === 'archived');
  const visible = filter === 'all' ? all : filter === 'archived' ? archived : current;
  const pendingCount = current.filter(d => d.status === 'pending').length;
  const busyId =
    (archive.isPending && archive.variables) || (remove.isPending && remove.variables) || null;
  // Modals read the live row so a refetch (activation, probe) updates them in place.
  const sendingRow = all.find(d => d.id === sendingFor) ?? null;
  const inboxRow = all.find(d => d.id === inboxFor) ?? null;

  const HEAD = ['Domain', 'Capabilities', 'Added', ''];

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader
        title="Domains"
        sub="Domains this instance may send from. Each needs Email Sending onboarding on Cloudflare's side."
        action={
          <Button
            onClick={() => {
              setName('');
              add.reset();
              setAdding(true);
            }}
          >
            Add domain
          </Button>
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
        <FilterChip active={filter === 'all'} onClick={() => setFilter('all')} label="All" count={all.length} />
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
                <Skeleton className="ml-auto h-8 w-32 rounded-[10px]" />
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
                    <CapPill tone={s.tone} name="Sending" state={s.state} onClick={() => setSendingFor(d.id)} />
                    <CapPill tone={i.tone} name="Inbox" state={i.state} onClick={() => setInboxFor(d.id)} />
                  </div>
                </td>
                <td className="px-4 py-3 text-xs text-ink-soft" title={fmtTime(d.created_at)}>
                  {fmtWhen(d.created_at)}
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="flex items-center justify-end gap-2">
                    {d.status === 'pending' && (
                      <Button variant="ghost" onClick={() => setSendingFor(d.id)}>
                        Verify & activate
                      </Button>
                    )}
                    {d.status === 'archived' && (
                      <Button variant="ghost" onClick={() => setSendingFor(d.id)}>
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

      {adding && (
        <Modal
          title="Add a sending domain"
          sub="Registers the domain on this instance."
          onClose={() => setAdding(false)}
        >
          <form onSubmit={submit} className="mt-4 space-y-4">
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
              Next, onboard it to Email Sending in the{' '}
              <a
                className="font-medium text-accent hover:underline"
                href={CF_SENDING}
                target="_blank"
                rel="noreferrer"
              >
                Cloudflare dashboard
              </a>{' '}
              (Email Service &rarr; Onboard Domain), then open its <b>Sending</b> pill here - the
              DNS check runs automatically.
            </p>
            <ErrorNote error={add.error} />
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="ghost" type="button" onClick={() => setAdding(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={add.isPending || !name}>
                {add.isPending ? 'Adding…' : 'Add domain'}
              </Button>
            </div>
          </form>
        </Modal>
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

      {sendingRow && (
        <SendingModal
          d={sendingRow}
          onClose={() => setSendingFor(null)}
          onActivated={() => follow(sendingRow.id, 'active')}
        />
      )}

      {inboxRow && <InboxModal d={inboxRow} onClose={() => setInboxFor(null)} />}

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
    </div>
  );
}
