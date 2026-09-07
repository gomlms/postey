import { type ReactElement } from 'react';
import { createRootRoute, Link, Outlet, useRouterState, Navigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Gauge,
  Globe,
  Inbox,
  KeyRound,
  LayoutTemplate,
  Plug,
  Plus,
  Send,
  ShieldOff,
  Sparkles,
  UserRound,
  Webhook,
  type LucideIcon,
} from 'lucide-react';
import { api } from '@/lib/api';
import { Skeleton } from '@/lib/ui';

export const Route = createRootRoute({
  component: RootLayout,
});

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Key into the overview payload for the little count badge. */
  countKey?: 'last7d' | 'suppressions';
}

/* One sidebar for both capabilities. Root objects on top, then the two
 * capabilities in the order they get set up - named exactly as the pills on
 * the Domains page name them - then the developer surface both share. */
const SECTIONS: { label: string | null; items: NavItem[]; inbox?: boolean }[] = [
  {
    label: null,
    items: [
      { to: '/', label: 'Overview', icon: Gauge },
      { to: '/domains', label: 'Domains', icon: Globe },
    ],
  },
  {
    label: 'Sending',
    items: [
      { to: '/emails', label: 'Emails', icon: Send, countKey: 'last7d' },
      { to: '/templates', label: 'Templates', icon: LayoutTemplate },
      { to: '/suppressions', label: 'Suppressions', icon: ShieldOff, countKey: 'suppressions' },
    ],
  },
  { label: 'Inbox', items: [], inbox: true },
  {
    label: 'Integrations',
    items: [
      { to: '/keys', label: 'API keys', icon: KeyRound },
      { to: '/webhooks', label: 'Webhooks', icon: Webhook },
      { to: '/mcp', label: 'MCP server', icon: Plug },
    ],
  },
];

interface InstanceConfig {
  version: string | null;
  deployInstanceId: string | null;
}

export interface InboxAddressRow {
  id: string;
  local_part: string;
  domain_id: string;
  domain_name: string;
  message_count: number;
  unread_count: number;
}

function UpdatePill(): ReactElement | null {
  const config = useQuery({
    queryKey: ['instance-config'],
    queryFn: async () => {
      const res = await fetch('/api/config');
      return (await res.json()) as InstanceConfig;
    },
    staleTime: Infinity,
  });
  const latest = useQuery({
    queryKey: ['latest-version'],
    queryFn: async () => {
      const res = await fetch('https://postey.app/api/deploy/latest-version');
      const data = (await res.json()) as { data?: { version?: string } };
      return data.data?.version ?? null;
    },
    staleTime: 30 * 60_000,
    retry: false,
  });
  const current = config.data?.version;
  const instanceId = config.data?.deployInstanceId;
  if (!current || !instanceId || !latest.data || latest.data === current) return null;
  // Flat link row on the sidebar's own background - nav-item shaped, hover tint only.
  return (
    <a
      href={`https://postey.app/update?instance=${encodeURIComponent(instanceId)}`}
      target="_blank"
      rel="noreferrer"
      className="mx-3 mb-1.5 flex items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-2 text-xs font-semibold text-accent-deep transition hover:bg-card/55"
    >
      <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent" />
      <span className="min-w-0 truncate">Update to v{latest.data}</span>
      <span className="ml-auto shrink-0 font-medium">→</span>
    </a>
  );
}

/* ── brand ───────────────────────────────────────────────────────── */

function Brand(): ReactElement {
  return (
    <Link to="/" className="flex items-center gap-2.5 px-5 pb-2 pt-4">
      <img src="/logo.svg" alt="" className="h-6 w-6" />
      <span className="text-[15px] font-semibold leading-tight tracking-tight text-ink">
        postey<span className="text-accent">.</span>
      </span>
    </Link>
  );
}

/* ── inbox nav block ─────────────────────────────────────────────── */

const unreadBadge = (n: number): ReactElement | null =>
  n > 0 ? (
    <span className="ml-auto rounded-full bg-accent-soft px-1.5 py-px font-mono text-[10px] font-bold text-accent-deep tabular-nums">
      {n > 99 ? '99+' : n}
    </span>
  ) : null;

