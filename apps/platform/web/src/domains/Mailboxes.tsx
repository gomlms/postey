/**
 * The Mailboxes tab of a domain's page: every inbox address on the domain,
 * who can open it, and adding or removing one. An employee's own mailbox is
 * private to them; any other address can be shared with members.
 */
import { useState, type FormEvent, type ReactElement } from 'react';
import { Link } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { Sticker } from '@/lib/stickers';
import { Button, ConfirmDialog, ErrorNote, Modal } from '@/lib/ui';
import type { AddressRow, DomainRow } from './model';
import { Badge, Btn, Card, EmptyState, Label, TextBtn } from '@/lib/kit';

/* ── adding an address ─────────────────────────────────────────────── */

function AddAddress({ d, onDone }: { d: DomainRow; onDone: () => void }): ReactElement {
  const [local, setLocal] = useState('');
  const create = useMutation({
    mutationFn: () =>
      api.post('/api/inbox/addresses', { domain_id: d.id, local_part: local.trim().toLowerCase() }),
    onSuccess: () => {
      setLocal('');
      onDone();
    },
  });
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (local.trim()) create.mutate();
  };
  return (
    <div className="grid gap-2">
      <form onSubmit={submit} className="flex flex-wrap gap-2">
        <span className="flex h-[38px] min-w-0 flex-[1_1_220px] items-center rounded-full border border-line bg-paper px-3.5 font-mono text-[13px] focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/15">
          <input
            id="new-mailbox"
            aria-label="New address"
            placeholder="billing"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={local}
            onChange={(e) => setLocal(e.target.value)}
            className="min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-ink-soft/45"
          />
          <span className="shrink-0 text-ink-soft">@{d.name}</span>
        </span>
        <Btn type="submit" variant="secondary" disabled={create.isPending || !local.trim()}>
          <Plus aria-hidden className="h-[15px] w-[15px]" strokeWidth={2.4} />
          {create.isPending ? 'Adding…' : 'Add address'}
        </Btn>
      </form>
      <ErrorNote error={create.error} />
    </div>
  );
}

/* ── removing one ──────────────────────────────────────────────────── */

function RemoveDialog({
  address,
  addressId,
  last,
  onDone,
  onClose,
}: {
  address: string;
  addressId: string;
  /** It is the domain's only address: removing it turns receiving off. */
  last: boolean;
  onDone: () => void;
  onClose: () => void;
}): ReactElement {
  const stats = useQuery({
    queryKey: ['inbox-address', addressId],
    queryFn: () => api.get<{ message_count: number }>(`/api/inbox/addresses/${addressId}`),
  });
  const remove = useMutation({
    mutationFn: () => api.delete(`/api/inbox/addresses/${addressId}`),
    onSuccess: () => {
      onDone();
      onClose();
    },
  });
  const n = stats.data ? Number(stats.data.message_count) : null;
  return (
    <ConfirmDialog
      title={`Remove ${address}?`}
      sub="This cannot be undone."
      confirmLabel="Remove address"
      busy={remove.isPending}
      onConfirm={() => remove.mutate()}
      onCancel={onClose}
    >
      <p className="text-[12.5px] leading-relaxed text-ink-soft">
        Mail to this address is rejected from now on, and its{' '}
        {n === null ? 'stored messages' : `${n} stored message${n === 1 ? '' : 's'}`} (bodies
        included) are deleted. Replies you sent stay in the email log.
        {last && ' It is the only address on this domain, so receiving turns off.'}
      </p>
      <ErrorNote error={remove.error} />
    </ConfirmDialog>
  );
}

/* ── the tab ───────────────────────────────────────────────────────── */

const COLS =
  'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-5 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1.3fr)_170px]';

