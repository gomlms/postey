import { useState, type ReactElement } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Plus } from 'lucide-react';
import { api, fmtWhen } from '@/lib/api';
import { Btn, Card, EmptyState, Label, PageHead } from '@/lib/kit';
import { Sticker } from '@/lib/stickers';
import { Empty, Skeleton } from '@/lib/ui';
import { AddMember } from '@/members/AddMember';
import { LinkSent, type SentLink } from '@/members/LinkSent';
import { MemberPanel } from '@/members/MemberPanel';
import { accessOf, sublineOf, type MemberRow } from '@/members/model';
import { Avatar, RoleBadge, StatusBadge } from '@/members/parts';

export const Route = createFileRoute('/members')({
  component: MembersPage,
});

const COLS =
  'grid w-full grid-cols-[36px_minmax(0,1fr)_20px] items-center gap-4 px-5 text-left md:grid-cols-[36px_minmax(0,1.5fr)_90px_minmax(0,1fr)_90px_130px_20px]';

function Row({ m, onOpen }: { m: MemberRow; onOpen: () => void }): ReactElement {
  return (
    <li className="border-t border-paper-deep">
      <button type="button" onClick={onOpen} className={`${COLS} py-3.5 transition hover:bg-paper`}>
        <Avatar email={m.email} />
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-ink">{m.email}</span>
          <span className="mt-0.5 block truncate text-[12.5px] text-ink-soft">
            {sublineOf(m, fmtWhen(m.created_at))}
          </span>
          {/* On a phone the role and status sit under the name. */}
          <span className="mt-2 flex flex-wrap gap-1.5 md:hidden">
            <RoleBadge role={m.role} />
            <StatusBadge m={m} />
          </span>
        </span>
        <span className="hidden md:block">
          <RoleBadge role={m.role} />
        </span>
        <span className="hidden truncate text-[13px] text-ink-soft md:block">{accessOf(m)}</span>
        <span className="hidden text-[13px] tabular-nums text-ink-soft md:block">
          {m.status === 'invited' ? '' : `${m.sent_7d} sent`}
        </span>
        <span className="hidden md:block">
          <StatusBadge m={m} />
        </span>
        <ChevronRight aria-hidden className="h-4 w-4 text-ink-soft" />
      </button>
    </li>
  );
}

function MembersPage(): ReactElement {
  const members = useQuery({
    queryKey: ['members'],
    queryFn: () => api.get<MemberRow[]>('/api/members'),
  });
  const [adding, setAdding] = useState(false);
  const [sent, setSent] = useState<SentLink | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const all = members.data ?? [];
  const open = all.find((m) => m.id === openId) ?? null;
  // A fresh instance has exactly one person: the admin who set it up.
  const alone = all.length === 1;

  const addButton = (
    <Btn onClick={() => setAdding(true)}>
      <Plus aria-hidden className="h-[15px] w-[15px]" strokeWidth={2.4} />
      Add member
    </Btn>
  );

  return (
    <div className="mx-auto max-w-5xl space-y-7">
      <PageHead
        title="Members"
        sub="People who can sign in to this Postey. An employee gets one mailbox and signs in with it; admins manage everything."
        action={addButton}
      />

      <div className="space-y-3">
        {members.isLoading ? (
          <Card className="overflow-hidden">
            {[0, 1, 2].map((i) => (
              <div key={i} className={`${COLS} border-t border-paper-deep py-3.5 first:border-t-0`}>
                <Skeleton className="h-9 w-9 rounded-full" />
                <Skeleton className="h-3.5 w-52" />
              </div>
            ))}
          </Card>
        ) : all.length ? (
          <Card className="overflow-hidden">
            <div className={`${COLS} hidden pb-3 pt-3.5 md:grid`}>
              <span />
              <Label>Signs in as</Label>
              <Label>Role</Label>
              <Label>Can open</Label>
              <Label>Last 7 days</Label>
              <Label>Status</Label>
              <span />
            </div>
            <ul className="max-md:[&>li:first-child]:border-t-0">
              {all.map((m) => (
                <Row key={m.id} m={m} onOpen={() => setOpenId(m.id)} />
              ))}
            </ul>
          </Card>
        ) : (
          <Empty error={members.error} onRetry={() => void members.refetch()}>
            Nobody yet.
          </Empty>
        )}

        {alone && (
          <EmptyState
            icon={<Sticker name="members" className="h-8 w-8" />}
            title="It's just you so far"
            action={addButton}
            className="py-10"
          >
            Add an employee and they get their own mailbox, private to them, plus any inboxes you
            share. Add an admin to help you run this Postey.
          </EmptyState>
        )}

        {all.length > 0 && (
          <p className="px-1 text-xs leading-relaxed text-ink-soft">
            An employee&apos;s own mailbox is private, admins included. Everyone sends through your
            Cloudflare account, so they share its daily limit and sender reputation: if
            someone&apos;s mail starts bouncing, pause them from their panel.
          </p>
        )}
      </div>

      {adding && (
        <AddMember
          onClose={() => setAdding(false)}
          onSent={(r) => {
            setAdding(false);
            setSent({ ...r, kind: 'invite' });
          }}
        />
      )}
      {sent && <LinkSent result={sent} onClose={() => setSent(null)} />}
      {open && (
        <MemberPanel
          member={open}
          onClose={() => setOpenId(null)}
          onLink={(r, kind) => setSent({ ...r, email: open.email, kind })}
        />
      )}
    </div>
  );
}
