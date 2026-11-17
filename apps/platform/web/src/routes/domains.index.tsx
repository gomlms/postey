import { useState, type ReactElement } from 'react';
import { createFileRoute, Link, redirect, useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Plus, RefreshCw } from 'lucide-react';
import { api, fmtWhen } from '@/lib/api';
import { Sticker } from '@/lib/stickers';
import { Empty, Skeleton } from '@/lib/ui';
import { AddDomain } from '@/domains/AddDomain';
import { nextStep, placeOf, receivingLane, sendingLane, type DomainRow } from '@/domains/model';
import { Btn, Card, EmptyState, Label, PageHead } from '@/lib/kit';
import { LaneBadge } from '@/domains/parts';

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

const COLS =
  'grid grid-cols-[40px_minmax(0,1fr)_20px] items-center gap-4 px-5 md:grid-cols-[40px_minmax(0,1fr)_150px_190px_20px]';

function FilterPill({
  active,
  onClick,
  label,
  count,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count: number;
}): ReactElement {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`h-[30px] rounded-full border px-3 text-[12.5px] font-medium transition ${
        active
          ? 'border-ink-deep bg-ink-deep text-cream'
          : 'border-line text-ink-soft hover:bg-card hover:text-ink'
      }`}
    >
      {label}
      <span className="ml-1.5 opacity-70">{count}</span>
    </button>
  );
}

function Row({ d }: { d: DomainRow }): ReactElement {
  const next = nextStep(d);
  const place = placeOf(d);
  return (
    <li className="border-t border-paper-deep">
      <Link
        to="/domains/$id"
        params={{ id: d.id }}
        className={`${COLS} py-3.5 transition hover:bg-paper`}
      >
        <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#f1ece3]">
          <Sticker name="domains" className="h-[22px] w-[22px]" />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-ink">{d.name}</span>
          {next ? (
            <span
              className={`mt-0.5 block text-[12.5px] font-medium ${next.bad ? 'text-bad' : 'text-[#8a5c00]'}`}
            >
              {next.text}
            </span>
          ) : (
            <span className="mt-0.5 block truncate text-[12.5px] text-ink-soft">
              {place.sub ? `Subdomain of ${place.zone}` : 'Zone apex'} · added{' '}
              {fmtWhen(d.created_at)}
            </span>
          )}
          {/* On a phone the two statuses sit under the name. */}
          <span className="mt-2 flex flex-wrap gap-1.5 md:hidden">
            <LaneBadge lane={sendingLane(d)} name="Sending" />
            <LaneBadge lane={receivingLane(d)} name="Receiving" />
          </span>
        </span>
        <span className="hidden md:block">
          <LaneBadge lane={sendingLane(d)} />
        </span>
        <span className="hidden md:block">
          <LaneBadge lane={receivingLane(d)} />
        </span>
        <ChevronRight aria-hidden className="h-4 w-4 text-ink-soft" />
      </Link>
    </li>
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
  /* Active and pending share one tab: a freshly added domain is pending,
   * and splitting them made it look like it vanished after "Add". Archive,
   * unarchive and delete live on the domain's own page. */
  const [filter, setFilter] = useState<'current' | 'archived'>('current');
  const [adding, setAdding] = useState(search.setup === 'new');

  const all = domains.data ?? [];
  const current = all.filter((d) => d.status !== 'archived');
  const archived = all.filter((d) => d.status === 'archived');
  const visible = filter === 'archived' ? archived : current;
  const none = !domains.isLoading && !domains.error && all.length === 0;
  const open = (id: string): void => void navigate({ to: '/domains/$id', params: { id } });

  const addButton = (
    <Btn onClick={() => setAdding(true)}>
      <Plus aria-hidden className="h-[15px] w-[15px]" strokeWidth={2.4} />
      Add domain
    </Btn>
  );

  return (
    <div className="mx-auto max-w-5xl space-y-7">
      <PageHead
        title="Domains"
        sub="Every domain can send. Any domain can also receive into the inbox."
        action={
          <>
            {!none && (
              // Refetching with ?advance=1 also re-runs the DNS checks now.
              <Btn
                variant="secondary"
                onClick={() => void domains.refetch()}
                disabled={domains.isFetching}
              >
                <RefreshCw
                  aria-hidden
                  className={`h-3.5 w-3.5 ${domains.isFetching ? 'animate-spin motion-reduce:animate-none' : ''}`}
                />
                Check again
              </Btn>
            )}
            {addButton}
          </>
        }
      />

      {none ? (
        <EmptyState
          icon={<Sticker name="domains" className="h-8 w-8" />}
          title="Add your first domain"
          action={addButton}
          className="py-14"
        >
          Postey sends and receives email on domains whose DNS is on Cloudflare. A subdomain like
          mail.yourcompany.com works too.
        </EmptyState>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <FilterPill
              active={filter === 'current'}
              onClick={() => setFilter('current')}
              label="Active"
              count={current.length}
            />
            <FilterPill
              active={filter === 'archived'}
              onClick={() => setFilter('archived')}
              label="Archived"
              count={archived.length}
            />
          </div>

          {domains.isLoading ? (
            <Card className="overflow-hidden">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className={`${COLS} border-t border-paper-deep py-3.5 first:border-t-0`}
                >
                  <Skeleton className="h-10 w-10 rounded-xl" />
                  <Skeleton className="h-3.5 w-44" />
                  <Skeleton className="hidden h-3 w-16 md:block" />
                  <Skeleton className="hidden h-3 w-20 md:block" />
                </div>
              ))}
            </Card>
          ) : visible.length ? (
            <Card className="overflow-hidden">
              <div className={`${COLS} hidden pb-3 pt-3.5 md:grid`}>
                <span />
                <Label>Domain</Label>
                <Label>Sending</Label>
                <Label>Receiving</Label>
                <span />
              </div>
              <ul className="max-md:[&>li:first-child]:border-t-0">
                {visible.map((d) => (
                  <Row key={d.id} d={d} />
                ))}
              </ul>
            </Card>
          ) : domains.error ? (
            <Empty error={domains.error} onRetry={() => void domains.refetch()}>
              {null}
            </Empty>
          ) : (
            <EmptyState
              title={filter === 'archived' ? 'No archived domains' : 'No active domains'}
              className="py-10"
            >
              {filter === 'archived'
                ? 'Archiving a domain stops its sending and keeps its history. Archive one from its page.'
                : 'Every domain here is archived. Unarchive one from its page, or add a new one.'}
            </EmptyState>
          )}

          {current.some((d) => d.in_setup) && filter === 'current' && (
            <p className="px-1 text-xs leading-relaxed text-ink-soft">
              Postey rechecks domains in setup every 30 seconds while this page is open.
            </p>
          )}
        </div>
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
