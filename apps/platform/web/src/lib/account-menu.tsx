import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Check,
  ChevronUp,
  CircleAlert,
  ExternalLink,
  KeyRound,
  LogOut,
  RefreshCw,
  ScrollText,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { api } from './api';
import { Sticker } from './stickers';
import { ErrorNote, Field, Input, Layer, Modal, useEscapeLayer, useFocusTrap } from './ui';
import {
  changelogUrl,
  destroyUrl,
  updateUrl,
  useCheckForUpdates,
  useInstanceConfig,
  useLatestVersion,
} from './instance';

/**
 * Sidebar footer account menu. The footer row is the trigger; a raised card
 * opens above it. Everyday items first (check for updates, release notes),
 * the instance-level action behind a hairline, sign out last. Update and
 * destroy only appear on wizard-deployed instances - on a dev or hand-deployed
 * build the menu is the email, release notes, and sign out.
 */
export function AccountMenu({
  email,
  admin,
}: {
  email: string | undefined;
  /** Members get no instance items (updates, release notes, destroy). */
  admin: boolean;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const [destroyOpen, setDestroyOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();
  const config = useInstanceConfig();
  const latest = useLatestVersion();
  const checkForUpdates = useCheckForUpdates();
  const wizardDeployed = admin && Boolean(config?.version && config.deployInstanceId);

  type CheckState =
    | { kind: 'idle' }
    | { kind: 'checking' }
    | { kind: 'current' }
    | { kind: 'available'; version: string }
    | { kind: 'failed' };
  const [check, setCheck] = useState<CheckState>({ kind: 'idle' });

  // Outside click and Escape close the menu; the result of a check is left
  // visible until then, so it is actually seen.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent): void => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);
  useEscapeLayer(open, () => setOpen(false));

  useEffect(() => {
    if (!open) setCheck({ kind: 'idle' });
  }, [open]);

  const runCheck = async (): Promise<void> => {
    setCheck({ kind: 'checking' });
    try {
      const version = await checkForUpdates();
      if (!version) setCheck({ kind: 'failed' });
      else if (version === config?.version) setCheck({ kind: 'current' });
      else setCheck({ kind: 'available', version });
    } catch {
      setCheck({ kind: 'failed' });
    }
  };

  const signOut = async (everywhere = false): Promise<void> => {
    await api.post(everywhere ? '/api/auth/logout-all' : '/api/auth/logout');
    queryClient.clear();
    window.location.href = '/login';
  };

  const updateAvailable = Boolean(wizardDeployed && latest && latest !== config?.version);
  const statusDot = !config?.version
    ? 'bg-line'
    : updateAvailable
      ? 'bg-accent'
      : latest
        ? 'bg-ok'
        : 'bg-line';
  const statusText = !config?.version
    ? 'local build'
    : updateAvailable
      ? `v${latest} available`
      : latest
        ? 'up to date'
        : wizardDeployed
          ? ''
          : 'not wizard-deployed';

  // Layout only; every item names its own colors so danger tones never
  // fight the default in the cascade.
  const item =
    'flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-[7px] text-left text-[13.5px] font-medium transition disabled:cursor-default';
  const plain = `${item} text-ink hover:bg-paper`;
  // With an update out, the line names it; otherwise the running version.
  const versionLine = !config?.version
    ? `dev${statusText ? ` · ${statusText}` : ''}`
    : updateAvailable
      ? statusText
      : `v${config.version}${statusText ? ` · ${statusText}` : ''}`;

  return (
    <div ref={wrapRef} className="relative px-3 pb-3.5">
      {destroyOpen && <DestroyDialog onClose={() => setDestroyOpen(false)} />}
      {passwordOpen && <PasswordDialog onClose={() => setPasswordOpen(false)} />}

      {open && (
        <div
          role="menu"
          className="absolute inset-x-3 bottom-[calc(100%+8px)] z-40 rounded-xl border border-[#ded5c6] bg-card p-1 shadow-[0_30px_70px_-30px_rgba(30,25,18,0.5),0_2px_6px_rgba(30,25,18,0.06)]"
        >
          <div className="flex items-center gap-2.5 px-2.5 pb-2.5 pt-[9px]">
            <Sticker name="avatar" className="h-[34px] w-[34px] shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12.5px] font-semibold text-ink">{email}</p>
              {admin ? (
                <p className="mt-1 flex items-center gap-1.5 font-mono text-[10.5px] text-ink-soft">
                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDot}`} />
                  <span className="truncate">{versionLine}</span>
                </p>
              ) : (
                <p className="mt-1 text-[11px] text-ink-soft">Member</p>
              )}
            </div>
          </div>
          <div className="mx-1 mb-1 h-px bg-line-soft" />

          {wizardDeployed && (
            <CheckItem
              state={check}
              className={item}
              onClick={() => void runCheck()}
              updateHref={updateUrl(config)}
            />
          )}

          <button
            type="button"
            role="menuitem"
            className={plain}
            onClick={() => {
              setOpen(false);
              setPasswordOpen(true);
            }}
          >
            <KeyRound className="h-[15px] w-[15px] shrink-0 text-ink-soft" />
            Change password
          </button>

          {admin && (
            <a
              href={changelogUrl}
              target="_blank"
              rel="noreferrer"
              role="menuitem"
              className={plain}
              onClick={() => setOpen(false)}
            >
              <ScrollText className="h-[15px] w-[15px] shrink-0 text-ink-soft" />
              Release notes
              <span className="ml-auto font-mono text-[10px] text-ink-soft/70">↗</span>
            </a>
          )}

          {wizardDeployed && (
            <>
              <div className="m-1 h-px bg-line-soft" />
              <button
                type="button"
                role="menuitem"
                className={`${item} text-ink-soft hover:bg-bad-soft hover:text-bad`}
                onClick={() => {
                  setOpen(false);
                  setDestroyOpen(true);
                }}
              >
                <Trash2 className="h-[15px] w-[15px] shrink-0" />
                Destroy this instance…
              </button>
            </>
          )}

          <div className="m-1 h-px bg-line-soft" />
          <button
            type="button"
            role="menuitem"
            className={`${item} text-bad hover:bg-bad-soft`}
            onClick={() => void signOut()}
          >
            <LogOut className="h-[15px] w-[15px] shrink-0" />
            Sign out
          </button>
          <button
            type="button"
            role="menuitem"
            className={`${item} text-ink-soft hover:bg-paper hover:text-ink`}
            onClick={() => void signOut(true)}
            title="Ends every session, on every device - use it if a device was lost or shared"
          >
            <LogOut className="h-[15px] w-[15px] shrink-0 opacity-0" aria-hidden />
            Sign out everywhere
          </button>
        </div>
      )}

      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`flex w-full items-center gap-2.5 rounded-[10px] px-2 py-[7px] text-left text-[13px] text-ink-soft transition-colors hover:bg-nav-hover hover:text-ink ${
          open ? 'bg-nav-hover text-ink' : ''
        }`}
      >
        <Sticker name="avatar" className="h-7 w-7 shrink-0" />
        <span className="min-w-0 flex-1 truncate">{email}</span>
        <ChevronUp
          className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? '' : 'rotate-180'}`}
        />
      </button>
    </div>
  );
}

/** Change your own password. The current one is required; every other
 *  session ends, this one stays signed in. */
function PasswordDialog({ onClose }: { onClose: () => void }): ReactElement {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState(false);
  const mismatch = confirm.length > 0 && confirm !== next;
  const ready = current.length > 0 && next.length >= 10 && confirm === next && !busy;

  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      await api.post('/api/account/password', { current, next });
      setDone(true);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Change password" onClose={onClose}>
      {done ? (
        <div className="space-y-4">
          <p className="text-sm text-ink">
            Password changed. Your other devices were signed out; this one stays signed in.
          </p>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="rounded-[10px] bg-accent px-4 py-2 text-[13px] font-semibold text-white transition hover:bg-accent-deep"
            >
              Done
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={(e) => void submit(e)} className="space-y-4">
          <Field label="Current password">
            <Input
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              autoFocus
            />
          </Field>
          <Field label="New password">
            <Input
              type="password"
              autoComplete="new-password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              placeholder="At least 10 characters"
            />
          </Field>
          <Field label="Confirm new password">
            <Input
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </Field>
          {mismatch && <p className="text-xs text-bad">The passwords don&apos;t match.</p>}
          <p className="text-xs text-ink-soft">Your other devices get signed out.</p>
          <ErrorNote error={error} />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-[10px] border border-line bg-card px-4 py-2 text-[13px] font-medium text-ink transition hover:bg-paper"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!ready}
              className="rounded-[10px] bg-accent px-4 py-2 text-[13px] font-semibold text-white transition hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-45"
            >
              {busy ? 'Saving…' : 'Change password'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

/** "Check for updates" stays in place and changes its label with the answer;
 *  the "available" state is a link to the update wizard. */
function CheckItem({
  state,
  className,
  onClick,
  updateHref,
}: {
  state:
    | { kind: 'idle' }
    | { kind: 'checking' }
    | { kind: 'current' }
    | { kind: 'available'; version: string }
    | { kind: 'failed' };
  className: string;
  onClick: () => void;
  updateHref: string;
}): ReactElement {
  const icon = 'h-[15px] w-[15px] shrink-0';
  if (state.kind === 'available') {
    return (
      <a
        href={updateHref}
        target="_blank"
        rel="noreferrer"
        role="menuitem"
        className={`${className} text-accent-deep hover:bg-accent-soft/60`}
      >
        <Sparkles className={`${icon} text-accent`} />v{state.version} available
        <span className="ml-auto font-mono text-[10px]">→</span>
      </a>
    );
  }
  const label: Record<Exclude<typeof state.kind, 'available'>, ReactNode> = {
    idle: (
      <>
        <RefreshCw className={`${icon} text-ink-soft`} />
        Check for updates
      </>
    ),
    checking: (
      <>
        <RefreshCw className={`${icon} animate-spin text-ink-soft motion-reduce:animate-none`} />
        Checking…
      </>
    ),
    current: (
      <>
        <Check className={`${icon} text-ok`} />
        <span className="text-ok">Up to date</span>
      </>
    ),
    failed: (
      <>
        <CircleAlert className={`${icon} text-bad`} />
        <span className="text-bad">Couldn't reach postey.app</span>
      </>
    ),
  };
  return (
    <button
      type="button"
      role="menuitem"
      className={`${className} text-ink hover:bg-paper`}
      disabled={state.kind === 'checking'}
      onClick={onClick}
    >
      {label[state.kind]}
    </button>
  );
}

/**
 * What "destroy" means, before anyone leaves for the wizard. The wizard on
 * postey.app does the actual teardown and asks for the instance name to be
 * typed; this is the plain-language briefing so nobody arrives there
 * surprised. Opens the wizard in a new tab with this instance pre-filled.
 * The list mirrors the engine's destroy plan: workers, queues, bucket, D1.
 */
function DestroyDialog({ onClose }: { onClose: () => void }): ReactElement {
  const config = useInstanceConfig();
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref);

  const removed: { label: string; detail: string }[] = [
    { label: 'Three Workers', detail: 'send, dashboard, inbound' },
    { label: 'Database', detail: 'emails, inbox, templates, keys, suppressions' },
    { label: 'Events queue', detail: 'delivery lifecycle events' },
    { label: 'Bodies bucket', detail: 'stored email bodies and attachments' },
  ];

  return (
    // Portaled into <body>: rendered in place, the sidebar's transform made
    // it the containing block and clipped the overlay to the sidebar.
    <Layer
      onClose={onClose}
      backdrop="fixed inset-0 z-50 flex items-center justify-center bg-[#1c1916]/40 p-4 backdrop-blur-[1.5px]"
    >
      <div
        ref={ref}
        role="alertdialog"
        aria-modal="true"
        aria-label="Destroy this instance"
        className="w-full max-w-[440px] rounded-2xl border border-line-soft bg-card p-6 shadow-[0_32px_80px_-20px_rgba(30,25,18,0.5)]"
      >
        <div className="mb-3.5 flex items-center gap-3">
          <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[10px] bg-bad-soft text-bad">
            <AlertTriangle className="h-[17px] w-[17px]" />
          </span>
          <div className="min-w-0">
            <h2 className="text-[15.5px] font-semibold text-ink">
              {config?.sendingDomain ? (
                <>
                  Destroy{' '}
                  <code className="rounded-[5px] bg-paper-deep px-1.5 py-0.5 font-mono text-[14px] font-medium">
                    {config.sendingDomain}
                  </code>
                  ?
                </>
              ) : (
                'Destroy this instance?'
              )}
            </h2>
            <p className="mt-0.5 text-xs text-ink-soft">
              Everything Postey created in your Cloudflare account is removed. There is no undo.
            </p>
          </div>
        </div>

        <div className="rounded-xl bg-paper px-3.5 py-3">
          <p className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-ink-soft">
            Removed from your account
          </p>
          <ul className="flex flex-col gap-1.5">
            {removed.map((r) => (
              <li key={r.label} className="flex items-baseline gap-2.5 text-[13px]">
                <span aria-hidden className="h-1 w-1 shrink-0 rounded-full bg-line" />
                <span className="font-medium text-ink">{r.label}</span>
                <span className="text-ink-soft">{r.detail}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="mt-2.5 rounded-xl bg-warn-soft px-3.5 py-2.5 text-[12.5px] leading-relaxed text-[#6b4a00]">
          Your domain, DNS records, and Email Routing stay as they are. Mail sent to inbox addresses
          will bounce once the inbound Worker is gone.
        </div>
        <p className="mt-3 text-[12px] leading-relaxed text-ink-soft">
          Nothing is deleted yet. The wizard on postey.app asks you to type the instance name before
          it removes anything.
        </p>

        <div className="mt-4 flex justify-end gap-2 border-t border-line-soft pt-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-[10px] border border-line bg-card px-4 py-2 text-[13px] font-medium text-ink transition hover:bg-paper"
          >
            Cancel
          </button>
          <a
            href={destroyUrl(config)}
            target="_blank"
            rel="noreferrer"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-[10px] bg-bad px-4 py-2 text-[13px] font-semibold text-white transition hover:brightness-90"
          >
            Continue on postey.app
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    </Layer>
  );
}
