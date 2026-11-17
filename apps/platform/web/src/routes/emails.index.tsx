import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { createFileRoute, Link } from '@tanstack/react-router';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { api, fmtTime, fmtWhen } from '@/lib/api';
import { EmptyState } from '@/lib/kit';
import { Sticker } from '@/lib/stickers';
import { Badge, Dropdown, Empty, FilterChip, PageHeader, Table } from '@/lib/ui';

/* Every filter lives in the URL, so opening an email and pressing Back
 * returns to the same filtered log, and a filtered view can be shared. The
 * default date range (30 days) stays out of the URL. */
interface EmailsSearch {
  status?: string;
  q?: string;
  date?: DateKey;
  domain?: string;
  template?: string;
}
const DATE_KEYS = ['today', '7d', '30d', 'all'] as const;
type DateKey = (typeof DATE_KEYS)[number];
const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

export const Route = createFileRoute('/emails/')({
  component: EmailsPage,
  validateSearch: (s: Record<string, unknown>): EmailsSearch => {
    const date = DATE_KEYS.find((k) => k === s.date && k !== '30d');
    return {
      ...(str(s.status) ? { status: str(s.status) } : {}),
      ...(str(s.q) ? { q: str(s.q) } : {}),
      ...(date ? { date } : {}),
      ...(str(s.domain) ? { domain: str(s.domain) } : {}),
      ...(str(s.template) ? { template: str(s.template) } : {}),
    };
  },
});

interface MessageRow {
  id: string;
  from_email: string;
  from_name: string | null;
  to_json: string;
  subject: string;
  status: string;
  error_code: string | null;
  template_id: string | null;
  created_at: number;
  recipient_count: number;
  /** The person who sent it from the dashboard or an inbox key. */
  sent_by: string | null;
}

interface MessagePage {
  data: MessageRow[];
  nextBefore: number | null;
  nextBeforeId?: string | null;
}

const DATE_OPTIONS: { value: DateKey; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: 'all', label: 'All time' },
];

/** The window's start, computed once when the filter is picked (see the
 *  useMemo below): it's a lower bound, so new mail still shows, and the
 *  query keys - and the pages already loaded - stay put. */
function afterOf(key: DateKey): number {
  const now = Date.now();
  if (key === 'today') return new Date().setHours(0, 0, 0, 0);
  if (key === '7d') return now - 7 * 86_400_000;
  if (key === '30d') return now - 30 * 86_400_000;
  return 0;
}

/** Chip order mirrors the delivery lifecycle. */
const STATUS_ORDER = [
  'delivered',
  'sent',
  'queued',
  'scheduled',
  'sending',
  'deferred',
  'partial',
  'bounced',
  'complained',
  'rejected',
  'failed',
  'suppressed',
];

const PAGE_SIZE = 50;

/** A link styled as the primary button. */
const primaryPill =
  'inline-flex h-[38px] items-center rounded-full bg-accent-deep px-4 text-[13px] font-semibold text-white transition-colors hover:bg-[#d02c4b]';

/** Raw fetch that keeps the cursor - api.get unwraps `.data` and would lose it. */
const fetchMessages = (params: URLSearchParams): Promise<MessagePage> =>
  api.page<MessagePage>(`/api/messages?${params}`);

