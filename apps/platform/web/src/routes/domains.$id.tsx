import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { api, fmtTime, fmtWhen } from '@/lib/api';
import {
  Alert,
  Alternative,
  Caution,
  Clicks,
  cloudflare,
  CF,
  Command,
  DomainActions,
  ExternalLink,
  LaneChip,
  stopped,
  testInFlight,
  receivingLane,
  refused,
  sendingLane,
  Ui,
  json,
  Val,
  Ways,
  WorkerName,
  WRANGLER,
  type CfLinks,
  type DomainRow,
} from '@/lib/domains';
import { useInstanceConfig } from '@/lib/instance';
import { Button, ConfirmDialog, ErrorNote, Skeleton } from '@/lib/ui';

/* A domain's page: one card per capability. Each card lists only the steps
 * you do in Cloudflare, with Postey's automatic checks under the step they
 * prove. The server moves setup along by itself (lib/domain-setup.ts); this
 * page polls it while anything is unfinished. */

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

const EVENTS = [
  'message.delivered',
  'message.deferred',
  'message.bounced',
  'message.failed',
  'message.rejected',
  'message.complained',
];

/* ── layout pieces ───────────────────────────────────────────────── */

type StepState = 'done' | 'now' | 'warn' | 'later';

function Step({
  n,
  state,
  title,
  optional,
  terminal,
  children,
}: {
  n: ReactNode;
  state: StepState;
  title: ReactNode;
  optional?: boolean;
  terminal?: boolean;
  children?: ReactNode;
}): ReactElement {
  return (
    <li className="grid grid-cols-[22px_minmax(0,1fr)] gap-2.5 border-t border-[#efe8dc] py-3.5 first:border-t-0">
      <span
        className={`grid h-[22px] w-[22px] place-items-center rounded-full font-mono text-[11px] font-bold ${
          state === 'done'
            ? 'bg-ok-soft text-ok'
            : state === 'now'
              ? 'bg-warn text-white'
              : state === 'warn'
                ? 'bg-bad text-white'
                : 'bg-paper-deep text-ink-soft'
        }`}
      >
        {state === 'done' ? '✓' : state === 'warn' ? '!' : n}
      </span>
      <div className="min-w-0">
        <p
          className={`flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-[13.5px] font-semibold leading-snug ${
            state === 'later' ? 'text-ink-soft' : 'text-ink'
          }`}
        >
          {title}
          <span
            className={`rounded-[5px] px-1.5 py-px font-mono text-[9.5px] font-bold uppercase tracking-[0.06em] ${
              terminal ? 'bg-paper-deep text-ink-soft' : 'bg-warn-soft text-warn'
            }`}
          >
            {terminal ? 'You · terminal' : 'You · Cloudflare'}
          </span>
          {optional && (
            <span className="font-mono text-[9.5px] font-bold uppercase tracking-[0.06em] text-ink-soft">
              optional
            </span>
          )}
        </p>
        {children && (
          <div className="mt-2 grid min-w-0 grid-cols-[minmax(0,1fr)] justify-items-start gap-2 text-[12px] leading-relaxed text-ink-soft">
            {children}
          </div>
        )}
      </div>
    </li>
  );
}

type CheckState = 'ok' | 'live' | 'bad' | 'wait';

function Checks({ children }: { children: ReactNode }): ReactElement {
  return (
    <div className="grid w-full gap-1 rounded-[10px] border border-line-soft bg-paper px-2.5 py-2">
      <span className="mb-0.5 font-mono text-[9.5px] font-bold uppercase tracking-[0.06em] text-ink-soft">
        Postey checks
      </span>
      {children}
    </div>
  );
}

