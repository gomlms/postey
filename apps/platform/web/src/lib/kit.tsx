/**
 * The building blocks every redesigned page is drawn with: the page header
 * and its rule, tabs, cards, status badges, pill buttons, the empty state
 * and fact rows.
 */
import { type ButtonHTMLAttributes, type ReactElement, type ReactNode } from 'react';
import { ArrowUpRight, Check } from 'lucide-react';

/** How a status reads: on (green), you (amber, needs you), checking (grey,
 *  pulsing), bad (red), off (grey). */
export type Tone = 'on' | 'you' | 'checking' | 'bad' | 'off';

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

/* `info` is for badges only: coral, for something waiting on someone else. */
const BADGE: Record<Tone | 'info', string> = {
  info: 'bg-accent-soft text-accent-deep',
  on: 'bg-ok-soft text-ok',
  you: 'bg-warn-soft text-[#8a5c00]',
  checking: 'bg-paper-deep text-ink-soft',
  bad: 'bg-bad-soft text-bad',
  off: 'bg-paper-deep text-ink-soft',
};

/** A status pill: small caps on a tint, with a dot unless it's off. */
export function Badge({
  tone,
  children,
}: {
  tone: Tone | 'info';
  children: ReactNode;
}): ReactElement {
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
