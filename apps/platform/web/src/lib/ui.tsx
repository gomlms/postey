import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, CircleAlert, Trash2, X } from 'lucide-react';

/* ── layers: Escape and focus for anything that floats ─────────────────
 * Every open dialog, drawer, dropdown or editor pushes itself here. Escape
 * goes to the topmost layer only, so closing a dropdown inside a modal no
 * longer closes the modal too. */
const layers: { onEscape: () => void }[] = [];
let escapeBound = false;
function bindEscape(): void {
  if (escapeBound) return;
  escapeBound = true;
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || layers.length === 0) return;
    e.preventDefault();
    layers[layers.length - 1].onEscape();
  });
}

/** Registers an Escape handler while `active`; the newest one wins. */
export function useEscapeLayer(active: boolean, onEscape: () => void): void {
  const handler = useRef(onEscape);
  handler.current = onEscape;
  useEffect(() => {
    if (!active) return;
    bindEscape();
    const layer = { onEscape: () => handler.current() };
    layers.push(layer);
    return () => {
      const i = layers.indexOf(layer);
      if (i >= 0) layers.splice(i, 1);
    };
  }, [active]);
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Keeps Tab inside `ref` while mounted, focuses into it on open (unless
 *  something inside already took focus, e.g. autoFocus), and hands focus
 *  back to whatever had it on close. */
export function useFocusTrap(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const before = document.activeElement as HTMLElement | null;
    if (!el.contains(document.activeElement)) {
      const first = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].find(
        (n) => !n.hasAttribute('data-dialog-close')
      );
      (first ?? el).focus();
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Tab') return;
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (n) => n.offsetParent !== null
      );
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    el.addEventListener('keydown', onKey);
    return () => {
      el.removeEventListener('keydown', onKey);
      if (before && document.contains(before)) before.focus();
    };
  }, [ref]);
}

/** A floating layer rendered into <body>: out of any table row's opacity or
 *  stacking context, with Escape, backdrop click and a focus trap. With
 *  `dismissible: false` only an explicit button closes it. */
export function Layer({
  onClose,
  dismissible = true,
  backdrop,
  children,
}: {
  onClose: () => void;
  dismissible?: boolean;
  backdrop: string;
  children: ReactNode;
}): ReactElement {
  useEscapeLayer(true, () => {
    if (dismissible) onClose();
  });
  return createPortal(
    <div
      className={backdrop}
      onMouseDown={(e) => {
        if (dismissible && e.target === e.currentTarget) onClose();
      }}
    >
      {children}
    </div>,
    document.body
  );
}
import { STATUS_COLORS } from './api';
import { DOT_GRID, PageHead } from './kit';

/** Consistent page header: title, optional one-line description, action
 *  slot, then the hairline rule. The kit's header, under its older name. */
export function PageHeader({
  title,
  sub,
  action,
}: {
  title: ReactNode;
  sub?: ReactNode;
  action?: ReactNode;
}): ReactElement {
  return <PageHead title={title} sub={sub} action={action} />;
}

