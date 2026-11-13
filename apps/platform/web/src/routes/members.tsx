import { useState, type FormEvent, type ReactElement } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy } from 'lucide-react';
import { api, fmtTime, fmtWhen } from '@/lib/api';
import {
  Button,
  ConfirmDialog,
  Drawer,
  Dropdown,
  Empty,
  ErrorNote,
  Field,
  Input,
  Modal,
  PageHeader,
  Table,
  useCopy,
} from '@/lib/ui';

export const Route = createFileRoute('/members')({
  component: MembersPage,
});

interface MemberRow {
  id: string;
  email: string;
  role: string;
  status: 'invited' | 'active' | 'paused';
  contact_email: string | null;
  created_at: number;
  mailbox: { id: string; address: string } | null;
  shared: { id: string; address: string }[];
  sent_7d: number;
  active_keys: number;
  invite_sent_at: number | null;
  invite_expired: boolean;
  is_you: boolean;
}

interface LinkResult {
  link: string;
  emailed: boolean;
  expires_at: number;
}

/** Plain status words, as everywhere in Postey. */
function statusOf(m: MemberRow): { label: string; className: string } {
  if (m.status === 'paused') return { label: 'Paused', className: 'bg-ink/10 text-ink-soft' };
  if (m.status === 'invited') {
    return m.invite_expired
      ? { label: 'Invite expired', className: 'bg-warn-soft text-warn' }
      : { label: 'Invited', className: 'bg-accent-soft text-accent-deep' };
  }
  return { label: 'Active', className: 'bg-ok-soft text-ok' };
}

function RolePill({ role }: { role: string }): ReactElement {
  return (
    <span
      className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ${
        role === 'admin' ? 'bg-ink-deep text-cream' : 'border border-line bg-card text-ink'
      }`}
    >
      {role === 'admin' ? 'Admin' : 'Member'}
    </span>
  );
}

function MembersPage(): ReactElement {
  const members = useQuery({
    queryKey: ['members'],
    queryFn: () => api.get<MemberRow[]>('/api/members'),
  });
  const [inviting, setInviting] = useState(false);
  const [sent, setSent] = useState<
    (LinkResult & { email: string; kind: 'invite' | 'reset' }) | null
  >(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const open = members.data?.find((m) => m.id === openId) ?? null;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader
        title="Members"
        sub="People who can sign in to this Postey. Members are employees: each gets one mailbox and signs in with it. Their own mailbox is private, admins included; they also see the inboxes you share with them."
        action={<Button onClick={() => setInviting(true)}>Add member</Button>}
      />

      {members.data?.length ? (
        <Table head={['Sign-in email', 'Role', 'Access', 'Last 7 days', 'Status']}>
          {members.data.map((m) => {
            const st = statusOf(m);
            return (
              <tr
                key={m.id}
                className="cursor-pointer transition hover:bg-paper/60"
                onClick={() => setOpenId(m.id)}
              >
                <td className="px-4 py-3">
                  <button
                    type="button"
                    className="text-left font-medium text-ink hover:underline"
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpenId(m.id);
                    }}
                  >
                    {m.email}
                  </button>
                  <div className="text-xs text-ink-soft">
                    {m.is_you
                      ? 'You'
                      : m.status === 'invited'
                        ? `Invite sent to ${m.contact_email ?? '-'}`
                        : m.contact_email && m.contact_email !== m.email
                          ? `personal: ${m.contact_email}`
                          : `Joined ${fmtWhen(m.created_at)}`}
                  </div>
                </td>
                <td className="px-4 py-3">
                  <RolePill role={m.role} />
                </td>
                <td className="px-4 py-3 text-xs text-ink-soft">
                  {m.role === 'admin'
                    ? 'Everything'
                    : m.shared.length
                      ? `Own mailbox + ${m.shared.length} shared`
                      : 'Own mailbox'}
                </td>
                <td className="px-4 py-3 text-xs text-ink-soft">
                  {m.status === 'invited' ? '-' : `${m.sent_7d} sent`}
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ${st.className}`}
                  >
                    {st.label}
                  </span>
                </td>
              </tr>
            );
          })}
        </Table>
      ) : (
        <Empty error={members.error} onRetry={() => void members.refetch()}>
          {members.isLoading ? 'Loading…' : 'Nobody yet.'}
        </Empty>
      )}

      <p className="max-w-3xl rounded-xl bg-warn-soft px-4 py-3 text-[13px] leading-relaxed text-[#5c4200]">
        Everyone sends through your Cloudflare account, so they share its daily limit and sender
        reputation. If someone&apos;s mail starts bouncing, pause them from their page.
      </p>

      {inviting && (
        <InviteDialog
          onClose={() => setInviting(false)}
          onSent={(r) => {
            setInviting(false);
            setSent({ ...r, kind: 'invite' });
          }}
        />
      )}
      {sent && <LinkSentDialog result={sent} onClose={() => setSent(null)} />}
      {open && (
        <MemberDrawer
          member={open}
          onClose={() => setOpenId(null)}
          onLink={(r, kind) => setSent({ ...r, email: open.email, kind })}
        />
      )}
    </div>
  );
}

