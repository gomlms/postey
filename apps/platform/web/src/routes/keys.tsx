import { useState, type ReactElement, type FormEvent } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useInstanceConfig } from '@/lib/instance';
import { api, fmtTime } from '@/lib/api';
import { lazy, Suspense } from 'react';
import { Code } from 'lucide-react';
import { useMe } from '@/lib/me';
import type { InboxAddressRow } from './__root';
import {
  Button,
  ConfirmDialog,
  Dropdown,
  Empty,
  ErrorNote,
  Field,
  FilterChip,
  Input,
  Modal,
  PageHeader,
  Segmented,
  Table,
  useCopy,
} from '@/lib/ui';

const CodeEditor = lazy(() => import('@/lib/code-editor'));
const SNIPPET_LANG = { curl: 'shell', node: 'javascript', python: 'python', mcp: 'shell' } as const;

/* ── send snippets ──────────────────────────────────────────────── */

type Lang = 'curl' | 'node' | 'python' | 'mcp';

function buildSnippet(lang: Lang, sendUrl: string, key: string, from: string): string {
  const url = `${sendUrl}/api/emails`;
  switch (lang) {
    case 'curl':
      return `curl -X POST ${url} \\
  -H "Authorization: Bearer ${key}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "from": "Acme <${from}>",
    "to": ["user@example.com"],
    "subject": "Hello from Postey",
    "html": "<h1>It works!</h1>"
  }'`;
    case 'node':
      return `const res = await fetch("${url}", {
  method: "POST",
  headers: {
    Authorization: "Bearer ${key}",
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    from: "Acme <${from}>",
    to: ["user@example.com"],
    subject: "Hello from Postey",
    html: "<h1>It works!</h1>",
  }),
});
const { id } = await res.json();`;
    case 'python':
      return `import requests

res = requests.post(
    "${url}",
    headers={
        "Authorization": "Bearer ${key}",
        "User-Agent": "my-app/1.0",  # bot protection dislikes default UAs
    },
    json={
        "from": "Acme <${from}>",
        "to": ["user@example.com"],
        "subject": "Hello from Postey",
        "html": "<h1>It works!</h1>",
    },
)
print(res.json()["id"])`;
    case 'mcp':
      return `# Give a coding agent its own email tools:
claude mcp add --transport http postey ${sendUrl}/api/mcp \\
  --header "Authorization: Bearer ${key}"`;
  }
}