export function Badge({ status }: { status: string }): ReactElement {
  return (
    <span
      className={`inline-flex w-fit items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-[3px] text-[10.5px] font-bold uppercase tracking-[0.06em] ${STATUS_COLORS[status] ?? 'bg-paper-deep text-ink-soft'}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {status}
    </span>
  );
}

export function Card({
  title,
  sub,
  action,
  children,
}: {
  title?: string;
  sub?: string;
  action?: ReactNode;
  children: ReactNode;
}): ReactElement {
  return (
    <div className="rounded-2xl border border-line-soft bg-card px-6 py-5 shadow-[0_20px_50px_-30px_rgba(30,25,18,0.2)]">
      {(title || action) && (
        <div className={`flex items-center justify-between gap-4 ${sub ? 'mb-1' : 'mb-4'}`}>
          {title ? (
            <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-ink">{title}</h2>
          ) : (
            <span />
          )}
          {action}
        </div>
      )}
      {sub && <p className="mb-4 text-[13px] leading-relaxed text-ink-soft">{sub}</p>}
      {children}
    </div>
  );
}

export function Button({
  children,
  onClick,
  type = 'button',
  variant = 'primary',
  size = 'md',
  disabled,
}: {
  children: ReactNode;
  onClick?: () => void;
  type?: 'button' | 'submit';
  variant?: 'primary' | 'ghost' | 'danger';
  /** `sm` for a button inside a table row or a card. */
  size?: 'sm' | 'md';
  disabled?: boolean;
}): ReactElement {
  const styles = {
    primary: 'bg-accent-deep text-white hover:bg-[#d02c4b]',
    ghost: 'border border-line text-ink hover:bg-card',
    danger: 'border border-line text-bad hover:border-transparent hover:bg-bad-soft',
  };
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold ${
        size === 'sm' ? 'h-8 px-3.5 text-[12.5px]' : 'h-[38px] px-4 text-[13px]'
      } transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35 disabled:cursor-not-allowed disabled:opacity-55 ${styles[variant]}`}
    >
      {children}
    </button>
  );
}

const fieldClass =
  'w-full rounded-[10px] border border-line bg-card px-3.5 py-2.5 text-sm text-ink outline-none transition placeholder:text-ink-soft/45 focus:border-accent focus:ring-2 focus:ring-accent/15';

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>): ReactElement {
  return <input {...props} className={`${fieldClass} ${props.className ?? ''}`} />;
}

export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>): ReactElement {
  return (
    <select {...props} className={`${fieldClass} cursor-pointer ${props.className ?? ''}`}>
      {props.children}
    </select>
  );
}

export function Textarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>): ReactElement {
  return <textarea {...props} className={`${fieldClass} font-mono ${props.className ?? ''}`} />;
}

export function Field({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-soft">
        {label}
      </span>
      {children}
    </label>
  );
}

export interface DropdownOption<T extends string> {
  value: T;
  label: string;
  /** Small right-aligned annotation (a count, a domain, …). */
  hint?: string;
}

/** Filter dropdown: a labeled trigger with a popover listbox. Closes on
 *  outside click, Escape, or selection. */