/* ── add a member ──────────────────────────────────────────────────── */

function InviteDialog({
  onClose,
  onSent,
}: {
  onClose: () => void;
  onSent: (r: LinkResult & { email: string }) => void;
}): ReactElement {
  const qc = useQueryClient();
  const domains = useQuery({
    queryKey: ['domains'],
    queryFn: () => api.get<{ id: string; name: string; status: string }[]>('/api/domains'),
  });
  const usable = (domains.data ?? []).filter((d) => d.status !== 'archived');
  const [asAdmin, setAsAdmin] = useState(false);
  const [local, setLocal] = useState('');
  const [domainId, setDomainId] = useState('');
  const [contact, setContact] = useState('');
  const domain = domainId || usable[0]?.id || '';

  const invite = useMutation({
    mutationFn: () =>
      api.post<LinkResult & { id: string; email: string }>(
        '/api/members',
        asAdmin
          ? { role: 'admin', email: contact.trim() }
          : {
              role: 'member',
              domain_id: domain,
              local_part: local.trim(),
              contact_email: contact.trim(),
            }
      ),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['members'] });
      void qc.invalidateQueries({ queryKey: ['inbox-addresses'] });
      onSent(r);
    },
  });
  const ready = asAdmin ? contact.includes('@') : local.trim() && domain && contact.includes('@');
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (ready && !invite.isPending) invite.mutate();
  };

  return (
    <Modal
      title="Add a member"
      sub={
        asAdmin
          ? 'Admins manage everything, but can’t read members’ own mailboxes. They sign in with their own email.'
          : 'An employee gets one mailbox and signs in with it. They see nothing else.'
      }
      onClose={onClose}
    >
      <form onSubmit={submit} className="mt-2 space-y-4">
        {!asAdmin && (
          <div>
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-soft">
              Their mailbox
            </span>
            <div className="flex items-stretch">
              <input
                aria-label="Mailbox name"
                autoFocus
                value={local}
                onChange={(e) => setLocal(e.target.value.toLowerCase())}
                placeholder="sam"
                className="min-w-0 flex-1 rounded-l-[10px] border border-line bg-card px-3.5 py-2.5 font-mono text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/15"
              />
              <span className="flex items-center border-y border-line bg-paper px-2.5 font-mono text-sm text-ink-soft">
                @
              </span>
              <div className="min-w-[180px]">
                <Dropdown
                  full
                  value={domain}
                  onChange={setDomainId}
                  options={usable.map((d) => ({ value: d.id, label: d.name }))}
                />
              </div>
            </div>
            <p className="mt-1.5 text-xs text-ink-soft">
              This is also their sign-in email. Postey creates the mailbox if it doesn&apos;t exist
              yet.
            </p>
          </div>
        )}
        <Field label={asAdmin ? 'Their email' : 'Personal email'}>
          <Input
            type="email"
            value={contact}
            onChange={(e) => setContact(e.target.value)}
            placeholder="sam.rivera@gmail.com"
            autoFocus={asAdmin}
          />
        </Field>
        {!asAdmin && (
          <p className="-mt-2 text-xs text-ink-soft">
            Where the invite and future password-reset links go. Never used to sign in.
          </p>
        )}
        <label className="flex cursor-pointer items-center gap-2.5 rounded-[10px] bg-paper px-3 py-2.5 text-[12.5px] text-ink">
          <input
            type="checkbox"
            checked={asAdmin}
            onChange={(e) => setAsAdmin(e.target.checked)}
            className="accent-[#e63757]"
          />
          Make them an admin instead. Admins manage everything except members’ own mailboxes.
        </label>
        <p className="text-xs text-ink-soft">The link works once and expires in 7 days.</p>
        <ErrorNote error={invite.error} />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={!ready || invite.isPending}>
            {invite.isPending ? 'Sending…' : 'Send invite'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/* ── the link, to copy when email didn't get there ──────────────────── */

function LinkSentDialog({
  result,
  onClose,
}: {
  result: LinkResult & { email: string; kind: 'invite' | 'reset' };
  onClose: () => void;
}): ReactElement {
  const { copied, copy } = useCopy();
  const what = result.kind === 'invite' ? 'Invite' : 'Password reset link';
  return (
    <Modal
      title={result.emailed ? `${what} sent` : `${what} ready`}
      sub={
        result.emailed
          ? 'Emailed to their personal address. If it doesn’t arrive, send them this link yourself.'
          : 'It could not be emailed (no sending domain is active). Send them this link yourself.'
      }
      onClose={onClose}
      dismissible={false}
    >
      <div className="mt-3 flex gap-2">
        <input
          readOnly
          aria-label="Link"
          value={result.link}
          className="min-w-0 flex-1 rounded-[10px] border border-line bg-paper px-3 py-2 font-mono text-[12px] text-ink"
          onFocus={(e) => e.currentTarget.select()}
        />
        <Button variant="ghost" onClick={() => copy(result.link)}>
          <span className="flex items-center gap-1.5">
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied' : 'Copy link'}
          </span>
        </Button>
      </div>
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-[10px] bg-paper px-3.5 py-3 text-xs">
        <dt className="text-ink-soft">Signs in as</dt>
        <dd className="m-0 font-mono">{result.email}</dd>
        <dt className="text-ink-soft">Expires</dt>
        <dd className="m-0">{fmtTime(result.expires_at)}</dd>
      </dl>
      <p className="mt-3 text-xs text-ink-soft">
        Anyone with this link can set the password for {result.email}. Share it only with them.
      </p>
      <div className="mt-5 flex justify-end">
        <Button onClick={onClose}>Done</Button>
      </div>
    </Modal>
  );
}

/* ── one person ──────────────────────────────────────────────────── */

function MemberDrawer({
  member: m,
  onClose,
  onLink,
}: {
  member: MemberRow;
  onClose: () => void;
  onLink: (r: LinkResult, kind: 'invite' | 'reset') => void;
}): ReactElement {
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState<'remove' | 'pause' | 'admin' | null>(null);
  const done = (): void => {
    setConfirm(null);
    void qc.invalidateQueries({ queryKey: ['members'] });
    void qc.invalidateQueries({ queryKey: ['keys'] });
  };
  const resend = useMutation({
    mutationFn: () => api.post<LinkResult>(`/api/members/${m.id}/invite`),
    onSuccess: (r) => {
      done();
      onLink(r, 'invite');
    },
  });
  const reset = useMutation({
    mutationFn: () => api.post<LinkResult>(`/api/members/${m.id}/reset`),
    onSuccess: (r) => onLink(r, 'reset'),
  });
  const action = useMutation({
    mutationFn: (kind: 'remove' | 'pause' | 'resume' | 'admin') =>
      kind === 'remove'
        ? api.delete(`/api/members/${m.id}`)
        : kind === 'admin'
          ? api.put(`/api/members/${m.id}/role`, { role: 'admin' })
          : api.post(`/api/members/${m.id}/${kind}`),
    onSuccess: (_r, kind) => {
      done();
      if (kind === 'remove') onClose();
    },
  });
  const st = statusOf(m);
  const row = 'flex items-center justify-between gap-3 py-2.5 text-[13px]';

  return (
    <Drawer title={m.email} sub={<RolePill role={m.role} />} onClose={onClose}>
      <div className="space-y-6">
        <div className="divide-y divide-line-soft">
          <div className={row}>
            <span className="text-ink-soft">Status</span>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ${st.className}`}
            >
              {st.label}
            </span>
          </div>
          {m.role === 'member' && (
            <div className={row}>
              <span className="text-ink-soft">Mailbox</span>
              <span className="font-mono text-xs">{m.mailbox?.address ?? '-'}</span>
            </div>
          )}
          {m.role === 'member' && (
            <div className={row}>
              <span className="text-ink-soft">Shared inboxes</span>
              <span className="text-right font-mono text-xs">
                {m.shared.length ? m.shared.map((s) => s.address).join(', ') : 'none'}
              </span>
            </div>
          )}
          <div className={row}>
            <span className="text-ink-soft">Personal email</span>
            <span className="text-xs">{m.contact_email ?? '-'}</span>
          </div>
          <div className={row}>
            <span className="text-ink-soft">Sent, last 7 days</span>
            <span className="text-xs">{m.sent_7d}</span>
          </div>
          <div className={row}>
            <span className="text-ink-soft">Active keys</span>
            <span className="text-xs">{m.active_keys}</span>
          </div>
        </div>

        <div className="space-y-2">
          {m.status === 'invited' && (
            <Button variant="ghost" onClick={() => resend.mutate()} disabled={resend.isPending}>
              {resend.isPending ? 'Sending…' : 'Send a new invite link'}
            </Button>
          )}
          {m.status === 'active' && (
            <Button variant="ghost" onClick={() => reset.mutate()} disabled={reset.isPending}>
              {reset.isPending ? 'Sending…' : 'Send password reset link'}
            </Button>
          )}
          {m.role === 'member' && m.status !== 'invited' && (
            <div>
              <Button variant="ghost" onClick={() => setConfirm('admin')}>
                Make admin
              </Button>
            </div>
          )}
          <ErrorNote error={resend.error ?? reset.error} />
        </div>

        {!m.is_you && (
          <div className="space-y-3 rounded-xl border border-bad/20 bg-bad-soft/40 p-4">
            {m.status === 'paused' ? (
              <div className="flex items-center justify-between gap-3">
                <p className="text-[12.5px] text-ink">
                  They can&apos;t sign in and their keys don&apos;t work.
                </p>
                <Button variant="ghost" onClick={() => action.mutate('resume')}>
                  Resume
                </Button>
              </div>
            ) : (
              m.status === 'active' && (
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[12.5px] text-ink">
                    Pause: no sign-in, keys stop working. Nothing is deleted.
                  </p>
                  <Button variant="ghost" onClick={() => setConfirm('pause')}>
                    Pause
                  </Button>
                </div>
              )
            )}
            <div className="flex items-center justify-between gap-3">
              <p className="text-[12.5px] text-ink">
                Remove: signs them out and revokes their keys. Their mailbox and its mail stay.
              </p>
              <Button variant="danger" onClick={() => setConfirm('remove')}>
                Remove
              </Button>
            </div>
            {!confirm && <ErrorNote error={action.error} />}
          </div>
        )}
      </div>

      {confirm && (
        <ConfirmDialog
          title={
            confirm === 'remove'
              ? `Remove ${m.email}?`
              : confirm === 'pause'
                ? `Pause ${m.email}?`
                : `Make ${m.email} an admin?`
          }
          danger={confirm !== 'admin'}
          confirmLabel={
            confirm === 'remove' ? 'Remove' : confirm === 'pause' ? 'Pause' : 'Make admin'
          }
          confirmWord={confirm === 'remove' ? 'remove' : undefined}
          busy={action.isPending}
          onConfirm={() => action.mutate(confirm)}
          onCancel={() => setConfirm(null)}
        >
          <p className="text-[12.5px] leading-relaxed text-ink-soft">
            {confirm === 'remove'
              ? 'They are signed out everywhere and their keys are revoked. Their mailbox and its mail stay, and from then on admins can open it, like any address nobody signs in with.'
              : confirm === 'pause'
                ? 'They are signed out everywhere and their keys stop working until you resume them.'
                : 'Admins manage every domain, key and member, and open every mailbox except members’ own. Their own mailbox stops being private: other admins can open it. This can’t be turned back into a member.'}
          </p>
          <ErrorNote error={action.error} />
        </ConfirmDialog>
      )}
    </Drawer>
  );
}
