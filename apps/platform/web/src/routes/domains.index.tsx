import { useEffect, useRef, useState, type ReactElement, type FormEvent } from 'react';
import { createFileRoute, Link, redirect, useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { api, fmtTime, fmtWhen } from '@/lib/api';
import {
  DomainActions,
  LaneChip,
  receivingLane,
  sendingLane,
  type DomainRow,
  type Lane,
} from '@/lib/domains';
import {
  Button,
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

/* `?setup=<id>` was the old checklist URL; a domain has its own page now. */
export const Route = createFileRoute('/domains/')({
  validateSearch: (s: Record<string, unknown>): { setup?: string } =>
    typeof s.setup === 'string' ? { setup: s.setup } : {},
  beforeLoad: ({ search }) => {
    if (search.setup && search.setup !== 'new') {
      throw redirect({ to: '/domains/$id', params: { id: search.setup } });
    }
  },
  component: DomainsPage,
});

/* ── the add dialog ──────────────────────────────────────────────── */

interface Inspect {
  name: string;
  zone: string | null;
  is_subdomain: boolean | null;
  cloudflare_dns: boolean | null;
  apex_routing: boolean | null;
  existing_id: string | null;
}

const HOST = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/i;

/* Only the name: sending is set up on the domain's page, and receiving is
 * turned on from its own card there, with its steps in view. */
function AddDomain({
  onAdded,
  onClose,
}: {
  onAdded: (id: string) => void;
  onClose: () => void;
}): ReactElement {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebounced(name.trim().toLowerCase()), 400);
    return () => clearTimeout(t);
  }, [name]);
  const inspect = useQuery({
    queryKey: ['domain-inspect', debounced],
    queryFn: () => api.get<Inspect>(`/api/domains/inspect?name=${encodeURIComponent(debounced)}`),
    enabled: HOST.test(debounced),
    staleTime: 60_000,
  });
  const add = useMutation({
    mutationFn: () => api.post<{ id: string }>('/api/domains', { name: name.trim().toLowerCase() }),
    onSuccess: (created) => {
      void qc.invalidateQueries({ queryKey: ['domains'] });
      void qc.invalidateQueries({ queryKey: ['counts'] });
      onAdded(created.id);
    },
  });
  const typed = name.trim().toLowerCase();
  const f = HOST.test(debounced) && debounced === typed ? inspect.data : undefined;
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (typed) add.mutate();
  };
  const fact = (ok: boolean, text: string): ReactElement => (
    <span key={text} className={ok ? 'text-ink-soft' : 'text-warn'}>
      <b className={ok ? 'text-ok' : 'text-warn'}>{ok ? '✓' : '!'}</b> {text}
    </span>
  );
  return (
    <Modal title="Add a domain" sub="Postey reads its DNS as you type." onClose={onClose}>
      <form onSubmit={submit} className="mt-4 space-y-3.5">
        <Field label="Domain">
          <Input
            autoFocus
            id="domain-name"
            placeholder="mail.example.com"
            className="font-mono text-[13px]"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <div className="-mt-1.5 flex min-h-[18px] flex-wrap gap-x-4 gap-y-1 text-[11.5px]">
          {inspect.isFetching && !f && <span className="text-ink-soft">Reading DNS…</span>}
          {f?.existing_id && fact(false, 'already added')}
          {f && f.zone === null && fact(false, "DNS doesn't answer for this name yet")}
          {f &&
            f.zone !== null && [
              fact(
                Boolean(f.cloudflare_dns),
                f.cloudflare_dns ? 'Cloudflare DNS' : `${f.zone} isn't on Cloudflare DNS`
              ),
              fact(true, f.is_subdomain ? `subdomain of ${f.zone}` : 'zone apex'),
            ]}
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="rounded-[12px] border border-line-soft bg-paper px-3 py-2.5 text-xs leading-snug text-ink-soft">
            <b className="mb-0.5 block text-[12.5px] text-ink">Sending</b>
            Next: one step in Cloudflare. Postey checks it for you.
          </div>
          <div className="rounded-[12px] border border-line-soft bg-paper px-3 py-2.5 text-xs leading-snug text-ink-soft">
            <b className="mb-0.5 block text-[12.5px] text-ink">Receiving</b>
            Optional. Turn it on from the domain's page, now or later.
          </div>
        </div>
        <ErrorNote error={add.error} />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={add.isPending || !typed || Boolean(f?.existing_id)}>
            {add.isPending ? 'Adding…' : 'Add domain'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/* ── page ──────────────────────────────────────────────────────────── */

function LaneCell({ lane }: { lane: Lane }): ReactElement {
  return (
    <div className="grid gap-1">
      <LaneChip lane={lane} />
      {lane.hint && <span className="text-[11.5px] text-ink-soft">{lane.hint}</span>}
    </div>
  );
}

function DomainsPage(): ReactElement {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const domains = useQuery({
    // Only this page asks the server to advance setup (DNS checks, the
    // verification and test emails); dropdowns elsewhere read ['domains'].
    // Keep loading it while any domain is in setup.
    queryKey: ['domains', 'advance'],
    queryFn: () => api.get<DomainRow[]>('/api/domains?advance=1'),
    refetchInterval: (q) => (q.state.data?.some((d) => d.in_setup) ? 30_000 : false),
  });
  /* Active and pending share one pill: a freshly added domain is pending,
   * and splitting them made it look like it vanished after "Add". */
  const [filter, setFilter] = useState<'current' | 'archived' | 'all'>('current');
  const [adding, setAdding] = useState(search.setup === 'new');
  const [busyId, setBusyId] = useState<string | null>(null);

  /* After an action moves a domain between pills, follow it there and flash
   * its row so the eye lands on it. */
  const [spotlight, setSpotlight] = useState<string | null>(null);
  const spotlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const follow = (id: string, status: string): void => {
    if (status === 'deleted') return;
    setFilter(status === 'archived' ? 'archived' : 'current');
    if (spotlightTimer.current) clearTimeout(spotlightTimer.current);
    setSpotlight(id);
    spotlightTimer.current = setTimeout(() => setSpotlight(null), 3000);
  };
  useEffect(
    () => () => {
      if (spotlightTimer.current) clearTimeout(spotlightTimer.current);
    },
    []
  );

  const all = domains.data ?? [];
  const current = all.filter((d) => d.status === 'active' || d.status === 'pending');
  const archived = all.filter((d) => d.status === 'archived');
  const visible = filter === 'all' ? all : filter === 'archived' ? archived : current;
  const settingUp = current.filter((d) => d.in_setup).length;
  const open = (id: string): void => void navigate({ to: '/domains/$id', params: { id } });

  const HEAD = ['Domain', 'Sending', 'Receiving', 'Added', ''];

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader
        title="Domains"
        sub="Every domain can send. Any domain can also receive into the inbox."
        action={
          <>
            {/* Refetching with ?advance=1 also re-runs the DNS checks now. */}
            <Button
              variant="ghost"
              onClick={() => void domains.refetch()}
              disabled={domains.isFetching}
            >
              <span className="inline-flex items-center gap-1.5">
                <RefreshCw
                  aria-hidden
                  className={`h-3.5 w-3.5 ${domains.isFetching ? 'animate-spin motion-reduce:animate-none' : ''}`}
                />
                {domains.isFetching ? 'Refreshing…' : 'Refresh'}
              </span>
            </Button>
            <Button onClick={() => setAdding(true)}>Add domain</Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-1.5">
        <FilterChip
          active={filter === 'current'}
          onClick={() => setFilter('current')}
          label="Active & pending"
          count={current.length}
          dot={settingUp > 0 ? 'bg-warn' : 'bg-ok'}
        />
        <FilterChip
          active={filter === 'archived'}
          onClick={() => setFilter('archived')}
          label="Archived"
          count={archived.length}
          dot="bg-ink-soft"
        />
        <FilterChip
          active={filter === 'all'}
          onClick={() => setFilter('all')}
          label="All"
          count={all.length}
        />
        {filter === 'current' && settingUp > 0 && (
          <span className="ml-1 text-[11.5px] text-ink-soft">{settingUp} being set up</span>
        )}
      </div>

      {domains.isLoading ? (
        <Table head={HEAD}>
          {[0, 1, 2].map((i) => (
            <tr key={i} aria-hidden>
              <td className="px-4 py-3.5">
                <Skeleton className="h-3.5 w-40" />
                <Skeleton className="mt-2 h-2.5 w-28" />
              </td>
              <td className="px-4 py-3.5">
                <Skeleton className="h-6 w-20 rounded-full" />
              </td>
              <td className="px-4 py-3.5">
                <Skeleton className="h-6 w-20 rounded-full" />
              </td>
              <td className="px-4 py-3.5">
                <Skeleton className="h-2.5 w-16" />
              </td>
              <td className="px-4 py-3.5">
                <Skeleton className="ml-auto h-8 w-20 rounded-[10px]" />
              </td>
            </tr>
          ))}
        </Table>
      ) : visible.length ? (
        <Table head={HEAD}>
          {visible.map((d) => (
            <tr
              key={d.id}
              aria-busy={busyId === d.id}
              onClick={() => open(d.id)}
              className={`cursor-pointer transition-[background-color,opacity] duration-700 hover:bg-paper/60 ${
                d.status === 'archived' ? 'opacity-70' : ''
              } ${busyId === d.id ? 'opacity-45' : ''} ${spotlight === d.id ? 'bg-accent-soft' : ''}`}
            >
              <td className="px-4 py-3">
                <Link
                  to="/domains/$id"
                  params={{ id: d.id }}
                  onClick={(e) => e.stopPropagation()}
                  className="text-[13px] font-semibold text-ink hover:underline"
                >
                  {d.name}
                </Link>
                <p className="mt-0.5 font-mono text-[10.5px] text-ink-soft">
                  {d.default_from ?? 'no default from'}
                </p>
              </td>
              <td className="px-4 py-3">
                <LaneCell lane={sendingLane(d)} />
              </td>
              <td className="px-4 py-3">
                <LaneCell lane={receivingLane(d)} />
              </td>
              <td className="px-4 py-3 text-xs text-ink-soft" title={fmtTime(d.created_at)}>
                {fmtWhen(d.created_at)}
              </td>
              <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                <DomainActions d={d} onDone={follow} onBusy={(b) => setBusyId(b ? d.id : null)} />
              </td>
            </tr>
          ))}
        </Table>
      ) : (
        <Empty error={domains.error} onRetry={() => void domains.refetch()}>
          {filter === 'all'
            ? 'No domains yet.'
            : filter === 'archived'
              ? 'No archived domains.'
              : 'No active or pending domains.'}
        </Empty>
      )}

      {adding && (
        <AddDomain
          onAdded={open}
          onClose={() => {
            setAdding(false);
            if (search.setup) void navigate({ to: '/domains', search: {} });
          }}
        />
      )}
    </div>
  );
}