export function Mailboxes({
  d,
  addresses,
  onSetUp,
  onChanged,
}: {
  d: DomainRow;
  addresses: AddressRow[];
  /** Go to the Receiving tab, where the first address is created. */
  onSetUp: () => void;
  onChanged: () => void;
}): ReactElement {
  const [sharing, setSharing] = useState<AddressRow | null>(null);
  const [removing, setRemoving] = useState<AddressRow | null>(null);

  if (addresses.length === 0) {
    return (
      <EmptyState
        icon={<Sticker name="inbox" className="h-8 w-8" />}
        title={`No mailboxes on ${d.name} yet`}
        action={d.status !== 'archived' && <Btn onClick={onSetUp}>Set up receiving</Btn>}
        className="py-14"
      >
        A mailbox is an address that receives mail, like support@{d.name}. The first one is created
        when you turn on receiving
        {d.status === 'archived' ? ', which needs the domain unarchived' : ''}.
      </EmptyState>
    );
  }

  return (
    <div className="grid gap-4">
      <Card className="overflow-hidden">
        <div className="grid gap-3 border-b border-paper-deep px-5 py-4 md:grid-cols-[minmax(0,1fr)_minmax(0,420px)] md:items-center">
          <div className="min-w-0">
            <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-ink">
              {addresses.length} mailbox{addresses.length === 1 ? '' : 'es'}
            </h2>
            <p className="mt-0.5 text-[13px] text-ink-soft">
              Mail to any other address @{d.name} is rejected.
            </p>
          </div>
          <AddAddress d={d} onDone={onChanged} />
        </div>

        <div className={`${COLS} hidden py-2.5 md:grid`}>
          <Label>Address</Label>
          <Label>Who can open it</Label>
          <span />
        </div>
        <ul>
          {addresses.map((a) => {
            const address = `${a.local_part}@${d.name}`;
            return (
              <li key={a.id} className={`${COLS} border-t border-paper-deep py-3`}>
                {a.private ? (
                  <span className="min-w-0 truncate font-mono text-[13px] font-medium text-ink">
                    {address}
                  </span>
                ) : (
                  <Link
                    to="/inbox"
                    search={{ addr: a.id }}
                    className="min-w-0 truncate font-mono text-[13px] font-medium text-ink hover:underline"
                  >
                    {address}
                  </Link>
                )}
                <span className="order-3 col-span-2 min-w-0 truncate text-[12.5px] text-ink-soft md:order-none md:col-span-1">
                  {a.owner_email
                    ? "A member's own mailbox · private to them"
                    : a.shared_with?.length
                      ? `Admins and ${a.shared_with.join(', ')}`
                      : 'Admins only'}
                </span>
                <span className="flex items-center justify-end gap-4 text-[12.5px]">
                  {a.owner_email ? (
                    <Badge tone="on">Member</Badge>
                  ) : (
                    <>
                      <TextBtn accent onClick={() => setSharing(a)}>
                        {a.shared_with?.length ? 'Manage people' : 'Share'}
                      </TextBtn>
                      <TextBtn onClick={() => setRemoving(a)}>Remove</TextBtn>
                    </>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      </Card>

      <p className="px-1 text-[12.5px] leading-relaxed text-ink-soft">
        An employee&apos;s own mailbox is private: only they can read it, admins included. Add
        employees on the Members page.
      </p>

      {sharing && (
        <PeopleDialog
          address={`${sharing.local_part}@${d.name}`}
          addressId={sharing.id}
          onClose={() => setSharing(null)}
        />
      )}
      {removing && (
        <RemoveDialog
          address={`${removing.local_part}@${d.name}`}
          addressId={removing.id}
          last={addresses.length === 1}
          onDone={onChanged}
          onClose={() => setRemoving(null)}
        />
      )}
    </div>
  );
}

function PeopleDialog({
  address,
  addressId,
  onClose,
}: {
  address: string;
  addressId: string;
  onClose: () => void;
}): ReactElement {
  const qc = useQueryClient();
  const members = useQuery({
    queryKey: ['members'],
    queryFn: () =>
      api.get<{ id: string; email: string; role: string; status: string }[]>('/api/members'),
  });
  const people = useQuery({
    queryKey: ['address-people', addressId],
    queryFn: () =>
      api.get<{ people: { id: string }[] }>(`/api/inbox/addresses/${addressId}/people`),
  });
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const current = picked ?? new Set(people.data?.people.map((p) => p.id) ?? []);
  const candidates = (members.data ?? []).filter((m) => m.role === 'member');
  const save = useMutation({
    mutationFn: () =>
      api.put(`/api/inbox/addresses/${addressId}/people`, { user_ids: [...current] }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['inbox-addresses'] });
      void qc.invalidateQueries({ queryKey: ['members'] });
      void qc.invalidateQueries({ queryKey: ['address-people', addressId] });
      onClose();
    },
  });
  const toggle = (id: string): void => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  };
  return (
    <Modal
      title={
        <>
          Who can open <span className="font-mono">{address}</span>
        </>
      }
      sub="They read it in their own Postey and reply as this address. Each reply shows who sent it."
      onClose={onClose}
    >
      {candidates.length === 0 ? (
        <p className="mt-2 text-sm text-ink-soft">No members yet. Add them on the Members page.</p>
      ) : (
        <div className="mt-3 divide-y divide-line-soft overflow-hidden rounded-xl border border-line bg-paper">
          {candidates.map((m) => (
            <label
              key={m.id}
              className="flex cursor-pointer items-center gap-3 px-3.5 py-2.5 text-[13px]"
            >
              <input
                type="checkbox"
                checked={current.has(m.id)}
                onChange={() => toggle(m.id)}
                className="accent-[#e63757]"
              />
              <span className="min-w-0 flex-1 truncate font-mono text-[12.5px]">{m.email}</span>
              <span className="text-xs text-ink-soft">{m.status}</span>
            </label>
          ))}
        </div>
      )}
      <p className="mt-3 text-xs text-ink-soft">
        Unticking someone takes it away right away, from their inbox and their keys. Replies they
        already sent stay in the threads.
      </p>
      <ErrorNote error={save.error ?? people.error} />
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={() => save.mutate()} disabled={save.isPending || people.isLoading}>
          {save.isPending ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </Modal>
  );
}