function SendSnippets({ apiKey }: { apiKey: string | null }): ReactElement {
  const [lang, setLang] = useState<Lang>('curl');
  const { copied, copy } = useCopy();
  const config = useInstanceConfig();
  const domains = useQuery({
    queryKey: ['domains'],
    queryFn: () => api.get<{ id: string; name: string; status: string }[]>('/api/domains'),
  });

  const sendUrl = config?.sendUrl ?? 'https://<your-send-worker>';
  const domain =
    domains.data?.find((d) => d.status === 'active')?.name ??
    config?.sendingDomain ??
    'your-domain.com';
  const snippet = buildSnippet(lang, sendUrl, apiKey ?? '<YOUR_API_KEY>', `hello@${domain}`);

  return (
    <div className="mt-4">
      <div className="flex items-center justify-between">
        <Segmented
          options={['curl', 'node', 'python', 'mcp'] as const}
          value={lang}
          onChange={setLang}
        />
        <button
          onClick={() => copy(snippet)}
          className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
            copied
              ? 'bg-accent-soft text-accent-deep'
              : 'border border-line text-ink-soft hover:bg-card hover:text-ink'
          }`}
        >
          {copied ? 'Copied ✓' : 'Copy'}
        </button>
      </div>
      <div className="mt-3 overflow-hidden rounded-xl border border-line">
        <Suspense
          fallback={
            <div className="flex h-[220px] items-center justify-center bg-card text-xs text-ink-soft">
              Loading…
            </div>
          }
        >
          <CodeEditor value={snippet} lang={SNIPPET_LANG[lang]} readOnly height="240px" />
        </Suspense>
      </div>
    </div>
  );
}

function CopyKey({ value }: { value: string }): ReactElement {
  const { copied, copy } = useCopy();
  return (
    <button
      type="button"
      onClick={() => {
        copy(value);
      }}
      className={`shrink-0 rounded-lg border px-3.5 py-2 text-xs font-bold transition ${
        copied
          ? 'border-transparent bg-accent text-white'
          : 'border-accent/35 bg-white text-accent-deep hover:bg-accent-soft'
      }`}
    >
      {copied ? 'Copied ✓' : 'Copy'}
    </button>
  );
}

export const Route = createFileRoute('/keys')({
  component: KeysPage,
});

interface KeyRow {
  id: string;
  name: string;
  key_prefix: string;
  domain_name: string | null;
  /** 'full' (admin keys: the whole API) or 'inbox' (a member's key). */
  scope: string;
  /** An inbox key pinned to one mailbox. */
  address: string | null;
  owner_email: string | null;
  last_used_at: number | null;
  created_at: number;
  revoked_at: number | null;
}

/** What a key can reach, in words. */
const reach = (k: KeyRow): string =>
  k.scope === 'full'
    ? (k.domain_name ?? 'all domains')
    : k.address
      ? `inbox: ${k.address}`
      : 'inbox: all their mailboxes';

function KeysPage(): ReactElement {
  const me = useMe();
  const admin = me.data?.role === 'admin';
  if (me.data && !admin) return <MemberKeysPage />;
  return <AdminKeysPage />;
}

function AdminKeysPage(): ReactElement {
  const qc = useQueryClient();
  const keys = useQuery({ queryKey: ['keys'], queryFn: () => api.get<KeyRow[]>('/api/keys') });
  const domains = useQuery({
    queryKey: ['domains'],
    queryFn: () => api.get<{ id: string; name: string; status: string }[]>('/api/domains'),
  });
  const scopable = domains.data?.filter((d) => d.status === 'active');
  const [name, setName] = useState('');
  const [domainId, setDomainId] = useState('');
  const [creating, setCreating] = useState(false);
  /** Copy-once key from the last create, shown inside the create modal. */
  const [minted, setMinted] = useState<{ key: string; name: string; scope: string } | null>(null);
  const [revoking, setRevoking] = useState<KeyRow | null>(null);
  const [howto, setHowto] = useState(false);
  const [filter, setFilter] = useState<'active' | 'revoked' | 'all'>('active');
  const create = useMutation({
    mutationFn: () =>
      api.post<{ id: string; key: string }>('/api/keys', {
        name,
        ...(domainId ? { domain_id: domainId } : {}),
      }),
    onSuccess: (data) => {
      setMinted({
        key: data.key,
        name,
        scope: scopable?.find((d) => d.id === domainId)?.name ?? 'all domains',
      });
      setName('');
      setDomainId('');
      qc.invalidateQueries({ queryKey: ['keys'] });
    },
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api.delete(`/api/keys/${id}`),
    onSuccess: () => {
      setRevoking(null);
      qc.invalidateQueries({ queryKey: ['keys'] });
    },
  });
  const closeCreate = (): void => {
    setCreating(false);
    setMinted(null);
    create.reset();
  };

  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (name) create.mutate();
  };

  const activeKeys = keys.data?.filter((k) => !k.revoked_at) ?? [];
  const revokedKeys = keys.data?.filter((k) => k.revoked_at) ?? [];
  const visible =
    filter === 'all' ? (keys.data ?? []) : filter === 'active' ? activeKeys : revokedKeys;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader
        title="API keys"
        sub="Keys are hashed at rest and shown once. Admin keys use the whole API; members' inbox keys reach only their own mailboxes."
        action={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setHowto(true)}
              className="flex items-center gap-2 whitespace-nowrap rounded-[10px] border border-line bg-card px-3.5 py-2 text-[13.5px] font-medium text-ink transition hover:bg-paper"
            >
              <Code className="h-4 w-4 text-ink-soft" />
              How to send
            </button>
            <Button
              onClick={() => {
                setName('');
                setDomainId('');
                create.reset();
                setMinted(null);
                setCreating(true);
              }}
            >
              Create key
            </Button>
          </div>
        }
      />
      <div className="flex flex-wrap gap-1.5">
        <FilterChip
          active={filter === 'active'}
          onClick={() => setFilter('active')}
          label="Active"
          count={activeKeys.length}
          dot="bg-ok"
        />
        <FilterChip
          active={filter === 'revoked'}
          onClick={() => setFilter('revoked')}
          label="Revoked"
          count={revokedKeys.length}
          dot="bg-ink-soft"
        />
        <FilterChip
          active={filter === 'all'}
          onClick={() => setFilter('all')}
          label="All"
          count={keys.data?.length ?? 0}
        />
      </div>

      {visible.length ? (
        <Table head={['Name', 'Key', 'Reaches', 'Owner', 'Last used', '']}>
          {visible.map((k) => (
            <tr key={k.id} className={k.revoked_at ? 'opacity-50' : ''}>
              <td className="px-4 py-3 font-medium">{k.name}</td>
              <td className="px-4 py-3 font-mono text-xs">{k.key_prefix}…</td>
              <td className="px-4 py-3 text-xs text-ink-soft">{reach(k)}</td>
              <td className="px-4 py-3 text-xs">
                <span className="flex items-center gap-2">
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                      k.scope === 'full'
                        ? 'bg-ink-deep text-cream'
                        : 'border border-line bg-card text-ink'
                    }`}
                  >
                    {k.scope === 'full' ? 'Admin' : 'Inbox'}
                  </span>
                  <span className="truncate text-ink-soft">{k.owner_email ?? '-'}</span>
                </span>
              </td>
              <td className="px-4 py-3 text-xs text-ink-soft">
                {k.revoked_at ? `revoked ${fmtTime(k.revoked_at)}` : fmtTime(k.last_used_at)}
              </td>
              <td className="px-4 py-3 text-right">
                {!k.revoked_at && (
                  <Button
                    variant="danger"
                    onClick={() => {
                      revoke.reset();
                      setRevoking(k);
                    }}
                  >
                    Revoke
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </Table>
      ) : (
        <Empty error={keys.error} onRetry={() => void keys.refetch()}>
          {keys.isLoading
            ? 'Loading…'
            : filter === 'active'
              ? 'No active keys.'
              : filter === 'revoked'
                ? 'No revoked keys.'
                : 'No keys yet.'}
        </Empty>
      )}

      {creating && !minted && (
        <Modal
          title="Create an API key"
          sub="Shown once, then only its prefix."
          onClose={closeCreate}
        >
          <form onSubmit={submit} className="mt-4 space-y-4">
            <Field label="Name">
              <Input
                autoFocus
                placeholder="production backend"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <Field label="Scope">
              <Dropdown
                full
                value={domainId}
                onChange={setDomainId}
                options={[
                  { value: '', label: 'All domains' },
                  ...(scopable ?? []).map((d) => ({ value: d.id, label: d.name })),
                ]}
              />
            </Field>
            <p className="text-xs leading-relaxed text-ink-soft">
              A scoped key can only send from its domain, and only sees that domain's emails,
              templates, and suppressions. Prefer scoped keys for anything embedded in an app.
            </p>
            <ErrorNote error={create.error} />
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="ghost" type="button" onClick={closeCreate}>
                Cancel
              </Button>
              <Button type="submit" disabled={create.isPending || !name}>
                Create key
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {creating && minted && (
        <Modal
          title={
            <span className="flex items-center gap-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ok-soft text-sm font-bold text-ok">
                ✓
              </span>
              {minted.name} created
            </span>
          }
          sub={
            minted.scope === 'all domains' ? 'Valid for all domains' : `Scoped to ${minted.scope}`
          }
          onClose={closeCreate}
          // The key is shown once: a stray click outside or Escape must not
          // throw it away. Only Done closes this.
          dismissible={false}
        >
          <div className="mt-4 rounded-xl bg-accent-soft px-4 py-3.5 ring-1 ring-accent/25">
            <p className="text-xs font-semibold text-accent-deep">
              Copy this key now - it is shown exactly once:
            </p>
            <div className="mt-2 flex items-center gap-2.5">
              <code className="min-w-0 flex-1 select-all break-all rounded-lg border border-accent/25 bg-white px-3 py-2 font-mono text-[12.5px]">
                {minted.key}
              </code>
              <CopyKey value={minted.key} />
            </div>
            <p className="mt-2 text-[11px] text-ink-soft">
              Lost keys cannot be recovered - revoke and mint a new one instead.
            </p>
          </div>
          <SendSnippets apiKey={minted.key} />
          <div className="mt-5 flex justify-end">
            <Button onClick={closeCreate}>Done</Button>
          </div>
        </Modal>
      )}

      {revoking && (
        <ConfirmDialog
          title={`Revoke ${revoking.name}?`}
          sub="This cannot be undone."
          confirmLabel="Revoke key"
          busy={revoke.isPending}
          onConfirm={() => revoke.mutate(revoking.id)}
          onCancel={() => setRevoking(null)}
        >
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-[10px] border border-line-soft bg-paper px-3.5 py-3 text-xs">
            <dt className="text-ink-soft">Key</dt>
            <dd className="m-0 font-mono">{revoking.key_prefix}…</dd>
            <dt className="text-ink-soft">Reaches</dt>
            <dd className="m-0 font-medium">{reach(revoking)}</dd>
            <dt className="text-ink-soft">Last used</dt>
            <dd className="m-0">{fmtTime(revoking.last_used_at)}</dd>
          </dl>
          <p className="mt-3 text-[12.5px] leading-relaxed text-ink-soft">
            Requests authenticated with this key are rejected immediately - anything still deployed
            with it stops sending. Emails already sent and their logs are kept.
          </p>
          <ErrorNote error={revoke.error} />
        </ConfirmDialog>
      )}

      {howto && (
        <Modal
          title="How to send"
          sub="Point your client at this instance's send API."
          onClose={() => setHowto(false)}
        >
          <p className="text-[13px] leading-relaxed text-ink-soft">
            POST Resend-shaped payloads to <code className="font-mono text-xs">/api/emails</code>{' '}
            with any key. Supports templates (template_id + variables), attachments (base64), and
            idempotency keys - the MCP server tab wires a coding agent to your instance's built-in
            MCP server.
          </p>
          <SendSnippets apiKey={null} />
        </Modal>
      )}
    </div>
  );
}

