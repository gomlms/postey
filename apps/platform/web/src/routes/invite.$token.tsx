import { useState, type ReactElement, type FormEvent, type ReactNode } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { ErrorNote, Field, Input } from '@/lib/ui';

/* An invite or password-reset link. No session: the token in the link is
 * the credential, checked (and used up) by the server. */
export const Route = createFileRoute('/invite/$token')({
  component: InvitePage,
});

type LinkState =
  | { ok: true; kind: 'invite' | 'reset'; email: string; expires_at: number }
  | { ok: false; reason: 'expired' | 'used' | 'invalid' };

function Shell({ children }: { children: ReactNode }): ReactElement {
  return (
    <div className="flex min-h-screen items-center justify-center bg-paper px-5">
      <div className="relative w-full max-w-sm">
        <div className="mb-7 flex items-center justify-center gap-2.5">
          <img src="/logo.svg" alt="" className="h-9 w-9" />
          <span className="text-[22px] font-semibold tracking-tight">
            postey<span className="text-accent">.</span>
          </span>
        </div>
        <div className="space-y-4 rounded-[20px] border border-line-soft bg-card p-7 shadow-[0_12px_40px_-16px_rgba(30,25,18,0.18)]">
          {children}
        </div>
      </div>
    </div>
  );
}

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
    const copy = {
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
    }[link.data.reason];
    return (
      <Shell>
        <span className="inline-block rounded-full bg-warn-soft px-2.5 py-0.5 text-[11.5px] font-semibold text-warn">
          {copy.pill}
        </span>
        <h1 className="text-[17px] font-semibold">{copy.title}</h1>
        <p className="text-[13px] leading-relaxed text-ink-soft">{copy.text}</p>
        <a
          href="/login"
          className="inline-block rounded-[10px] bg-accent px-4 py-2 text-sm font-medium text-white transition hover:bg-accent-deep"
        >
          Go to sign in
        </a>
      </Shell>
    );
  }

  const invite = link.data.kind === 'invite';
  return (
    <Shell>
      <form onSubmit={(e) => void submit(e)} className="space-y-4">
        <div>
          <h1 className="text-[17px] font-semibold">
            {invite ? 'Join Postey' : 'Choose a new password'}
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-ink-soft">
            {invite
              ? 'Choose a password to finish. You’ll sign in with this email from now on.'
              : 'Your other devices will be signed out.'}
          </p>
        </div>
        <Field label="Your sign-in email">
          <Input type="email" value={link.data.email} readOnly className="bg-paper text-ink-soft" />
        </Field>
        <Field label="Password">
          <Input
            type="password"
            autoComplete="new-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 10 characters"
            autoFocus
          />
        </Field>
        <Field label="Confirm password">
          <Input
            type="password"
            autoComplete="new-password"
            required
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </Field>
        {mismatch && <p className="text-xs text-bad">The passwords don&apos;t match.</p>}
        {!mismatch && confirm.length > 0 && password.length >= 10 && (
          <p className="text-xs text-ok">Passwords match.</p>
        )}
        <ErrorNote error={error} />
        <button
          type="submit"
          disabled={!ready}
          className="w-full rounded-[10px] bg-accent px-4 py-2.5 text-sm font-medium text-white transition hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-45"
        >
          {busy ? 'Working…' : invite ? 'Join and sign in' : 'Save password and sign in'}
        </button>
      </form>
    </Shell>
  );
}