function CheckLine({
  state,
  right,
  children,
}: {
  state: CheckState;
  right?: ReactNode;
  children: ReactNode;
}): ReactElement {
  return (
    <div
      className={`grid grid-cols-[14px_minmax(0,1fr)_auto] items-baseline gap-2 text-[11.5px] ${
        state === 'ok' ? 'text-ink' : state === 'bad' ? 'text-[#7a1f16]' : 'text-ink-soft'
      }`}
    >
      <span
        className={`inline-block h-2 w-2 translate-y-px rounded-full ${
          state === 'ok'
            ? 'bg-ok'
            : state === 'bad'
              ? 'bg-bad'
              : state === 'live'
                ? 'animate-pulse bg-warn motion-reduce:animate-none'
                : 'bg-line'
        }`}
      />
      <span>{children}</span>
      <span
        className={`whitespace-nowrap font-mono text-[10.5px] ${
          state === 'ok' ? 'text-ok' : state === 'bad' ? 'text-bad' : ''
        }`}
      >
        {right}
      </span>
    </div>
  );
}

function Card({
  title,
  lane,
  intro,
  children,
  foot,
}: {
  title: string;
  lane: ReactNode;
  intro: ReactNode;
  children: ReactNode;
  foot?: ReactNode;
}): ReactElement {
  return (
    <section className="overflow-hidden rounded-2xl border border-line-soft bg-card shadow-[0_1px_2px_rgba(30,25,18,0.04)]">
      <header className="grid gap-1.5 px-[18px] pb-3 pt-4">
        <div className="flex items-center justify-between gap-2.5">
          <h2 className="text-base font-semibold text-ink">{title}</h2>
          {lane}
        </div>
        {intro}
      </header>
      <div className="border-t border-line-soft px-[18px]">{children}</div>
      {foot && (
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line-soft bg-paper px-[18px] py-3 text-xs text-ink-soft">
          {foot}
        </footer>
      )}
    </section>
  );
}

const Intro = ({ children }: { children: ReactNode }): ReactElement => (
  <p className="text-[12.5px] leading-normal text-ink-soft">{children}</p>
);

