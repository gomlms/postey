/**
 * What each setup step tells the person to do: the click path in the
 * Cloudflare dashboard, or the command to paste, plus what Postey does once
 * it is done. One component per step; steps.ts decides which ones exist.
 */
import type { ReactElement } from 'react';
import { ErrorNote } from '@/lib/ui';
import { commands, type Cloudflare } from './cloudflare';
import {
  placeOf,
  refused,
  stopped,
  testInFlight,
  type AddressRow,
  type SetupDetail,
} from './model';
import { Btn, OpenLink } from '@/lib/kit';
import { Alternative, Callout, Clicks, Command, Note, Ui, Val, Ways, WorkerName } from './parts';
import { firstAddress, type StepKey } from './steps';

interface Action {
  run: () => void;
  busy: boolean;
  error: unknown;
}

export interface StepContext {
  detail: SetupDetail;
  cf: Cloudflare;
  /** The signed-in person's email: sending's test email goes to it. */
  me: string | undefined;
  /** This domain's inbox addresses. */
  addresses: AddressRow[];
  /** Try the sending test email again. */
  retry: Action;
  /** Send a receiving test email now. */
  test: Action;
}

export function StepBody({ step, ctx }: { step: StepKey; ctx: StepContext }): ReactElement {
  const Body = BODIES[step];
  return (
    <div className="grid gap-3.5">
      <Body {...ctx} />
    </div>
  );
}

/* ── Sending: add the domain to Email Sending ──────────────────────── */

function SendingBody({ detail, cf, me, retry }: StepContext): ReactElement {
  const d = detail.domain;
  const { zone, label } = placeOf(d, detail.zone);
  const dkim = d.dns_ready === true;
  const to = d.verify?.to ?? me ?? 'you';
  return (
    <>
      {stopped(d) && !dkim && (
        <Callout tone="alert">
          Sending was on until Cloudflare refused a send from {d.name}: it&apos;s no longer in Email
          Sending for this account. Add it again and Postey turns sending back on by itself.
        </Callout>
      )}
      {!dkim && (
        <Ways
          dashboard={
            <>
              <Clicks
                items={[
                  <>
                    Open <Ui>Email Sending</Ui> and choose <Ui>+ Onboard Domain</Ui>.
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
                    Choose <Ui>Continue</Ui>, then <Ui>Verify and activate</Ui>.
                  </>,
                ]}
              />
              <OpenLink href={cf.sendingOnboard}>Open Email Sending</OpenLink>
            </>
          }
          terminal={<Command text={commands.sendingOnboard(zone, d.name)} />}
        />
      )}
      {refused(d) ? (
        <>
          <Callout tone="alert">
            The records exist, but this instance&apos;s Cloudflare account couldn&apos;t send from{' '}
            {d.name}
            {d.verify?.error ? ` (${d.verify.error})` : ''}. It&apos;s most likely in Email Sending
            on a different account. Add it in this one, then try again.
          </Callout>
          <Btn
            variant="secondary"
            size="sm"
            className="w-fit"
            onClick={retry.run}
            disabled={retry.busy}
          >
            {retry.busy ? 'Sending…' : 'Try again'}
          </Btn>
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
  );
}

/* ── Receiving: turn on Email Routing ──────────────────────────────── */

function RoutingBody({ detail, cf }: StepContext): ReactElement {
  const d = detail.domain;
  const { zone, sub, label } = placeOf(d, detail.zone);
  // A subdomain can only be added once its zone is on Email Routing.
  const apexOff = sub && detail.zone !== null && !detail.zone.apex_routing;
  return (
    <>
      {sub && apexOff && (
        <Callout tone="caution">
          {zone} isn&apos;t on Email Routing yet, so turn it on for {zone} first. That moves {zone}
          &apos;s own MX records to Cloudflare; if {zone} gets mail somewhere else today, check with
          whoever runs it.
        </Callout>
      )}
      {!sub && (
        <Callout tone="caution">
          This replaces {d.name}&apos;s MX records. If {d.name} already receives mail somewhere
          else, that mail moves to Cloudflare.
        </Callout>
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
                          <Ui>Email Routing</Ui> › <Ui>+ Onboard Domain</Ui> › <Val>{zone}</Val> ›{' '}
                          <Ui>Verify and activate</Ui>
                        </>,
                      ]
                    : []),
                  <>
                    <Ui>Email Routing</Ui> › <Val>{zone}</Val> › <Ui>Settings</Ui>
                  </>,
                  <>
                    Under <Ui>Subdomains</Ui>, type <Val>{label}</Val> before <Val>.{zone}</Val> ›{' '}
                    <Ui>Add</Ui>
                  </>,
                ]}
              />
              <Note>Don&apos;t use Onboard Domain for {d.name}: it only lists whole zones.</Note>
              <OpenLink href={cf.zone(d.zone_id, 'settings')}>
                Open {d.zone_id ? `${zone} settings` : 'Email Routing'}
              </OpenLink>
            </>
          ) : (
            <>
              <Clicks
                items={[
                  <>
                    Open <Ui>Email Routing</Ui> and choose <Ui>+ Onboard Domain</Ui>.
                  </>,
                  <>
                    <Ui>Zone</Ui>: <Val>{d.name}</Val>
                  </>,
                  <>
                    Choose <Ui>Continue</Ui>, then <Ui>Verify and activate</Ui>.
                  </>,
                ]}
              />
              <OpenLink href={cf.routingOnboard}>Open Email Routing</OpenLink>
            </>
          )
        }
        terminal={
          <>
            {apexOff && <Command text={commands.routingEnable(zone)} />}
            <Command text={commands.routingEnable(zone, sub ? d.name : undefined)} />
          </>
        }
      />
    </>
  );
}

