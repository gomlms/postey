/**
 * One person, in a side panel: who they are and what they can reach, the
 * links you can send them, and pausing or removing them.
 */
import { useState, type ReactElement } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, fmtTime, fmtWhen } from '@/lib/api';
import { Btn, Facts, Label } from '@/lib/kit';
import { ConfirmDialog, Drawer, ErrorNote } from '@/lib/ui';
import type { LinkResult, MemberRow } from './model';
import { Avatar, RoleBadge, StatusBadge } from './parts';

type Confirm = 'remove' | 'pause' | 'admin';

const CONFIRM: Record<Confirm, { title: (email: string) => string; label: string; text: string }> =
  {
    remove: {
      title: (email) => `Remove ${email}?`,
      label: 'Remove',
      text: 'They are signed out everywhere and their keys are revoked. Their mailbox and its mail stay, and from then on admins can open it, like any address nobody signs in with.',
    },
    pause: {
      title: (email) => `Pause ${email}?`,
      label: 'Pause',
      text: 'They are signed out everywhere and their keys stop working until you resume them.',
    },
    admin: {
      title: (email) => `Make ${email} an admin?`,
      label: 'Make admin',
      text: 'Admins manage every domain, key and member, and open every mailbox except members’ own. Their own mailbox stops being private: other admins can open it. This can’t be turned back into a member.',
    },
  };

/** An action with what it does, and its button on the right. */
function ActionRow({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children: ReactElement;
}): ReactElement {
  return (
    <div className="flex items-center justify-between gap-4 border-t border-paper-deep py-3 first:border-t-0">
      <div className="min-w-0">
        <p className="text-[13px] font-semibold text-ink">{title}</p>
        <p className="mt-0.5 text-[12.5px] leading-relaxed text-ink-soft">{text}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function MemberPanel({
  member: m,
  onClose,
  onLink,
}: {
  member: MemberRow;
  onClose: () => void;
  onLink: (r: LinkResult, kind: 'invite' | 'reset') => void;
}): ReactElement {
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState<Confirm | null>(null);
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
    mutationFn: (kind: Confirm | 'resume') =>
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
  const member = m.role === 'member';

  return (
    <Drawer
      title={
        <span className="flex items-center gap-3">
          <Avatar email={m.email} size={40} />
          <span className="min-w-0 break-all">{m.email}</span>
        </span>
      }
      sub={
        <span className="mt-2 flex flex-wrap items-center gap-2">
          <RoleBadge role={m.role} />
          <StatusBadge m={m} />
          {m.is_you && <span className="text-xs text-ink-soft">This is you</span>}
        </span>
      }
      onClose={onClose}
    >
      <div className="grid gap-7">
        <div>
          <Label>About</Label>
          <div className="mt-2">
            <Facts
              rows={[
                ...(member
                  ? ([
                      [
                        'Mailbox',
                        <span className="font-mono text-xs">{m.mailbox?.address ?? 'None'}</span>,
                      ],
                      [
                        'Shared inboxes',
                        m.shared.length ? (
                          <span className="font-mono text-xs">
                            {m.shared.map((s) => s.address).join(', ')}
                          </span>
                        ) : (
                          <span className="text-ink-soft">None</span>
                        ),
                      ],
                    ] as [string, ReactElement][])
                  : ([['Can open', 'Everything except members’ own mailboxes']] as [
                      string,
                      string,
                    ][])),
                ['Personal email', m.contact_email ?? <span className="text-ink-soft">None</span>],
                ['Sent, last 7 days', String(m.sent_7d)],
                ['Active keys', String(m.active_keys)],
                [
                  m.status === 'invited' ? 'Invited' : 'Joined',
                  <span title={fmtTime(m.invite_sent_at ?? m.created_at)}>
                    {fmtWhen(
                      m.status === 'invited' ? (m.invite_sent_at ?? m.created_at) : m.created_at
                    )}
                  </span>,
                ],
              ]}
            />
          </div>
        </div>

        {(m.status !== 'paused' || member) && (
          <div>
            <Label>Access</Label>
            <div className="mt-1">
              {m.status === 'invited' && (
                <ActionRow
                  title="Send a new invite"
                  text={
                    m.invite_expired
                      ? 'The last link expired. A new one replaces it.'
                      : 'A new link replaces the one they have.'
                  }
                >
                  <Btn
                    variant="secondary"
                    size="sm"
                    onClick={() => resend.mutate()}
                    disabled={resend.isPending}
                  >
                    {resend.isPending ? 'Sending…' : 'Send invite'}
                  </Btn>
                </ActionRow>
              )}
              {m.status === 'active' && (
                <ActionRow
                  title="Reset their password"
                  text="Emails a link to their personal address."
                >
                  <Btn
                    variant="secondary"
                    size="sm"
                    onClick={() => reset.mutate()}
                    disabled={reset.isPending}
                  >
                    {reset.isPending ? 'Sending…' : 'Send link'}
                  </Btn>
                </ActionRow>
              )}
              {member && m.status !== 'invited' && (
                <ActionRow
                  title="Make them an admin"
                  text="They manage everything. This can’t be undone."
                >
                  <Btn variant="secondary" size="sm" onClick={() => setConfirm('admin')}>
                    Make admin
                  </Btn>
                </ActionRow>
              )}
            </div>
            <ErrorNote error={resend.error ?? reset.error} />
          </div>
        )}

        {!m.is_you && (
          <div>
            <Label>Pause or remove</Label>
            <div className="mt-1">
              {m.status === 'paused' && (
                <ActionRow
                  title="Resume"
                  text="They can’t sign in and their keys don’t work right now."
                >
                  <Btn
                    variant="secondary"
                    size="sm"
                    onClick={() => action.mutate('resume')}
                    disabled={action.isPending}
                  >
                    Resume
                  </Btn>
                </ActionRow>
              )}
              {m.status === 'active' && (
                <ActionRow
                  title="Pause"
                  text="No sign-in, and keys stop working. Nothing is deleted."
                >
                  <Btn variant="secondary" size="sm" onClick={() => setConfirm('pause')}>
                    Pause
                  </Btn>
                </ActionRow>
              )}
              <ActionRow
                title="Remove"
                text="Signs them out and revokes their keys. Their mailbox and its mail stay."
              >
                <Btn variant="danger" size="sm" onClick={() => setConfirm('remove')}>
                  Remove
                </Btn>
              </ActionRow>
            </div>
            {!confirm && <ErrorNote error={action.error} />}
          </div>
        )}
      </div>

      {confirm && (
        <ConfirmDialog
          title={CONFIRM[confirm].title(m.email)}
          danger={confirm !== 'admin'}
          confirmLabel={CONFIRM[confirm].label}
          confirmWord={confirm === 'remove' ? 'remove' : undefined}
          busy={action.isPending}
          onConfirm={() => action.mutate(confirm)}
          onCancel={() => setConfirm(null)}
        >
          <p className="text-[12.5px] leading-relaxed text-ink-soft">{CONFIRM[confirm].text}</p>
          <ErrorNote error={action.error} />
        </ConfirmDialog>
      )}
    </Drawer>
  );
}
