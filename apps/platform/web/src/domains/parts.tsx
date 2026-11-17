/**
 * The building blocks the domains pages are drawn with: the page header and
 * its rule, cards, status badges, pill buttons, the empty state, and the
 * small pieces of a setup instruction (click paths, values, commands).
 */
import {
  useSyncExternalStore,
  type ButtonHTMLAttributes,
  type ReactElement,
  type ReactNode,
} from 'react';
import { ArrowUpRight, Check, Copy } from 'lucide-react';
import { useCopy } from '@/lib/ui';
import type { Lane, Tone } from './model';

/* ── page header ─────────────────────────────────────────────────── */

export function PageHead({
  eyebrow,
  title,
  sub,
  action,
  tabs,
}: {
  /** Small line above the title (a back link on a domain's page). */
  eyebrow?: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  action?: ReactNode;
  /** Page tabs; they sit on the header rule. */
  tabs?: ReactNode;
}): ReactElement {
  return (
    <div>
      <div className={`flex flex-wrap items-end justify-between gap-4 ${tabs ? 'pb-4' : 'pb-6'}`}>
        <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
          {eyebrow && (
            <div className="mb-2 font-mono text-[11px] uppercase tracking-[0.12em] text-accent-deep">
              {eyebrow}
            </div>
          )}
          <h1 className="text-[30px] font-semibold leading-[1.08] tracking-[-0.04em] text-ink">
            {title}
          </h1>
          {sub && (
            <p className="mt-1.5 max-w-[620px] text-sm leading-relaxed text-ink-soft">{sub}</p>
          )}
        </div>
        {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
      </div>
      {tabs && <div className="relative z-[1] -mb-px">{tabs}</div>}
      {/* A hairline with a small ring marker at its left end. */}
      <div className="relative border-t border-[#ded5c6]">
        <span className="absolute -left-1 -top-1 h-[7px] w-[7px] rounded-full border border-line bg-paper" />
      </div>
    </div>
  );
}

/* ── page tabs ───────────────────────────────────────────────────── */

const TAB_DOT: Record<Tone, string> = {
  on: 'bg-ok',
  you: 'bg-[#c9962a]',
  checking: 'bg-ink-soft animate-pulse motion-reduce:animate-none',
  bad: 'bg-bad',
  off: 'bg-line',
};

export interface TabDef<T extends string> {
  value: T;
  label: string;
  /** A status dot before the label. */
  tone?: Tone;
  /** A small count after the label. */
  count?: number;
}

/** Text tabs whose active underline lies on the header rule. */
export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
}: {
  tabs: TabDef<T>[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}): ReactElement {
  return (
    <div role="tablist" aria-label={label} className="flex gap-7 overflow-x-auto">
      {tabs.map((t) => {
        const on = t.value === value;
        return (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(t.value)}
            className={`flex shrink-0 items-center gap-2 border-b-2 pb-2.5 pt-1 text-sm transition-colors ${
              on
                ? 'border-ink font-semibold text-ink'
                : 'border-transparent font-medium text-ink-soft hover:text-ink'
            }`}
          >
            {t.tone && <span className={`h-[7px] w-[7px] rounded-full ${TAB_DOT[t.tone]}`} />}
            {t.label}
            {t.count !== undefined && (
              <span className="rounded-full bg-paper-deep px-1.5 py-px font-mono text-[11px] font-medium text-ink-soft">
                {t.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ── a tab's two columns ─────────────────────────────────────────── */

/** The main card beside a narrower column of supporting cards. */
export function Columns({ main, side }: { main: ReactNode; side: ReactNode }): ReactElement {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
      <div className="min-w-0">{main}</div>
      <div className="grid min-w-0 gap-4">{side}</div>
    </div>
  );
}

export function SideCard({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}): ReactElement {
  return (
    <Card className="px-5 py-[18px]">
      <Label>{title}</Label>
      <div className="mt-3">{children}</div>
    </Card>
  );
}

/** What happens, in order: the step you are on is filled. */
export function Timeline({
  items,
  at,
}: {
  items: { title: string; text: string }[];
  /** Index of the current item; earlier ones are done. */
  at: number;
}): ReactElement {
  return (
    <ol className="grid gap-4">
      {items.map((item, i) => (
        <li key={item.title} className="flex gap-3">
          <span
            aria-hidden
            className={`mt-px flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-semibold ${
              i < at
                ? 'bg-ok-soft text-ok'
                : i === at
                  ? 'bg-ink-deep text-cream'
                  : 'border border-line text-ink-soft'
            }`}
          >
            {i < at ? <Check className="h-3 w-3" strokeWidth={3} /> : i + 1}
          </span>
          <span className="min-w-0">
            <span
              className={`block text-[13px] ${i === at ? 'font-semibold text-ink' : 'font-medium text-ink-soft'}`}
            >
              {item.title}
            </span>
            <span className="mt-0.5 block text-[12.5px] leading-relaxed text-ink-soft">
              {item.text}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/** A row of links to where this capability is used next. */
export function NextLinks({ children }: { children: ReactNode }): ReactElement {
  return <div className="-my-1 grid">{children}</div>;
}

export const nextLinkClass =
  'flex items-center justify-between gap-3 border-t border-paper-deep py-2.5 text-[13px] font-medium text-ink transition first:border-t-0 hover:text-accent-deep';

/* ── buttons ─────────────────────────────────────────────────────── */

const BTN = {
  primary: 'bg-accent-deep text-white hover:bg-[#d02c4b]',
  secondary: 'border border-line text-ink hover:bg-card',
  ghost: 'text-ink-soft hover:bg-paper-deep hover:text-ink',
  danger: 'border border-line text-bad hover:border-transparent hover:bg-bad-soft',
} as const;

const btnClass = (variant: keyof typeof BTN, size: 'sm' | 'md'): string =>
  `inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35 disabled:pointer-events-none disabled:opacity-55 ${
    size === 'sm' ? 'h-8 px-3.5 text-[12.5px]' : 'h-[38px] px-4 text-[13px]'
  } ${BTN[variant]}`;

export function Btn({
  variant = 'primary',
  size = 'md',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: keyof typeof BTN;
  size?: 'sm' | 'md';
}): ReactElement {
  return <button type="button" {...props} className={`${btnClass(variant, size)} ${className}`} />;
}

/** A pill link that opens a Cloudflare page in a new tab. */
export function OpenLink({ href, children }: { href: string; children: ReactNode }): ReactElement {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={`${btnClass('secondary', 'sm')} w-fit bg-card`}
    >
      {children}
      <ArrowUpRight aria-hidden className="h-3.5 w-3.5" />
    </a>
  );
}

/** A quiet text button, for the smaller actions inside a card. */
export function TextBtn({
  children,
  onClick,
  accent,
}: {
  children: ReactNode;
  onClick: () => void;
  accent?: boolean;
}): ReactElement {
  return (
    <button
      type="button"
      onClick={onClick}
      className={
        accent
          ? 'font-semibold text-accent-deep hover:underline'
          : 'text-ink-soft underline decoration-line underline-offset-2 hover:text-ink'
      }
    >
      {children}
    </button>
  );
}

/* ── cards and badges ────────────────────────────────────────────── */

export function Card({
  className = '',
  children,
}: {
  className?: string;
  children: ReactNode;
}): ReactElement {
  return (
    <div
      className={`rounded-2xl border border-line-soft bg-card shadow-[0_20px_50px_-30px_rgba(30,25,18,0.2)] ${className}`}
    >
      {children}
    </div>
  );
}

const BADGE: Record<Tone, string> = {
  on: 'bg-ok-soft text-ok',
  you: 'bg-warn-soft text-[#8a5c00]',
  checking: 'bg-paper-deep text-ink-soft',
  bad: 'bg-bad-soft text-bad',
  off: 'bg-paper-deep text-ink-soft',
};

/** A status pill: small caps on a tint, with a dot unless it's off. */
export function Badge({ tone, children }: { tone: Tone; children: ReactNode }): ReactElement {
  return (
    <span
      className={`inline-flex w-fit items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-[3px] text-[10.5px] font-bold uppercase tracking-[0.06em] ${BADGE[tone]}`}
    >
      {tone !== 'off' && (
        <span
          className={`h-1.5 w-1.5 rounded-full bg-current ${
            tone === 'checking' ? 'animate-pulse motion-reduce:animate-none' : ''
          }`}
        />
      )}
      {children}
    </span>
  );
}

export const LaneBadge = ({ lane, name }: { lane: Lane; name?: string }): ReactElement => (
  <Badge tone={lane.tone}>{name ? `${name} · ${lane.label}` : lane.label}</Badge>
);

/** Small mono capitals: column heads and field labels. */
export const Label = ({ children }: { children: ReactNode }): ReactElement => (
  <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.1em] text-ink-soft">
    {children}
  </span>
);

/* ── empty state ─────────────────────────────────────────────────── */

export const DOT_GRID = {
  backgroundImage: 'radial-gradient(rgba(255,77,109,0.16) 1px, transparent 1px)',
  backgroundSize: '16px 16px',
} as const;

export function EmptyState({
  icon,
  title,
  children,
  action,
  className = '',
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}): ReactElement {
  return (
    <div
      style={DOT_GRID}
      className={`flex flex-col items-center justify-center rounded-2xl border border-dashed border-line px-6 py-12 text-center ${className}`}
    >
      {icon && (
        <div className="mb-4 grid h-14 w-14 place-items-center rounded-2xl border border-line-soft bg-card shadow-[0_12px_24px_-16px_rgba(30,25,18,0.35)]">
          {icon}
        </div>
      )}
      <p className="text-[17px] font-semibold tracking-[-0.02em] text-ink">{title}</p>
      {children && (
        <p className="mt-1.5 max-w-[400px] text-[13.5px] leading-relaxed text-ink-soft">
          {children}
        </p>
      )}
      {action && <div className="mt-[18px]">{action}</div>}
    </div>
  );
}

/* ── facts ───────────────────────────────────────────────────────── */

export function Facts({ rows }: { rows: [string, ReactNode][] }): ReactElement {
  return (
    <dl>
      {rows.map(([key, value]) => (
        <div
          key={key}
          className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-paper-deep py-2.5 text-[13px]"
        >
          <dt className="text-ink-soft">{key}</dt>
          <dd className="min-w-0 text-right text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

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
