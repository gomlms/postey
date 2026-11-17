/**
 * The Receiving card on a domain's page. Receiving is on when the domain
 * has inbox addresses: off shows the form that creates the first one, and
 * after that the card lists the addresses and what Postey knows about them.
 */
import { useState, type ReactElement } from 'react';
import { Link } from '@tanstack/react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { api, fmtTime, fmtWhen } from '@/lib/api';
import { Sticker } from '@/lib/stickers';
import { ConfirmDialog, ErrorNote } from '@/lib/ui';
import {
  addressCount,
  placeOf,
  receivingLane,
  testInFlight,
  type AddressRow,
  type DomainRow,
  type ZoneInfo,
} from './model';
import {
  Btn,
  Card,
  Columns,
  DOT_GRID,
  Facts,
  NextLinks,
  SideCard,
  TextBtn,
  Timeline,
  nextLinkClass,
} from '@/lib/kit';
import { LaneBadge } from './parts';
import { useJustTurnedOn } from './Sending';
import type { StepContext } from './step-bodies';
import { StepList } from './StepList';
import type { SetupStep } from './steps';

/* ── off: create the first address ─────────────────────────────────── */

function SetUpReceiving({
  d,
  zone,
  onDone,
}: {
  d: DomainRow;
  zone: ZoneInfo | null;
  onDone: () => void;
}): ReactElement {
  const [local, setLocal] = useState('support');
  const create = useMutation({
    mutationFn: () =>
      api.post('/api/inbox/addresses', { domain_id: d.id, local_part: local.trim().toLowerCase() }),
    onSuccess: onDone,
  });
  const place = placeOf(d, zone);
  return (
    <>
      <div
        style={DOT_GRID}
        className="flex flex-col items-center rounded-[14px] border border-dashed border-line px-6 pb-[26px] pt-7 text-center"
      >
        <p className="text-[15px] font-semibold tracking-[-0.015em] text-ink">
          Receive mail at {d.name}
        </p>
        <p className="mt-1.5 max-w-[400px] text-[13px] leading-relaxed text-ink-soft">
          Mail to an address here lands in Postey&apos;s inbox, threaded to what you sent. Apps read
          it through the API, a webhook or MCP.
        </p>
        <form
          className="mt-[18px] flex w-full max-w-[440px] flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (local.trim()) create.mutate();
          }}
        >
          <span className="flex h-10 min-w-0 flex-[1_1_220px] items-center rounded-full border border-line bg-card px-3.5 font-mono text-[13px] focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/15">
            <input
              id="receive-local-part"
              aria-label="First address"
              value={local}
              onChange={(e) => setLocal(e.target.value)}
              className="min-w-0 flex-1 bg-transparent text-ink outline-none"
            />
            <span className="shrink-0 text-ink-soft">@{d.name}</span>
          </span>
          <Btn type="submit" className="h-10" disabled={create.isPending || !local.trim()}>
            {create.isPending ? 'Setting up…' : 'Set up receiving'}
          </Btn>
        </form>
      </div>
      <p className="text-[12.5px] leading-relaxed text-ink-soft">
        Creates the address now, then shows two Cloudflare steps here.
        {place.sub
          ? ` ${place.zone}'s own mail isn't affected.`
          : ` Email Routing replaces ${d.name}'s MX records, so mail it gets elsewhere today moves to Cloudflare. A subdomain like mail.${d.name} avoids this.`}
      </p>
      <ErrorNote error={create.error} />
    </>
  );
}

/* ── turning it off ────────────────────────────────────────────────── */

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
      <TextBtn onClick={() => setOpen(true)}>Turn off receiving</TextBtn>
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

/* ── the card ──────────────────────────────────────────────────────── */

