import { useState, type ReactElement, type FormEvent } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Bot, Inbox, Send } from 'lucide-react';
import { safeNext } from '@/lib/api';
import { ErrorNote, Field, Input } from '@/lib/ui';
import {
  AuthHeading,
  AuthLinks,
  AuthSplit,
  PanelItem,
  PanelList,
  PasswordInput,
  Wordmark,
  authButtonClass,
} from '@/lib/auth-shell';

export const Route = createFileRoute('/login')({
  component: LoginPage,
});

function LoginPage(): ReactElement {
  const claimStatus = useQuery({
    queryKey: ['claim-status'],
    queryFn: async () => {
      const res = await fetch('/api/claim-status');
      return (await res.json()) as { claimed: boolean; needsCode: boolean };
    },
  });
  const claiming = claimStatus.data ? !claimStatus.data.claimed : false;
  // The wizard hands the claim code over in the URL fragment (never logged).
  const fragmentCode = new URLSearchParams(window.location.hash.slice(1)).get('claim') ?? '';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [code, setCode] = useState(fragmentCode);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mismatch = claiming && confirm.length > 0 && confirm !== password;
  const ready = !busy && (!claiming || (password.length >= 10 && confirm === password));

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(claiming ? '/api/auth/claim' : '/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          claiming ? { email, password, code: code || undefined } : { email, password }
        ),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? 'Request failed');
      // Back to the page that sent you here, when it's a dashboard path.
      window.location.href =
        safeNext(new URLSearchParams(window.location.search).get('next')) ?? '/domains';
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setBusy(false);
    }
  };

  if (claiming) {
    return (
      <AuthSplit
        foot={<AuthLinks />}
        panel={
          <PanelList label="What happens next">
            <PanelItem step={1} current title="Create the admin account">
              That&apos;s this page.
            </PanelItem>
            <PanelItem step={2} title="Add your domain">
              Postey walks you through turning on sending and receiving in Cloudflare.
            </PanelItem>
            <PanelItem step={3} title="Send your first email">
              Create an API key, or connect an AI client to the MCP server.
            </PanelItem>
          </PanelList>
        }
      >
        <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
          <AuthHeading
            pill={
              <span className="self-start rounded-full bg-ok-soft px-2.5 py-0.5 text-[11.5px] font-semibold text-ok">
                New install
              </span>
            }
            title="Create the admin account"
          >
            You&apos;re the first person here, so this account runs the instance. You can add more
            people later.
          </AuthHeading>
          {claimStatus.data?.needsCode && (
            <Field label="Claim code">
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="from the deploy wizard"
                className="font-mono text-[13px]"
              />
              {fragmentCode && code === fragmentCode && (
                <span className="mt-1.5 block text-xs text-ink-soft">
                  Filled in from the deploy wizard.
                </span>
              )}
            </Field>
          )}
          <Field label="Email">
            <Input
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label="Password">
            <PasswordInput
              autoComplete="new-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 10 characters"
            />
          </Field>
          <Field label="Confirm password">
            <PasswordInput
              autoComplete="new-password"
              required
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </Field>
          {mismatch && (
            <p className="text-xs font-medium text-bad">The passwords don&apos;t match.</p>
          )}
          <ErrorNote error={error} />
          <button type="submit" disabled={!ready} className={authButtonClass}>
            {busy ? 'Working…' : 'Create account and sign in'}
          </button>
        </form>
      </AuthSplit>
    );
  }

  return (
    <AuthSplit
      panelFirst
      foot={<AuthLinks center />}
      panel={
        <div className="flex flex-1 flex-col justify-between gap-12">
          <div className="max-[859px]:hidden">
            <Wordmark />
          </div>
          <div className="flex flex-col gap-8">
            <h2 className="max-w-[420px] text-[32px] font-semibold leading-[1.1] tracking-[-0.035em] sm:text-[38px]">
              Email for your app, your team and your agents.
            </h2>
            <div className="flex flex-col gap-4 text-sm leading-normal">
              <Line icon={Send} name="Send">
                with a Resend-compatible API
              </Line>
              <Line icon={Inbox} name="Inbox">
                with replies threaded to what you sent
              </Line>
              <Line icon={Bot} name="Agents">
                read and reply through the MCP server
              </Line>
            </div>
          </div>
          <div className="text-xs text-ink-soft">Runs on your own Cloudflare account</div>
        </div>
      }
    >
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-[18px]">
        <AuthHeading title="Sign in">
          to <span className="font-mono text-[12.5px] text-ink">{window.location.host}</span>
        </AuthHeading>
        <Field label="Email">
          <Input
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
        <Field label="Password">
          <PasswordInput
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <ErrorNote error={error} />
        <button type="submit" disabled={busy} className={authButtonClass}>
          {busy ? 'Working…' : 'Sign in'}
        </button>
        <p className="text-[12.5px] leading-relaxed text-ink-soft">
          Forgot your password? Ask an admin to send you a reset link.
        </p>
      </form>
    </AuthSplit>
  );
}

function Line({
  icon: Icon,
  name,
  children,
}: {
  icon: typeof Send;
  name: string;
  children: string;
}): ReactElement {
  return (
    <div className="flex items-start gap-3">
      <Icon aria-hidden className="mt-0.5 h-[18px] w-[18px] flex-none text-accent-deep" />
      <span>
        <span className="font-semibold">{name}</span>{' '}
        <span className="text-ink-soft">{children}</span>
      </span>
    </div>
  );
}
