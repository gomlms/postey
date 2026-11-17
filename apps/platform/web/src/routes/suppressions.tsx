import { useEffect, useState, type ReactElement, type FormEvent } from 'react';
import { createFileRoute, Link } from '@tanstack/react-router';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { api, fmtTime, fmtWhen } from '@/lib/api';
import { EmptyState } from '@/lib/kit';
import { Sticker } from '@/lib/stickers';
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
  Skeleton,
  Table,
} from '@/lib/ui';

export const Route = createFileRoute('/suppressions')({
  component: SuppressionsPage,
});

interface SuppressionRow {
  id: string;
  address: string;
  reason: string;
  domain_name: string | null;
  source_message_id: string | null;
  created_at: number;
}

const REASONS = [
  { key: 'hard_bounce', label: 'Hard bounce', dot: 'bg-bad' },
  { key: 'complaint', label: 'Complaint', dot: 'bg-[#9d2458]' },
  { key: 'unsubscribe', label: 'Unsubscribe', dot: 'bg-warn' },
  { key: 'manual', label: 'Manual', dot: 'bg-ink-soft' },
] as const;

const BADGE_TONE: Record<string, string> = {
  hard_bounce: 'bg-bad-soft text-bad',
  complaint: 'bg-[#fce7f0] text-[#9d2458]',
  unsubscribe: 'bg-warn-soft text-warn',
  manual: 'bg-paper-deep text-ink-soft',
};

function ReasonBadge({ reason }: { reason: string }): ReactElement {
  return (
    <span
      className={`inline-flex w-fit whitespace-nowrap rounded-full px-2.5 py-[3px] text-[10.5px] font-bold uppercase tracking-[0.06em] ${BADGE_TONE[reason] ?? 'bg-paper-deep text-ink-soft'}`}
    >
      {reason.replaceAll('_', ' ')}
    </span>
  );
}

/** Removals of bounce/complaint entries carry reputation risk - explain it. */
const REMOVE_WARNING: Record<string, string> = {
  hard_bounce:
    'This address hard-bounced. If the mailbox still does not exist, the next send bounces again and hurts your sender reputation - only remove it if you know the address is valid now.',
  complaint:
    'This recipient reported your email as spam. Emailing them again without their consent is very likely to trigger another complaint and damage deliverability for the whole domain.',
};

/** Rows the API returns per request (resources.ts LIMIT). */
const SUPPRESSION_PAGE = 200;