function Facts({ rows }: { rows: [string, ReactNode][] }): ReactElement {
  return (
    <dl className="text-xs">
      {rows.map(([k, v]) => (
        <div
          key={k}
          className="flex items-center justify-between gap-3 border-t border-[#efe8dc] py-2.5 first:border-t-0"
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

/* ── Sending ─────────────────────────────────────────────────────── */

function DeliveryTracking({ d, cf }: { d: DomainRow; cf: CfLinks }): ReactElement {
  const done = d.events_seen === true;
  return (
    <Step n="+" state={done ? 'done' : 'later'} title="Delivery tracking" optional={!done}>
      {done ? (
        <span>Delivery events are arriving.</span>
      ) : !d.dns_ready ? (
        <span>Set this up once {d.name} is onboarded to Email Sending.</span>
      ) : (
        <>
          <span>Without it, email from {d.name} shows "sent" and never delivered or bounced.</span>
          <Ways
            login={WRANGLER}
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
                <span className="text-[11.5px] text-ink-soft">
                  This one uses wrangler: cf can't subscribe a queue to Email Service events yet.
                  {!d.zone_id && " The zone ID is on the zone's Overview page in Cloudflare."}
                </span>
              </>
            }
          />
        </>
      )}
    </Step>
  );
}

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

function SendingCard({
  d,
  detail,
  cf,
  me,
  onChange,
}: {
  d: DomainRow;
  detail: SetupDetail;
  cf: CfLinks;
  me: string | undefined;
  onChange: () => void;
}): ReactElement {
  const retry = useMutation({
    mutationFn: () => api.post(`/api/domains/${d.id}/activate`),
    onSettled: onChange,
  });
  const lane = sendingLane(d);
  const zone = detail.zone?.zone ?? d.zone_name ?? d.name;
  const label = zone !== d.name ? d.name.slice(0, d.name.length - zone.length - 1) : null;
  const to = d.verify?.to ?? me ?? 'you';

  if (d.status !== 'pending') {
    return (
      <Card
        title="Sending"
        lane={<LaneChip lane={lane} />}
        intro={
          <Intro>
            {d.status === 'archived'
              ? `Archived. Sends from @${d.name} are refused until you unarchive it.`
              : `Your apps send from any address @${d.name} through the API and MCP.`}
          </Intro>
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
            ['Default from', <DefaultFrom key="from" d={d} onSaved={onChange} />],
          ]}
        />
        {d.status === 'active' && (
          <ol className="border-t border-[#efe8dc]">
            <DeliveryTracking d={d} cf={cf} />
          </ol>
        )}
      </Card>
    );
  }

  const found = detail.checks
    ? [detail.checks.spf, detail.checks.dkim, detail.checks.mx].filter(Boolean).length
    : null;
  const dkim = d.dns_ready === true;
  const isRefused = refused(d);
  return (
    <Card
      title="Sending"
      lane={<LaneChip lane={lane} />}
      intro={<Intro>Lets your apps send from any address @{d.name} through the API and MCP.</Intro>}
    >
      <ol>
        <Step
          n={1}
          state={dkim ? (isRefused ? 'warn' : 'done') : 'now'}
          title={`Onboard ${d.name} to Email Sending`}
        >
          {!dkim && (
            <>
              {stopped(d) && (
                <Alert>
                  Sending was on until Cloudflare refused a send from {d.name}: it is no longer
                  onboarded to Email Sending in this account. Onboard it again and Postey turns
                  sending back on by itself.
                </Alert>
              )}
              <Ways
                dashboard={
                  <>
                    <Clicks
                      items={[
                        <>
                          <Ui>Email Sending</Ui> › <Ui>+ Onboard Domain</Ui>
                        </>,
                        <>
                          <Ui>Zone</Ui>: <Val>{zone}</Val>
                        </>,
                        label ? (
                          <>
                            <Ui>Subdomain</Ui>: <Val>{label}</Val>
                          </>
                        ) : (
                          <>
                            Leave <Ui>Subdomain</Ui> blank
                          </>
                        ),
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
            </>
          )}
          {isRefused && (
            <>
              <Alert>
                The records exist, but this instance's Cloudflare account couldn't send from{' '}
                {d.name}
                {d.verify?.error ? ` (${d.verify.error})` : ''}. It's most likely onboarded in a
                different account. Onboard it in this one, then try again.
              </Alert>
              <Button variant="ghost" onClick={() => retry.mutate()} disabled={retry.isPending}>
                {retry.isPending ? 'Sending…' : 'Try again'}
              </Button>
              <ErrorNote error={retry.error} />
            </>
          )}
          <Checks>
            <CheckLine
              state={dkim ? 'ok' : 'live'}
              right={dkim ? 'cf-bounce' : found !== null ? `${found} of 3 records` : undefined}
            >
              {dkim ? 'DKIM record found' : 'Looking for the DKIM record'}
            </CheckLine>
            <CheckLine
              state={isRefused ? 'bad' : dkim ? 'live' : 'wait'}
              right={isRefused ? fmtWhen(d.verify?.at) : dkim ? 'now' : undefined}
            >
              {isRefused
                ? `Test email to ${to} refused`
                : dkim
                  ? `Sending a test email to ${to}`
                  : "Then a test email to you proves it's this account"}
            </CheckLine>
          </Checks>
        </Step>
        <DeliveryTracking d={d} cf={cf} />
      </ol>
    </Card>
  );
}

/* ── Receiving ───────────────────────────────────────────────────── */

interface AddressRow {
  id: string;
  local_part: string;
  domain_id: string;
}

/** The receiving test email's line in a Postey checks box. */
function TestLine({ d, first }: { d: DomainRow; first: string }): ReactElement {
  const r = d.receiving;
  const to = r.test.to ?? first;
  if (d.status !== 'active') {
    return (
      <CheckLine state="wait" right="waits for sending">
        Postey sends a test email to {first}
      </CheckLine>
    );
  }
  if (r.test_missing) {
    return (
      <CheckLine state="bad" right={`sent ${fmtWhen(r.test.sent_at)}`}>
        Test email to {to} didn't arrive
      </CheckLine>
    );
  }
  if (testInFlight(d)) {
    return (
      <CheckLine state="live" right={`sent ${fmtWhen(r.test.sent_at)}`}>
        Test email to {to} on its way
      </CheckLine>
    );
  }
  return (
    <CheckLine state="wait">
      {r.mx
        ? `Postey sends a test email to ${first}`
        : `Postey sends a test email to ${first} once Email Routing is on`}
    </CheckLine>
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

function ReceivingCard({
  d,
  detail,
  cf,
  onChange,
}: {
  d: DomainRow;
  detail: SetupDetail;
  cf: CfLinks;
  onChange: () => void;
}): ReactElement {
  const [local, setLocal] = useState('support');
  const all = useQuery({
    queryKey: ['inbox-addresses'],
    queryFn: () => api.get<AddressRow[]>('/api/inbox/addresses'),
  });
  const create = useMutation({
    mutationFn: () =>
      api.post('/api/inbox/addresses', { domain_id: d.id, local_part: local.trim().toLowerCase() }),
    onSuccess: onChange,
  });
  const test = useMutation({
    mutationFn: () => api.post(`/api/domains/${d.id}/receiving/test`),
    onSettled: onChange,
  });

  const r = d.receiving;
  const lane = receivingLane(d);
  const zone = detail.zone?.zone ?? d.zone_name ?? d.name;
  const sub = zone !== d.name;
  const label = sub ? d.name.slice(0, d.name.length - zone.length - 1) : d.name;
  const active = d.status === 'active';
  const addresses = (all.data ?? []).filter((a) => a.domain_id === d.id);
  const first = `${addresses[0]?.local_part ?? 'postey-probe'}@${d.name}`;
  const apexOff = sub && detail.zone !== null && !detail.zone.apex_routing;
  const toWorker = json([{ type: 'worker', value: [cf.inbound ?? '<instance>-inbound'] }]);
  const catchAllCmd = `${CF} email-routing rules catch-all update -z ${zone} --matchers ${json([{ type: 'all' }])} --actions ${toWorker} --enabled`;
  const ruleCmd = (address: string): string =>
    `${CF} email-routing rules create -z ${zone} --matchers ${json([{ type: 'literal', field: 'to', value: address }])} --actions ${toWorker}`;

  const addressList = (
    <span className="flex flex-wrap gap-1.5">
      {addresses.map((a) => (
        <Link
          key={a.id}
          to="/inbox"
          search={{ addr: a.id }}
          className="rounded-md bg-paper-deep px-2 py-0.5 font-mono text-[12px] text-ink hover:underline"
        >
          {a.local_part}@{d.name}
        </Link>
      ))}
    </span>
  );

  if (r.state === 'off') {
    return (
      <Card
        title="Receiving"
        lane={<LaneChip lane={lane} />}
        intro={
          <Intro>
            Mail to an address @{d.name} lands in Postey's inbox, threaded to what you sent. Apps
            read it through the API, a webhook or MCP.
          </Intro>
        }
      >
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
            Creates the address now. Then two steps in Cloudflare:{' '}
            {sub
              ? `add ${label} to Email Routing under ${zone}`
              : `turn on Email Routing for ${d.name}`}
            , and point the catch-all at Postey.
            {sub && ` ${zone}'s own mail isn't affected.`}
          </p>
          {!sub && (
            <Caution>
              Email Routing replaces {d.name}'s MX records. If {d.name} gets mail somewhere else
              today, that mail moves to Cloudflare. A subdomain like mail.{d.name} avoids this.
            </Caution>
          )}
          <ErrorNote error={create.error} />
        </div>
      </Card>
    );
  }

  if (r.state === 'on') {
    return (
      <Card
        title="Receiving"
        lane={<LaneChip lane={lane} />}
        intro={
          <Intro>
            Mail to these addresses lands in the inbox. Mail to any other address @{d.name} is
            rejected.
          </Intro>
        }
        foot={
          <>
            <span>Add or remove addresses in the inbox.</span>
            <TurnOffReceiving d={d} onDone={onChange} />
          </>
        }
      >
        <Facts
          rows={[
            ['Addresses', addressList],
            ['Mail last reached Postey', fmtWhen(r.seen_at)],
          ]}
        />
        <div className="grid justify-items-start gap-2 border-t border-[#efe8dc] py-3 text-[12px] text-ink-soft">
          {r.test_missing ? (
            <>
              <Alert>
                The test email sent {fmtWhen(r.test.sent_at)} to {r.test.to} never reached Postey.
                Check that {zone}'s catch-all (or the rule for that address) still sends to{' '}
                <WorkerName name={cf.inbound} />.
              </Alert>
              <Ways
                dashboard={
                  <ExternalLink href={cf.zone(d.zone_id, 'catch-all')}>
                    Open {d.zone_id ? 'the catch-all rule' : 'Email Routing'}
                  </ExternalLink>
                }
                terminal={
                  <>
                    <span>See where the catch-all sends mail:</span>
                    <Command text={`${CF} email-routing rules catch-all get -z ${zone}`} />
                    <span>Point it back at Postey:</span>
                    <Command text={catchAllCmd} />
                  </>
                }
              />
              <Button
                variant="ghost"
                onClick={() => test.mutate()}
                disabled={test.isPending || !active}
              >
                {test.isPending ? 'Sending…' : 'Send another'}
              </Button>
            </>
          ) : testInFlight(d) ? (
            <CheckLine state="live" right={`sent ${fmtWhen(r.test.sent_at)}`}>
              Test email to {r.test.to} on its way
            </CheckLine>
          ) : (
            <span className="flex w-full flex-wrap items-center justify-between gap-2">
              <span>Changed something in Cloudflare? Check that mail still gets through.</span>
              <Button
                variant="ghost"
                onClick={() => test.mutate()}
                disabled={test.isPending || !active}
              >
                {test.isPending ? 'Sending…' : 'Send a test email'}
              </Button>
            </span>
          )}
          <ErrorNote error={test.error} />
        </div>
      </Card>
    );
  }

  const mx = r.mx === true;
  const missing = r.test_missing;

  return (
    <Card
      title="Receiving"
      lane={<LaneChip lane={lane} />}
      intro={
        <div className="grid gap-1.5">
          {addressList}
          <Intro>
            Mail to {addresses.length > 1 ? 'these addresses' : 'this address'} reaches Postey once
            the steps below are done.
          </Intro>
        </div>
      }
      foot={
        <>
          <span>
            Any email that reaches Postey for {d.name} proves it, including one you send yourself.
          </span>
          <TurnOffReceiving d={d} onDone={onChange} />
        </>
      }
    >
      <ol>
        <Step
          n={1}
          state={mx ? 'done' : 'now'}
          title={
            sub
              ? `Add ${label} to Email Routing under ${zone}`
              : `Turn on Email Routing for ${d.name}`
          }
        >
          {!mx &&
            (sub ? (
              <>
                {apexOff && (
                  <Caution>
                    {zone} isn't on Email Routing yet, so turn it on for {zone} first. That moves{' '}
                    {zone}'s own MX records to Cloudflare, so if {zone} gets mail somewhere else
                    today, check with whoever runs it first.
                  </Caution>
                )}
                <Ways
                  dashboard={
                    <>
                      <Clicks
                        items={[
                          ...(apexOff
                            ? [
                                <>
                                  <Ui>Email Routing</Ui> › <Ui>+ Onboard Domain</Ui> ›{' '}
                                  <Val>{zone}</Val> › <Ui>Continue</Ui>, then{' '}
                                  <Ui>Verify and activate</Ui>
                                </>,
                              ]
                            : []),
                          <>
                            <Ui>Email Routing</Ui> › <Val>{zone}</Val> › <Ui>Settings</Ui>
                          </>,
                          <>
                            Under <Ui>Subdomains</Ui>, type <Val>{label}</Val> in the field before{' '}
                            <Val>.{zone}</Val>
                          </>,
                          <Ui key="add">Add</Ui>,
                        ]}
                      />
                      <Caution>
                        Don't use Onboard Domain for {d.name}. Email Routing's onboarding only lists
                        whole zones and has no subdomain field.
                      </Caution>
                      <ExternalLink href={cf.zone(d.zone_id, 'settings')}>
                        Open {d.zone_id ? `${zone} settings` : 'Email Routing'}
                      </ExternalLink>
                    </>
                  }
                  terminal={
                    <>
                      {apexOff && <Command text={`${CF} email-routing enable -z ${zone}`} />}
                      <Command text={`${CF} email-routing enable -z ${zone} --name ${d.name}`} />
                    </>
                  }
                />
              </>
            ) : (
              <>
                <Caution>
                  This replaces {d.name}'s MX records. If {d.name} already receives mail somewhere
                  else, that mail moves to Cloudflare.
                </Caution>
                <Ways
                  dashboard={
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
                  }
                  terminal={<Command text={`${CF} email-routing enable -z ${d.name}`} />}
                />
              </>
            ))}
          <Checks>
            <CheckLine state={mx ? 'ok' : 'live'} right={mx ? 'found' : undefined}>
              {mx ? 'MX records point at Cloudflare' : `Looking for MX records on ${d.name}`}
            </CheckLine>
          </Checks>
        </Step>

        <Step
          n={2}
          state={missing ? 'warn' : mx ? 'now' : 'later'}
          title="Point the catch-all at Postey"
        >
          {missing && (
            <Alert>
              Cloudflare accepts mail for {d.name}, but the test email never reached{' '}
              <WorkerName name={cf.inbound} />. On {zone}'s Routing rules the catch-all is off, set
              to Drop or Send to an email, or points at another Worker.
            </Alert>
          )}
          {sub && (
            <Caution>
              The catch-all covers every address in {zone}, so {zone}'s unmatched mail also comes
              here and is rejected. Explicit rules like hi@{zone} keep working.
            </Caution>
          )}
          <Ways
            dashboard={
              <>
                <Clicks
                  items={[
                    <>
                      <Ui>Email Routing</Ui> › <Val>{zone}</Val> › <Ui>Routing rules</Ui>
                    </>,
                    <>
                      <Ui>Catch-all</Ui> row › <Ui>⋯</Ui> › <Ui>Edit</Ui>
                    </>,
                    <>
                      <Ui>Action</Ui>: <Val>Send to a Worker</Val> · <Ui>Destination</Ui>:{' '}
                      <WorkerName name={cf.inbound} /> › <Ui>Save</Ui>
                    </>,
                    <>
                      Check the row's <Ui>Status</Ui> switch reads <Ui>Active</Ui>
                    </>,
                  ]}
                />
                <ExternalLink href={cf.zone(d.zone_id, 'catch-all')}>
                  Open {d.zone_id ? 'the catch-all rule' : 'Email Routing'}
                </ExternalLink>
              </>
            }
            terminal={<Command text={catchAllCmd} />}
          />
          <span className="flex flex-wrap gap-2">
            {active && mx && !testInFlight(d) && (
              <Button variant="ghost" onClick={() => test.mutate()} disabled={test.isPending}>
                {test.isPending
                  ? 'Sending…'
                  : missing
                    ? "I've fixed it · send another"
                    : 'Send a test email'}
              </Button>
            )}
          </span>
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
                        <Val>{d.name}</Val>
                      </>,
                      <>
                        <Ui>Action</Ui>: <Val>Send to a Worker</Val> · <Ui>Destination</Ui>:{' '}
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
              One rule per address on this domain, including ones you add later. Postey's test email
              goes to {first}, so that rule is enough to prove receiving.
            </span>
          </Alternative>
          <Checks>
            <TestLine d={d} first={first} />
            {!active && (
              <CheckLine state="wait">
                Or send any email to {first} yourself. It counts the same.
              </CheckLine>
            )}
          </Checks>
          <ErrorNote error={test.error} />
        </Step>
      </ol>
    </Card>
  );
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

/* ── page ──────────────────────────────────────────────────────────── */

function DomainPage(): ReactElement {
  const { id } = Route.useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const cf = cloudflare(useInstanceConfig());
  const me = useQuery({
    queryKey: ['me'],
    queryFn: () => api.get<{ email: string }>('/api/me'),
    retry: false,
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
      <div className="mx-auto max-w-5xl space-y-4">
        {back}
        <ErrorNote error={detail.error} />
        {!detail.error && (
          <div aria-busy className="space-y-3">
            <Skeleton className="h-6 w-56" />
            <div className="grid gap-3.5 md:grid-cols-2">
              <Skeleton className="h-64 w-full rounded-2xl" />
              <Skeleton className="h-64 w-full rounded-2xl" />
            </div>
          </div>
        )}
      </div>
    );
  }

  const zone = detail.data.zone;
  const zoneName = zone?.zone ?? d.zone_name ?? d.name;
  const receiving = d.receiving.state === 'setup';
  const mine =
    (d.status === 'pending' && !d.dns_ready ? 1 : 0) +
    (receiving && d.receiving.mx !== true ? 1 : 0) +
    (receiving ? 1 : 0);

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      {back}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="break-all font-mono text-[22px] font-semibold tracking-tight text-ink">
            {d.name}
          </h1>
          <p className="mt-1.5 flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-ink-soft">
            {zone && (
              <span className={zone.cloudflare_dns ? '' : 'text-bad'}>
                <b className={zone.cloudflare_dns ? 'text-ok' : 'text-bad'}>
                  {zone.cloudflare_dns ? '✓' : '!'}
                </b>{' '}
                {zone.cloudflare_dns ? 'Cloudflare DNS' : 'not on Cloudflare DNS'}
              </span>
            )}
            <span>{zoneName !== d.name ? `subdomain of ${zoneName}` : 'zone apex'}</span>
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

      {zone && !zone.cloudflare_dns ? (
        <p className="rounded-[12px] bg-bad-soft px-3.5 py-2.5 text-[12.5px] text-[#7a1f16]">
          {zoneName} isn't on Cloudflare DNS. Email Service only works for domains whose DNS is on
          Cloudflare, so none of the steps below can complete until the zone moves.
        </p>
      ) : mine > 1 ? (
        <p className="rounded-[12px] bg-warn-soft px-3.5 py-2.5 text-[12.5px] leading-normal text-[#6b4a00]">
          <b className="text-warn">{mine} steps in Cloudflare, one visit.</b> Do them in any order.
          Postey checks every few seconds while this page is open, and in the background while the
          dashboard is.
        </p>
      ) : d.in_setup && !refused(d) && !stopped(d) && !d.receiving.test_missing ? (
        <p className="rounded-[12px] bg-paper-deep px-3.5 py-2.5 text-[12.5px] text-ink-soft">
          Postey checks every few seconds while this page is open, and in the background while the
          dashboard is. Nothing here needs a button.
        </p>
      ) : null}

      <div className="grid items-start gap-3.5 md:grid-cols-2">
        <SendingCard d={d} detail={detail.data} cf={cf} me={me.data?.email} onChange={refresh} />
        <ReceivingCard key={d.id} d={d} detail={detail.data} cf={cf} onChange={refresh} />
      </div>
    </div>
  );
}
