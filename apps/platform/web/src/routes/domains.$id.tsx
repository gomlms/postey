import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ChevronDown } from 'lucide-react';
import { api, fmtTime, fmtWhen } from '@/lib/api';
import {
  Alert,
  Alternative,
  Caution,
  CF,
  Clicks,
  cloudflare,
  Command,
  DomainActions,
  ExternalLink,
  json,
  LaneChip,
  receivingLane,
  refused,
  sendingLane,
  stopped,
  testInFlight,
  Ui,
  useVia,
  Val,
  ViaSwitch,
  Ways,
  WorkerName,
  WRANGLER,
  type CfLinks,
  type DomainRow,
  type Lane,
} from '@/lib/domains';
import { useInstanceConfig } from '@/lib/instance';
import { Button, ConfirmDialog, ErrorNote, Modal, Skeleton } from '@/lib/ui';

/* A domain's page. Everything you still do in Cloudflare is one checklist,
 * whichever capability it is for, with Postey's automatic check as each
 * step's status. What already works sits below it. The server moves setup
 * along by itself (lib/domain-setup.ts); this page polls it while anything
 * is unfinished. */

export const Route = createFileRoute('/domains/$id')({
  component: DomainPage,
});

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

interface AddressRow {
  id: string;
  local_part: string;
  domain_id: string;
  /** Someone signs in with this address: it's their own mailbox. */
  owner_email?: string | null;
  /** Members who can open it, when it's a shared inbox. */
  shared_with?: string[];
  private?: boolean;
}

/* ── mailboxes: whose each address is, and who can open shared ones ─── */

function Mailboxes({ d, addresses }: { d: DomainRow; addresses: AddressRow[] }): ReactElement {
  const [managing, setManaging] = useState<AddressRow | null>(null);
  return (
    <Section
      title="Mailboxes"
      intro="An employee's own mailbox is private: only they can read it, admins included. Any other address can be shared with the members you pick; admins can open those."
      foot={<span>Add employees on the Members page.</span>}
    >
      <div className="divide-y divide-line-soft">
        {addresses.map((a) => (
          <div key={a.id} className="flex flex-wrap items-center gap-3 py-3 text-[13px]">
            <span className="min-w-0 flex-1 truncate font-mono text-[12.5px] font-semibold">
              {a.local_part}@{d.name}
            </span>
            <span className="min-w-0 flex-1 truncate text-xs text-ink-soft">
              {a.owner_email
                ? `${a.owner_email}'s own mailbox · private`
                : a.shared_with?.length
                  ? `Shared · ${a.shared_with.join(', ')}`
                  : 'Admins only'}
            </span>
            {a.owner_email ? (
              <span className="rounded-full bg-ok-soft px-2.5 py-0.5 text-[11px] font-semibold text-ok">
                Member
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setManaging(a)}
                className="text-xs font-semibold text-accent-deep hover:underline"
              >
                {a.shared_with?.length ? 'Manage people' : 'Share…'}
              </button>
            )}
          </div>
        ))}
      </div>
      {managing && (
        <PeopleDialog
          address={`${managing.local_part}@${d.name}`}
          addressId={managing.id}
          onClose={() => setManaging(null)}
        />
      )}
    </Section>
  );
}

function PeopleDialog({
  address,
  addressId,
  onClose,
}: {
  address: string;
  addressId: string;
  onClose: () => void;
}): ReactElement {
  const qc = useQueryClient();
  const members = useQuery({
    queryKey: ['members'],
    queryFn: () =>
      api.get<{ id: string; email: string; role: string; status: string }[]>('/api/members'),
  });
  const people = useQuery({
    queryKey: ['address-people', addressId],
    queryFn: () =>
      api.get<{ people: { id: string }[] }>(`/api/inbox/addresses/${addressId}/people`),
  });
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const current = picked ?? new Set(people.data?.people.map((p) => p.id) ?? []);
  const candidates = (members.data ?? []).filter((m) => m.role === 'member');
  const save = useMutation({
    mutationFn: () =>
      api.put(`/api/inbox/addresses/${addressId}/people`, { user_ids: [...current] }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['inbox-addresses'] });
      void qc.invalidateQueries({ queryKey: ['members'] });
      void qc.invalidateQueries({ queryKey: ['address-people', addressId] });
      onClose();
    },
  });
  const toggle = (id: string): void => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  };
  return (
    <Modal
      title={
        <>
          Who can open <span className="font-mono">{address}</span>
        </>
      }
      sub="They read it in their own Postey and reply as this address. Each reply shows who sent it."
      onClose={onClose}
    >
      {candidates.length === 0 ? (
        <p className="mt-2 text-sm text-ink-soft">No members yet. Add them on the Members page.</p>
      ) : (
        <div className="mt-3 divide-y divide-line-soft overflow-hidden rounded-xl border border-line bg-white">
          {candidates.map((m) => (
            <label
              key={m.id}
              className="flex cursor-pointer items-center gap-3 px-3.5 py-2.5 text-[13px]"
            >
              <input
                type="checkbox"
                checked={current.has(m.id)}
                onChange={() => toggle(m.id)}
                className="accent-[#e63757]"
              />
              <span className="min-w-0 flex-1 truncate font-mono text-[12.5px]">{m.email}</span>
              <span className="text-xs text-ink-soft">{m.status}</span>
            </label>
          ))}
        </div>
      )}
      <p className="mt-3 text-xs text-ink-soft">
        Unticking someone takes it away right away, from their inbox and their keys. Replies they
        already sent stay in the threads.
      </p>
      <ErrorNote error={save.error ?? people.error} />
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={() => save.mutate()} disabled={save.isPending || people.isLoading}>
          {save.isPending ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </Modal>
  );
}

