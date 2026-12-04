import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactElement } from 'react';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowUpRight,
  Ban,
  ExternalLink,
  MailOpen,
  Paperclip,
  Reply,
  SquarePen,
  Trash2,
  X,
} from 'lucide-react';
import { api, fmtTime, fmtWhen, fmtSize } from '@/lib/api';
import { cleanSnippet, EmailBody } from '@/lib/email-view';
import { receivingLane, type DomainRow } from '@/domains/model';
import { LaneBadge } from '@/domains/parts';
import {
  Button,
  ConfirmDialog,
  Dropdown,
  Empty,
  ErrorNote,
  Field,
  Input,
  Modal,
  Skeleton,
} from '@/lib/ui';
import type { InboxAddressRow } from './__root';
import { useMe } from '@/lib/me';

/** Who sent an outbound message, as the thread shows it: "You" for your
 *  own, the sender's address for a teammate's ("kai@… replied"), "You"
 *  for mail sent before senders were recorded. */
function useSenderLabel(): (m: ConvMessage) => string {
  const me = useMe();
  const mine = me.data?.email.toLowerCase();
  return (m) => (m.sent_by && m.sent_by.toLowerCase() !== mine ? m.sent_by : 'You');
}

interface InboxSearch {
  addr?: string;
  msg?: string;
  new?: boolean;
  /** With `new`: the domain the new address starts on. */
  domain?: string;
}

export const Route = createFileRoute('/inbox')({
  validateSearch: (s: Record<string, unknown>): InboxSearch => ({
    ...(typeof s.addr === 'string' ? { addr: s.addr } : {}),
    ...(typeof s.msg === 'string' ? { msg: s.msg } : {}),
    ...(s.new ? { new: true } : {}),
    ...(s.new && typeof s.domain === 'string' ? { domain: s.domain } : {}),
  }),
  component: InboxPage,
});

interface MessageRow {
  id: string;
  address_id: string;
  from_email: string;
  from_name: string | null;
  to_email: string;
  subject: string;
  snippet: string | null;
  reply_to_message_id: string | null;
  read_at: number | null;
  created_at: number;
  status: string | null;
  direction: 'inbound' | 'outbound';
  /** Messages in the conversation this row stands for (both directions). */
  thread_count: number;
  /** Who spoke last - 'outbound' means the ball is in their court. */
  last_kind: 'inbound' | 'outbound';
}

interface InboxAttachment {
  index: number;
  filename: string;
  type: string;
  size: number;
  disposition: string;
  content_id: string | null;
}

interface ConvMessage {
  kind: 'inbound' | 'outbound';
  id: string;
  from: string;
  from_name?: string | null;
  /** Where a reply goes, when the sender set Reply-To. */
  reply_to?: string | null;
  to: string[];
  subject: string;
  status?: string;
  /** Who sent it from the dashboard or an inbox key (outbound only). */
  sent_by?: string | null;
  text: string | null;
  html: string | null;
  attachments: InboxAttachment[];
  read_at?: number | null;
  created_at: number;
}

interface Conversation {
  seed: string;
  subject: string;
  our_address: string | null;
  address_id: string | null;
  counterpart: string | null;
  had_unread: boolean;
  messages: ConvMessage[];
}

/* ── conversation data ───────────────────────────────────────────── */

/* Conversations are always fetched with ?peek=1, so loading one (on hover,
 * ahead of the click) never marks mail read. Reading is a separate POST,
 * sent once the reader actually opens the thread. */
const conversationQuery = (id: string) => ({
  queryKey: ['inbox-conversation', id] as const,
  queryFn: () => api.get<Conversation>(`/api/inbox/conversations/${id}?peek=1`),
  staleTime: 30_000,
});

type MessagePages = { pages: { data: MessageRow[]; next_before: number | null }[] };

/** Marks the conversation's unread mail read: the row, the cached thread
 *  and the badges update at once; the server catches up behind them. */
function markConversationRead(qc: QueryClient, d: Conversation): void {
  const ids = d.messages.filter((m) => m.kind === 'inbound' && !m.read_at).map((m) => m.id);
  if (ids.length === 0) return;
  const now = Date.now();
  qc.setQueriesData<MessagePages>({ queryKey: ['inbox-messages'] }, (old) =>
    old
      ? {
          ...old,
          pages: old.pages.map((pg) => ({
            ...pg,
            data: pg.data.map((r) => (r.id === d.seed && !r.read_at ? { ...r, read_at: now } : r)),
          })),
        }
      : old
  );
  qc.setQueryData<Conversation>(['inbox-conversation', d.seed], (old) =>
    old
      ? {
          ...old,
          messages: old.messages.map((m) =>
            ids.includes(m.id) ? { ...m, read_at: m.read_at ?? now } : m
          ),
        }
      : old
  );
  void api
    .post('/api/inbox/read', { ids })
    .then(() => qc.invalidateQueries({ queryKey: ['inbox-addresses'] }))
    .catch(() => qc.invalidateQueries({ queryKey: ['inbox-messages'] }));
}

/* ── conversation list ───────────────────────────────────────────── */

type ListFilter = 'all' | 'unread';

const isUnread = (m: MessageRow): boolean => m.direction === 'inbound' && !m.read_at;
/** They spoke last on a thread they're part of - the ball is in our court. */
const isYourTurn = (m: MessageRow): boolean =>
  m.direction === 'inbound' && m.last_kind === 'inbound';