function SuppressionsPage(): ReactElement {
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [reason, setReason] = useState('');
  const [adding, setAdding] = useState(false);
  const [address, setAddress] = useState('');
  const [domainId, setDomainId] = useState('');
  const [removing, setRemoving] = useState<SuppressionRow | null>(null);

  // Search after a pause in typing, and keep the current rows on screen
  // meanwhile instead of flashing skeletons on every keystroke.
  const [qDebounced, setQDebounced] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setQDebounced(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  const rows = useQuery({
    queryKey: ['suppressions', qDebounced, reason],
    queryFn: () =>
      api.get<SuppressionRow[]>(
        `/api/suppressions?q=${encodeURIComponent(qDebounced)}&reason=${encodeURIComponent(reason)}`
      ),
    placeholderData: keepPreviousData,
  });
  const counts = useQuery({
    queryKey: ['suppression-counts'],
    queryFn: () => api.get<{ reason: string; n: number }[]>('/api/suppressions/counts'),
  });
  const domains = useQuery({
    queryKey: ['domains'],
    queryFn: () => api.get<{ id: string; name: string; status: string }[]>('/api/domains'),
  });
  const scopable = domains.data?.filter((d) => d.status === 'active') ?? [];

  const countFor = (key: string): number => counts.data?.find((r) => r.reason === key)?.n ?? 0;
  const total = counts.data?.reduce((sum, r) => sum + r.n, 0) ?? 0;

  const refresh = (): void => {
    void qc.invalidateQueries({ queryKey: ['suppressions'] });
    void qc.invalidateQueries({ queryKey: ['suppression-counts'] });
    void qc.invalidateQueries({ queryKey: ['counts'] });
  };
  const add = useMutation({
    mutationFn: () =>
      api.post('/api/suppressions', {
        address,
        reason: 'manual',
        domain_id: domainId || null,
      }),
    onSuccess: () => {
      setAddress('');
      setDomainId('');
      setAdding(false);
      refresh();
    },
  });
  const remove = useMutation({
    // Stay "pending" until the list has refetched, so the row keeps its
    // busy state right up to the moment it disappears.
    mutationFn: async (id: string) => {
      await api.delete(`/api/suppressions/${id}`);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['suppressions'] }),
        qc.invalidateQueries({ queryKey: ['suppression-counts'] }),
        qc.invalidateQueries({ queryKey: ['counts'] }),
      ]);
    },
    onSuccess: () => setRemoving(null),
  });

  const onRemove = (s: SuppressionRow): void => {
    remove.reset();
    // Bounce/complaint removals get a warning dialog; the rest are routine.
    if (s.reason in REMOVE_WARNING) setRemoving(s);
    else remove.mutate(s.id);
  };

  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (address) add.mutate();
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader
        title="Suppressions"
        sub="Suppressed addresses are blocked at the API boundary and never billed. Hard bounces and complaints land here automatically."
        action={
          <Button
            onClick={() => {
              setAddress('');
              setDomainId('');
              add.reset();
              setAdding(true);
            }}
          >
            Suppress address
          </Button>
        }
      />
      <ErrorNote error={remove.error && !removing ? remove.error : null} />

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex flex-wrap gap-1.5">
          <FilterChip
            active={reason === ''}
            onClick={() => setReason('')}
            label="All"
            count={total}
          />
          {REASONS.map((r) => (
            <FilterChip
              key={r.key}
              active={reason === r.key}
              onClick={() => setReason(r.key)}
              label={r.label}
              count={countFor(r.key)}
              dot={r.dot}
            />
          ))}
        </div>
        <div className="ml-auto flex min-w-56 items-center gap-2 rounded-[10px] border border-line bg-card px-3 py-2">
          <Search className="h-3.5 w-3.5 shrink-0 text-ink-soft" />
          <input
            className="w-full bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-soft/60"
            placeholder="Search address…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
      </div>

      {rows.isLoading ? (
        <Table head={['Address', 'Reason', 'Scope', 'Source', 'Added', '']}>
          {[0, 1, 2, 3].map((i) => (
            <tr key={i} aria-hidden>
              <td className="px-4 py-3.5">
                <Skeleton className="h-3 w-44" />
              </td>
              <td className="px-4 py-3.5">
                <Skeleton className="h-4 w-20 rounded-full" />
              </td>
              <td className="px-4 py-3.5">
                <Skeleton className="h-2.5 w-24" />
              </td>
              <td className="px-4 py-3.5">
                <Skeleton className="h-2.5 w-14" />
              </td>
              <td className="px-4 py-3.5">
                <Skeleton className="h-2.5 w-28" />
              </td>
              <td className="px-4 py-3.5 text-right">
                <Skeleton className="ml-auto h-7 w-20 rounded-[10px]" />
              </td>
            </tr>
          ))}
        </Table>
      ) : rows.data?.length ? (
        <>
          <Table head={['Address', 'Reason', 'Scope', 'Source', 'Added', '']}>
            {rows.data.map((s) => (
              <tr
                key={s.id}
                aria-busy={remove.isPending && remove.variables === s.id}
                className={`transition ${remove.isPending && remove.variables === s.id ? 'opacity-45' : ''}`}
              >
                <td className="px-4 py-3 font-medium">{s.address}</td>
                <td className="px-4 py-3">
                  <ReasonBadge reason={s.reason} />
                </td>
                <td className="px-4 py-3 text-xs text-ink-soft">
                  {s.domain_name ?? 'all domains'}
                </td>
                <td className="px-4 py-3">
                  {s.source_message_id ? (
                    <Link
                      to="/emails/$id"
                      params={{ id: s.source_message_id }}
                      className="font-mono text-[10.5px] text-accent-deep hover:underline"
                    >
                      {s.source_message_id.slice(0, 8)}…
                    </Link>
                  ) : (
                    <span className="font-mono text-[10.5px] text-ink-soft">-</span>
                  )}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-[13px] text-ink-soft">
                  <span title={fmtTime(s.created_at)}>{fmtWhen(s.created_at)}</span>
                </td>
                <td className="px-4 py-3 text-right">
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => onRemove(s)}
                    disabled={remove.isPending && remove.variables === s.id}
                  >
                    {remove.isPending && remove.variables === s.id ? 'Removing…' : 'Remove'}
                  </Button>
                </td>
              </tr>
            ))}
          </Table>
          {rows.data.length >= SUPPRESSION_PAGE && (
            <p className="text-center text-xs text-ink-soft">
              Showing the newest {SUPPRESSION_PAGE}. Search for an address to find older ones.
            </p>
          )}
        </>
      ) : (
        <>
          {rows.error || rows.isLoading ? (
            <Empty error={rows.error} onRetry={() => void rows.refetch()}>
              Loading…
            </Empty>
          ) : q || reason ? (
            <EmptyState title="No suppressions match these filters" className="py-10">
              Try another reason, or clear the search.
            </EmptyState>
          ) : (
            <EmptyState
              icon={<Sticker name="suppressions" className="h-8 w-8" />}
              title="Nobody is suppressed"
              className="py-14"
            >
              When an address hard-bounces or someone marks your mail as spam, Postey adds it here
              and stops sending to it. You can also suppress an address yourself.
            </EmptyState>
          )}
        </>
      )}

      {adding && (
        <Modal
          title="Suppress an address"
          sub="Sends to it are rejected at the API boundary."
          onClose={() => setAdding(false)}
        >
          <form onSubmit={submit} className="mt-4 space-y-4">
            <Field label="Email address">
              <Input
                autoFocus
                type="email"
                className="font-mono text-[13px]"
                placeholder="person@example.com"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
            </Field>
            <Field label="Scope">
              <Dropdown
                full
                value={domainId}
                onChange={setDomainId}
                options={[
                  { value: '', label: 'All domains' },
                  ...scopable.map((d) => ({ value: d.id, label: d.name })),
                ]}
              />
            </Field>
            <p className="text-xs leading-relaxed text-ink-soft">
              Recorded with reason <b>manual</b>. The address can be removed from this list at any
              time to make it sendable again.
            </p>
            <ErrorNote error={add.error} />
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="ghost" type="button" onClick={() => setAdding(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={add.isPending || !address}>
                Suppress
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {removing && (
        <ConfirmDialog
          title="Remove suppression?"
          sub="The address becomes sendable again."
          confirmLabel="Remove suppression"
          busy={remove.isPending}
          onConfirm={() => remove.mutate(removing.id)}
          onCancel={() => setRemoving(null)}
        >
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-[10px] border border-line-soft bg-paper px-3.5 py-3 text-xs">
            <dt className="text-ink-soft">Address</dt>
            <dd className="m-0 break-all font-mono text-[11.5px]">{removing.address}</dd>
            <dt className="text-ink-soft">Reason</dt>
            <dd className="m-0">
              <ReasonBadge reason={removing.reason} />
            </dd>
            <dt className="text-ink-soft">Added</dt>
            <dd className="m-0">{fmtTime(removing.created_at)}</dd>
          </dl>
          <p className="mt-3 text-[12.5px] leading-relaxed text-ink-soft">
            {REMOVE_WARNING[removing.reason]}
          </p>
          <ErrorNote error={remove.error} />
        </ConfirmDialog>
      )}
    </div>
  );
}