export function Dropdown<T extends string>({
  label,
  value,
  options,
  onChange,
  full = false,
}: {
  /** Prefix shown before the selected value, e.g. "Domain". */
  label?: string;
  value: T;
  options: DropdownOption<T>[];
  onChange: (v: T) => void;
  /** Stretch the trigger to its container and match the listbox to it (modal fields). */
  full?: boolean;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const selected = options.find((o) => o.value === value) ?? options[0];

  const toggle = (): void => {
    const r = rootRef.current?.getBoundingClientRect();
    if (r) setRect(r);
    setOpen((v) => !v);
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent): void => {
      const t = e.target as Node;
      if (!rootRef.current?.contains(t) && !listRef.current?.contains(t)) setOpen(false);
    };
    // The page scrolling moves the trigger away from the fixed listbox, so
    // that closes it - but scrolling the listbox itself must not.
    const onMove = (e: Event): void => {
      if (listRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('scroll', onMove, true);
      window.removeEventListener('resize', onMove);
    };
  }, [open]);
  useEscapeLayer(open, () => setOpen(false));
  // Keyboard: arrows move between options, Enter/Space picks (native button).
  useEffect(() => {
    if (!open) return;
    const current = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    (current ?? listRef.current?.querySelector<HTMLElement>('[role="option"]'))?.focus();
  }, [open]);
  const onListKey = (e: React.KeyboardEvent): void => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...(listRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    const next = e.key === 'ArrowDown' ? Math.min(i + 1, items.length - 1) : Math.max(i - 1, 0);
    items[next]?.focus();
  };

  // The listbox portals to <body> with fixed positioning so it never gets
  // clipped by overflow containers (modals, rails). Flips upward when the
  // viewport below the trigger is too tight.
  const listStyle = (): CSSProperties => {
    if (!rect) return {};
    const openUp = window.innerHeight - rect.bottom < 260 && rect.top > 280;
    const vertical: CSSProperties = openUp
      ? { bottom: window.innerHeight - rect.top + 6 }
      : { top: rect.bottom + 6 };
    const horizontal: CSSProperties = full
      ? { left: rect.left, width: rect.width }
      : { right: document.documentElement.clientWidth - rect.right };
    return { position: 'fixed', ...vertical, ...horizontal };
  };

  return (
    <div ref={rootRef} className={`relative ${full ? 'w-full' : ''}`}>
      <button
        type="button"
        onClick={toggle}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`flex items-center gap-1.5 whitespace-nowrap rounded-[10px] border px-3 py-2 text-[13px] font-medium transition ${
          full ? 'w-full justify-between' : ''
        } ${
          open
            ? 'border-accent/50 bg-card text-ink ring-2 ring-accent/15'
            : 'border-line bg-card text-ink hover:bg-paper'
        }`}
      >
        <span className="flex min-w-0 items-center gap-1.5 truncate">
          {label && <span className="font-normal text-ink-soft">{label}</span>}
          {selected?.label}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-ink-soft transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open &&
        rect &&
        createPortal(
          <div
            ref={listRef}
            role="listbox"
            onKeyDown={onListKey}
            style={listStyle()}
            className="z-[70] max-h-[280px] min-w-[180px] overflow-y-auto rounded-xl border border-line-soft bg-card p-1.5 shadow-[0_16px_40px_-12px_rgba(30,25,18,0.25)]"
          >
            {options.map((o) => (
              <button
                key={o.value}
                type="button"
                role="option"
                aria-selected={o.value === value}
                onClick={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
                className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] outline-none transition focus-visible:bg-paper ${
                  o.value === value
                    ? 'font-semibold text-ink'
                    : 'text-ink-soft hover:bg-paper hover:text-ink'
                }`}
              >
                <span className="min-w-0 flex-1 truncate">{o.label}</span>
                {o.hint && (
                  <span className="font-mono text-[10.5px] text-ink-soft/70">{o.hint}</span>
                )}
                {o.value === value && <Check className="h-3.5 w-3.5 shrink-0 text-accent" />}
              </button>
            ))}
          </div>,
          document.body
        )}
    </div>
  );
}

/** Small pill switcher (body view, snippet language, …). */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
}): ReactElement {
  return (
    <div className="inline-flex gap-0.5 rounded-full bg-paper-deep p-[3px] text-[12.5px]">
      {options.map((v) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          className={`h-7 rounded-full px-3 transition ${
            value === v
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

export function Table({
  head,
  children,
  foot,
}: {
  head: string[];
  children: ReactNode;
  /** Optional footer row inside the card (pagination, totals). */
  foot?: ReactNode;
}): ReactElement {
  return (
    <div className="overflow-x-auto rounded-2xl border border-line-soft bg-card shadow-[0_20px_50px_-30px_rgba(30,25,18,0.2)]">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-paper-deep">
            {head.map((h, i) => (
              <th
                key={`${h}-${i}`}
                className="px-5 py-3 font-mono text-[10.5px] font-semibold uppercase tracking-[0.1em] text-ink-soft"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-paper-deep [&_td:first-child]:pl-5 [&_td:last-child]:pr-5">
          {children}
        </tbody>
      </table>
      {foot && (
        <div className="flex items-center justify-between gap-3 border-t border-paper-deep px-5 py-3 text-xs text-ink-soft">
          {foot}
        </div>
      )}
    </div>
  );
}

/** Pulsing placeholder bar - size it with Tailwind width/height classes. */
export function Skeleton({
  className = '',
  style,
}: {
  className?: string;
  style?: CSSProperties;
}): ReactElement {
  return (
    <span
      aria-hidden
      style={style}
      className={`block animate-pulse rounded-md bg-ink/8 motion-reduce:animate-none ${className}`}
    />
  );
}

/** Empty state. With an `error` it says what failed instead - a request
 *  that failed must never look like "nothing here yet". */
export function Empty({
  children,
  error,
  onRetry,
}: {
  children: ReactNode;
  error?: unknown;
  onRetry?: () => void;
}): ReactElement {
  if (error) {
    return (
      <div className="rounded-2xl border border-dashed border-bad/40 bg-bad-soft/40 px-6 py-10 text-center text-sm text-bad">
        <p>Couldn't load this: {error instanceof Error ? error.message : String(error)}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="mt-3 h-8 rounded-full border border-bad/25 bg-card px-3.5 text-[12.5px] font-semibold text-bad transition hover:bg-bad-soft/60"
          >
            Try again
          </button>
        )}
      </div>
    );
  }
  return (
    <div
      style={DOT_GRID}
      className="rounded-2xl border border-dashed border-line px-6 py-14 text-center text-[13.5px] leading-relaxed text-ink-soft"
    >
      {children}
    </div>
  );
}

/** Round toggle chip for filter rows - label plus optional count and color dot. */
export function FilterChip({
  active,
  onClick,
  label,
  count,
  dot,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count?: number;
  dot?: string;
}): ReactElement {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex h-[30px] items-center gap-2 whitespace-nowrap rounded-full border px-3 text-[12.5px] font-medium transition ${
        active
          ? 'border-ink-deep bg-ink-deep text-cream'
          : 'border-line text-ink-soft hover:bg-card hover:text-ink'
      }`}
    >
      {dot && <span className={`h-[7px] w-[7px] rounded-full ${dot}`} />}
      {label}
      {count !== undefined && <span className="text-[12px] opacity-70">{count}</span>}
    </button>
  );
}

/** Centered modal panel. Escape and backdrop clicks close it, unless
 *  `dismissible` is false (something the user must not lose by accident). */
export function Modal({
  title,
  sub,
  children,
  onClose,
  dismissible = true,
}: {
  title: ReactNode;
  sub?: ReactNode;
  children: ReactNode;
  onClose: () => void;
  dismissible?: boolean;
}): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useFocusTrap(ref);
  return (
    <Layer
      onClose={onClose}
      dismissible={dismissible}
      backdrop="fixed inset-0 z-50 flex items-center justify-center bg-[#1c1916]/40 p-4 backdrop-blur-[1.5px]"
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="max-h-[92vh] w-full max-w-[620px] overflow-y-auto rounded-2xl border border-line-soft bg-card p-6 shadow-[0_32px_80px_-20px_rgba(30,25,18,0.5)] outline-none"
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={titleId} className="text-[15.5px] font-semibold text-ink">
              {title}
            </h2>
            {sub && <p className="mt-0.5 text-xs text-ink-soft">{sub}</p>}
          </div>
          {dismissible && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              data-dialog-close
              className="rounded-lg p-1.5 text-ink-soft transition hover:bg-paper hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        {children}
      </div>
    </Layer>
  );
}

/** Right-side info drawer. Escape and backdrop clicks close it. */
export function Drawer({
  title,
  sub,
  children,
  onClose,
}: {
  title: ReactNode;
  sub?: ReactNode;
  children: ReactNode;
  onClose: () => void;
}): ReactElement {
  const ref = useRef<HTMLElement>(null);
  const titleId = useId();
  useFocusTrap(ref);
  return (
    <Layer onClose={onClose} backdrop="fixed inset-0 z-50 bg-[#1c1916]/30 backdrop-blur-[1px]">
      <aside
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="fixed inset-y-0 right-0 flex w-full max-w-[400px] flex-col border-l border-line-soft bg-card shadow-[-24px_0_60px_-24px_rgba(30,25,18,0.35)] outline-none"
      >
        <div className="flex items-start justify-between gap-3 border-b border-line-soft px-6 py-4">
          <div className="min-w-0">
            <h2 id={titleId} className="text-[15.5px] font-semibold text-ink">
              {title}
            </h2>
            {sub && <div className="mt-0.5 text-xs text-ink-soft">{sub}</div>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            data-dialog-close
            className="rounded-lg p-1.5 text-ink-soft transition hover:bg-paper hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
      </aside>
    </Layer>
  );
}

/** Centered confirmation dialog. With `confirmWord`, the confirm button stays
 *  disabled until the word is typed (for irreversible actions). Escape and
 *  backdrop clicks cancel. */
export function ConfirmDialog({
  title,
  sub,
  children,
  confirmLabel,
  confirmWord,
  danger = true,
  busy = false,
  onConfirm,
  onCancel,
}: {
  title: string;
  sub?: string;
  children?: ReactNode;
  confirmLabel: string;
  confirmWord?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}): ReactElement {
  const [typed, setTyped] = useState('');
  const armed = !confirmWord || typed.trim() === confirmWord;
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useFocusTrap(ref);

  return (
    <Layer
      onClose={onCancel}
      backdrop="fixed inset-0 z-50 flex items-center justify-center bg-[#1c1916]/40 backdrop-blur-[1.5px] p-4"
    >
      <div
        ref={ref}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="w-full max-w-[430px] rounded-2xl border border-line-soft bg-card p-6 shadow-[0_32px_80px_-20px_rgba(30,25,18,0.5)] outline-none"
      >
        <div className="mb-2.5 flex items-center gap-3">
          <span
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] ${
              danger ? 'bg-bad-soft text-bad' : 'bg-accent-soft text-accent-deep'
            }`}
          >
            {danger ? <Trash2 className="h-4 w-4" /> : <CircleAlert className="h-4 w-4" />}
          </span>
          <div>
            <h2 id={titleId} className="text-[15.5px] font-semibold text-ink">
              {title}
            </h2>
            {sub && <p className="text-xs text-ink-soft">{sub}</p>}
          </div>
        </div>
        {children}
        {confirmWord && (
          <>
            <label
              htmlFor="confirm-word"
              className="mb-1.5 mt-4 block text-[10.5px] font-semibold uppercase tracking-[0.06em] text-ink-soft"
            >
              Type {confirmWord} to confirm
            </label>
            <input
              id="confirm-word"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={confirmWord}
              autoComplete="off"
              autoFocus
              className="w-full rounded-[10px] border border-line bg-paper px-3 py-2 font-mono text-[13px] text-ink outline-none transition focus:border-bad focus:ring-2 focus:ring-bad/15"
            />
          </>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-[10px] border border-line bg-card px-4 py-2 text-[13px] font-medium text-ink transition hover:bg-paper"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={!armed || busy}
            className={`rounded-[10px] px-4 py-2 text-[13px] font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-40 ${
              danger ? 'bg-bad hover:brightness-90' : 'bg-accent hover:bg-accent-deep'
            }`}
          >
            {busy ? 'Working…' : confirmLabel}
          </button>
        </div>
      </div>
    </Layer>
  );
}

/** Copy-to-clipboard with a short "Copied" state. When the clipboard is
 *  refused (insecure origin, permissions), the state never flips, so the
 *  button doesn't claim a copy that didn't happen. */
export function useCopy(): { copied: boolean; copy: (text: string) => void } {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );
  const copy = (text: string): void => {
    void navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopied(true);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => undefined);
  };
  return { copied, copy };
}

export function ErrorNote({ error }: { error: unknown }): ReactElement | null {
  if (!error) return null;
  return (
    <p className="rounded-xl bg-bad-soft px-4 py-2.5 text-sm leading-relaxed text-bad">
      {error instanceof Error ? error.message : String(error)}
    </p>
  );
}