const EVENTS = [
  'message.delivered',
  'message.deferred',
  'message.bounced',
  'message.failed',
  'message.rejected',
  'message.complained',
];

/* ── the checklist ─────────────────────────────────────────────────── */

/** now: yours to do (or Postey is checking it). warn: something failed.
 *  wait: needs an earlier step first. */
type StepState = 'done' | 'now' | 'warn' | 'wait';

interface SetupStep {
  key: string;
  lane: 'Sending' | 'Receiving';
  state: StepState;
  title: string;
  /** Postey's check, short, on the row itself. */
  status: string;
  /** Postey is actively checking (the status dot pulses). */
  live?: boolean;
  optional?: boolean;
  body?: ReactNode;
}

const DOT: Record<StepState, string> = {
  done: 'bg-ok',
  now: 'bg-warn',
  warn: 'bg-bad',
  wait: 'bg-line',
};

function Marker({ step, n }: { step: SetupStep; n: number | null }): ReactElement {
  const base =
    'grid h-6 w-6 shrink-0 place-items-center rounded-full font-mono text-[11px] font-bold';
  if (step.optional && step.state !== 'done')
    return <span className={`${base} border-[1.5px] border-dashed border-line`} />;
  if (step.state === 'done') return <span className={`${base} bg-ok-soft text-ok`}>✓</span>;
  if (step.state === 'warn') return <span className={`${base} bg-bad text-white`}>!</span>;
  return (
    <span
      className={`${base} border-[1.5px] ${
        step.state === 'now' ? 'border-warn text-warn' : 'border-line text-ink-soft'
      }`}
    >
      {n}
    </span>
  );
}