/* ── a member's keys: inbox keys only ─────────────────────────────── */

function MemberKeysPage(): ReactElement {
  const qc = useQueryClient();
  const config = useInstanceConfig();
  const keys = useQuery({ queryKey: ['keys'], queryFn: () => api.get<KeyRow[]>('/api/keys') });
  const addresses = useQuery({
    queryKey: ['inbox-addresses'],
    queryFn: () => api.get<InboxAddressRow[]>('/api/inbox/addresses'),
  });
  const mailboxes = addresses.data ?? [];
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [one, setOne] = useState(false);
  const [addressId, setAddressId] = useState('');
  const [minted, setMinted] = useState<{ key: string; name: string } | null>(null);
  const [revoking, setRevoking] = useState<KeyRow | null>(null);

  const create = useMutation({
    mutationFn: () =>
      api.post<{ id: string; key: string }>('/api/keys', {
        name,
        ...(one && addressId ? { address_id: addressId } : {}),
      }),
    onSuccess: (data) => {
      setMinted({ key: data.key, name });
      qc.invalidateQueries({ queryKey: ['keys'] });
    },
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api.delete(`/api/keys/${id}`),
    onSuccess: () => {
      setRevoking(null);
      qc.invalidateQueries({ queryKey: ['keys'] });
    },
  });
  const open = (): void => {
    setName('');
    setOne(false);
    setAddressId(mailboxes[0]?.id ?? '');
    setMinted(null);
    create.reset();
    setCreating(true);
  };
  const close = (): void => {
    setCreating(false);
    setMinted(null);
  };
  const active = keys.data?.filter((k) => !k.revoked_at) ?? [];
  const label = (a: InboxAddressRow): string => `${a.local_part}@${a.domain_name}`;
  const mcpUrl = `${config?.sendUrl ?? 'https://<your-send-worker>'}/api/mcp`;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader
        title="API keys"
        sub="Inbox keys let an AI client or script read and reply to your mail. They can't send new email or reach anything else."
        action={<Button onClick={open}>New key</Button>}
      />
      {active.length ? (
        <Table head={['Name', 'Key', 'Reaches', 'Last used', '']}>
          {active.map((k) => (
            <tr key={k.id}>
              <td className="px-4 py-3 font-medium">{k.name}</td>
              <td className="px-4 py-3 font-mono text-xs">{k.key_prefix}…</td>
              <td className="px-4 py-3 text-xs text-ink-soft">{k.address ?? 'all my mailboxes'}</td>
              <td className="px-4 py-3 text-xs text-ink-soft">{fmtTime(k.last_used_at)}</td>
              <td className="px-4 py-3 text-right">
                <Button
                  variant="danger"
                  onClick={() => {
                    revoke.reset();
                    setRevoking(k);
                  }}
                >
                  Revoke
                </Button>
              </td>
            </tr>
          ))}
        </Table>
      ) : (
        <Empty error={keys.error} onRetry={() => void keys.refetch()}>
          {keys.isLoading ? 'Loading…' : 'No keys yet.'}
        </Empty>
      )}

      {creating && !minted && (
        <Modal title="New inbox key" sub="Shown once, then only its prefix." onClose={close}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (name) create.mutate();
            }}
            className="mt-4 space-y-4"
          >
            <Field label="Name">
              <Input
                autoFocus
                placeholder="support agent"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <fieldset className="space-y-2">
              <legend className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-soft">
                Reaches
              </legend>
              <label
                className={`flex cursor-pointer gap-3 rounded-xl border px-3.5 py-3 ${
                  !one ? 'border-accent bg-accent-soft/60' : 'border-line bg-card'
                }`}
              >
                <input
                  type="radio"
                  name="reach"
                  checked={!one}
                  onChange={() => setOne(false)}
                  className="mt-0.5 accent-[#e63757]"
                />
                <span className="text-[13px]">
                  <span className="block font-semibold">All my mailboxes</span>
                  <span className="mt-0.5 block font-mono text-[11.5px] text-ink-soft">
                    {mailboxes.map(label).join(' · ') || '-'}
                  </span>
                  <span className="mt-1 block text-xs text-ink-soft">
                    Follows your access: a shared inbox taken away from you drops off this key too.
                  </span>
                </span>
              </label>
              <label
                className={`flex cursor-pointer gap-3 rounded-xl border px-3.5 py-3 ${
                  one ? 'border-accent bg-accent-soft/60' : 'border-line bg-card'
                }`}
              >
                <input
                  type="radio"
                  name="reach"
                  checked={one}
                  onChange={() => setOne(true)}
                  className="mt-0.5 accent-[#e63757]"
                />
                <span className="min-w-0 flex-1 text-[13px]">
                  <span className="block font-semibold">Just one mailbox</span>
                  {one && (
                    <span className="mt-2 block">
                      <Dropdown
                        full
                        value={addressId}
                        onChange={setAddressId}
                        options={mailboxes.map((a) => ({ value: a.id, label: label(a) }))}
                      />
                    </span>
                  )}
                </span>
              </label>
            </fieldset>
            <p className="text-xs leading-relaxed text-ink-soft">
              This key can list and read received mail and attachments, read whole conversations,
              and reply. It can&apos;t send new email, use templates or suppressions, or read the
              email log.
            </p>
            <ErrorNote error={create.error} />
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="ghost" type="button" onClick={close}>
                Cancel
              </Button>
              <Button type="submit" disabled={create.isPending || !name || (one && !addressId)}>
                Create key
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {creating && minted && (
        <Modal title={`${minted.name} created`} sub="Inbox key" onClose={close} dismissible={false}>
          <div className="mt-4 rounded-xl bg-accent-soft px-4 py-3.5 ring-1 ring-accent/25">
            <p className="text-xs font-semibold text-accent-deep">
              Copy this key now - it is shown exactly once:
            </p>
            <div className="mt-2 flex items-center gap-2.5">
              <code className="min-w-0 flex-1 select-all break-all rounded-lg border border-accent/25 bg-white px-3 py-2 font-mono text-[12.5px]">
                {minted.key}
              </code>
              <CopyKey value={minted.key} />
            </div>
          </div>
          <p className="mt-4 text-[13px] text-ink-soft">Connect an AI client with:</p>
          <pre className="mt-2 overflow-x-auto rounded-xl bg-ink-deep px-4 py-3 font-mono text-[12px] text-cream">
            {`claude mcp add --transport http postey ${mcpUrl} \\\n  --header "Authorization: Bearer ${minted.key}"`}
          </pre>
          <div className="mt-5 flex justify-end">
            <Button onClick={close}>Done</Button>
          </div>
        </Modal>
      )}

      {revoking && (
        <ConfirmDialog
          title={`Revoke ${revoking.name}?`}
          sub="This cannot be undone."
          confirmLabel="Revoke key"
          busy={revoke.isPending}
          onConfirm={() => revoke.mutate(revoking.id)}
          onCancel={() => setRevoking(null)}
        >
          <p className="text-[12.5px] leading-relaxed text-ink-soft">
            Anything using this key stops working immediately.
          </p>
          <ErrorNote error={revoke.error} />
        </ConfirmDialog>
      )}
    </div>
  );
}
