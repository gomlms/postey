/**
 * The small pieces of a domain's setup instructions: click paths, values,
 * commands, notes, and the Dashboard / Terminal switch.
 */
import { useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import { Badge } from '@/lib/kit';
import { useCopy } from '@/lib/ui';
import type { Lane } from './model';

export const LaneBadge = ({ lane, name }: { lane: Lane; name?: string }): ReactElement => (
  <Badge tone={lane.tone}>{name ? `${name} · ${lane.label}` : lane.label}</Badge>
);

/* ── pieces of a setup instruction ───────────────────────────────── */

/** A button or field name as Cloudflare labels it. */
export const Ui = ({ children }: { children: ReactNode }): ReactElement => (
  <b className="font-semibold text-ink">{children}</b>
);

/** A value to pick or type. */
export const Val = ({ children }: { children: ReactNode }): ReactElement => (
  <span className="rounded-md bg-paper-deep px-1.5 py-px font-mono text-[11.5px] text-ink">
    {children}
  </span>
);

export const WorkerName = ({ name }: { name: string | null }): ReactElement => (
  <Val>{name ?? 'your …-inbound worker'}</Val>
);

export function Clicks({ items }: { items: ReactNode[] }): ReactElement {
  return (
    <ol className="grid gap-2">
      {items.map((item, i) => (
        <li key={i} className="flex gap-2.5 text-[13px] leading-relaxed text-ink">
          <span className="w-[18px] shrink-0 font-mono text-[11px] leading-[21px] text-ink-soft">
            {i + 1}
          </span>
          <span className="min-w-0">{item}</span>
        </li>
      ))}
    </ol>
  );
}

/** A terminal command with a copy button. Long ones scroll sideways. */
export function Command({ text }: { text: string }): ReactElement {
  const { copied, copy } = useCopy();
  return (
    <div className="flex w-full min-w-0 items-center gap-2 rounded-[11px] bg-ink-deep py-1.5 pl-3.5 pr-1.5 font-mono text-[11.5px] text-cream">
      <span aria-hidden className="select-none text-cream/40">
        $
      </span>
      <span className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap py-1">{text}</span>
      <button
        type="button"
        onClick={() => copy(text)}
        className="flex shrink-0 items-center gap-1.5 rounded-lg bg-white/12 px-2.5 py-1.5 font-sans text-[11px] font-semibold transition hover:bg-white/20"
        aria-label="Copy command"
      >
        {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

export const Note = ({ children }: { children: ReactNode }): ReactElement => (
  <p className="text-[12.5px] leading-relaxed text-ink-soft">{children}</p>
);

/** A warning (amber) or a failure (red), in the person's words. */
export function Callout({
  tone,
  children,
}: {
  tone: 'caution' | 'alert';
  children: ReactNode;
}): ReactElement {
  return (
    <p
      role={tone === 'alert' ? 'alert' : undefined}
      className={`rounded-[11px] px-3.5 py-2.5 text-[12.5px] leading-relaxed ${
        tone === 'alert' ? 'bg-bad-soft text-[#7a1f16]' : 'bg-warn-soft text-[#6b4a00]'
      }`}
    >
      {children}
    </p>
  );
}

/** A second way to do the same step, folded away. */
export function Alternative({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}): ReactElement {
  return (
    <details className="group w-full text-[12.5px]">
      <summary className="cursor-pointer font-medium text-ink-soft hover:text-ink group-open:mb-2.5">
        {label}
      </summary>
      <div className="grid gap-3">{children}</div>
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

/** The page's Dashboard / Terminal switch. */
export function ViaSwitch(): ReactElement {
  const current = useVia();
  return (
    <div
      role="group"
      aria-label="Show steps for"
      className="inline-flex shrink-0 rounded-full bg-paper-deep p-[3px]"
    >
      {(['dashboard', 'terminal'] as const).map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={current === v}
          onClick={() => setVia(v)}
          className={`h-7 rounded-full px-3 text-[12.5px] capitalize transition ${
            current === v
              ? 'bg-card font-semibold text-ink shadow-[0_1px_2px_rgba(30,25,18,0.12)]'
              : 'font-medium text-ink-soft hover:text-ink'
          }`}
        >
          {v}
        </button>
      ))}
    </div>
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
