/**
 * The Sending card on a domain's page: where sending stands and, once it is
 * on, the facts about it and the default From address.
 */
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useMutation } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { api, fmtTime, fmtWhen } from '@/lib/api';
import { Sticker } from '@/lib/stickers';
import { ErrorNote } from '@/lib/ui';
import { sendingLane, type DomainRow } from './model';
import {
  Btn,
  Card,
  Columns,
  Facts,
  NextLinks,
  SideCard,
  TextBtn,
  Timeline,
  nextLinkClass,
} from '@/lib/kit';
import { LaneBadge } from './parts';
import type { StepContext } from './step-bodies';
import { StepList } from './StepList';
import type { SetupStep } from './steps';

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
      <span className="inline-flex flex-wrap items-center justify-end gap-x-2">
        {d.default_from ?? <span className="text-ink-soft">Not set</span>}
        <TextBtn
          accent
          onClick={() => {
            save.reset();
            setValue(d.default_from ?? '');
            setEditing(true);
          }}
        >
          {d.default_from ? 'Change' : 'Set'}
        </TextBtn>
      </span>
    );
  }
  return (
    <form
      className="flex flex-wrap items-center justify-end gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <input
        id="default-from"
        aria-label="Default from"
        autoFocus
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={`Acme <hello@${d.name}>`}
        className="h-8 w-60 max-w-full rounded-full border border-line bg-paper px-3 font-mono text-xs text-ink outline-none focus:border-accent focus:ring-2 focus:ring-accent/15"
      />
      <Btn type="submit" variant="secondary" size="sm" disabled={save.isPending}>
        {save.isPending ? 'Saving…' : 'Save'}
      </Btn>
      <Btn variant="ghost" size="sm" onClick={() => setEditing(false)}>
        Cancel
      </Btn>
      <div className="basis-full">
        <ErrorNote error={save.error} />
      </div>
    </form>
  );
}

/** True from the moment `on` flips from false to true during this visit. */
export function useJustTurnedOn(on: boolean): boolean {
  const was = useRef(on);
  const [just, setJust] = useState(false);
  useEffect(() => {
    if (on && !was.current) setJust(true);
    was.current = on;
  }, [on]);
  return just && on;
}

export function Sending({
  d,
  steps,
  ctx,
  onChanged,
}: {
  d: DomainRow;
  /** The Sending steps this domain still has. */
  steps: SetupStep[];
  ctx: StepContext;
  onChanged: () => void;
}): ReactElement {
  const active = d.status === 'active';
  const justOn = useJustTurnedOn(active);
  const [tracking, setTracking] = useState(false);
  const setup = steps.filter((s) => !s.optional);
  const events = steps.filter((s) => s.key === 'events');

  const main = (
    <Card className="flex flex-col gap-3.5 px-6 py-5">
      <div className="flex items-center gap-2.5">
        <Sticker name="emails" className="h-6 w-6 shrink-0" />
        <h2 className="flex-1 text-[16px] font-semibold tracking-[-0.015em] text-ink">Sending</h2>
        <LaneBadge lane={sendingLane(d)} />
      </div>

      {justOn && (
        <p role="status" className="rounded-[11px] bg-ok-soft px-3.5 py-2.5 text-[13px] text-ok">
          <b className="font-semibold">Sending is on.</b> Cloudflare accepted a test email from{' '}
          {d.name}
          {d.verify?.to ? `, sent to ${d.verify.to}` : ''}.
        </p>
      )}

      <p className="text-[13.5px] leading-relaxed text-ink-soft">
        {d.status === 'archived'
          ? `Archived. Sends from @${d.name} are refused until you unarchive it.`
          : active
            ? `Your apps send from any address @${d.name} through the API and MCP.`
            : `One step in Cloudflare, then your apps send from any address @${d.name} through the API and MCP.`}
      </p>

      {setup.length > 0 && <StepList steps={setup} ctx={ctx} />}

      {d.status !== 'pending' && (
        <Facts
          rows={[
            [
              'Sending since',
              <span title={fmtTime(d.onboarded_at)}>{fmtWhen(d.onboarded_at)}</span>,
            ],
            [
              'Proven by',
              d.verify?.ok
                ? `Test send to ${d.verify.to} accepted · ${fmtWhen(d.verify.at)}`
                : 'Set up before test sends existed',
            ],
            ['Default from', <DefaultFrom d={d} onSaved={onChanged} />],
            ...(active
              ? ([
                  [
                    'Delivery tracking',
                    d.events_seen ? (
                      'On'
                    ) : (
                      <span className="inline-flex flex-wrap items-center justify-end gap-x-2">
                        <span className="text-ink-soft">
                          Off · emails show &quot;sent&quot; only
                        </span>
                        <TextBtn accent onClick={() => setTracking((t) => !t)}>
                          {tracking ? 'Hide' : 'Set up'}
                        </TextBtn>
                      </span>
                    ),
                  ],
                ] as [string, ReactNode][])
              : []),
          ]}
        />
      )}

      {tracking && events.length > 0 && (
        <StepList steps={events} ctx={ctx} label="Delivery tracking · optional" />
      )}
    </Card>
  );

  const to = d.verify?.to ?? ctx.me ?? 'you';
  const side =
    d.status === 'pending' ? (
      <SideCard title="What happens next">
        <Timeline
          at={d.dns_ready ? 1 : 0}
          items={[
            {
              title: 'You add it in Cloudflare',
              text: `One visit to Email Sending, or one command.`,
            },
            {
              title: 'Postey sends a test email',
              text: `To ${to}, to prove ${d.name} is in this Cloudflare account.`,
            },
            {
              title: 'Sending turns on',
              text: `Your apps can send from any address @${d.name}.`,
            },
          ]}
        />
      </SideCard>
    ) : active ? (
      <SideCard title="Start sending">
        <NextLinks>
          <Link to="/keys" className={nextLinkClass}>
            Create an API key <ArrowRight aria-hidden className="h-3.5 w-3.5" />
          </Link>
          <Link to="/mcp" className={nextLinkClass}>
            Connect an AI client <ArrowRight aria-hidden className="h-3.5 w-3.5" />
          </Link>
          <Link to="/emails" className={nextLinkClass}>
            See sent emails <ArrowRight aria-hidden className="h-3.5 w-3.5" />
          </Link>
        </NextLinks>
      </SideCard>
    ) : (
      <SideCard title="Archived">
        <p className="text-[13px] leading-relaxed text-ink-soft">
          The email history, keys and templates are kept. Unarchive from the top of this page to
          send from {d.name} again.
        </p>
      </SideCard>
    );

  return <Columns main={main} side={side} />;
}
