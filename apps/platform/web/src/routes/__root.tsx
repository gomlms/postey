import { useEffect, useState, type ReactElement } from 'react';
import { createRootRoute, Link, Outlet, useRouterState } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import {
  Gauge,
  Globe,
  Inbox,
  KeyRound,
  LayoutTemplate,
  Menu,
  Plug,
  Plus,
  Send,
  ShieldOff,
  Sparkles,
  Webhook,
  type LucideIcon,
} from 'lucide-react';
import { api, ApiError, loginUrl } from '@/lib/api';
import { Skeleton, useEscapeLayer } from '@/lib/ui';
import { AccountMenu } from '@/lib/account-menu';
import { useInboxLive } from '@/lib/live';
import { updateUrl, useInstanceConfig, useLatestVersion } from '@/lib/instance';

export const Route = createRootRoute({
  component: RootLayout,
});

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Key into the counts payload for the little count badge. */
  countKey?: 'domains' | 'suppressions' | 'webhooks';
}

/* One sidebar for both capabilities. Domains on top (the home page - the one
 * object both capabilities hang off), then the two capabilities in the order
 * they get set up: Sending, and the Inbox that a domain's Receiving card
 * turns on - then the developer surface both share. */
const SECTIONS: { label: string | null; items: NavItem[]; inbox?: boolean }[] = [
  {
    label: null,
    items: [{ to: '/domains', label: 'Domains', icon: Globe, countKey: 'domains' }],
  },
  {
    label: 'Sending',
    items: [
      { to: '/sending', label: 'Overview', icon: Gauge },
      { to: '/emails', label: 'Emails', icon: Send },
      { to: '/templates', label: 'Templates', icon: LayoutTemplate },
      { to: '/suppressions', label: 'Suppressions', icon: ShieldOff, countKey: 'suppressions' },
    ],
  },
  { label: 'Inbox', items: [], inbox: true },
  {
    label: 'Integrations',
    items: [
      { to: '/keys', label: 'API keys', icon: KeyRound },
      { to: '/webhooks', label: 'Webhooks', icon: Webhook, countKey: 'webhooks' },
      { to: '/mcp', label: 'MCP server', icon: Plug },
    ],
  },
];

export interface InboxAddressRow {
  id: string;
  local_part: string;
  domain_id: string;
  domain_name: string;
  /** 0 | 1 from SQLite's EXISTS. */
  has_unread: number;
}

function UpdatePill(): ReactElement | null {
  const config = useInstanceConfig();
  const latest = useLatestVersion();
  if (!config?.version || !config.deployInstanceId || !latest || latest === config.version)
    return null;
  // Flat link row on the sidebar's own background - nav-item shaped, hover tint only.
  return (
    <a
      href={updateUrl(config)}
      target="_blank"
      rel="noreferrer"
      className="mx-3 mb-1.5 flex items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-2 text-xs font-semibold text-accent-deep transition hover:bg-card/55"
    >
      <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent" />
      <span className="min-w-0 truncate">Update to v{latest}</span>
      <span className="ml-auto shrink-0 font-medium">→</span>
    </a>
  );
}

/* ── brand ───────────────────────────────────────────────────────── */

function Brand(): ReactElement {
  return (
    <Link to="/domains" className="flex items-center gap-2.5 px-5 pb-2 pt-4">
      <img src="/logo.svg" alt="" className="h-6 w-6" />
      <span className="text-[15px] font-semibold leading-tight tracking-tight text-ink">
        postey<span className="text-accent">.</span>
      </span>
    </Link>
  );
}

/* ── inbox nav block ─────────────────────────────────────────────── */

/* A pulsing dot rather than a count: knowing *that* there is unread mail is
 * one index probe per address, counting it is not. */