/** Group label for the list: Today, Yesterday, This week, then months. */
const dayLabel = (ms: number): string => {
  const d = new Date(ms);
  const now = new Date();
  const startOf = (x: Date): number =>
    new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(d)) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return 'This week';
  return d.toLocaleDateString(undefined, {
    month: 'long',
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
};

const pill = 'rounded-full px-[7px] py-px font-mono text-[9.5px] font-bold whitespace-nowrap';

function ConversationRow({
  m,
  active,
  search,
  via,
  onPick,
  onPreload,
}: {
  m: MessageRow;
  active: boolean;
  search: InboxSearch;
  /** The receiving address's local part, shown in the All mail view. */
  via?: string;
  onPick: () => void;
  /** Starts loading the conversation before the click lands. */
  onPreload: (id: string) => void;
}): ReactElement {
  const sent = m.direction === 'outbound';
  const unread = isUnread(m);
  const who = sent ? m.to_email : m.from_name || m.from_email;
  const snippet = cleanSnippet(m.snippet);
  return (
    <Link
      to="/inbox"
      search={search}
      onClick={onPick}
      onPointerEnter={() => onPreload(m.id)}
      onFocus={() => onPreload(m.id)}
      className={`relative grid grid-cols-[30px_1fr] gap-2.5 border-b border-[#efe9df] py-[11px] pl-3 pr-3.5 transition ${
        active ? 'bg-paper-deep' : 'hover:bg-paper/80'
      }`}
    >
      {active && <span className="absolute inset-y-2 left-0 w-[3px] rounded-r-[3px] bg-accent" />}
      {sent ? (
        <span
          aria-hidden
          className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-dashed border-line bg-card text-ink-soft"
        >
          <ArrowUpRight className="h-3 w-3" />
        </span>
      ) : (
        <Avatar side="them" label={initialsOf(m.from_name, m.from_email)} />
      )}
      <div className="min-w-0">
        <div className="flex items-baseline justify-between gap-2">
          <span
            className={`flex min-w-0 items-center gap-1.5 text-[13px] text-ink ${
              unread ? 'font-bold' : 'font-medium'
            }`}
          >
            {unread && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />}
            <span className="truncate" title={sent ? m.to_email : m.from_email}>
              {who}
            </span>
          </span>
          <span
            className={`shrink-0 text-[10.5px] tabular-nums ${
              unread ? 'font-semibold text-accent-deep' : 'text-ink-soft'
            }`}
            title={fmtTime(m.created_at)}
          >
            {fmtWhen(m.created_at)}
          </span>
        </div>
        <p className={`mt-px truncate text-[12.5px] text-ink ${unread ? 'font-semibold' : ''}`}>
          {m.subject}
        </p>
        {snippet && (
          <p className="mt-px truncate text-[11.5px] text-ink-soft">
            {m.last_kind === 'outbound' && !sent && <span className="font-medium">You: </span>}
            {snippet}
          </p>
        )}
        <div className="mt-1.5 flex items-center gap-1.5">
          {sent ? (
            <span className={`${pill} bg-ok-soft text-ok`}>sent</span>
          ) : isYourTurn(m) ? (
            <span className={`${pill} bg-warn-soft text-warn`}>awaiting reply</span>
          ) : (
            <span className={`${pill} bg-ok-soft text-ok`}>waiting on them</span>
          )}
          {m.thread_count > 1 && (
            <span className={`${pill} bg-paper-deep font-medium text-ink-soft tabular-nums`}>
              {m.thread_count} msgs
            </span>
          )}
          {via && (
            <span className="ml-auto truncate font-mono text-[10px] text-ink-soft">{via}</span>
          )}
        </div>
      </div>
    </Link>
  );
}

function InboxPage(): ReactElement {
  const { addr, msg, new: newParam, domain: newDomain } = Route.useSearch();
  const navigate = useNavigate({ from: '/inbox' });
  const qc = useQueryClient();
  const me = useMe();
  const admin = me.data?.role === 'admin';
  // Only admins add or remove addresses.
  const creating = admin && newParam;

  const addresses = useQuery({
    queryKey: ['inbox-addresses'],
    queryFn: () => api.get<InboxAddressRow[]>('/api/inbox/addresses'),
    staleTime: 30_000,
    // Members' own mailboxes are private: not in an admin's inbox.
    select: (rows) => rows.filter((a) => !a.private),
  });
  const pages = useInfiniteQuery({
    queryKey: ['inbox-messages', addr ?? 'all'],
    queryFn: ({ pageParam }) => {
      const p = new URLSearchParams();
      if (addr) p.set('address_id', addr);
      if (pageParam) p.set('before', String(pageParam));
      return api.page<{ data: MessageRow[]; next_before: number | null }>(
        `/api/inbox/messages?${p}`
      );
    },
    initialPageParam: null as number | null,
    getNextPageParam: (last) => last.next_before ?? null,
    staleTime: 10_000,
  });
  // A conversation can come back on a later page (its older messages):
  // keep the first, newest, copy.
  const messages = useMemo(() => {
    const seen = new Set<string>();
    const rows = (pages.data?.pages ?? [])
      .flatMap((pg) => pg.data)
      .filter((m) => (seen.has(m.id) ? false : (seen.add(m.id), true)));
    // isPending, not isLoading: a retry paused while the tab is in the
    // background isn't "loading", and must not read as an empty inbox.
    return { data: pages.data ? rows : undefined, isLoading: pages.isPending };
  }, [pages.data, pages.isPending]);
  /* The conversation the Inbox opened by itself (below) is only peeked at:
   * it stays unread until the reader picks it. */
  const [autoOpened, setAutoOpened] = useState<string | null>(null);
  const peek = Boolean(msg) && msg === autoOpened;
  const detail = useQuery({ ...conversationQuery(msg ?? ''), enabled: Boolean(msg) });
  // Opening a conversation (not the one shown by itself) marks it read.
  useEffect(() => {
    if (detail.data && !peek && detail.data.seed === msg) markConversationRead(qc, detail.data);
  }, [detail.data, peek, msg, qc]);
  /* Hovering a row loads its conversation, so the click shows it at once.
   * A short delay skips rows the pointer only crosses. */
  const preloadTimer = useRef<number | undefined>(undefined);
  const preload = (id: string): void => {
    window.clearTimeout(preloadTimer.current);
    preloadTimer.current = window.setTimeout(() => {
      void qc.prefetchQuery(conversationQuery(id));
    }, 60);
  };

  // Landing on a view with nothing open reads its newest message - no
  // empty right pane to click past. `replace` keeps Back on the previous view.
  useEffect(() => {
    const first = messages.data?.[0];
    const wide = window.matchMedia('(min-width: 768px)').matches;
    if (!msg && first && wide) {
      setAutoOpened(first.id);
      void navigate({ search: (prev) => ({ ...prev, msg: first.id }), replace: true });
    }
  }, [msg, messages.data, navigate]);

  const selectedAddress = addresses.data?.find((a) => a.id === addr);
  const title = selectedAddress
    ? `${selectedAddress.local_part}@${selectedAddress.domain_name}`
    : 'All mail';
  // A member is told when one of their mailboxes can't send (its domain
  // stopped sending): only an admin can fix it.
  const notSending = admin
    ? []
    : (addresses.data ?? []).filter((a) => a.domain_status && a.domain_status !== 'active');

  const [composing, setComposing] = useState(false);
  const [filter, setFilter] = useState<ListFilter>('all');
  /* Counted from the loaded conversations, so they're shown only when that
   * is all of them: with older pages unloaded, "Unread 0" could be wrong. */
  const complete = Boolean(messages.data) && !pages.hasNextPage;
  const counts = {
    unread: complete ? (messages.data?.filter(isUnread).length ?? 0) : undefined,
  };
  const shown = messages.data?.filter((m) => (filter === 'unread' ? isUnread(m) : true));
  const addressLabel = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of addresses.data ?? []) map.set(a.id, `${a.local_part}@`);
    return map;
  }, [addresses.data]);
  const filterTab = (key: ListFilter, label: string, n?: number): ReactElement => (
    <button
      type="button"
      aria-pressed={filter === key}
      onClick={() => setFilter(key)}
      className={`flex items-center gap-1.5 border-b-2 px-2.5 pb-2 pt-1.5 text-[12px] font-medium transition ${
        filter === key ? 'border-ink text-ink' : 'border-transparent text-ink-soft hover:text-ink'
      }`}
    >
      {label}
      {n !== undefined && (
        <span
          className={`rounded-full px-1.5 font-mono text-[10px] tabular-nums ${
            filter === key ? 'bg-ink-deep text-cream' : 'bg-paper-deep'
          }`}
        >
          {n}
        </span>
      )}
    </button>
  );

  return (
    // Fills the main column edge to edge: the full window height beside the
    // sidebar, or what's left under the 53px menu bar on a phone.
    <div className="flex h-[calc(100dvh-53px)] gap-0 overflow-hidden bg-card md:h-dvh">
      {/* conversation list */}
      <div
        className={`w-full shrink-0 flex-col border-r border-line-soft md:flex md:w-[320px] ${
          msg ? 'hidden' : 'flex'
        }`}
      >
        {notSending.length > 0 && (
          <p
            role="status"
            className="border-b border-bad/20 bg-bad-soft px-4 py-2.5 text-[12px] leading-relaxed text-bad"
          >
            <b className="font-semibold">Not working:</b> replies from{' '}
            {notSending.map((a) => `${a.local_part}@${a.domain_name}`).join(', ')} can&apos;t be
            sent right now. An admin needs to fix its domain.
          </p>
        )}
        <div className="border-b border-line-soft px-4 pt-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h1
                className={`truncate font-semibold text-ink ${
                  selectedAddress ? 'font-mono text-[13.5px]' : 'text-[15px]'
                }`}
              >
                {title}
              </h1>
              {messages.data ? (
                <p className="mt-0.5 text-[11px] text-ink-soft">
                  {!selectedAddress && addresses.data && addresses.data.length > 0 && (
                    <>
                      {addresses.data.length} address{addresses.data.length === 1 ? '' : 'es'}
                      {' · '}
                    </>
                  )}
                  {messages.data.length} conversation{messages.data.length === 1 ? '' : 's'}
                  {selectedAddress?.shared_with && selectedAddress.shared_with.length > 0 && (
                    <> · shared with {selectedAddress.shared_with.join(', ')}</>
                  )}
                </p>
              ) : (
                <Skeleton className="mt-1.5 h-2.5 w-24" />
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {(addresses.data?.length ?? 0) > 0 && (
                <button
                  type="button"
                  onClick={() => setComposing(true)}
                  className="flex items-center gap-1.5 rounded-full bg-accent px-3 py-1.5 text-[11.5px] font-semibold text-white transition hover:bg-accent-deep"
                >
                  <SquarePen className="h-3 w-3" /> New
                </button>
              )}
            </div>
          </div>
          <div className="mt-2.5 flex gap-0.5">
            {filterTab('all', 'All')}
            {filterTab('unread', 'Unread', counts.unread)}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {shown?.length ? (
            <>
              {shown.map((m, i) => {
                const day = dayLabel(m.created_at);
                const prev = shown[i - 1];
                return (
                  <div key={m.id}>
                    {(!prev || dayLabel(prev.created_at) !== day) && (
                      <div className="sticky top-0 z-[1] border-b border-[#efe9df] bg-card px-4 pb-1.5 pt-3 font-mono text-[10px] uppercase tracking-[0.06em] text-ink-soft">
                        {day}
                      </div>
                    )}
                    <ConversationRow
                      m={m}
                      active={m.id === msg}
                      search={{ ...(addr ? { addr } : {}), msg: m.id }}
                      via={addr ? undefined : addressLabel.get(m.address_id)}
                      onPick={() => setAutoOpened(null)}
                      onPreload={preload}
                    />
                  </div>
                );
              })}
              {pages.hasNextPage && (
                <button
                  type="button"
                  onClick={() => void pages.fetchNextPage()}
                  disabled={pages.isFetchingNextPage}
                  className="block w-full px-4 py-3 text-center text-[12px] font-medium text-ink-soft transition hover:bg-paper/60 hover:text-ink disabled:opacity-60"
                >
                  {pages.isFetchingNextPage ? 'Loading…' : 'Load older conversations'}
                </button>
              )}
            </>
          ) : messages.isLoading ? (
            <ListSkeleton />
          ) : pages.isError ? (
            // A failed load must not read as an empty inbox.
            <div className="p-3">
              <Empty error={pages.error} onRetry={() => void pages.refetch()}>
                {null}
              </Empty>
            </div>
          ) : messages.data?.length ? (
            <div className="px-4 py-8 text-center text-xs leading-relaxed text-ink-soft">
              No unread mail.
            </div>
          ) : (
            <div className="px-4 py-8 text-center text-xs leading-relaxed text-ink-soft">
              {addresses.data?.length
                ? "No mail yet. Replies to your sends and mail to your addresses land here once receiving is set up on the address's domain."
                : 'Create an address to start receiving.'}
            </div>
          )}
        </div>
      </div>

      {/* thread */}
      <div className={`min-w-0 flex-1 flex-col md:flex ${msg ? 'flex' : 'hidden'}`}>
        {msg && detail.data ? (
          <ConversationView key={msg} d={detail.data} backSearch={addr ? { addr } : {}} />
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 md:px-8 md:py-6">
            {msg && (
              <Link
                to="/inbox"
                search={addr ? { addr } : {}}
                className="mb-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-soft md:hidden"
              >
                ← {title}
              </Link>
            )}
            {msg && detail.isError ? (
              <div className="flex h-full items-center justify-center">
                <div className="max-w-sm text-center">
                  <p className="text-sm font-semibold text-ink">Couldn't open this thread.</p>
                  <ErrorNote error={detail.error} />
                </div>
              </div>
            ) : msg || messages.isLoading || addresses.isLoading ? (
              <ThreadSkeleton />
            ) : addresses.data?.length === 0 ? (
              admin ? (
                <SetupCard />
              ) : (
                <div className="flex h-full items-center justify-center px-6 text-center text-sm text-ink-soft">
                  No mailbox yet. Ask an admin to give you one.
                </div>
              )
            ) : (
              <div className="flex h-full items-center justify-center">
                <div className="text-center text-ink-soft">
                  <MailOpen className="mx-auto h-8 w-8 text-ink-soft/40" />
                  <p className="mt-3 text-sm">Select a message to read the thread.</p>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {creating && (
        <NewAddressModal
          domainId={newDomain}
          onClose={() =>
            void navigate({ search: (prev) => ({ ...prev, new: undefined, domain: undefined }) })
          }
        />
      )}

      {composing && addresses.data && (
        <Composer
          addresses={addresses.data}
          preferredId={addr}
          onClose={() => setComposing(false)}
          onSent={(id) => {
            setComposing(false);
            void qc.invalidateQueries({ queryKey: ['inbox-messages'] });
            // Open what was just sent: the clearest "it went".
            void navigate({ search: (prev) => ({ ...prev, msg: id }) });
          }}
        />
      )}
    </div>
  );
}

/* ── loading states ──────────────────────────────────────────────
 * Same silhouette as the real rows / thread so nothing jumps on arrival. */

function ListSkeleton(): ReactElement {
  return (
    <div aria-busy aria-label="Loading messages">
      {[88, 64, 76, 58, 82, 70].map((w, i) => (
        <div key={i} className="border-b border-[#efe9df] px-4 py-3">
          <div className="flex items-baseline justify-between gap-2">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-2.5 w-10" />
          </div>
          <Skeleton className="mt-2 h-3" style={{ width: `${w}%` }} />
          <Skeleton className="mt-2 h-2.5 w-[92%]" />
        </div>
      ))}
    </div>
  );
}

function ThreadSkeleton(): ReactElement {
  return (
    <div aria-busy aria-label="Loading thread" className="mx-auto max-w-3xl">
      <Skeleton className="h-5 w-2/3" />
      <div className="mt-2 flex items-center gap-2">
        <Skeleton className="h-2.5 w-24" />
        <Skeleton className="h-2.5 w-14" />
      </div>
      <div className="mt-6 space-y-3">
        {[0, 1].map((i) => (
          <div key={i} className="rounded-[14px] border border-line-soft bg-white px-4.5 py-4">
            <div className="flex items-baseline justify-between gap-3">
              <Skeleton className="h-3.5 w-40" />
              <Skeleton className="h-2.5 w-16" />
            </div>
            <Skeleton className="mt-2 h-2.5 w-32" />
            <div className="mt-4 space-y-2">
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-3 w-[94%]" />
              <Skeleton className="h-3 w-[72%]" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ── composer ────────────────────────────────────────────────────────
 * A fresh send from an inbox address, no thread history. Gmail-style
 * floating card: borderless stacked fields split by hairlines, dark
 * title bar, body filling the rest. Replies thread back automatically. */

function Composer({
  addresses,
  preferredId,
  onClose,
  onSent,
}: {
  addresses: InboxAddressRow[];
  preferredId?: string;
  onClose: () => void;
  /** The new conversation's id, to open it. */
  onSent: (id: string) => void;
}): ReactElement {
  const [addressId, setAddressId] = useState(
    preferredId && addresses.some((a) => a.id === preferredId)
      ? preferredId
      : (addresses[0]?.id ?? '')
  );
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  const [files, setFiles] = useState<
    { filename: string; content: string; content_type: string; size: number }[]
  >([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const addFiles = (list: FileList | null): void => {
    if (!list) return;
    setFileError(null);
    const current = files.reduce((sum, f) => sum + f.size, 0);
    let running = current;
    void Promise.all(
      [...list].map(
        (f) =>
          new Promise<{
            filename: string;
            content: string;
            content_type: string;
            size: number;
          } | null>((resolve) => {
            running += f.size;
            if (running > 4 * 1024 * 1024) {
              setFileError('Attachments are limited to 4 MiB total');
              resolve(null);
              return;
            }
            const reader = new FileReader();
            reader.onload = () =>
              resolve({
                filename: f.name,
                content: String(reader.result).split(',')[1] ?? '',
                content_type: f.type || 'application/octet-stream',
                size: f.size,
              });
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(f);
          })
      )
    ).then((read) =>
      setFiles((prev) => [...prev, ...read.filter((f): f is NonNullable<typeof f> => f !== null)])
    );
    if (fileInput.current) fileInput.current.value = '';
  };

  // One key for this email: a double click or a retried request sends once.
  const [attemptKey] = useState(() => crypto.randomUUID());
  const send = useMutation({
    mutationFn: () =>
      api.post<{ id: string }>('/api/inbox/compose', {
        idempotency_key: attemptKey,
        address_id: addressId,
        to: to
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        subject: subject.trim(),
        text,
        ...(files.length ? { attachments: files.map(({ size: _s, ...rest }) => rest) } : {}),
      }),
    // onSent navigates: it goes on mutate(), which skips it if the Inbox
    // was left while sending, instead of dragging you back.
  });
  const ready = addressId && to.trim() && subject.trim() && text.trim();
  // Closing a half-written email asks first.
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const hasDraft = Boolean(to.trim() || subject.trim() || text.trim() || files.length);
  const requestClose = (): void => {
    if (hasDraft && !send.isPending) setConfirmDiscard(true);
    else onClose();
  };
  const fieldRow = 'flex items-center gap-3 border-b border-line-soft px-4 py-2';
  const label =
    'w-12 shrink-0 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-ink-soft';
  const input =
    'w-full bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-soft/45';

  return (
    <div className="fixed bottom-0 right-3 z-40 flex w-[460px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-t-2xl border border-b-0 border-line bg-card shadow-[0_-12px_48px_-12px_rgba(30,25,18,0.4)] md:right-6 md:max-w-[calc(100vw-48px)]">
      {confirmDiscard && (
        <ConfirmDialog
          title="Discard this email?"
          sub="It hasn't been sent."
          confirmLabel="Discard"
          onConfirm={onClose}
          onCancel={() => setConfirmDiscard(false)}
        />
      )}
      <div className="flex items-center justify-between bg-ink-deep px-4 py-2.5">
        <span className="text-[13px] font-semibold text-cream">New email</span>
        <button
          type="button"
          aria-label="Close composer"
          onClick={requestClose}
          className="rounded p-1 text-cream/60 transition hover:text-cream"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className={fieldRow}>
        <span className={label}>From</span>
        <select
          value={addressId}
          onChange={(e) => setAddressId(e.target.value)}
          className="w-full appearance-none bg-transparent font-mono text-[12.5px] text-ink outline-none"
        >
          {addresses.map((a) => (
            <option key={a.id} value={a.id}>
              {a.local_part}@{a.domain_name}
            </option>
          ))}
        </select>
      </div>
      <div className={fieldRow}>
        <span className={label}>To</span>
        <input
          autoFocus
          type="text"
          className={input}
          placeholder="one@example.com, another@example.com"
          value={to}
          onChange={(e) => setTo(e.target.value)}
        />
      </div>
      <div className={fieldRow}>
        <span className={label}>Subject</span>
        <input
          type="text"
          className={input}
          placeholder="Subject"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
        />
      </div>

      <textarea
        className="h-[220px] w-full resize-none bg-transparent px-4 py-3 text-[13px] leading-relaxed text-ink outline-none placeholder:text-ink-soft/45"
        placeholder="Write your email…"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />

      {files.length > 0 && (
        <div className="flex flex-wrap gap-1.5 border-t border-line-soft px-4 py-2">
          {files.map((f, i) => (
            <span
              key={`${f.filename}-${i}`}
              className="flex max-w-full items-center gap-1.5 rounded-lg border border-line-soft bg-paper px-2.5 py-1 text-[11.5px]"
            >
              <Paperclip className="h-3 w-3 shrink-0 text-ink-soft" />
              <span className="max-w-44 truncate font-semibold text-ink">{f.filename}</span>
              <span className="font-mono text-[10px] text-ink-soft">{fmtSize(f.size)}</span>
              <button
                type="button"
                aria-label={`Remove ${f.filename}`}
                onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))}
                className="rounded-full p-0.5 text-ink-soft transition hover:bg-paper-deep hover:text-ink"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="border-t border-line-soft px-4 py-2.5">
        {fileError && <p className="mb-1.5 text-[11px] font-semibold text-bad">{fileError}</p>}
        <ErrorNote error={send.error} />
        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <input
              ref={fileInput}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => addFiles(e.target.files)}
            />
            <button
              type="button"
              aria-label="Attach files"
              title="Attach files"
              onClick={() => fileInput.current?.click()}
              className="rounded-lg p-1.5 text-ink-soft transition hover:bg-paper hover:text-ink"
            >
              <Paperclip className="h-4 w-4" />
            </button>
            <span className="text-[10.5px] leading-relaxed text-ink-soft">
              lands in the email log · replies thread back here
            </span>
          </span>
          <Button
            onClick={() => send.mutate(undefined, { onSuccess: (data) => onSent(data.id) })}
            disabled={send.isPending || !ready}
          >
            {send.isPending ? 'Sending…' : 'Send'}
          </Button>
        </div>
      </div>
    </div>
  );
}

/* ── thread view ─────────────────────────────────────────────────────
 * Gmail's reading layout: a pinned toolbar, the subject with its chips,
 * messages flat on the pane (read ones as one-line rows, a long middle
 * folded behind a count), and Reply opening the composer in place. */

/** "SP" for "shiva prasad", "S" for a bare address. */
const initialsOf = (name: string | null | undefined, email: string): string => {
  const words = (name?.trim() || email.split('@')[0] || '?').split(/[\s._-]+/).filter(Boolean);
  return words
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');
};

function Avatar({
  side,
  label,
  size = 'md',
}: {
  side: 'you' | 'them';
  label: string;
  size?: 'md' | 'lg';
}): ReactElement {
  return (
    <span
      aria-hidden
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-mono font-bold ${
        size === 'lg' ? 'h-10 w-10 text-[12.5px]' : 'h-7 w-7 text-[10.5px]'
      } ${side === 'you' ? 'bg-accent text-white' : 'border border-line bg-paper-deep text-ink'}`}
    >
      {label}
    </span>
  );
}

const statusDot = (s?: string): string =>
  s === 'failed' || s === 'bounced' || s === 'complained'
    ? 'bg-bad'
    : s === 'sent' || s === 'delivered'
      ? 'bg-ok'
      : 'bg-warn';

/** Attachment cards + cid map for one message, routed by direction. */
const attachmentUrl = (m: ConvMessage, index: number): string =>
  m.kind === 'inbound'
    ? `/api/inbox/messages/${m.id}/attachments/${index}`
    : `/api/messages/${m.id}/attachments/${index}`;

/** "Tue, 22 Sep, 16:20" - the expanded header's full stamp. */
const fmtStamp = (ms: number): string =>
  new Date(ms).toLocaleString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

/** One line of body text for a folded message. */
const snippetOf = (m: ConvMessage): string => {
  const raw = m.text ?? (m.html ? m.html.replace(/<style[\s\S]*?<\/style>|<[^>]+>/gi, ' ') : '');
  return (
    cleanSnippet(
      raw
        .replace(/&nbsp;/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 200)
    ) ?? ''
  );
};

/* Raster images get a real thumbnail (an <img> never runs anything);
 * everything else shows its extension. */
const PREVIEWABLE = /^image\/(png|jpe?g|gif|webp|avif)$/i;

function AttachmentTiles({ m, files }: { m: ConvMessage; files: InboxAttachment[] }): ReactElement {
  return (
    <div className="mt-5 border-t border-line-soft pt-3">
      <p className="text-[13px] font-semibold text-ink">
        {files.length === 1 ? 'One attachment' : `${files.length} attachments`}
      </p>
      <div className="mt-2.5 flex flex-wrap gap-2.5">
        {files.map((a) => {
          const ext = (a.filename.split('.').pop() ?? 'file').slice(0, 4).toUpperCase();
          return (
            <a
              key={a.index}
              href={attachmentUrl(m, a.index)}
              download={a.filename}
              title={`Download ${a.filename}`}
              className="w-[180px] max-w-full overflow-hidden rounded-lg border border-line-soft bg-card transition hover:border-accent/50"
            >
              <div className="flex h-24 items-center justify-center bg-paper">
                {PREVIEWABLE.test(a.type) ? (
                  <img
                    src={attachmentUrl(m, a.index)}
                    alt=""
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span
                    className={`flex h-11 w-9 items-end justify-center rounded-md pb-1.5 font-mono text-[9px] font-bold ${
                      ext === 'PDF' ? 'bg-bad-soft text-bad' : 'bg-paper-deep text-ink-soft'
                    }`}
                  >
                    {ext}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 bg-paper-deep px-2.5 py-2 text-[12px] font-medium text-ink">
                <Paperclip className="h-3 w-3 shrink-0 text-ink-soft" />
                <span className="min-w-0 truncate">{a.filename}</span>
                <span className="ml-auto shrink-0 font-mono text-[10px] text-ink-soft">
                  {fmtSize(a.size)}
                </span>
              </div>
            </a>
          );
        })}
      </div>
    </div>
  );
}

function Message({
  m,
  ourAddress,
  isNew,
  onCollapse,
  onReply,
}: {
  m: ConvMessage;
  ourAddress: string | null;
  isNew: boolean;
  /** Absent for the newest message, which always stays open. */
  onCollapse?: () => void;
  onReply?: () => void;
}): ReactElement {
  const ourSide = m.kind === 'outbound';
  const senderLabel = useSenderLabel();
  const sender = ourSide ? senderLabel(m) : '';
  const cidMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const a of m.attachments) {
      if (a.disposition === 'inline' && a.content_id) map[a.content_id] = attachmentUrl(m, a.index);
    }
    return map;
  }, [m]);
  const files = m.attachments.filter((a) => !(a.disposition === 'inline' && a.content_id));
  const replyAddress = m.reply_to && m.reply_to !== m.from ? m.reply_to : null;

  const who = (
    <>
      <p className="truncate text-[14px] leading-5 text-ink">
        <span className="font-semibold">{ourSide ? sender : m.from_name || m.from}</span>{' '}
        {ourSide && sender !== 'You' && (
          <span className="mr-1 rounded-full bg-ink-deep px-1.5 py-px text-[10.5px] font-semibold text-cream">
            replied
          </span>
        )}
        <span className="text-[12px] text-ink-soft">
          &lt;{ourSide ? (ourAddress ?? m.from) : m.from}&gt;
        </span>
      </p>
      <p className="truncate text-[12px] text-ink-soft">
        to {m.to.join(', ')}
        {replyAddress && <> · reply-to {replyAddress}</>}
      </p>
    </>
  );

  return (
    <div className="grid grid-cols-[40px_1fr] gap-4 py-4">
      <Avatar
        size="lg"
        side={ourSide ? 'you' : 'them'}
        label={
          ourSide
            ? sender === 'You'
              ? 'Y'
              : initialsOf(null, sender)
            : initialsOf(m.from_name, m.from)
        }
      />
      <div className="min-w-0">
        <div className="flex items-start gap-3">
          {onCollapse ? (
            <button type="button" onClick={onCollapse} className="min-w-0 flex-1 text-left">
              {who}
            </button>
          ) : (
            <div className="min-w-0 flex-1">{who}</div>
          )}
          <div className="flex shrink-0 items-center gap-1.5 text-[12px] text-ink-soft">
            {isNew && (
              <span className="rounded-full bg-accent-soft px-1.5 py-px font-mono text-[9.5px] font-bold uppercase text-accent-deep">
                New
              </span>
            )}
            <span className="hidden sm:inline" title={fmtTime(m.created_at)}>
              {fmtStamp(m.created_at)}
            </span>
            <span className="sm:hidden" title={fmtTime(m.created_at)}>
              {fmtWhen(m.created_at)}
            </span>
            {onReply && (
              <button
                type="button"
                aria-label="Reply"
                title="Reply"
                onClick={onReply}
                className="rounded-full p-1.5 text-ink-soft transition hover:bg-paper-deep hover:text-ink"
              >
                <Reply className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        <div className="mt-3.5">
          <EmailBody html={m.html} text={m.text} cidMap={cidMap} />
        </div>
        {files.length > 0 && <AttachmentTiles m={m} files={files} />}
        {ourSide && m.status && (
          <p className="mt-3 flex items-center gap-1.5 font-mono text-[10.5px] text-ink-soft">
            <span className={`inline-block h-1.5 w-1.5 rounded-full ${statusDot(m.status)}`} />
            {m.status}
          </p>
        )}
      </div>
    </div>
  );
}

function FoldedMessage({ m, onOpen }: { m: ConvMessage; onOpen: () => void }): ReactElement {
  const ourSide = m.kind === 'outbound';
  const sender = useSenderLabel()(m);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="grid w-full grid-cols-[40px_1fr_auto] items-center gap-4 py-3 text-left transition hover:bg-paper/60"
    >
      <Avatar
        size="lg"
        side={ourSide ? 'you' : 'them'}
        label={
          ourSide
            ? sender === 'You'
              ? 'Y'
              : initialsOf(null, sender)
            : initialsOf(m.from_name, m.from)
        }
      />
      <span className="min-w-0 truncate text-[13.5px]">
        <span className="font-semibold text-ink">{ourSide ? sender : m.from_name || m.from}</span>
        <span className="ml-2 text-ink-soft">{snippetOf(m)}</span>
      </span>
      <span className="text-[12px] text-ink-soft" title={fmtTime(m.created_at)}>
        {fmtWhen(m.created_at)}
      </span>
    </button>
  );
}

type DraftFile = { filename: string; content: string; content_type: string; size: number };

/* Unsent replies, per thread, for this browser session: switching threads
 * or pages keeps a half-written reply instead of silently dropping it. */
const replyDrafts = new Map<string, { text: string; files: DraftFile[] }>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (e) => {
    if ([...replyDrafts.values()].some((d) => d.text.trim() || d.files.length)) e.preventDefault();
  });
}

const toolbarBtn =
  'inline-flex rounded-lg p-2 text-ink-soft transition hover:bg-paper-deep hover:text-ink';

function ConversationView({
  d,
  backSearch,
}: {
  d: Conversation;
  backSearch: InboxSearch;
}): ReactElement {
  const qc = useQueryClient();
  const admin = useMe().data?.role === 'admin';
  const latestInbound = [...d.messages].reverse().find((m) => m.kind === 'inbound');
  const latestOutbound = [...d.messages].reverse().find((m) => m.kind === 'outbound');
  const root = d.messages[0];
  const last = d.messages[d.messages.length - 1];
  const anyInbound = d.messages.find((m) => m.kind === 'inbound');
  const themName = anyInbound?.from_name || d.counterpart || null;
  /* The reply goes to whoever the thread is with: the last inbound sender,
   * or (for a thread we started with no reply yet) the original recipients. */
  const replyTo = latestInbound
    ? [latestInbound.reply_to ?? latestInbound.from]
    : root?.kind === 'outbound' && root.to.length
      ? root.to
      : d.counterpart
        ? [d.counterpart]
        : [];
  const replyToLabel =
    latestInbound?.from_name && replyTo.length === 1
      ? `${latestInbound.from_name} <${replyTo[0]}>`
      : replyTo.join(', ');

  /* What's unread stays marked "New" for this visit (the server marks it
   * read as it's served). */
  const [newIds] = useState(
    () => new Set(d.messages.filter((m) => m.kind === 'inbound' && !m.read_at).map((m) => m.id))
  );
  /* Open: the newest message (always) and anything unread. Read history
   * folds to one-line rows; a long middle folds behind a count. */
  const [expanded, setExpanded] = useState(() => new Set(newIds));
  const [showMiddle, setShowMiddle] = useState(false);
  const n = d.messages.length;
  const firstNew = d.messages.findIndex((m) => newIds.has(m.id));
  const tailStart = firstNew > 0 ? firstNew : n - 1;
  const middle = !showMiddle && tailStart - 1 >= 2 ? tailStart - 1 : 0;
  const toggle = (id: string): void =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // Keyed by the thread's first message, whichever row opened it.
  const draftKey = d.messages[0]?.id ?? d.seed;
  const [saved] = useState(() => replyDrafts.get(draftKey));
  const [replying, setReplying] = useState(Boolean(saved));
  const [replyText, setReplyText] = useState(saved?.text ?? '');
  const [files, setFiles] = useState<DraftFile[]>(saved?.files ?? []);
  useEffect(() => {
    if (replyText.trim() || files.length) replyDrafts.set(draftKey, { text: replyText, files });
    else replyDrafts.delete(draftKey);
  }, [draftKey, replyText, files]);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const replyBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (replying) replyBox.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [replying]);
  const addFiles = (list: FileList | null): void => {
    if (!list) return;
    setFileError(null);
    let running = files.reduce((sum, f) => sum + f.size, 0);
    void Promise.all(
      [...list].map(
        (f) =>
          new Promise<{
            filename: string;
            content: string;
            content_type: string;
            size: number;
          } | null>((resolve) => {
            running += f.size;
            if (running > 4 * 1024 * 1024) {
              setFileError('Attachments are limited to 4 MiB total');
              resolve(null);
              return;
            }
            const reader = new FileReader();
            reader.onload = () =>
              resolve({
                filename: f.name,
                content: String(reader.result).split(',')[1] ?? '',
                content_type: f.type || 'application/octet-stream',
                size: f.size,
              });
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(f);
          })
      )
    ).then((read) =>
      setFiles((prev) => [...prev, ...read.filter((f): f is NonNullable<typeof f> => f !== null)])
    );
    if (fileInput.current) fileInput.current.value = '';
  };
  const discard = (): void => {
    setReplying(false);
    setReplyText('');
    setFiles([]);
    setFileError(null);
  };

  const attPayload = files.length
    ? { attachments: files.map(({ size: _s, ...rest }) => rest) }
    : {};
  // One key per reply: a double click or a retried request sends once; the
  // next reply in this thread gets a new key.
  const [attemptKey, setAttemptKey] = useState(() => crypto.randomUUID());
  const reply = useMutation({
    mutationFn: () =>
      latestInbound
        ? api.post(`/api/inbox/messages/${latestInbound.id}/reply`, {
            idempotency_key: attemptKey,
            text: replyText,
            ...attPayload,
          })
        : api.post('/api/inbox/compose', {
            idempotency_key: attemptKey,
            address_id: d.address_id,
            to: root?.kind === 'outbound' && root.to.length ? root.to : [d.counterpart],
            subject: /^re:/i.test(d.subject) ? d.subject : `Re: ${d.subject}`,
            text: replyText,
            ...attPayload,
          }),
    onSuccess: () => {
      discard();
      setAttemptKey(crypto.randomUUID());
      void qc.invalidateQueries({ queryKey: ['inbox-conversation', d.seed] });
      void qc.invalidateQueries({ queryKey: ['inbox-messages'] });
    },
  });
  const send = (): void => {
    if (replyText.trim() && !reply.isPending) reply.mutate();
  };

  /* Suppressing a sender sits behind a confirm, with a short undo window
   * after - it silently blocks a real person's address. */
  const [confirmSuppress, setConfirmSuppress] = useState(false);
  const [undo, setUndo] = useState<{ id: string | null; address: string } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (undoTimer.current) clearTimeout(undoTimer.current);
    },
    []
  );
  const suppress = useMutation({
    mutationFn: () =>
      api.post<{ ok: boolean; id: string | null }>('/api/suppressions', {
        address: d.counterpart,
        reason: 'manual',
      }),
    onSuccess: (res) => {
      setConfirmSuppress(false);
      void qc.invalidateQueries({ queryKey: ['suppressions'] });
      void qc.invalidateQueries({ queryKey: ['suppression-counts'] });
      void qc.invalidateQueries({ queryKey: ['counts'] });
      if (undoTimer.current) clearTimeout(undoTimer.current);
      setUndo({ id: res.id, address: d.counterpart ?? '' });
      undoTimer.current = setTimeout(() => setUndo(null), 8000);
    },
  });
  const unsuppress = useMutation({
    mutationFn: (id: string) => api.delete(`/api/suppressions/${id}`),
    onSuccess: () => {
      setUndo(null);
      void qc.invalidateQueries({ queryKey: ['suppressions'] });
      void qc.invalidateQueries({ queryKey: ['suppression-counts'] });
      void qc.invalidateQueries({ queryKey: ['counts'] });
    },
  });

  const canReply = Boolean(latestInbound || (d.address_id && d.counterpart));
  const openReply = (): void => {
    reply.reset();
    setReplying(true);
  };

  const items: ReactElement[] = [];
  d.messages.forEach((m, i) => {
    if (middle && i >= 1 && i < tailStart) {
      if (i === 1) {
        items.push(
          <div key="middle" className="relative flex h-7 items-center">
            <span className="absolute inset-x-0 top-[12px] h-px bg-line-soft" />
            <span className="absolute inset-x-0 top-[16px] h-px bg-line-soft" />
            <button
              type="button"
              onClick={() => setShowMiddle(true)}
              aria-label={`Show ${middle} older messages`}
              title={`Show ${middle} older messages`}
              className="relative z-[1] inline-flex h-10 w-10 items-center justify-center rounded-full border border-line bg-card text-[13px] font-medium text-ink-soft tabular-nums transition hover:border-ink-soft hover:text-ink"
            >
              {middle}
            </button>
          </div>
        );
      }
      return;
    }
    const isLast = i === n - 1;
    const sep = items.length > 0 && !(middle && i === tailStart) ? 'border-t border-line-soft' : '';
    items.push(
      <div key={m.id} className={sep}>
        {isLast || expanded.has(m.id) ? (
          <Message
            m={m}
            ourAddress={d.our_address}
            isNew={newIds.has(m.id)}
            onCollapse={isLast ? undefined : () => toggle(m.id)}
            onReply={m.kind === 'inbound' && canReply ? openReply : undefined}
          />
        ) : (
          <FoldedMessage m={m} onOpen={() => toggle(m.id)} />
        )}
      </div>
    );
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-0.5 border-b border-line-soft px-2 py-1.5 md:px-4">
        <Link
          to="/inbox"
          search={backSearch}
          aria-label="Back to the list"
          title="Back to the list"
          className={`${toolbarBtn} md:hidden`}
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <span className="mx-1 h-5 w-px bg-line-soft md:hidden" />
        {admin && latestOutbound && (
          <Link
            to="/emails/$id"
            params={{ id: latestOutbound.id }}
            aria-label="Open in email log"
            title="Open in email log"
            className={toolbarBtn}
          >
            <ExternalLink className="h-4 w-4" />
          </Link>
        )}
        {admin && latestInbound && d.counterpart && (
          <button
            type="button"
            aria-label="Suppress sender"
            title="Suppress sender…"
            onClick={() => {
              suppress.reset();
              setConfirmSuppress(true);
            }}
            className={`${toolbarBtn} hover:!bg-bad-soft hover:!text-bad`}
          >
            <Ban className="h-4 w-4" />
          </button>
        )}
        <span className="ml-auto pr-1 font-mono text-[11px] text-ink-soft tabular-nums">
          {n} message{n === 1 ? '' : 's'}
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <article className="mx-auto max-w-[880px] px-4 pb-12 pt-5 md:px-6">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 md:pl-14">
            <h1 className="text-[22px] font-normal leading-snug text-ink">{d.subject}</h1>
            {d.our_address && (
              <span
                title={`Received on ${d.our_address}`}
                className="rounded bg-paper-deep px-1.5 py-0.5 font-mono text-[10.5px] text-ink"
              >
                {d.our_address.split('@')[0]}@
              </span>
            )}
            {last && latestInbound && (
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[10.5px] ${
                  last.kind === 'inbound' ? 'bg-warn-soft text-warn' : 'bg-ok-soft text-ok'
                }`}
              >
                {last.kind === 'inbound' ? 'awaiting reply' : 'waiting on them'}
              </span>
            )}
          </div>

          <div className="mt-3">{items}</div>

          {canReply &&
            (replying ? (
              <div ref={replyBox} className="grid grid-cols-[40px_1fr] gap-4 pt-4">
                <Avatar size="lg" side="you" label="Y" />
                <div className="min-w-0 overflow-hidden rounded-xl bg-white shadow-[0_1px_2px_rgba(30,25,18,0.2),0_2px_8px_-2px_rgba(30,25,18,0.18)]">
                  <div className="flex items-center gap-2 px-3.5 pt-2.5 text-[13px] text-ink">
                    <Reply className="h-3.5 w-3.5 shrink-0 text-ink-soft" />
                    <span className="min-w-0 truncate">{replyToLabel}</span>
                    {d.our_address && (
                      <span className="ml-auto hidden shrink-0 font-mono text-[10.5px] text-ink-soft sm:inline">
                        from {d.our_address}
                      </span>
                    )}
                  </div>
                  <textarea
                    autoFocus
                    aria-label={`Reply to ${replyToLabel}`}
                    className="block h-36 w-full resize-y bg-transparent px-3.5 py-2.5 text-[14px] leading-relaxed text-ink outline-none"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                        e.preventDefault();
                        send();
                      }
                    }}
                  />
                  {files.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 px-3.5 pb-2">
                      {files.map((f, i) => (
                        <span
                          key={`${f.filename}-${i}`}
                          className="flex max-w-full items-center gap-1.5 rounded-lg border border-line-soft bg-paper px-2.5 py-1 text-[11.5px]"
                        >
                          <Paperclip className="h-3 w-3 shrink-0 text-ink-soft" />
                          <span className="max-w-44 truncate font-semibold text-ink">
                            {f.filename}
                          </span>
                          <span className="font-mono text-[10px] text-ink-soft">
                            {fmtSize(f.size)}
                          </span>
                          <button
                            type="button"
                            aria-label={`Remove ${f.filename}`}
                            onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))}
                            className="rounded-full p-0.5 text-ink-soft transition hover:bg-paper-deep hover:text-ink"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="px-3.5">
                    {fileError && (
                      <p className="pb-1.5 text-[11px] font-semibold text-bad">{fileError}</p>
                    )}
                    <ErrorNote error={reply.error} />
                  </div>
                  <div className="flex items-center gap-1.5 px-2.5 pb-2.5 pt-1">
                    <button
                      type="button"
                      onClick={send}
                      disabled={reply.isPending || !replyText.trim()}
                      className="rounded-full bg-accent px-5 py-2 text-[13.5px] font-semibold text-white transition hover:bg-accent-deep disabled:opacity-50"
                    >
                      {reply.isPending ? 'Sending…' : 'Send'}
                    </button>
                    <input
                      ref={fileInput}
                      type="file"
                      multiple
                      className="hidden"
                      onChange={(e) => addFiles(e.target.files)}
                    />
                    <button
                      type="button"
                      aria-label="Attach files"
                      title="Attach files"
                      onClick={() => fileInput.current?.click()}
                      className={toolbarBtn}
                    >
                      <Paperclip className="h-4 w-4" />
                    </button>
                    <span className="hidden text-[10.5px] text-ink-soft sm:inline">
                      plain text · lands in the email log · ⌘↵ sends
                    </span>
                    <button
                      type="button"
                      aria-label="Discard reply"
                      title="Discard reply"
                      onClick={discard}
                      disabled={reply.isPending}
                      className={`${toolbarBtn} ml-auto`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="pt-5 md:pl-14">
                <button
                  type="button"
                  onClick={openReply}
                  className="inline-flex items-center gap-2 rounded-full border border-line bg-card py-2 pl-4 pr-5 text-[13.5px] font-medium text-ink transition hover:border-ink-soft hover:bg-paper"
                >
                  <Reply className="h-4 w-4 text-ink-soft" /> Reply
                </button>
              </div>
            ))}
        </article>
      </div>

      {confirmSuppress && d.counterpart && (
        <ConfirmDialog
          title={`Suppress ${themName ?? d.counterpart}?`}
          sub="Every send to this address is rejected from now on."
          confirmLabel="Suppress sender"
          busy={suppress.isPending}
          onConfirm={() => suppress.mutate()}
          onCancel={() => setConfirmSuppress(false)}
        >
          <p className="rounded-[10px] border border-line-soft bg-paper px-3.5 py-2.5 font-mono text-[11.5px] break-all">
            {d.counterpart}
          </p>
          <p className="mt-3 text-[12.5px] leading-relaxed text-ink-soft">
            Their mail still arrives here; you just can't reply until the address is removed from
            Suppressions.
          </p>
          <ErrorNote error={suppress.error} />
        </ConfirmDialog>
      )}

      {undo && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-full bg-ink-deep py-2 pl-4 pr-2 text-[12.5px] text-cream shadow-[0_12px_32px_-8px_rgba(30,25,18,0.5)]"
        >
          <span>
            Suppressed <b className="font-mono text-[11.5px]">{undo.address}</b>
          </span>
          {undo.id && (
            <button
              type="button"
              onClick={() => unsuppress.mutate(undo.id as string)}
              disabled={unsuppress.isPending}
              className="rounded-full bg-cream/12 px-3 py-1 font-semibold text-cream transition hover:bg-cream/20 disabled:opacity-50"
            >
              {unsuppress.isPending ? 'Undoing…' : 'Undo'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/* ── first-run setup ─────────────────────────────────────────────── */

/* Receiving is set up per domain, on the domain's page; this only points
 * there and shows where each domain stands. */
function SetupCard(): ReactElement {
  const navigate = useNavigate({ from: '/inbox' });
  const domains = useQuery({
    queryKey: ['domains'],
    queryFn: () => api.get<DomainRow[]>('/api/domains'),
  });
  const list = domains.data?.filter((d) => d.status !== 'archived') ?? [];

  return (
    <div className="mx-auto max-w-xl pt-10">
      <h2 className="text-[17px] font-semibold text-ink">Turn on receiving</h2>
      <p className="mt-2 text-[13.5px] leading-relaxed text-ink-soft">
        Create an address on one of your domains. Its page then shows the two steps in Cloudflare
        that route its mail here, and ticks them off as Postey sees them.
      </p>
      {list.length > 0 && (
        <ul className="mt-5 divide-y divide-[#efe8dc] rounded-2xl border border-line-soft bg-card px-4">
          {list.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 py-2.5">
              <Link
                to="/domains/$id"
                params={{ id: d.id }}
                className="font-mono text-[12.5px] text-ink hover:underline"
              >
                {d.name}
              </Link>
              <LaneBadge lane={receivingLane(d)} />
            </li>
          ))}
        </ul>
      )}
      <div className="mt-6 flex gap-2">
        {list.length > 0 ? (
          <Button onClick={() => void navigate({ search: (prev) => ({ ...prev, new: true }) })}>
            Create your first address
          </Button>
        ) : (
          <Link
            to="/domains"
            className="rounded-[10px] bg-accent px-4 py-2 text-[13.5px] font-medium text-white transition hover:bg-accent-deep"
          >
            Add a domain first
          </Link>
        )}
      </div>
    </div>
  );
}

/* ── new address ─────────────────────────────────────────────────── */

function NewAddressModal({
  domainId: startDomainId,
  onClose,
}: {
  /** The domain to start on, when opened from a domain's + in the sidebar. */
  domainId?: string;
  onClose: () => void;
}): ReactElement {
  const qc = useQueryClient();
  const navigate = useNavigate({ from: '/inbox' });
  const domains = useQuery({
    queryKey: ['domains'],
    queryFn: () => api.get<DomainRow[]>('/api/domains'),
  });
  const list = domains.data?.filter((d) => d.status !== 'archived') ?? [];
  const [local, setLocal] = useState('');
  const [domainId, setDomainId] = useState(startDomainId ?? '');
  const chosen = list.find((d) => d.id === domainId) ?? list[0];

  const create = useMutation({
    mutationFn: () =>
      api.post<{ id: string; address: string }>('/api/inbox/addresses', {
        domain_id: chosen?.id,
        local_part: local,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['inbox-addresses'] });
      void qc.invalidateQueries({ queryKey: ['domains'] });
    },
  });
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (local && chosen) {
      create.mutate(undefined, {
        onSuccess: (data) => void navigate({ search: { addr: data.id } }),
      });
    }
  };

  if (domains.data && list.length === 0) {
    return (
      <Modal
        title="New inbox address"
        sub="Addresses live on one of your domains."
        onClose={onClose}
      >
        <p className="mt-4 rounded-[10px] bg-warn-soft px-3.5 py-3 text-[12.5px] leading-relaxed text-warn">
          No domain yet. Add one on the Domains page first.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Link
            to="/domains"
            className="rounded-[10px] bg-accent px-4 py-2 text-[13.5px] font-medium text-white transition hover:bg-accent-deep"
          >
            Open Domains
          </Link>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      title="New inbox address"
      sub="Mail to an address that doesn't exist here is rejected, so add each one you use."
      onClose={onClose}
    >
      <form onSubmit={submit} className="mt-4 space-y-4">
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <Field label="Address">
              <Input
                autoFocus
                placeholder="support"
                value={local}
                onChange={(e) => setLocal(e.target.value)}
              />
            </Field>
          </div>
          <span className="pb-2.5 text-sm text-ink-soft">@</span>
          <div className="flex-1">
            <Field label="Domain">
              <Dropdown
                full
                value={chosen?.id ?? ''}
                onChange={setDomainId}
                options={list.map((d) => ({ value: d.id, label: d.name }))}
              />
            </Field>
          </div>
        </div>
        {chosen && chosen.receiving.state !== 'on' && (
          <p className="rounded-[10px] bg-warn-soft px-3.5 py-2.5 text-[12px] leading-relaxed text-[#6b4a00]">
            Mail for {chosen.name} isn't reaching Postey yet. The address works as soon as the steps
            on{' '}
            <Link to="/domains/$id" params={{ id: chosen.id }} className="font-semibold underline">
              its domain page
            </Link>{' '}
            are done.
          </p>
        )}
        <ErrorNote error={create.error} />
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={create.isPending || !local || !chosen}>
            {create.isPending ? 'Creating…' : 'Create address'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
