import { useState, type ReactElement, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { changelogUrl } from '@/lib/instance';
import { Input } from '@/lib/ui';

/* The pages before sign-in (sign in, first-time setup, invite and reset
 * links) share one split layout: the form on one side, a linen panel that
 * says what this is or what comes next on the other. */

export function Wordmark(): ReactElement {
  return (
    <div className="flex items-center gap-2.5">
      <img src="/logo.svg" alt="" className="h-8 w-8" />
      <span className="text-xl font-semibold tracking-tight">
        postey<span className="text-accent">.</span>
      </span>
    </div>
  );
}

/** Docs and release notes. No version here: before sign-in it would tell
 *  anyone which release this instance runs. */
export function AuthLinks({ center }: { center?: boolean }): ReactElement {
  return (
    <div className={`flex flex-wrap gap-x-5 gap-y-2 text-xs ${center ? 'justify-center' : ''}`}>
      <a
        href="https://postey.app/docs"
        target="_blank"
        rel="noreferrer"
        className="text-ink-soft transition hover:text-ink"
      >
        Docs
      </a>
      <a
        href={changelogUrl}
        target="_blank"
        rel="noreferrer"
        className="text-ink-soft transition hover:text-ink"
      >
        Release notes
      </a>
    </div>
  );
}

/**
 * Two halves that stack on a phone. `panelFirst` puts the panel on the left
 * (the sign-in page, where it carries the wordmark); otherwise the form
 * comes first and carries the wordmark itself.
 */
export function AuthSplit({
  panel,
  panelFirst,
  foot,
  children,
}: {
  panel: ReactNode;
  panelFirst?: boolean;
  foot?: ReactNode;
  children: ReactNode;
}): ReactElement {
  const formSide = (
    <div
      className={`flex min-w-0 flex-[1.1_1_440px] flex-col gap-8 px-6 py-9 sm:px-12 ${
        panelFirst ? 'order-1 min-[860px]:order-2' : ''
      }`}
    >
      {/* Stacked on a phone, the form comes first, so it carries the wordmark. */}
      {panelFirst ? (
        <div className="min-[860px]:hidden">
          <Wordmark />
        </div>
      ) : (
        <Wordmark />
      )}
      <div className="mx-auto flex w-full max-w-[360px] flex-1 flex-col justify-center">
        {children}
      </div>
      {foot && <div className="text-xs text-ink-soft">{foot}</div>}
    </div>
  );
  const panelSide = (
    <div
      className={`min-w-0 flex-[1_1_420px] p-4 ${panelFirst ? 'order-2 min-[860px]:order-1' : ''}`}
    >
      <div className="flex h-full flex-col rounded-[20px] border border-line-soft bg-paper-deep px-7 py-8 sm:px-9">
        {panel}
      </div>
    </div>
  );
  return (
    <div className="flex min-h-screen flex-wrap bg-paper text-ink">
      {formSide}
      {panelSide}
    </div>
  );
}

/** The title block every form starts with. */
export function AuthHeading({
  pill,
  title,
  children,
}: {
  pill?: ReactNode;
  title: string;
  children?: ReactNode;
}): ReactElement {
  return (
    <div className="mb-1.5 flex flex-col gap-2">
      {pill}
      <h1 className="text-[30px] font-semibold leading-[1.15] tracking-[-0.03em]">{title}</h1>
      {children && <p className="text-[13.5px] leading-relaxed text-ink-soft">{children}</p>}
    </div>
  );
}

export function PanelLabel({ children }: { children: ReactNode }): ReactElement {
  return (
    <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-soft">
      {children}
    </div>
  );
}

/** A short centred list inside the panel: what happens next, what you get. */
export function PanelList({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}): ReactElement {
  return (
    <div className="mx-auto flex w-full max-w-[400px] flex-1 flex-col justify-center gap-[22px] py-6">
      <PanelLabel>{label}</PanelLabel>
      {children}
    </div>
  );
}

export function PanelItem({
  icon: Icon,
  step,
  current,
  title,
  children,
}: {
  icon?: LucideIcon;
  /** A numbered step instead of an icon. */
  step?: number;
  current?: boolean;
  title: string;
  children: ReactNode;
}): ReactElement {
  return (
    <div className="flex items-start gap-3.5">
      {step !== undefined ? (
        <span
          className={`flex h-7 w-7 flex-none items-center justify-center rounded-full text-[13px] font-semibold ${
            current ? 'bg-accent text-white' : 'border border-line bg-card text-ink-soft'
          }`}
        >
          {step}
        </span>
      ) : (
        Icon && <Icon aria-hidden className="mt-0.5 h-5 w-5 flex-none text-accent-deep" />
      )}
      <div className="flex flex-col gap-0.5">
        <span className="text-[15px] font-semibold">{title}</span>
        <span className="text-[13px] leading-normal text-ink-soft">{children}</span>
      </div>
    </div>
  );
}

/** A password field with a Show / Hide toggle. */
export function PasswordInput(
  props: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'>
): ReactElement {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <Input
        {...props}
        type={shown ? 'text' : 'password'}
        className={`pr-16 ${props.className ?? ''}`}
      />
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        aria-pressed={shown}
        aria-label={shown ? 'Hide password' : 'Show password'}
        className="absolute inset-y-0 right-1 px-2.5 text-xs font-semibold text-ink-soft transition hover:text-ink"
      >
        {shown ? 'Hide' : 'Show'}
      </button>
    </div>
  );
}

export const authButtonClass =
  'w-full rounded-[10px] bg-accent px-4 py-3 text-sm font-semibold text-white transition hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-45';
