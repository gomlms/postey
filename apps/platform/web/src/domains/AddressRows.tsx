/**
 * A domain's inbox addresses as rows: each address, whose it is, and who
 * can open it. An employee's own mailbox is private to them; any other
 * address can be shared with members from here.
 */
import { useState, type ReactElement } from 'react';
import { Link } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Button, ErrorNote, Modal } from '@/lib/ui';
import type { AddressRow, DomainRow } from './model';
import { Badge, TextBtn } from './parts';

export function AddressRows({
  d,
  addresses,
}: {
  d: DomainRow;
  addresses: AddressRow[];
}): ReactElement {
  const [managing, setManaging] = useState<AddressRow | null>(null);
  return (
    <>
      <ul className="overflow-hidden rounded-xl border border-line-soft bg-paper">
        {addresses.map((a) => {
          const address = `${a.local_part}@${d.name}`;
          return (
            <li
              key={a.id}
              className="flex flex-wrap items-center gap-x-3.5 gap-y-1 border-t border-line-soft px-3.5 py-2.5 first:border-t-0"
            >
              {a.private ? (
                <span className="min-w-0 flex-1 truncate font-mono text-[13px] font-medium text-ink">
                  {address}
                </span>
              ) : (
                <Link
                  to="/inbox"
                  search={{ addr: a.id }}
                  className="min-w-0 flex-1 truncate font-mono text-[13px] font-medium text-ink hover:underline"
                >
                  {address}
                </Link>
              )}
              <span className="min-w-0 flex-[1.2] truncate text-[12.5px] text-ink-soft">
                {a.owner_email
                  ? "A member's own mailbox · private to them"
                  : a.shared_with?.length
                    ? `Shared with ${a.shared_with.join(', ')}`
                    : 'Admins only'}
              </span>
              <span className="text-[12.5px]">
                {a.owner_email ? (
                  <Badge tone="on">Member</Badge>
                ) : (
                  <TextBtn accent onClick={() => setManaging(a)}>
                    {a.shared_with?.length ? 'Manage people' : 'Share'}
                  </TextBtn>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {managing && (
        <PeopleDialog
          address={`${managing.local_part}@${d.name}`}
          addressId={managing.id}
          onClose={() => setManaging(null)}
        />
      )}
    </>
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
