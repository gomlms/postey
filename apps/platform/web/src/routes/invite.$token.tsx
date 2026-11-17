import { useState, type ReactElement, type FormEvent, type ReactNode } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { KeyRound, LogOut, Lock, Check, Users } from 'lucide-react';
import { ErrorNote, Field } from '@/lib/ui';
import {
  AuthHeading,
  AuthLinks,
  AuthSplit,
  PanelItem,
  PanelLabel,
  PanelList,
  PasswordInput,
  authButtonClass,
} from '@/lib/auth-shell';

/* An invite or password-reset link. No session: the token in the link is
 * the credential, checked (and used up) by the server. */
export const Route = createFileRoute('/invite/$token')({
  component: InvitePage,
});

type LinkState =
  | { ok: true; kind: 'invite' | 'reset'; email: string; expires_at: number }
  | { ok: false; reason: 'expired' | 'used' | 'invalid' };

/* The loading and error states: nothing to explain yet, so no panel copy. */
function Shell({ children, panel }: { children: ReactNode; panel?: ReactNode }): ReactElement {
  return (
    <AuthSplit panel={panel ?? <div className="flex-1" />} foot={<AuthLinks />}>
      <div className="flex flex-col gap-[18px]">{children}</div>
    </AuthSplit>
  );
}

const LINK_COPY = {
  expired: {
    pill: 'Link expired',
    title: 'This link has expired',
    text: 'Ask the person who sent it for a new one. Older links stop working when a new one is sent.',
  },
  used: {
    pill: 'Already used',
    title: 'This link was already used',
    text: 'Sign in with your email and password.',
  },
  invalid: {
    pill: 'Not valid',
    title: 'This link is not valid',
    text: 'Check you copied the whole link, or ask for a new one.',
  },
} as const;

function InvitePage(): ReactElement {
  const { token } = Route.useParams();
  const link = useQuery({
    queryKey: ['invite', token],
    queryFn: async () => {
      const res = await fetch(`/api/invites/${encodeURIComponent(token)}`);
      const body = (await res.json().catch(() => null)) as {
        data?: LinkState;
        error?: string;
      } | null;
      if (!res.ok || !body?.data) throw new Error(body?.error ?? 'Could not check this link');
      return body.data;
    },
    retry: false,
    staleTime: Infinity,
  });

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mismatch = confirm.length > 0 && confirm !== password;
  const ready = password.length >= 10 && confirm === password && !busy;

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/invites/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) throw new Error(body?.error ?? 'Request failed');
      // Signed in now; the dashboard opens the right home for the role.
      window.location.replace('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setBusy(false);
    }
  };

  if (link.isLoading) {
    return (
      <Shell>
        <p className="text-sm text-ink-soft">Checking your link…</p>
      </Shell>
    );
  }
  if (link.isError || !link.data) {
    return (
      <Shell>
        <ErrorNote error={link.error ?? 'Could not check this link'} />
      </Shell>
    );
  }
  if (!link.data.ok) {
    const copy = LINK_COPY[link.data.reason];
    const others = (['expired', 'used', 'invalid'] as const).filter(
      (r) => r !== (link.data as { reason: string }).reason
    );
    return (
      <Shell
        panel={
          <div className="mx-auto flex w-full max-w-[400px] flex-1 flex-col justify-center gap-[22px] py-6">
            <PanelLabel>Other reasons a link stops working</PanelLabel>
            {others.map((r) => (
              <div
                key={r}
                className="flex flex-col gap-1.5 rounded-[14px] border border-line-soft bg-card px-[18px] py-4"
              >
                <span className="self-start rounded-full bg-warn-soft px-2.5 py-0.5 text-[11px] font-semibold text-warn">
                  {LINK_COPY[r].pill}
                </span>
                <span className="text-[15px] font-semibold">{LINK_COPY[r].title}</span>
                <span className="text-[13px] leading-normal text-ink-soft">
                  {LINK_COPY[r].text}
                </span>
              </div>
            ))}
          </div>
        }
      >
        <AuthHeading
          pill={
            <span className="self-start rounded-full bg-warn-soft px-2.5 py-0.5 text-[11.5px] font-semibold text-warn">
              {copy.pill}
            </span>
          }
          title={copy.title}
        >
          {copy.text}
        </AuthHeading>
        <a href="/login" className={`${authButtonClass} text-center`}>
          Go to sign in
        </a>
      </Shell>
    );
  }

  const invite = link.data.kind === 'invite';
  const email = link.data.email;
  return (
    <AuthSplit
      foot="This link works once."
      panel={
        invite ? (
          <PanelList label="What you get">
            <PanelItem icon={Lock} title="A private mailbox">
              Only you can read it in Postey. Admins can&apos;t open it.
            </PanelItem>
            <PanelItem icon={Users} title="Shared inboxes">
              Team addresses an admin shares with you appear next to your own.
            </PanelItem>
            <PanelItem icon={KeyRound} title="Keys for your AI tools">
              Let an AI client read and answer your mail through the MCP server.
            </PanelItem>
          </PanelList>
        ) : (
          <PanelList label="When you save">
            <PanelItem icon={LogOut} title="Your other devices are signed out">
              Anyone using your old password loses access straight away.
            </PanelItem>
            <PanelItem icon={Check} title="You're signed in here">
              No need to type the new password again on this device.
            </PanelItem>
          </PanelList>
        )
      }
    >
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
        {invite ? (
          <>
            <AuthHeading title="Your mailbox is ready">
              Choose a password to finish. From now on you sign in with this address.
            </AuthHeading>
            <div className="flex items-center gap-3 rounded-xl border border-line-soft bg-card px-3.5 py-3">
              <span
                aria-hidden
                className="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-ink-deep text-sm font-semibold uppercase text-cream"
              >
                {email.charAt(0)}
              </span>
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate font-mono text-[13px] font-medium">{email}</span>
                <span className="text-xs text-ink-soft">Your sign-in email</span>
              </div>
            </div>
          </>
        ) : (
          <AuthHeading title="Choose a new password">
            for <span className="font-mono text-[12.5px] text-ink">{email}</span>
          </AuthHeading>
        )}
        {/* Lets a password manager file the new password under the right account. */}
        <input type="email" autoComplete="username" value={email} readOnly hidden />
        <Field label={invite ? 'Password' : 'New password'}>
          <PasswordInput
            autoComplete="new-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 10 characters"
            autoFocus
          />
        </Field>
        <Field label="Confirm password">
          <PasswordInput
            autoComplete="new-password"
            required
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            className={mismatch ? 'border-bad' : ''}
          />
        </Field>
        {mismatch && (
          <p className="text-xs font-medium text-bad">The passwords don&apos;t match.</p>
        )}
        {!mismatch && confirm.length > 0 && password.length >= 10 && (
          <p className="text-xs font-medium text-ok">Passwords match.</p>
        )}
        <ErrorNote error={error} />
        <button type="submit" disabled={!ready} className={authButtonClass}>
          {busy ? 'Working…' : invite ? 'Join and sign in' : 'Save password and sign in'}
        </button>
      </form>
    </AuthSplit>
  );
}