function InboxNav({
  active,
  addr,
  unread,
  loading,
  byDomain,
  navLink,
}: {
  active: boolean;
  addr: string | undefined;
  unread: number;
  loading: boolean;
  byDomain: Map<string, InboxAddressRow[]>;
  navLink: (active: boolean) => string;
}): ReactElement {
  const allActive = active && !addr;
  return (
    <>
      <div className="space-y-0.5">
        <Link to="/inbox" className={navLink(allActive)}>
          <Inbox className={`h-4 w-4 ${allActive ? 'text-ink' : 'text-ink-soft/70'}`} />
          All mail
          {unreadBadge(unread)}
        </Link>
      </div>
      {loading && (
        <div aria-busy className="space-y-2 px-2.5 pt-3">
          <Skeleton className="h-2.5 w-20" />
          <Skeleton className="h-3 w-24" />
        </div>
      )}
      {/* Addresses nest under "All mail": the domain label and the rows are
          indented to the text column of the item above them. */}
      {[...byDomain.entries()].map(([domainName, rows]) => (
        <div key={domainName}>
          <div className="truncate pb-1 pl-[26px] pr-2.5 pt-2.5 font-mono text-[10px] font-semibold tracking-tight text-ink-soft/70">
            {domainName}
          </div>
          <div className="space-y-0.5">
            {rows.map(a => {
              const rowActive = active && addr === a.id;
              return (
                <Link
                  key={a.id}
                  to="/inbox"
                  search={{ addr: a.id }}
                  className={`${navLink(rowActive)} !pl-9`}
                >
                  <span className="truncate font-mono text-[12px]">{a.local_part}@</span>
                  {unreadBadge(Number(a.unread_count || 0))}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
      <div className="pl-[26px] pt-2">
        <Link
          to="/inbox"
          search={{ new: true }}
          className="flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-line px-2.5 py-1.5 text-[12px] font-semibold text-ink-soft transition hover:border-accent/50 hover:text-accent-deep"
        >
          <Plus className="h-3.5 w-3.5" /> New address
        </Link>
      </div>
    </>
  );
}

/* ── layout ──────────────────────────────────────────────────────── */

function RootLayout(): ReactElement {
  const path = useRouterState({ select: s => s.location.pathname });
  const search = useRouterState({ select: s => s.location.search as { addr?: string } });
  const queryClient = useQueryClient();
  const me = useQuery({
    queryKey: ['me'],
    queryFn: () => api.get<{ email: string }>('/api/me'),
    retry: false,
  });
  // Shares the overview cache with the Overview page; feeds the count badges.
  const overview = useQuery({
    queryKey: ['overview'],
    queryFn: () => api.get<{ last7d: number; suppressions: number }>('/api/overview'),
    staleTime: 60_000,
    retry: false,
  });
  const addresses = useQuery({
    queryKey: ['inbox-addresses'],
    queryFn: () => api.get<InboxAddressRow[]>('/api/inbox/addresses'),
    staleTime: 30_000,
    retry: false,
  });

  const inboxUnread =
    addresses.data?.reduce((sum, a) => sum + Number(a.unread_count || 0), 0) ?? 0;
  const byDomain = new Map<string, InboxAddressRow[]>();
  for (const a of addresses.data ?? []) {
    byDomain.set(a.domain_name, [...(byDomain.get(a.domain_name) ?? []), a]);
  }

  if (path === '/login') return <Outlet />;
  if (me.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center gap-2.5 text-sm text-ink-soft">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-accent border-t-transparent motion-reduce:animate-none" />
        Loading…
      </div>
    );
  }
  if (me.isError) return <Navigate to="/login" />;

  const navLink = (active: boolean): string =>
    `relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13.5px] transition ${
      active
        ? 'bg-paper-deeper font-semibold text-ink before:absolute before:-left-3 before:bottom-[7px] before:top-[7px] before:w-[3px] before:rounded-r-[3px] before:bg-accent'
        : 'font-medium text-ink-soft hover:bg-card/55 hover:text-ink'
    }`;

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 flex h-screen w-[220px] shrink-0 flex-col border-r border-[#ded5c6] bg-paper-deep">
        <Brand />
        <nav className="flex-1 overflow-y-auto px-3">
          {SECTIONS.map((section, si) => (
            <div key={section.label ?? si}>
              {section.label && (
                <div className="px-2.5 pb-1.5 pt-4 text-[10.5px] font-semibold uppercase tracking-[0.09em] text-ink-soft/70">
                  {section.label}
                </div>
              )}
              {section.inbox ? (
                <InboxNav
                  active={path.startsWith('/inbox')}
                  addr={search.addr}
                  unread={inboxUnread}
                  loading={addresses.isLoading}
                  byDomain={byDomain}
                  navLink={navLink}
                />
              ) : (
                <div className="space-y-0.5">
                  {section.items.map(item => {
                    const active = item.to === '/' ? path === '/' : path.startsWith(item.to);
                    const count = item.countKey ? overview.data?.[item.countKey] : undefined;
                    return (
                      <Link key={item.to} to={item.to} className={navLink(active)}>
                        <item.icon
                          className={`h-4 w-4 ${active ? 'text-ink' : 'text-ink-soft/70'}`}
                        />
                        {item.label}
                        {count !== undefined && count > 0 && (
                          <span className="ml-auto font-mono text-[10.5px] font-semibold text-ink-soft/70 tabular-nums">
                            {count > 999 ? '1k+' : count}
                          </span>
                        )}
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </nav>
        <UpdatePill />
        <div className="flex items-center gap-2.5 border-t border-[#ded5c6] px-4 py-3.5">
          <span className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full bg-ink-deep text-cream">
            <UserRound className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[11.5px] text-ink-soft">{me.data?.email}</p>
            <button
              className="text-[10.5px] font-medium text-ink-soft/70 transition hover:text-ink"
              onClick={async () => {
                await api.post('/api/auth/logout');
                queryClient.clear();
                window.location.href = '/login';
              }}
            >
              Sign out
            </button>
          </div>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-10 py-9">
        <Outlet />
      </main>
    </div>
  );
}