/* ── Receiving: send the zone's mail to Postey ─────────────────────── */

function CatchAllBody({ detail, cf, addresses, test }: StepContext): ReactElement {
  const d = detail.domain;
  const { zone, sub } = placeOf(d, detail.zone);
  const r = d.receiving;
  const active = d.status === 'active';
  const mx = r.mx === true;
  const missing = r.test_missing;
  const working = r.state === 'on';
  const first = firstAddress(d, addresses);
  const locals = addresses.length ? addresses.map((a) => a.local_part) : ['support'];
  return (
    <>
      {missing && (
        <Callout tone="alert">
          The test email to {r.test.to ?? first} never reached <WorkerName name={cf.inbound} />. On{' '}
          {zone}&apos;s routing rules the catch-all is off, set to Drop or Send to an email, or
          points at another Worker.
        </Callout>
      )}
      {sub && !working && (
        <Note>
          The catch-all covers every address in {zone}, so {zone}&apos;s unmatched mail also comes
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
                  <Ui>Send to a Worker</Ui> › <WorkerName name={cf.inbound} /> › <Ui>Save</Ui>, and
                  check the row reads <Ui>Active</Ui>
                </>,
              ]}
            />
            <OpenLink href={cf.zone(d.zone_id, 'catch-all')}>
              Open {d.zone_id ? 'the catch-all rule' : 'Email Routing'}
            </OpenLink>
          </>
        }
        terminal={
          <>
            {missing && <Command text={commands.catchAllGet(zone)} />}
            <Command text={commands.catchAllToWorker(zone, cf.inbound)} />
          </>
        }
      />
      {mx && active && !testInFlight(d) && (
        <Btn
          variant="secondary"
          size="sm"
          className="w-fit"
          onClick={test.run}
          disabled={test.busy}
        >
          {test.busy ? 'Sending…' : missing ? "I've fixed it · send another" : 'Send a test email'}
        </Btn>
      )}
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
                    <Ui>Email pattern</Ui>: <Val>{locals[0]}</Val> @ <Val>{d.name}</Val> ·{' '}
                    <Ui>Send to a Worker</Ui> › <WorkerName name={cf.inbound} /> › <Ui>Save</Ui>
                  </>,
                ]}
              />
              <OpenLink href={cf.zone(d.zone_id, 'new-rule')}>Create a routing rule</OpenLink>
            </>
          }
          terminal={
            <>
              {locals.map((lp) => (
                <Command
                  key={lp}
                  text={commands.ruleToWorker(zone, `${lp}@${d.name}`, cf.inbound)}
                />
              ))}
            </>
          }
        />
        <Note>
          One rule per address, including ones you add later. Postey&apos;s test email goes to{' '}
          {first}, so that rule is enough to prove receiving.
        </Note>
      </Alternative>
      {!working && !active && (
        <Note>Or send any email to {first} yourself. It counts the same.</Note>
      )}
    </>
  );
}

/* ── Sending: delivery tracking (optional) ─────────────────────────── */

function EventsBody({ detail, cf }: StepContext): ReactElement {
  const d = detail.domain;
  const { zone } = placeOf(d, detail.zone);
  const queue = cf.queue ?? '…-events-queue';
  return (
    <>
      <Note>
        Without it, email from {d.name} shows &quot;sent&quot; and never delivered or bounced.
      </Note>
      <Ways
        dashboard={
          <>
            <Clicks
              items={[
                <>
                  <Ui>Queues</Ui> › <Val>{queue}</Val> › <Ui>Subscriptions</Ui> ›{' '}
                  <Ui>Subscribe to events</Ui>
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
            <OpenLink href={cf.queues}>Open Queues</OpenLink>
          </>
        }
        terminal={
          <>
            <Note>
              First, find the ID of <Val>{queue}</Val>:
            </Note>
            <Command text={commands.queuesList} />
            {!d.zone_id && (
              <>
                <Note>And the ID of the zone {zone}:</Note>
                <Command text={commands.zoneId(zone)} />
              </>
            )}
            <Note>
              Then subscribe the queue, with <Val>QUEUE_ID</Val>
              {!d.zone_id && (
                <>
                  {' '}
                  and <Val>ZONE_ID</Val>
                </>
              )}{' '}
              replaced:
            </Note>
            <Command text={commands.deliveryEvents(d.name, d.zone_id)} />
          </>
        }
      />
    </>
  );
}

const BODIES: Record<StepKey, (ctx: StepContext) => ReactElement> = {
  sending: SendingBody,
  routing: RoutingBody,
  'catch-all': CatchAllBody,
  events: EventsBody,
};
