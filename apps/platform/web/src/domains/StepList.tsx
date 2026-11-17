/**
 * The Cloudflare steps one capability still needs, shown inside its card.
 * A single step is simply laid out; several are rows that open one at a
 * time, starting with the first that needs the person. Every step ends
 * with what Postey is checking, so nobody wonders whether to refresh.
 */
import { useState, type ReactElement } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { cfLogin } from './cloudflare';
import { Label } from '@/lib/kit';
import { Val, ViaSwitch, useVia } from './parts';
import { StepBody, type StepContext } from './step-bodies';
import type { SetupStep, StepState } from './steps';

const DOT: Record<StepState, string> = {
  done: 'bg-ok',
  now: 'bg-[#c9962a]',
  warn: 'bg-bad',
  wait: 'bg-line',
};

function Marker({ step, n }: { step: SetupStep; n: number }): ReactElement {
  const base =
    'flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full font-mono text-[11.5px] font-semibold';
  if (step.state === 'done')
    return (
      <span aria-hidden className={`${base} bg-ok-soft text-ok`}>
        <Check className="h-3.5 w-3.5" strokeWidth={3} />
      </span>
    );
  if (step.state === 'warn')
    return (
      <span aria-hidden className={`${base} bg-bad text-white`}>
        !
      </span>
    );
  return (
    <span
      aria-hidden
      className={`${base} border-[1.5px] ${
        step.state === 'now'
          ? 'border-[#c9962a] bg-[#fdf6e4] text-[#8a5c00]'
          : 'border-line text-ink-soft'
      }`}
    >
      {n}
    </span>
  );
}

/** What Postey is doing about a step right now. */
function Watching({ step }: { step: SetupStep }): ReactElement {
  return (
    <p
      className={`flex items-center gap-2 text-[12.5px] ${
        step.state === 'warn' ? 'font-semibold text-bad' : 'text-ink-soft'
      }`}
    >
      <span
        className={`h-[7px] w-[7px] shrink-0 rounded-full ${DOT[step.state]} ${
          step.live ? 'animate-pulse motion-reduce:animate-none' : ''
        }`}
      />
      <span>
        {step.status}
        {step.live && <span className="font-normal text-ink-soft"> · Postey keeps checking</span>}
      </span>
    </p>
  );
}

export function StepList({
  steps,
  ctx,
  label = 'In Cloudflare',
  switcher = true,
}: {
  steps: SetupStep[];
  ctx: StepContext;
  label?: string;
  /** Show the Dashboard / Terminal switch. A page shows it once: the
   *  choice applies to every step on it. */
  switcher?: boolean;
}): ReactElement {
  const via = useVia();
  const firstOpen = steps.find((s) => s.hasBody && (s.state === 'warn' || s.state === 'now'));
  const [open, setOpen] = useState<string | null | undefined>(undefined);
  const openKey = open === undefined ? (firstOpen?.key ?? null) : open;
  const single = steps.length === 1 ? steps[0] : null;

  return (
    <div className="rounded-xl border border-line-soft bg-paper">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-soft px-4 py-2.5">
        <Label>{label}</Label>
        {switcher && <ViaSwitch />}
      </div>
      {via === 'terminal' && (
        <p className="border-b border-line-soft px-4 py-2.5 text-[12.5px] text-ink-soft">
          Sign in once with <Val>{cfLogin}</Val> · cf is Cloudflare&apos;s own CLI, in beta.
        </p>
      )}

      {single ? (
        <div className="grid gap-3.5 px-4 py-4">
          <p className="text-sm font-semibold text-ink">{single.title}</p>
          {single.hasBody && <StepBody step={single.key} ctx={ctx} />}
          <Watching step={single} />
        </div>
      ) : (
        <ul>
          {steps.map((step, i) => {
            const isOpen = step.hasBody && openKey === step.key;
            const head = (
              <>
                <Marker step={step} n={i + 1} />
                <span
                  className={`min-w-0 flex-1 pt-[3px] text-sm ${
                    step.state === 'done' ? 'font-medium text-ink-soft' : 'font-semibold text-ink'
                  }`}
                >
                  {step.title}
                </span>
                <span
                  className={`flex max-w-[48%] shrink-0 items-center gap-[7px] pt-[3px] text-right text-[12.5px] ${
                    step.state === 'done'
                      ? 'text-ok'
                      : step.state === 'warn'
                        ? 'font-semibold text-bad'
                        : 'text-ink-soft'
                  }`}
                >
                  {step.state !== 'done' && !isOpen && (
                    <span
                      className={`h-[7px] w-[7px] shrink-0 rounded-full ${DOT[step.state]} ${
                        step.live ? 'animate-pulse motion-reduce:animate-none' : ''
                      }`}
                    />
                  )}
                  {!isOpen && <span className="min-w-0">{step.status}</span>}
                  {step.hasBody && (
                    <ChevronDown
                      aria-hidden
                      className={`h-[15px] w-[15px] shrink-0 text-ink-soft transition-transform ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  )}
                </span>
              </>
            );
            return (
              <li key={step.key} className="border-t border-line-soft first:border-t-0">
                {step.hasBody ? (
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpen(isOpen ? null : step.key)}
                    className="flex w-full items-start gap-3 px-4 py-3 text-left"
                  >
                    {head}
                  </button>
                ) : (
                  <div className="flex items-start gap-3 px-4 py-3">{head}</div>
                )}
                {isOpen && (
                  <div className="grid gap-3.5 pb-4 pl-[54px] pr-4">
                    <StepBody step={step.key} ctx={ctx} />
                    <Watching step={step} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