function EmailsPage(): ReactElement {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const status = search.status ?? '';
  const dateKey: DateKey = search.date ?? '30d';
  const domainId = search.domain ?? '';
  const templateId = search.template ?? '';
  const qDebounced = search.q ?? '';
  const setSearch = (patch: Partial<EmailsSearch>): void =>
    void navigate({
      search: (prev) => {
        const next: EmailsSearch = { ...prev, ...patch };
        for (const k of Object.keys(next) as (keyof EmailsSearch)[]) {
          if (!next[k] || (k === 'date' && next[k] === '30d')) delete next[k];
        }
        return next;
      },
      replace: true,
    });

  // The box is local while typing; the URL gets the value once typing pauses.
  const [q, setQ] = useState(qDebounced);
  useEffect(() => {
    const t = window.setTimeout(() => {
      if (q.trim() !== qDebounced) setSearch({ q: q.trim() });
    }, 350);
    return () => window.clearTimeout(t);
  }, [q]);
  // Back/forward changed the URL: show its search text.
  useEffect(() => {
    if (q.trim() !== qDebounced) setQ(qDebounced);
  }, [qDebounced]);

  const after = useMemo(() => afterOf(dateKey), [dateKey]);
  const filterParams = useMemo(() => {
    const p = new URLSearchParams();
    if (after > 0) p.set('after', String(after));
    if (domainId) p.set('domain_id', domainId);
    if (templateId) p.set('template_id', templateId);
    if (qDebounced) p.set('q', qDebounced);
    return p;
  }, [after, domainId, templateId, qDebounced]);

  const domains = useQuery({
    queryKey: ['domains'],
    queryFn: () => api.get<{ id: string; name: string }[]>('/api/domains'),
  });
  const templates = useQuery({
    queryKey: ['templates'],
    queryFn: () => api.get<{ id: string; slug: string; version: number }[]>('/api/templates'),
  });
  const counts = useQuery({
    queryKey: ['msg-counts', filterParams.toString()],
    queryFn: () => api.get<Record<string, number>>(`/api/messages/status-counts?${filterParams}`),
    refetchInterval: 30_000,
    placeholderData: keepPreviousData,
  });

  const messages = useInfiniteQuery({
    queryKey: ['messages', filterParams.toString(), status],
    queryFn: ({ pageParam }) => {
      const p = new URLSearchParams(filterParams);
      p.set('limit', String(PAGE_SIZE));
      if (status) p.set('status', status);
      if (pageParam) {
        p.set('before', String(pageParam.at));
        if (pageParam.id) p.set('before_id', pageParam.id);
      }
      return fetchMessages(p);
    },
    initialPageParam: null as { at: number; id: string | null } | null,
    getNextPageParam: (last) =>
      last.nextBefore === null ? null : { at: last.nextBefore, id: last.nextBeforeId ?? null },
    // Live while only the first page is loaded; once someone pages back
    // through history, refetching every loaded page each 15 s is waste.
    refetchInterval: (q) => ((q.state.data?.pages.length ?? 1) > 1 ? false : 15_000),
  });

  const rows = messages.data?.pages.flatMap((p) => p.data) ?? [];
  const total = Object.values(counts.data ?? {}).reduce((a, b) => a + b, 0);
  const chipStatuses = STATUS_ORDER.filter((s) => (counts.data?.[s] ?? 0) > 0);
  const templateSlug = (id: string | null): string | null =>
    id ? (templates.data?.find((t) => t.id === id)?.slug ?? null) : null;
  const setStatus = (s: string): void => setSearch({ status: s });

  const filtersActive = Boolean(q || domainId || templateId || status || dateKey !== '30d');
  const resetFilters = (): void => {
    setQ('');
    void navigate({ search: {}, replace: true });
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader title="Emails" sub="Every send with its status and delivery timeline." />

      {/* filter toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-soft/60" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search subject, recipient, or sender…"
            className="h-[38px] w-full rounded-full border border-line bg-card pl-9 pr-3.5 text-sm text-ink outline-none transition placeholder:text-ink-soft/45 focus:border-accent focus:ring-2 focus:ring-accent/15"
          />
        </div>
        <Dropdown value={dateKey} options={DATE_OPTIONS} onChange={(v) => setSearch({ date: v })} />
        <Dropdown
          label="Domain"
          value={domainId}
          onChange={(v) => setSearch({ domain: v })}
          options={[
            { value: '', label: 'All' },
            ...(domains.data ?? []).map((d) => ({ value: d.id, label: d.name })),
          ]}
        />
        <Dropdown
          label="Template"
          value={templateId}
          onChange={(v) => setSearch({ template: v })}
          options={[
            { value: '', label: 'All' },
            ...(templates.data ?? []).map((t) => ({ value: t.id, label: t.slug })),
          ]}
        />
      </div>

      {/* status chips */}
      <div className="flex flex-wrap items-center gap-1.5">
        <StatusChip
          label="All"
          count={total}
          active={status === ''}
          onClick={() => setStatus('')}
        />
        {chipStatuses.map((s) => (
          <StatusChip
            key={s}
            label={s}
            count={counts.data?.[s] ?? 0}
            active={status === s}
            onClick={() => setStatus(s)}
          />
        ))}
        {filtersActive && (
          <button
            type="button"
            onClick={resetFilters}
            className="ml-auto h-[30px] rounded-full px-3 text-[12.5px] font-semibold text-accent-deep transition hover:bg-accent-soft"
          >
            Reset filters
          </button>
        )}
      </div>

      {rows.length > 0 ? (
        <Table
          head={['Recipient', 'Subject', 'Sent by', 'Status', 'Sent']}
          foot={
            <>
              <span className="tabular-nums">
                Showing {rows.length}
                {status ? ` ${status}` : ''}
              </span>
              {messages.hasNextPage ? (
                <button
                  type="button"
                  onClick={() => void messages.fetchNextPage()}
                  disabled={messages.isFetchingNextPage}
                  className="h-8 rounded-full border border-line px-3.5 text-[12.5px] font-semibold text-ink transition hover:bg-paper disabled:opacity-50"
                >
                  {messages.isFetchingNextPage ? 'Loading…' : `Load ${PAGE_SIZE} more`}
                </button>
              ) : (
                <span>End of results</span>
              )}
              <span>Newest first</span>
            </>
          }
        >
          {rows.map((m) => (
            <tr key={m.id} className="transition hover:bg-paper/60">
              <td className="px-4 py-2.5">
                <Link
                  to="/emails/$id"
                  params={{ id: m.id }}
                  className="font-medium hover:text-accent-deep"
                >
                  {(JSON.parse(m.to_json) as string[])[0]}
                  {m.recipient_count > 1 ? ` +${m.recipient_count - 1}` : ''}
                </Link>
                <p className="mt-0.5 font-mono text-[11px] text-ink-soft">{m.id}</p>
              </td>
              <td className="max-w-[260px] truncate px-4 py-2.5 text-ink-soft">{m.subject}</td>
              <td className="max-w-[200px] px-4 py-2.5">
                {m.sent_by ? (
                  <span className="block truncate text-xs text-ink">{m.sent_by}</span>
                ) : (
                  <span className="block text-xs text-ink-soft">API</span>
                )}
                {templateSlug(m.template_id) && (
                  <span className="mt-1 inline-block rounded-md bg-paper-deep px-1.5 py-px font-mono text-[11px] text-ink-soft">
                    {templateSlug(m.template_id)}
                  </span>
                )}
              </td>
              <td className="px-4 py-2.5">
                <Badge status={m.status} />
                {m.error_code && (
                  <p className="mt-1 font-mono text-[10.5px] text-bad">{m.error_code}</p>
                )}
              </td>
              <td className="whitespace-nowrap px-4 py-2.5 text-[13px] text-ink-soft">
                <span title={fmtTime(m.created_at)}>{fmtWhen(m.created_at)}</span>
              </td>
            </tr>
          ))}
        </Table>
      ) : (
        <>
          {messages.error || messages.isLoading ? (
            <Empty error={messages.error} onRetry={() => void messages.refetch()}>
              Loading…
            </Empty>
          ) : filtersActive ? (
            <EmptyState title="No emails match these filters" className="py-10">
              Try a wider date range, or reset the filters.
            </EmptyState>
          ) : (
            <EmptyState
              icon={<Sticker name="emails" className="h-8 w-8" />}
              title="No emails in the last 30 days"
              action={
                <Link to="/keys" className={primaryPill}>
                  Create an API key
                </Link>
              }
              className="py-14"
            >
              Every email your apps send shows up here with its status and delivery timeline. The
              API keys page has copy-paste snippets to send the first one.
            </EmptyState>
          )}
        </>
      )}
    </div>
  );
}

function StatusChip({
  label,
  count,
  active,
  onClick,
}: {
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
}): ReactElement {
  return (
    <FilterChip
      active={active}
      onClick={onClick}
      label={label.charAt(0).toUpperCase() + label.slice(1)}
      count={count}
    />
  );
}