function Checklist({ steps }: { steps: SetupStep[] }): ReactElement {
  // Opens the first step that needs you until you pick one yourself.
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  const auto = steps.find((s) => s.body && (s.state === 'warn' || s.state === 'now'))?.key;
  const openKey = picked === undefined ? auto : picked;
  let n = 0;
  return (
    <ol className="overflow-hidden rounded-2xl border border-line-soft bg-card shadow-[0_1px_2px_rgba(30,25,18,0.04)]">
      {steps.map((s) => {
        const num = s.optional ? null : ++n;
        const open = openKey === s.key && Boolean(s.body);
        const head = (
          <>
            <Marker step={s} n={num} />
            <span className="grid min-w-0 flex-1 gap-0.5">
              <span
                className={`text-[13.5px] font-semibold leading-snug ${
                  s.state === 'done' || (s.optional && s.state === 'wait')
                    ? 'text-ink-soft'
                    : 'text-ink'
                }`}
              >
                {s.title}
              </span>
              <span className="text-xs text-ink-soft">
                {s.lane}
                {s.optional && ' · optional'}
              </span>
            </span>
            <span
              className={`flex shrink-0 items-center gap-1.5 text-right text-xs ${
                s.state === 'warn' ? 'text-bad' : 'text-ink-soft'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${DOT[s.state]} ${
                  s.live ? 'animate-pulse motion-reduce:animate-none' : ''
                }`}
              />
              <span className="hidden sm:inline">{s.status}</span>
            </span>
          </>
        );
        return (
          <li key={s.key} className="border-t border-line-soft first:border-t-0">
            {s.body ? (
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setPicked(open ? null : s.key)}
                className="flex w-full items-center gap-3.5 px-[18px] py-3.5 text-left transition hover:bg-paper/60"
              >
                {head}
                <ChevronDown
                  aria-hidden
                  className={`h-4 w-4 shrink-0 text-ink-soft transition ${open ? 'rotate-180' : ''}`}
                />
              </button>
            ) : (
              <div className="flex items-center gap-3.5 px-[18px] py-3.5 pr-[48px]">{head}</div>
            )}
            {open && (
              <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] justify-items-start gap-2.5 pb-4 pl-[56px] pr-[18px] text-[12.5px] leading-relaxed text-ink-soft">
                <span className="text-xs sm:hidden">{s.status}</span>
                {s.body}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** A one-line note under a step's instructions. */
const Note = ({ children }: { children: ReactNode }): ReactElement => (
  <span className="text-xs text-ink-soft">{children}</span>
);

/* ── what already works ────────────────────────────────────────────── */

function Section({
  title,
  intro,
  children,
  foot,
}: {
  title: string;
  intro: ReactNode;
  children?: ReactNode;
  foot?: ReactNode;
}): ReactElement {
  return (
    <section className="grid gap-2.5">
      <div className="grid gap-1">
        <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
        <p className="text-[12.5px] leading-normal text-ink-soft">{intro}</p>
      </div>
      {children && (
        <div className="rounded-2xl border border-line-soft bg-card px-[18px] shadow-[0_1px_2px_rgba(30,25,18,0.04)]">
          {children}
        </div>
      )}
      {foot && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-soft">
          {foot}
        </div>
      )}
    </section>
  );
}

function Facts({ rows }: { rows: [string, ReactNode][] }): ReactElement {
  return (
    <dl className="text-xs">
      {rows.map(([k, v]) => (
        <div
          key={k}
          className="flex items-center justify-between gap-3 border-t border-line-soft py-2.5 first:border-t-0"
        >
          <dt className="text-ink-soft">{k}</dt>
          <dd className="text-right font-mono text-[11px] text-ink">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const LinkButton = ({
  onClick,
  children,
}: {
  onClick: () => void;
  children: ReactNode;
}): ReactElement => (
  <button
    type="button"
    onClick={onClick}
    className="font-sans text-xs font-medium text-ink-soft underline underline-offset-[3px] hover:text-ink"
  >
    {children}
  </button>
);

function DefaultFrom({ d, onSaved }: { d: DomainRow; onSaved: () => void }): ReactElement {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(d.default_from ?? '');
  const save = useMutation({
    mutationFn: () => api.put(`/api/domains/${d.id}`, { default_from: value.trim() || null }),
    onSuccess: () => {
      setEditing(false);
      onSaved();
    },
  });
  if (!editing) {
    return (
      <span className="inline-flex items-center gap-2">
        {d.default_from ?? <span className="text-ink-soft">not set</span>}
        <LinkButton
          onClick={() => {
            setValue(d.default_from ?? '');
            setEditing(true);
          }}
        >
          {d.default_from ? 'change' : 'set'}
        </LinkButton>
      </span>
    );
  }
  return (
    <form
      className="flex items-center gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <input
        id="default-from"
        autoFocus
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={`Acme <hello@${d.name}>`}
        className="w-56 rounded-lg border border-line bg-card px-2 py-1 font-mono text-[11px] text-ink outline-none focus:border-accent"
      />
      <Button type="submit" variant="ghost" disabled={save.isPending}>
        Save
      </Button>
      <LinkButton onClick={() => setEditing(false)}>Cancel</LinkButton>
      <ErrorNote error={save.error} />
    </form>
  );
}

function TurnOffReceiving({ d, onDone }: { d: DomainRow; onDone: () => void }): ReactElement {
  const [open, setOpen] = useState(false);
  const footprint = useQuery({
    queryKey: ['receiving-footprint', d.id],
    queryFn: () =>
      api.get<{ addresses: number; messages: number }>(`/api/domains/${d.id}/receiving`),
    enabled: open,
  });
  const off = useMutation({
    mutationFn: () => api.delete(`/api/domains/${d.id}/receiving`),
    onSuccess: () => {
      setOpen(false);
      onDone();
    },
  });
  const f = footprint.data;
  return (
    <>
      <LinkButton onClick={() => setOpen(true)}>Turn off receiving</LinkButton>
      {open && (
        <ConfirmDialog
          title={`Turn off receiving for ${d.name}?`}
          sub="This cannot be undone."
          confirmLabel="Turn off receiving"
          // Unknown footprint (the count failed): assume there is mail to lose.
          confirmWord={(f && f.messages > 0) || footprint.error ? d.name : undefined}
          busy={off.isPending || (!f && !footprint.error)}
          onConfirm={() => off.mutate()}
          onCancel={() => {
            off.reset();
            setOpen(false);
          }}
        >
          <p className="text-[12.5px] leading-relaxed text-ink-soft">
            {f
              ? `Removes ${f.addresses} address${f.addresses === 1 ? '' : 'es'}${
                  f.messages > 0
                    ? ` and ${f.messages} stored email${f.messages === 1 ? '' : 's'}`
                    : ''
                }. `
              : 'Removes its addresses and their stored mail. '}
            Mail to any address @{d.name} is rejected from now on.
          </p>
          <p className="mt-2.5 text-[11.5px] leading-relaxed text-ink-soft">
            Nothing changes in Cloudflare. Email Routing and the catch-all stay as you set them;
            remove them there if nothing else uses them.
          </p>
          <ErrorNote error={off.error ?? footprint.error} />
        </ConfirmDialog>
      )}
    </>
  );
}

function SetUpReceiving({
  d,
  zone,
  onDone,
}: {
  d: DomainRow;
  zone: string;
  onDone: () => void;
}): ReactElement {
  const [local, setLocal] = useState('support');
  const create = useMutation({
    mutationFn: () =>
      api.post('/api/inbox/addresses', { domain_id: d.id, local_part: local.trim().toLowerCase() }),
    onSuccess: onDone,
  });
  const sub = zone !== d.name;
  return (
    <div className="grid gap-2.5 py-3.5">
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (local.trim()) create.mutate();
        }}
      >
        <span className="flex min-w-0 flex-1 items-center rounded-[10px] border border-line bg-card pr-3 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/15">
          <input
            id="receive-local-part"
            aria-label="Address"
            value={local}
            onChange={(e) => setLocal(e.target.value)}
            className="min-w-0 flex-1 bg-transparent px-3 py-1.5 font-mono text-[12.5px] text-ink outline-none"
          />
          <span className="shrink-0 font-mono text-[11px] text-ink-soft">@{d.name}</span>
        </span>
        <Button type="submit" variant="ghost" disabled={create.isPending || !local.trim()}>
          {create.isPending ? 'Setting up…' : 'Set up receiving'}
        </Button>
      </form>
      <p className="text-[11.5px] leading-normal text-ink-soft">
        Creates the address now, then adds two Cloudflare steps above.
        {sub
          ? ` ${zone}'s own mail isn't affected.`
          : ` Email Routing replaces ${d.name}'s MX records, so mail it gets elsewhere today moves to Cloudflare. A subdomain like mail.${d.name} avoids this.`}
      </p>
      <ErrorNote error={create.error} />
    </div>
  );
}

/* ── the steps, from the domain's state ────────────────────────────── */

interface StepInput {
  d: DomainRow;
  detail: SetupDetail;
  cf: CfLinks;
  me: string | undefined;
  addresses: AddressRow[];
  retry: { run: () => void; busy: boolean; error: unknown };
  test: { run: () => void; busy: boolean; error: unknown };
}

function buildSteps({ d, detail, cf, me, addresses, retry, test }: StepInput): SetupStep[] {
  const steps: SetupStep[] = [];
  const zone = detail.zone?.zone ?? d.zone_name ?? d.name;
  const sub = zone !== d.name;
  const label = sub ? d.name.slice(0, d.name.length - zone.length - 1) : null;
  const active = d.status === 'active';
  const r = d.receiving;
  const first = `${addresses[0]?.local_part ?? 'postey-probe'}@${d.name}`;
  const toWorker = json([{ type: 'worker', value: [cf.inbound ?? '<instance>-inbound'] }]);
  const catchAllCmd = `${CF} email-routing rules catch-all update -z ${zone} --matchers ${json([{ type: 'all' }])} --actions ${toWorker} --enabled`;
  const ruleCmd = (address: string): string =>
    `${CF} email-routing rules create -z ${zone} --matchers ${json([{ type: 'literal', field: 'to', value: address }])} --actions ${toWorker}`;
  const testButton = (again: boolean): ReactNode =>
    active && !testInFlight(d) ? (
      <Button variant="ghost" onClick={test.run} disabled={test.busy}>
        {test.busy ? 'Sending…' : again ? "I've fixed it · send another" : 'Send a test email'}
      </Button>
    ) : null;

  /* Sending: onboard */
  if (d.status === 'pending') {
    const dkim = d.dns_ready === true;
    const isRefused = refused(d);
    const found = detail.checks
      ? [detail.checks.spf, detail.checks.dkim, detail.checks.mx].filter(Boolean).length
      : null;
    const to = d.verify?.to ?? me ?? 'you';
    steps.push({
      key: 'sending',
      lane: 'Sending',
      state: isRefused || stopped(d) ? 'warn' : 'now',
      title: `Add ${d.name} to Email Sending`,
      status: isRefused
        ? 'Test send refused'
        : dkim
          ? `Sending a test email to ${to}`
          : stopped(d)
            ? 'Cloudflare stopped accepting sends'
            : found !== null
              ? `Looking for DKIM · ${found} of 3 records`
              : 'Looking for DKIM',
      live: !isRefused,
      body: (
        <>
          {stopped(d) && !dkim && (
            <Alert>
              Sending was on until Cloudflare refused a send from {d.name}: it's no longer in Email
              Sending for this account. Add it again and Postey turns sending back on by itself.
            </Alert>
          )}
          {!dkim && (
            <Ways
              dashboard={
                <>
                  <Clicks
                    items={[
                      <>
                        <Ui>Email Sending</Ui> › <Ui>+ Onboard Domain</Ui>
                      </>,
                      <>
                        <Ui>Zone</Ui>: <Val>{zone}</Val> ·{' '}
                        {label ? (
                          <>
                            <Ui>Subdomain</Ui>: <Val>{label}</Val>
                          </>
                        ) : (
                          <>
                            leave <Ui>Subdomain</Ui> blank
                          </>
                        )}
                      </>,
                      <>
                        <Ui>Continue</Ui>, then <Ui>Verify and activate</Ui>
                      </>,
                    ]}
                  />
                  <ExternalLink href={cf.sendingOnboard}>Open Email Sending</ExternalLink>
                </>
              }
              terminal={
                <Command
                  text={`${CF} email-sending subdomains create -z ${zone} --name ${d.name}`}
                />
              }
            />
          )}
          {isRefused ? (
            <>
              <Alert>
                The records exist, but this instance's Cloudflare account couldn't send from{' '}
                {d.name}
                {d.verify?.error ? ` (${d.verify.error})` : ''}. It's most likely onboarded in a
                different account. Add it in this one, then try again.
              </Alert>
              <Button variant="ghost" onClick={retry.run} disabled={retry.busy}>
                {retry.busy ? 'Sending…' : 'Try again'}
              </Button>
              <ErrorNote error={retry.error} />
            </>
          ) : (
            <Note>
              {dkim
                ? `The DKIM record is there. A test email to ${to} proves it's this account.`
                : `Once the DKIM record shows up, Postey emails ${to} a test to prove it's this account.`}
            </Note>
          )}
        </>
      ),
    });
  }

  /* Receiving: Email Routing, then the catch-all */
  if (r.state === 'setup' && d.status !== 'archived') {
    const mx = r.mx === true;
    const apexOff = sub && detail.zone !== null && !detail.zone.apex_routing;
    steps.push({
      key: 'routing',
      lane: 'Receiving',
      state: mx ? 'done' : 'now',
      title: sub
        ? `Add ${label} to Email Routing under ${zone}`
        : `Turn on Email Routing for ${d.name}`,
      status: mx ? 'MX records found' : `Looking for MX records`,
      live: !mx,
      body: mx ? undefined : (
        <>
          {sub && apexOff && (
            <Caution>
              {zone} isn't on Email Routing yet, so turn it on for {zone} first. That moves {zone}'s
              own MX records to Cloudflare; if {zone} gets mail somewhere else today, check with
              whoever runs it.
            </Caution>
          )}
          {!sub && (
            <Caution>
              This replaces {d.name}'s MX records. If {d.name} already receives mail somewhere else,
              that mail moves to Cloudflare.
            </Caution>
          )}
          <Ways
            dashboard={
              sub ? (
                <>
                  <Clicks
                    items={[
                      ...(apexOff
                        ? [
                            <>
                              <Ui>Email Routing</Ui> › <Ui>+ Onboard Domain</Ui> › <Val>{zone}</Val>{' '}
                              › <Ui>Verify and activate</Ui>
                            </>,
                          ]
                        : []),
                      <>
                        <Ui>Email Routing</Ui> › <Val>{zone}</Val> › <Ui>Settings</Ui>
                      </>,
                      <>
                        Under <Ui>Subdomains</Ui>, type <Val>{label}</Val> before <Val>.{zone}</Val>{' '}
                        › <Ui>Add</Ui>
                      </>,
                    ]}
                  />
                  <Note>Don't use Onboard Domain for {d.name}: it only lists whole zones.</Note>
                  <ExternalLink href={cf.zone(d.zone_id, 'settings')}>
                    Open {d.zone_id ? `${zone} settings` : 'Email Routing'}
                  </ExternalLink>
                </>
              ) : (
                <>
                  <Clicks
                    items={[
                      <>
                        <Ui>Email Routing</Ui> › <Ui>+ Onboard Domain</Ui>
                      </>,
                      <>
                        <Ui>Zone</Ui>: <Val>{d.name}</Val>
                      </>,
                      <>
                        <Ui>Continue</Ui>, then <Ui>Verify and activate</Ui>
                      </>,
                    ]}
                  />
                  <ExternalLink href={cf.routingOnboard}>Open Email Routing</ExternalLink>
                </>
              )
            }
            terminal={
              <>
                {apexOff && <Command text={`${CF} email-routing enable -z ${zone}`} />}
                <Command
                  text={
                    sub
                      ? `${CF} email-routing enable -z ${zone} --name ${d.name}`
                      : `${CF} email-routing enable -z ${d.name}`
                  }
                />
              </>
            }
          />
        </>
      ),
    });
  }

  if ((r.state === 'setup' || r.test_missing) && d.status !== 'archived') {
    const mx = r.mx === true;
    const missing = r.test_missing;
    const working = r.state === 'on';
    const to = r.test.to ?? first;
    steps.push({
      key: 'catch-all',
      lane: 'Receiving',
      state: missing ? 'warn' : mx ? 'now' : 'wait',
      title: working ? `Mail to ${d.name} isn't reaching Postey` : 'Point the catch-all at Postey',
      status: missing
        ? `Test email ${fmtWhen(r.test.sent_at)} didn't arrive`
        : testInFlight(d)
          ? 'Test email on its way'
          : !mx
            ? 'After Email Routing'
            : active
              ? `Waiting for mail to ${first}`
              : 'Test email waits for sending',
      live: testInFlight(d) || (mx && active && !missing),
      body: (
        <>
          {missing && (
            <Alert>
              The test email to {to} never reached <WorkerName name={cf.inbound} />. On {zone}'s
              routing rules the catch-all is off, set to Drop or Send to an email, or points at
              another Worker.
            </Alert>
          )}
          {sub && !working && (
            <Note>
              The catch-all covers every address in {zone}, so {zone}'s unmatched mail also comes
              here and is rejected. Explicit rules like hi@{zone} keep working.
            </Note>
          )}
          <Ways
            dashboard={
              <>
                <Clicks
                  items={[
                    <>
                      <Ui>Email Routing</Ui> › <Val>{zone}</Val> › <Ui>Routing rules</Ui> ›{' '}
                      <Ui>Catch-all</Ui> <Ui>⋯</Ui> › <Ui>Edit</Ui>
                    </>,
                    <>
                      <Ui>Send to a Worker</Ui> › <WorkerName name={cf.inbound} /> › <Ui>Save</Ui>,
                      and check the row reads <Ui>Active</Ui>
                    </>,
                  ]}
                />
                <ExternalLink href={cf.zone(d.zone_id, 'catch-all')}>
                  Open {d.zone_id ? 'the catch-all rule' : 'Email Routing'}
                </ExternalLink>
              </>
            }
            terminal={
              <>
                {missing && <Command text={`${CF} email-routing rules catch-all get -z ${zone}`} />}
                <Command text={catchAllCmd} />
              </>
            }
          />
          {mx && testButton(missing)}
          <ErrorNote error={test.error} />
          <Alternative label="Already using the catch-all? Add a rule per address instead">
            <Ways
              dashboard={
                <>
                  <Clicks
                    items={[
                      <>
                        <Ui>Routing rules</Ui> › <Ui>+ Create routing rule</Ui>
                      </>,
                      <>
                        <Ui>Email pattern</Ui>: <Val>{addresses[0]?.local_part ?? 'support'}</Val> @{' '}
                        <Val>{d.name}</Val> · <Ui>Send to a Worker</Ui> ›{' '}
                        <WorkerName name={cf.inbound} /> › <Ui>Save</Ui>
                      </>,
                    ]}
                  />
                  <ExternalLink href={cf.zone(d.zone_id, 'new-rule')}>
                    Create a routing rule
                  </ExternalLink>
                </>
              }
              terminal={
                <>
                  {(addresses.length ? addresses.map((a) => a.local_part) : ['support']).map(
                    (lp) => (
                      <Command key={lp} text={ruleCmd(`${lp}@${d.name}`)} />
                    )
                  )}
                </>
              }
            />
            <span>
              One rule per address, including ones you add later. Postey's test email goes to{' '}
              {first}, so that rule is enough to prove receiving.
            </span>
          </Alternative>
          {!working && !active && (
            <Note>Or send any email to {first} yourself. It counts the same.</Note>
          )}
        </>
      ),
    });
  }

  /* Delivery tracking (optional) */
  if (d.status !== 'archived' && d.events_seen !== true) {
    steps.push({
      key: 'events',
      lane: 'Sending',
      optional: true,
      state: 'wait',
      title: 'Delivery tracking',
      status: active ? 'No delivery events yet' : 'After sending is on',
      body: d.dns_ready ? (
        <>
          <span>Without it, email from {d.name} shows "sent" and never delivered or bounced.</span>
          <Ways
            dashboard={
              <>
                <Clicks
                  items={[
                    <>
                      <Ui>Queues</Ui> › <Val>{cf.queue ?? '…-events-queue'}</Val> ›{' '}
                      <Ui>Subscriptions</Ui> › <Ui>Subscribe to events</Ui>
                    </>,
                    <>
                      <Ui>Name</Ui>: anything, like <Val>postey-{d.name.replace(/\./g, '-')}</Val>
                    </>,
                    <>
                      <Ui>Source</Ui>: <Val>Email Service</Val> · <Ui>Email Service</Ui>:{' '}
                      <Val>{d.name}</Val>
                    </>,
                    <>
                      <Ui>Events</Ui>: select all six › <Ui>Create</Ui>
                    </>,
                  ]}
                />
                <ExternalLink href={cf.queues}>Open Queues</ExternalLink>
              </>
            }
            terminal={
              <>
                <Command
                  text={`${WRANGLER} queues subscription create ${cf.queue ?? '<instance>-events-queue'} --source email.sending --zone-id ${d.zone_id ?? '<zone id>'} --domain ${d.name} --events ${EVENTS.join(',')}`}
                />
                <Note>
                  This one uses wrangler (sign in with <Val>{WRANGLER} login</Val>): cf can't
                  subscribe a queue to Email Service events yet.
                  {!d.zone_id && " The zone ID is on the zone's Overview page in Cloudflare."}
                </Note>
              </>
            }
          />
        </>
      ) : undefined,
    });
  }

  return steps;
}

/** What changes when setup moves forward, for the poll's backoff. */
const progressSignature = (d: DomainRow): string =>
  [
    d.status,
    d.dns_ready,
    d.verify?.at,
    d.receiving.state,
    d.receiving.mx,
    d.receiving.test.sent_at,
    d.receiving.seen_at,
    d.address_count,
    d.events_seen,
  ].join('|');

const lanePill = (name: string, lane: Lane): Lane => ({
  ...lane,
  label: `${name} · ${lane.label}`,
});

/* ── page ──────────────────────────────────────────────────────────── */

function DomainPage(): ReactElement {
  const { id } = Route.useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const cf = cloudflare(useInstanceConfig());
  const via = useVia();
  const me = useQuery({
    queryKey: ['me'],
    queryFn: () => api.get<{ email: string }>('/api/me'),
    retry: false,
  });
  const allAddresses = useQuery({
    queryKey: ['inbox-addresses'],
    queryFn: () => api.get<AddressRow[]>('/api/inbox/addresses'),
  });
  const lastProgress = useRef({ sig: '', at: Date.now() });
  const detail = useQuery({
    queryKey: ['domain-setup', id],
    queryFn: () => api.get<SetupDetail>(`/api/domains/${id}/setup`),
    /* Fast while something is moving, then back off: a setup nobody is
     * working on shouldn't cost DNS lookups every 5 s forever. Coming back
     * to the tab refetches at once (see onVisible below). */
    refetchInterval: (q) => {
      const v = q.state.data?.domain;
      if (!v) return 5000;
      if (testInFlight(v)) return 5000;
      if (!v.in_setup) return false;
      const sig = progressSignature(v);
      if (sig !== lastProgress.current.sig) lastProgress.current = { sig, at: Date.now() };
      const quiet = Date.now() - lastProgress.current.at;
      return quiet < 2 * 60_000 ? 5000 : quiet < 10 * 60_000 ? 15_000 : 60_000;
    },
  });
  const refresh = (): void => {
    void qc.invalidateQueries({ queryKey: ['domain-setup', id] });
    void qc.invalidateQueries({ queryKey: ['domains'] });
    void qc.invalidateQueries({ queryKey: ['inbox-addresses'] });
  };
  const probe = useMutation({
    mutationFn: () => api.post(`/api/domains/${id}/receiving/test`),
    onSettled: refresh,
  });
  const retry = useMutation({
    mutationFn: () => api.post(`/api/domains/${id}/activate`),
    onSettled: refresh,
  });

  const d = detail.data?.domain;

  // Coming back from the Cloudflare tab with receiving unproven: send a
  // test email right away instead of waiting for the next scheduled one.
  const lastReturnProbe = useRef(0);
  useEffect(() => {
    const onVisible = (): void => {
      if (document.visibilityState !== 'visible' || !d) return;
      const due =
        d.status === 'active' &&
        d.receiving.state === 'setup' &&
        d.receiving.mx === true &&
        !testInFlight(d) &&
        Date.now() - (d.receiving.test.sent_at ?? 0) > 60_000 &&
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

  const back = (
    <Link
      to="/domains"
      className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-soft transition hover:text-ink"
    >
      <ArrowLeft className="h-3.5 w-3.5" /> Domains
    </Link>
  );

  if (!d || !detail.data) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        {back}
        <ErrorNote error={detail.error} />
        {!detail.error && (
          <div aria-busy className="space-y-3">
            <Skeleton className="h-6 w-56" />
            <Skeleton className="h-64 w-full rounded-2xl" />
          </div>
        )}
      </div>
    );
  }

  const zone = detail.data.zone;
  const zoneName = zone?.zone ?? d.zone_name ?? d.name;
  const r = d.receiving;
  const addresses = (allAddresses.data ?? []).filter((a) => a.domain_id === d.id);
  const steps = buildSteps({
    d,
    detail: detail.data,
    cf,
    me: me.data?.email,
    addresses,
    retry: { run: () => retry.mutate(), busy: retry.isPending, error: retry.error },
    test: { run: () => probe.mutate(), busy: probe.isPending, error: probe.error },
  });
  const left = steps.filter((s) => !s.optional && s.state !== 'done').length;

  const addressList = (
    <span className="flex flex-wrap justify-end gap-1.5">
      {addresses.map((a) =>
        a.private ? (
          <span
            key={a.id}
            title="A member's own mailbox: private to them"
            className="rounded-md bg-paper-deep px-2 py-0.5 font-mono text-[11px] text-ink-soft"
          >
            {a.local_part}@{d.name}
          </span>
        ) : (
          <Link
            key={a.id}
            to="/inbox"
            search={{ addr: a.id }}
            className="rounded-md bg-paper-deep px-2 py-0.5 font-mono text-[11px] text-ink hover:underline"
          >
            {a.local_part}@{d.name}
          </Link>
        )
      )}
    </span>
  );

  return (
    <div className="mx-auto max-w-3xl space-y-7">
      <div className="space-y-3.5">
        {back}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="break-all font-mono text-[22px] font-semibold tracking-tight text-ink">
              {d.name}
            </h1>
            <p className="mt-1.5 flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-ink-soft">
              <span>{zoneName !== d.name ? `Subdomain of ${zoneName}` : 'Zone apex'}</span>
              <span title={fmtTime(d.created_at)}>added {fmtWhen(d.created_at)}</span>
            </p>
          </div>
          <DomainActions
            d={d}
            onDone={(_, status) => {
              if (status === 'deleted') void navigate({ to: '/domains' });
            }}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <LaneChip lane={lanePill('Sending', sendingLane(d))} />
          <LaneChip lane={lanePill('Receiving', receivingLane(d))} />
        </div>
      </div>

      {zone && !zone.cloudflare_dns && (
        <Alert>
          {zoneName} isn't on Cloudflare DNS. Email Service only works for domains whose DNS is on
          Cloudflare, so none of the steps below can complete until the zone moves.
        </Alert>
      )}

      {steps.length > 0 && (
        <section className="grid gap-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="grid gap-0.5">
              <h2 className="text-[15px] font-semibold text-ink">
                {left === 0
                  ? 'Optional in Cloudflare'
                  : `${left} step${left === 1 ? '' : 's'} in Cloudflare`}
              </h2>
              <p className="text-[12.5px] text-ink-soft">
                {left > 1
                  ? 'Any order. Postey checks each one by itself while this page is open.'
                  : 'Postey checks it by itself while this page is open.'}
              </p>
            </div>
            <ViaSwitch />
          </div>
          {via === 'terminal' && (
            <p className="text-xs text-ink-soft">
              Sign in once with <Val>{CF} auth login</Val> · cf is Cloudflare's CLI, in beta
            </p>
          )}
          <Checklist steps={steps} />
        </section>
      )}

      {d.status !== 'pending' && (
        <Section
          title="Sending"
          intro={
            d.status === 'archived'
              ? `Archived. Sends from @${d.name} are refused until you unarchive it.`
              : `Your apps send from any address @${d.name} through the API and MCP.`
          }
        >
          <Facts
            rows={[
              ['Sending since', d.onboarded_at ? fmtTime(d.onboarded_at) : '-'],
              [
                'Proven by',
                d.verify?.ok
                  ? `test send to ${d.verify.to} accepted · ${fmtWhen(d.verify.at)}`
                  : 'before proof sends existed',
              ],
              ['Default from', <DefaultFrom key="from" d={d} onSaved={refresh} />],
              ...(d.events_seen ? [['Delivery tracking', 'on'] as [string, ReactNode]] : []),
            ]}
          />
        </Section>
      )}

      {r.state === 'off' ? (
        <Section
          title="Receiving"
          intro={`Mail to an address @${d.name} lands in Postey's inbox, threaded to what you sent. Apps read it through the API, a webhook or MCP.`}
        >
          <SetUpReceiving d={d} zone={zoneName} onDone={refresh} />
        </Section>
      ) : (
        <Section
          title="Receiving"
          intro={
            r.state === 'on'
              ? `Mail to these addresses lands in the inbox. Mail to any other address @${d.name} is rejected.`
              : `Mail to ${addresses.length > 1 ? 'these addresses' : 'this address'} reaches Postey once the steps above are done.`
          }
          foot={
            <>
              <span>Add or remove addresses in the inbox.</span>
              <TurnOffReceiving d={d} onDone={refresh} />
            </>
          }
        >
          <Facts
            rows={[
              ['Addresses', addressList],
              ...(r.state === 'on'
                ? [
                    ['Mail last reached Postey', fmtWhen(r.seen_at)] as [string, ReactNode],
                    [
                      'Check it still works',
                      testInFlight(d) ? (
                        `test email on its way · sent ${fmtWhen(r.test.sent_at)}`
                      ) : (
                        <LinkButton key="t" onClick={() => probe.mutate()}>
                          {probe.isPending ? 'sending…' : 'send a test email'}
                        </LinkButton>
                      ),
                    ] as [string, ReactNode],
                  ]
                : []),
            ]}
          />
        </Section>
      )}

      {r.state !== 'off' && addresses.length > 0 && <Mailboxes d={d} addresses={addresses} />}
    </div>
  );
}
