import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactElement } from 'react';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MailOpen, MoreHorizontal, Paperclip, SquarePen, Trash2, X } from 'lucide-react';
import { api, fmtTime, fmtWhen, fmtSize } from '@/lib/api';
import { cleanSnippet, EmailBody } from '@/lib/email-view';
import { LaneChip, receivingLane, type DomainRow } from '@/lib/domains';
import {
  Button,
  ConfirmDialog,
  Dropdown,
  ErrorNote,
  Field,
  Input,
  Modal,
  Skeleton,
  useEscapeLayer,
} from '@/lib/ui';
import type { InboxAddressRow } from './__root';

interface InboxSearch {
  addr?: string;
  msg?: string;
  new?: boolean;
}

export const Route = createFileRoute('/inbox')({
  validateSearch: (s: Record<string, unknown>): InboxSearch => ({
    ...(typeof s.addr === 'string' ? { addr: s.addr } : {}),
    ...(typeof s.msg === 'string' ? { msg: s.msg } : {}),
    ...(s.new ? { new: true } : {}),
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

function InboxPage(): ReactElement {
  const { addr, msg, new: creating } = Route.useSearch();
  const navigate = useNavigate({ from: '/inbox' });
  const qc = useQueryClient();

  const addresses = useQuery({
    queryKey: ['inbox-addresses'],
    queryFn: () => api.get<InboxAddressRow[]>('/api/inbox/addresses'),
    staleTime: 30_000,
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
    return { data: pages.data ? rows : undefined, isLoading: pages.isLoading };
  }, [pages.data, pages.isLoading]);
  /* The conversation the Inbox opened by itself (below) is only peeked at:
   * it stays unread until the reader picks it. */
  const [autoOpened, setAutoOpened] = useState<string | null>(null);
  const peek = Boolean(msg) && msg === autoOpened;
  const detail = useQuery({
    queryKey: ['inbox-conversation', msg, peek],
    queryFn: () => api.get<Conversation>(`/api/inbox/conversations/${msg}${peek ? '?peek=1' : ''}`),
    enabled: Boolean(msg),
  });
  // Opening a conversation marks its mail read server-side - refresh badges.
  useEffect(() => {
    if (detail.data?.had_unread) {
      void qc.invalidateQueries({ queryKey: ['inbox-addresses'] });
      void qc.invalidateQueries({ queryKey: ['inbox-messages'] });
    }
  }, [detail.data, qc]);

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

  const [removing, setRemoving] = useState(false);
  const [composing, setComposing] = useState(false);
  // The stored-message total is only fetched for the remove confirmation.
  const removeStats = useQuery({
    queryKey: ['inbox-address', addr],
    queryFn: () => api.get<{ message_count: number }>(`/api/inbox/addresses/${addr}`),
    enabled: removing && Boolean(addr),
  });
  const removeAddress = useMutation({
    mutationFn: () => api.delete(`/api/inbox/addresses/${addr}`),
    onSuccess: () => {
      setRemoving(false);
      void qc.invalidateQueries({ queryKey: ['inbox-addresses'] });
      void qc.invalidateQueries({ queryKey: ['inbox-messages'] });
      void navigate({ search: {} });
    },
  });

  const unreadCount =
    messages.data?.filter((m) => m.direction === 'inbound' && !m.read_at).length ?? 0;

  return (
    <div className="flex h-[calc(100dvh-100px)] gap-0 overflow-hidden rounded-2xl border border-line-soft bg-card shadow-[0_1px_2px_rgba(30,25,18,0.04)] md:h-[calc(100vh-72px)]">
      {/* message list */}
      <div
        className={`w-full shrink-0 flex-col border-r border-line-soft md:flex md:w-[320px] ${
          msg ? 'hidden' : 'flex'
        }`}
      >
        <div className="flex items-start justify-between gap-2 border-b border-line-soft px-4 py-3">
          <div className="min-w-0">
            <h1 className="truncate font-mono text-[13.5px] font-semibold text-ink">{title}</h1>
            {messages.data ? (
              <p className="mt-0.5 text-[11px] text-ink-soft">
                {messages.data.length} conversation{messages.data.length === 1 ? '' : 's'}
                {unreadCount > 0 && (
                  <>
                    {' · '}
                    <span className="font-semibold text-ink">{unreadCount} unread</span>
                  </>
                )}
              </p>
            ) : (
              <Skeleton className="mt-1.5 h-2.5 w-16" />
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {(addresses.data?.length ?? 0) > 0 && (
              <button
                type="button"
                onClick={() => setComposing(true)}
                className="flex items-center gap-1.5 rounded-full bg-accent px-3 py-1.5 text-[11.5px] font-semibold text-white transition hover:bg-accent-deep"
              >
                <SquarePen className="h-3 w-3" /> New email
              </button>
            )}
            {selectedAddress && (
              <button
                type="button"
                aria-label={`Remove ${title}`}
                onClick={() => setRemoving(true)}
                className="rounded-lg p-1.5 text-ink-soft/70 transition hover:bg-bad-soft hover:text-bad"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {messages.data?.length ? (
            <>
              {messages.data.map((m) => {
                const active = m.id === msg;
                const sent = m.direction === 'outbound';
                const unread = !sent && !m.read_at;
                return (
                  <Link
                    key={m.id}
                    to="/inbox"
                    search={{ ...(addr ? { addr } : {}), msg: m.id }}
                    onClick={() => setAutoOpened(null)}
                    className={`block border-b border-[#efe9df] px-4 py-3 transition ${
                      active
                        ? 'border-l-[3px] border-l-accent bg-accent-soft pl-[13px]'
                        : 'hover:bg-paper/60'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <p
                        className={`flex min-w-0 items-baseline gap-1.5 text-[13px] text-ink ${
                          unread ? 'font-bold' : 'font-medium'
                        }`}
                      >
                        {unread && (
                          <span className="h-1.5 w-1.5 shrink-0 self-center rounded-full bg-accent" />
                        )}
                        {sent ? (
                          <>
                            <span className="min-w-0 truncate" title={m.to_email}>
                              <span className="text-ink-soft">→ </span>
                              {m.to_email.split('@')[0]}
                            </span>
                            <span className="shrink-0 rounded-full bg-ok-soft px-1.5 py-px font-mono text-[9.5px] font-bold text-ok">
                              sent
                            </span>
                          </>
                        ) : (
                          <span className="min-w-0 truncate">{m.from_name || m.from_email}</span>
                        )}
                        {m.thread_count > 1 && (
                          <span className="shrink-0 font-mono text-[10.5px] font-medium text-ink-soft tabular-nums">
                            {m.thread_count}
                          </span>
                        )}
                      </p>
                      <span
                        className="shrink-0 text-[10.5px] text-ink-soft tabular-nums"
                        title={fmtTime(m.created_at)}
                      >
                        {fmtWhen(m.created_at)}
                      </span>
                    </div>
                    <p
                      className={`mt-0.5 truncate text-[12.5px] text-ink ${
                        unread ? 'font-semibold' : ''
                      }`}
                    >
                      {m.subject}
                    </p>
                    {(m.snippet || (m.last_kind === 'outbound' && !sent)) && (
                      <p className="mt-0.5 truncate text-[11.5px] text-ink-soft">
                        {m.last_kind === 'outbound' && !sent && (
                          <span className="font-medium text-ink-soft/80">You replied · </span>
                        )}
                        {cleanSnippet(m.snippet)}
                      </p>
                    )}
                  </Link>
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
      <div
        className={`min-w-0 flex-1 overflow-y-auto bg-card px-4 py-5 md:block md:px-8 md:py-6 ${
          msg ? 'block' : 'hidden'
        }`}
      >
        {msg && (
          <Link
            to="/inbox"
            search={addr ? { addr } : {}}
            className="mb-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-soft md:hidden"
          >
            ← {title}
          </Link>
        )}
        {msg && detail.data ? (
          <ConversationView key={msg} d={detail.data} />
        ) : msg && detail.isError ? (
          <div className="flex h-full items-center justify-center">
            <div className="max-w-sm text-center">
              <p className="text-sm font-semibold text-ink">Couldn't open this thread.</p>
              <ErrorNote error={detail.error} />
            </div>
          </div>
        ) : msg || messages.isLoading || addresses.isLoading ? (
          <ThreadSkeleton />
        ) : addresses.data?.length === 0 ? (
          <SetupCard />
        ) : (
          <div className="flex h-full items-center justify-center">
            <div className="text-center text-ink-soft">
              <MailOpen className="mx-auto h-8 w-8 text-ink-soft/40" />
              <p className="mt-3 text-sm">Select a message to read the thread.</p>
            </div>
          </div>
        )}
      </div>

      {creating && (
        <NewAddressModal
          onClose={() => void navigate({ search: (prev) => ({ ...prev, new: undefined }) })}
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

      {removing && selectedAddress && (
        <ConfirmDialog
          title={`Remove ${title}?`}
          sub="This cannot be undone."
          confirmLabel="Remove address"
          busy={removeAddress.isPending}
          onConfirm={() => removeAddress.mutate()}
          onCancel={() => setRemoving(false)}
        >
          <p className="text-[12.5px] leading-relaxed text-ink-soft">
            Mail to this address bounces again with "not monitored", and its{' '}
            {removeStats.data
              ? `${removeStats.data.message_count} stored message${
                  Number(removeStats.data.message_count) === 1 ? '' : 's'
                }`
              : 'stored messages'}{' '}
            (bodies included) are deleted. Replies you sent stay in the email log.
          </p>
          <ErrorNote error={removeAddress.error} />
        </ConfirmDialog>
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

  const send = useMutation({
    mutationFn: () =>
      api.post<{ id: string }>('/api/inbox/compose', {
        address_id: addressId,
        to: to
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        subject: subject.trim(),
        text,
        ...(files.length ? { attachments: files.map(({ size: _s, ...rest }) => rest) } : {}),
      }),
    onSuccess: (data) => onSent(data.id),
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
          <Button onClick={() => send.mutate()} disabled={send.isPending || !ready}>
            {send.isPending ? 'Sending…' : 'Send'}
          </Button>
        </div>
      </div>
    </div>
  );
}

/* ── thread view ─────────────────────────────────────────────────── */

/** "SP" for "shiva prasad", "S" for a bare address. */
const initialsOf = (name: string | null | undefined, email: string): string => {
  const words = (name?.trim() || email.split('@')[0] || '?').split(/[\s._-]+/).filter(Boolean);
  return words
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');
};

function Avatar({ side, label }: { side: 'you' | 'them'; label: string }): ReactElement {
  return (
    <span
      aria-hidden
      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-mono text-[10.5px] font-bold ${
        side === 'you' ? 'bg-accent text-white' : 'border border-line bg-paper-deep text-ink'
      }`}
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

function Message({ m, ourSide }: { m: ConvMessage; ourSide: boolean }): ReactElement {
  const cidMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const a of m.attachments) {
      if (a.disposition === 'inline' && a.content_id) map[a.content_id] = attachmentUrl(m, a.index);
    }
    return map;
  }, [m]);
  const files = m.attachments.filter((a) => !(a.disposition === 'inline' && a.content_id));

  return (
    <div
      className={`overflow-hidden rounded-[14px] border border-line-soft px-4.5 pb-4 pt-3.5 ${
        ourSide ? 'bg-paper' : 'bg-white'
      }`}
    >
      <div className="flex items-start gap-2.5">
        <Avatar
          side={ourSide ? 'you' : 'them'}
          label={ourSide ? 'Y' : initialsOf(m.from_name, m.from)}
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] leading-5 text-ink">
            <span className="font-semibold">{ourSide ? 'You' : m.from_name || m.from}</span>
            {(ourSide || m.from_name) && <span className="ml-1.5 text-ink-soft">{m.from}</span>}
          </p>
          <p className="truncate text-[11.5px] leading-4 text-ink-soft">to {m.to.join(', ')}</p>
        </div>
        <span
          className="shrink-0 font-mono text-[10.5px] leading-5 text-ink-soft"
          title={fmtTime(m.created_at)}
        >
          {fmtWhen(m.created_at)}
        </span>
      </div>

      <div className="mt-3 pl-9.5">
        <EmailBody html={m.html} text={m.text} cidMap={cidMap} />
        {files.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {files.map((a) => (
              <a
                key={a.index}
                href={attachmentUrl(m, a.index)}
                download={a.filename}
                className="flex items-center gap-2 rounded-[10px] border border-line-soft bg-paper px-3 py-1.5 text-xs transition hover:border-accent/40"
              >
                <Paperclip className="h-3 w-3 shrink-0 text-ink-soft" />
                <span className="max-w-52 truncate font-semibold text-accent-deep">
                  {a.filename}
                </span>
                <span className="font-mono text-[10px] text-ink-soft">{fmtSize(a.size)}</span>
              </a>
            ))}
          </div>
        )}
        {ourSide && m.status && (
          <p className="mt-2.5 flex items-center gap-1.5 font-mono text-[10.5px] text-ink-soft">
            <span className={`inline-block h-1.5 w-1.5 rounded-full ${statusDot(m.status)}`} />
            {m.status}
          </p>
        )}
      </div>
    </div>
  );
}

function ConversationView({ d }: { d: Conversation }): ReactElement {
  const qc = useQueryClient();
  const latestInbound = [...d.messages].reverse().find((m) => m.kind === 'inbound');
  const root = d.messages[0];
  const last = d.messages[d.messages.length - 1];
  const anyInbound = d.messages.find((m) => m.kind === 'inbound');
  const themName = anyInbound?.from_name || d.counterpart || null;
  const themEmail = anyInbound?.from ?? d.counterpart ?? null;
  /* The reply goes to whoever the thread is with: the last inbound sender,
   * or (for a thread we started with no reply yet) the original recipients. */
  const replyTo = latestInbound
    ? [latestInbound.reply_to ?? latestInbound.from]
    : root?.kind === 'outbound' && root.to.length
      ? root.to
      : d.counterpart
        ? [d.counterpart]
        : [];

  const [replyText, setReplyText] = useState('');
  const [files, setFiles] = useState<
    { filename: string; content: string; content_type: string; size: number }[]
  >([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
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

  const attPayload = files.length
    ? { attachments: files.map(({ size: _s, ...rest }) => rest) }
    : {};
  const reply = useMutation({
    mutationFn: () =>
      latestInbound
        ? api.post(`/api/inbox/messages/${latestInbound.id}/reply`, {
            text: replyText,
            ...attPayload,
          })
        : api.post('/api/inbox/compose', {
            address_id: d.address_id,
            to: root?.kind === 'outbound' && root.to.length ? root.to : [d.counterpart],
            subject: /^re:/i.test(d.subject) ? d.subject : `Re: ${d.subject}`,
            text: replyText,
            ...attPayload,
          }),
    onSuccess: () => {
      setReplyText('');
      setFiles([]);
      void qc.invalidateQueries({ queryKey: ['inbox-conversation', d.seed] });
      void qc.invalidateQueries({ queryKey: ['inbox-messages'] });
    },
  });
  /* Suppressing a sender lives behind a menu and a confirm, with a short
   * undo window after - it silently blocks a real person's address. */
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent): void => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [menuOpen]);
  useEscapeLayer(menuOpen, () => setMenuOpen(false));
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

  /* Long threads: keep the opener and the newest three open, fold the middle
   * into one row until asked. */
  const LONG_THREAD = 8;
  const [showAll, setShowAll] = useState(false);
  const folded = d.messages.length > LONG_THREAD && !showAll;
  const hiddenCount = folded ? d.messages.length - 4 : 0;
  const visible = folded
    ? [d.messages[0], ...d.messages.slice(-3)].filter((m): m is ConvMessage => Boolean(m))
    : d.messages;

  const canReply = Boolean(latestInbound || (d.address_id && d.counterpart));

  return (
    <article className="mx-auto max-w-3xl">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 truncate font-mono text-[11px] text-ink-soft">
          {d.our_address ? `via ${d.our_address}` : 'conversation'} · {d.messages.length} message
          {d.messages.length === 1 ? '' : 's'}
        </p>
        {latestInbound && d.counterpart && (
          <div ref={menuRef} className="relative shrink-0">
            <button
              type="button"
              aria-label="Thread actions"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((o) => !o)}
              className={`rounded-lg p-1.5 text-ink-soft transition hover:bg-paper-deep hover:text-ink ${
                menuOpen ? 'bg-paper-deep text-ink' : ''
              }`}
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-full z-20 mt-1 min-w-48 overflow-hidden rounded-[12px] border border-line-soft bg-card py-1 shadow-[0_12px_32px_-12px_rgba(30,25,18,0.35)]"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    suppress.reset();
                    setConfirmSuppress(true);
                  }}
                  className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-[13px] text-ink transition hover:bg-paper"
                >
                  Suppress sender…
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <h1 className="mt-2 text-[21px] font-semibold leading-snug text-ink">{d.subject}</h1>

      {themEmail && d.our_address && (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-ink-soft">
          <Avatar side="them" label={initialsOf(themName, themEmail)} />
          <span className="font-semibold text-ink">{themName ?? themEmail}</span>
          {themName && <span>{themEmail}</span>}
          <span className="px-1">↔</span>
          <Avatar side="you" label="Y" />
          <span className="font-semibold text-ink">you</span>
          <span>{d.our_address}</span>
          {last && (
            <span
              className={`ml-1 rounded-full px-2 py-px font-mono text-[9.5px] font-bold uppercase ${
                last.kind === 'inbound' ? 'bg-warn-soft text-warn' : 'bg-ok-soft text-ok'
              }`}
            >
              {last.kind === 'inbound' ? 'your turn' : 'waiting on them'}
            </span>
          )}
        </div>
      )}

      <div className="mt-4 space-y-2.5">
        {visible.map((m, i) => (
          <div key={m.id} className="space-y-2.5">
            {folded && i === 1 && (
              <button
                type="button"
                onClick={() => setShowAll(true)}
                className="flex w-full items-center gap-3 rounded-[14px] border border-dashed border-line px-4 py-2.5 text-left text-[12.5px] font-medium text-ink-soft transition hover:border-accent/40 hover:text-ink"
              >
                <span className="font-mono text-[10.5px] tabular-nums">{hiddenCount}</span>
                older message{hiddenCount === 1 ? '' : 's'} · show all
              </button>
            )}
            <Message m={m} ourSide={m.kind === 'outbound'} />
          </div>
        ))}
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

      {canReply && (
        <div className="mt-5 rounded-2xl border border-line bg-paper/60 px-4 py-3">
          <p className="truncate font-mono text-[10.5px] text-ink-soft">
            replying as <b className="text-ink">{d.our_address}</b>
            {replyTo.length > 0 && <> · to {replyTo.join(', ')}</>}
          </p>
          <textarea
            className="mt-2 min-h-[88px] w-full resize-y rounded-[10px] border border-line bg-card px-3 py-2.5 text-[13px] leading-relaxed text-ink outline-none transition placeholder:text-ink-soft/45 focus:border-accent focus:ring-2 focus:ring-accent/15"
            placeholder={`Reply to ${latestInbound ? (latestInbound.from_name ?? latestInbound.from) : (d.counterpart ?? '')}…`}
            value={replyText}
            onChange={(e) => setReplyText(e.target.value)}
          />
          {files.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {files.map((f, i) => (
                <span
                  key={`${f.filename}-${i}`}
                  className="flex max-w-full items-center gap-1.5 rounded-lg border border-line-soft bg-card px-2.5 py-1 text-[11.5px]"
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
          {fileError && <p className="mt-1.5 text-[11px] font-semibold text-bad">{fileError}</p>}
          <ErrorNote error={reply.error} />
          <div className="mt-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5">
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
                className="rounded-lg p-1.5 text-ink-soft transition hover:bg-card hover:text-ink"
              >
                <Paperclip className="h-4 w-4" />
              </button>
              <span className="text-[10.5px] text-ink-soft">
                plain text · shows in the email log
              </span>
            </span>
            <Button onClick={() => reply.mutate()} disabled={reply.isPending || !replyText.trim()}>
              {reply.isPending ? 'Sending…' : 'Send reply'}
            </Button>
          </div>
        </div>
      )}
    </article>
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
              <LaneChip lane={receivingLane(d)} />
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

function NewAddressModal({ onClose }: { onClose: () => void }): ReactElement {
  const qc = useQueryClient();
  const navigate = useNavigate({ from: '/inbox' });
  const domains = useQuery({
    queryKey: ['domains'],
    queryFn: () => api.get<DomainRow[]>('/api/domains'),
  });
  const list = domains.data?.filter((d) => d.status !== 'archived') ?? [];
  const [local, setLocal] = useState('');
  const [domainId, setDomainId] = useState('');
  const chosen = list.find((d) => d.id === domainId) ?? list[0];

  const create = useMutation({
    mutationFn: () =>
      api.post<{ id: string; address: string }>('/api/inbox/addresses', {
        domain_id: chosen?.id,
        local_part: local,
      }),
    onSuccess: (data) => {
      void qc.invalidateQueries({ queryKey: ['inbox-addresses'] });
      void qc.invalidateQueries({ queryKey: ['domains'] });
      void navigate({ search: { addr: data.id } });
    },
  });
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (local && chosen) create.mutate();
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