const unreadDot = (has: boolean): ReactElement | null =>
  has ? (
    <span
      className="ml-auto h-2 w-2 shrink-0 animate-pulse rounded-full bg-accent motion-reduce:animate-none"
      role="img"
      aria-label="Unread mail"
    />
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
  unread: boolean;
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
          {unreadDot(unread)}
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
            {rows.map((a) => {
              const rowActive = active && addr === a.id;
              return (
                <Link
                  key={a.id}
                  to="/inbox"
                  search={{ addr: a.id }}
                  className={`${navLink(rowActive)} !pl-9`}
                >
                  <span className="truncate font-mono text-[12px]">{a.local_part}@</span>
                  {unreadDot(Boolean(a.has_unread))}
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
  const path = useRouterState({ select: (s) => s.location.pathname });
  const search = useRouterState({ select: (s) => s.location.search as { addr?: string } });
  // Below md the sidebar is a drawer behind a menu button.
  const [navOpen, setNavOpen] = useState(false);
  useEffect(() => setNavOpen(false), [path, search.addr]);
  useEscapeLayer(navOpen, () => setNavOpen(false));
  // The sign-in page renders without the shell: no session queries there,
  // or their 401 would send it back to /login, forever.
  const signedInPage = path !== '/login';
  const me = useQuery({
    queryKey: ['me'],
    queryFn: () => api.get<{ email: string }>('/api/me'),
    enabled: signedInPage,
    retry: false,
  });
  // Only a missing or expired session means signing in again; any other
  // failure (a 500, the network) keeps you here with a way to retry.
  const needsSignIn = me.error instanceof ApiError && me.error.status === 401;
  useEffect(() => {
    if (needsSignIn && signedInPage) window.location.assign(loginUrl());
  }, [needsSignIn, signedInPage]);
  // Feeds the count badges: cheap scalar counts over small tables, not the
  // overview payload (which scans messages). Invalidated by the pages that
  // mutate the counted objects.
  const counts = useQuery({
    queryKey: ['counts'],
    queryFn: () =>
      api.get<{ domains: number; suppressions: number; webhooks: number }>('/api/counts'),
    enabled: signedInPage,
    staleTime: 60_000,
    retry: false,
  });
  const addresses = useQuery({
    queryKey: ['inbox-addresses'],
    queryFn: () => api.get<InboxAddressRow[]>('/api/inbox/addresses'),
    enabled: signedInPage,
    staleTime: 30_000,
    retry: false,
  });

  // Live inbox updates once signed in (no-op on instances without the hub).
  useInboxLive(Boolean(me.data));

  const inboxUnread = addresses.data?.some((a) => a.has_unread) ?? false;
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
  if (needsSignIn) return <></>;
  if (me.isError) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-4 text-center">
        <p className="text-sm font-semibold text-ink">Couldn't reach this Postey instance.</p>
        <p className="max-w-sm text-[13px] text-ink-soft">
          {me.error instanceof Error ? me.error.message : 'Unknown error'}
        </p>
        <button
          type="button"
          onClick={() => void me.refetch()}
          className="rounded-[10px] bg-accent px-4 py-2 text-[13px] font-medium text-white transition hover:bg-accent-deep"
        >
          Try again
        </button>
      </div>
    );
  }

  const navLink = (active: boolean): string =>
    `relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13.5px] transition ${
      active
        ? 'bg-paper-deeper font-semibold text-ink before:absolute before:-left-3 before:bottom-[7px] before:top-[7px] before:w-[3px] before:rounded-r-[3px] before:bg-accent'
        : 'font-medium text-ink-soft hover:bg-card/55 hover:text-ink'
    }`;

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <div className="sticky top-0 z-30 flex items-center gap-2 border-b border-[#ded5c6] bg-paper-deep px-3 py-2 md:hidden">
        <button
          type="button"
          onClick={() => setNavOpen(true)}
          aria-label="Open menu"
          aria-expanded={navOpen}
          className="rounded-lg p-2 text-ink-soft transition hover:bg-card/55 hover:text-ink"
        >
          <Menu className="h-5 w-5" />
        </button>
        <span className="text-[15px] font-semibold tracking-tight text-ink">
          postey<span className="text-accent">.</span>
        </span>
      </div>
      {navOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#1c1916]/30 md:hidden"
          onClick={() => setNavOpen(false)}
          aria-hidden
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex h-screen w-[240px] shrink-0 flex-col border-r border-[#ded5c6] bg-paper-deep transition-transform duration-200 motion-reduce:transition-none md:sticky md:top-0 md:z-auto md:w-[220px] md:translate-x-0 ${
          navOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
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
                  {section.items.map((item) => {
                    const active = path.startsWith(item.to);
                    const count = item.countKey ? counts.data?.[item.countKey] : undefined;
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
        <AccountMenu email={me.data?.email} />
      </aside>
      <main className="min-w-0 flex-1 px-4 py-5 md:px-10 md:py-9">
        <Outlet />
      </main>
    </div>
  );
}