export function Receiving({
  d,
  zone,
  addresses,
  steps,
  ctx,
  switcher,
  onMailboxes,
  onChanged,
}: {
  d: DomainRow;
  zone: ZoneInfo | null;
  addresses: AddressRow[];
  /** The Receiving steps this domain still has. */
  steps: SetupStep[];
  ctx: StepContext;
  /** This card shows the page's Dashboard / Terminal switch. */
  switcher: boolean;
  /** Go to the Mailboxes tab. */
  onMailboxes: () => void;
  onChanged: () => void;
}): ReactElement {
  const r = d.receiving;
  const test = ctx.test;
  const justOn = useJustTurnedOn(r.state === 'on');
  const archived = d.status === 'archived';
  const left = steps.filter((s) => s.state !== 'done').length;

  const main = (
    <Card className="flex flex-col gap-3.5 px-6 py-5">
      <div className="flex items-center gap-2.5">
        <Sticker name="inbox" className="h-6 w-6 shrink-0" />
        <h2 className="flex-1 text-[16px] font-semibold tracking-[-0.015em] text-ink">Receiving</h2>
        <LaneBadge lane={receivingLane(d)} />
      </div>

      {r.state === 'off' && archived ? (
        // The setup steps only run for a domain that isn't archived.
        <p className="text-[13.5px] leading-relaxed text-ink-soft">
          Off. Unarchive {d.name} to set up receiving.
        </p>
      ) : r.state === 'off' ? (
        <SetUpReceiving d={d} zone={zone} onDone={onChanged} />
      ) : (
        <>
          {justOn && (
            <p
              role="status"
              className="rounded-[11px] bg-ok-soft px-3.5 py-2.5 text-[13px] text-ok"
            >
              <b className="font-semibold">Receiving is on.</b> Mail for {d.name} just reached
              Postey.
            </p>
          )}

          <p className="text-[13.5px] leading-relaxed text-ink-soft">
            {r.state === 'on'
              ? `Mail to these addresses lands in the inbox. Mail to any other address @${d.name} is rejected.`
              : archived
                ? `Receiving isn't finished. Unarchive ${d.name} to see the Cloudflare steps that are left.`
                : `${left === 1 ? 'One step' : 'Two steps'} in Cloudflare, then mail to ${
                    addresses.length > 1 ? 'these addresses' : 'this address'
                  } lands in the inbox.`}
          </p>

          {steps.length > 0 && <StepList steps={steps} ctx={ctx} switcher={switcher} />}

          <button
            type="button"
            onClick={onMailboxes}
            className="flex items-center justify-between gap-3 rounded-xl border border-line-soft bg-paper px-4 py-3 text-left transition hover:border-line"
          >
            <span className="min-w-0">
              <span className="block text-[13px] font-semibold text-ink">
                {addressCount(addresses.length)}
              </span>
              <span className="mt-0.5 block truncate font-mono text-xs text-ink-soft">
                {addresses.map((a) => `${a.local_part}@`).join('  ')}
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-1.5 text-[12.5px] font-semibold text-accent-deep">
              Mailboxes <ArrowRight aria-hidden className="h-3.5 w-3.5" />
            </span>
          </button>

          {r.state === 'on' && (
            <>
              <Facts
                rows={[
                  [
                    'Mail last reached Postey',
                    <span title={fmtTime(r.seen_at)}>{fmtWhen(r.seen_at)}</span>,
                  ],
                  [
                    'Check it still works',
                    testInFlight(d) ? (
                      `Test email on its way · sent ${fmtWhen(r.test.sent_at)}`
                    ) : d.status === 'active' ? (
                      <TextBtn accent onClick={test.run}>
                        {test.busy ? 'Sending…' : 'Send a test email'}
                      </TextBtn>
                    ) : (
                      // The test email is a send from the domain itself.
                      <span className="text-ink-soft">Needs sending on</span>
                    ),
                  ],
                ]}
              />
              {/* While the fix-it step is showing, it carries the error. */}
              {steps.length === 0 && <ErrorNote error={test.error} />}
            </>
          )}

          <div className="flex justify-end border-t border-paper-deep pt-3 text-[12.5px]">
            <TurnOffReceiving d={d} onDone={onChanged} />
          </div>
        </>
      )}
    </Card>
  );

  const mx = r.mx === true;
  const side =
    r.state === 'setup' && !archived ? (
      <SideCard title="What happens next">
        <Timeline
          at={mx ? 1 : 0}
          items={[
            {
              title: 'You turn on Email Routing',
              text: `Cloudflare starts accepting mail for ${d.name}.`,
            },
            {
              title: 'You point the catch-all at Postey',
              text: 'Cloudflare hands that mail to this instance.',
            },
            {
              title: 'Receiving turns on',
              text: 'As soon as any mail arrives. Postey sends a test email to make that happen.',
            },
          ]}
        />
      </SideCard>
    ) : (
      <SideCard title="How receiving works">
        <ul className="grid gap-3 text-[13px] leading-relaxed text-ink-soft">
          <li>
            <b className="font-semibold text-ink">Mail to your addresses</b> lands in the inbox,
            threaded to what you sent.
          </li>
          <li>
            <b className="font-semibold text-ink">Mail to any other address</b> @{d.name} is
            rejected.
          </li>
          <li>
            <b className="font-semibold text-ink">Apps and agents</b> read it through the API, a
            webhook or MCP.
          </li>
        </ul>
        {r.state === 'on' && (
          <NextLinks>
            <Link to="/inbox" className={`${nextLinkClass} mt-3.5 !border-t`}>
              Open the inbox <ArrowRight aria-hidden className="h-3.5 w-3.5" />
            </Link>
          </NextLinks>
        )}
      </SideCard>
    );

  return <Columns main={main} side={side} />;
}
