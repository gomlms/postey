import { useEffect, useState, type ReactElement } from 'react';
import { createRootRoute, Link, Outlet, useNavigate, useRouterState } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Menu, Plus } from 'lucide-react';
import { api, ApiError, loginUrl } from '@/lib/api';
import { Skeleton, useEscapeLayer } from '@/lib/ui';
import { AccountMenu } from '@/lib/account-menu';
import { Sticker, type StickerName } from '@/lib/stickers';
import { useInboxLive } from '@/lib/live';
import { updateUrl, useInstanceConfig, useLatestVersion } from '@/lib/instance';
import { MEMBER_PATHS, type Me } from '@/lib/me';

export const Route = createRootRoute({
  component: RootLayout,
});

interface NavItem {
  to: string;
  label: string;
  icon: StickerName;
  /** Key into the counts payload for the little count badge. */
  countKey?: 'domains' | 'suppressions' | 'webhooks';
}

/* One sidebar for both capabilities. Domains on top (the home page - the one
 * object both capabilities hang off), then the two capabilities in the order
 * they get set up: Transactional Email (sending), and the Inbox that a domain's Receiving card
 * turns on - then the developer surface both share. */
const SECTIONS: { label: string | null; items: NavItem[]; inbox?: boolean }[] = [
  {
    label: null,
    items: [
      { to: '/domains', label: 'Domains', icon: 'domains', countKey: 'domains' },
      { to: '/members', label: 'Members', icon: 'members' },
    ],
  },
  {
    label: 'Transactional Email',
    items: [
      { to: '/sending', label: 'Overview', icon: 'overview' },
      { to: '/emails', label: 'Emails', icon: 'emails' },
      { to: '/templates', label: 'Templates', icon: 'templates' },
      {
        to: '/suppressions',
        label: 'Suppressions',
        icon: 'suppressions',
        countKey: 'suppressions',
      },
    ],
  },
  { label: 'Inbox', items: [], inbox: true },
  {
    label: 'Integrations',
    items: [
      { to: '/keys', label: 'API keys', icon: 'key' },
      { to: '/webhooks', label: 'Webhooks', icon: 'webhooks', countKey: 'webhooks' },
      { to: '/mcp', label: 'MCP server', icon: 'mcp' },
    ],
  },
];

/* A member's sidebar: their mailboxes, and the keys an AI client uses. */
const MEMBER_SECTIONS: typeof SECTIONS = [
  { label: 'Inbox', items: [], inbox: true },
  {
    label: 'Integrations',
    items: [
      { to: '/keys', label: 'API keys', icon: 'key' },
      { to: '/mcp', label: 'MCP server', icon: 'mcp' },
    ],
  },
];

export interface InboxAddressRow {
  id: string;
  local_part: string;
  domain_id: string;
  domain_name: string;
  /** Sending status of the address's domain ('active' sends). */
  domain_status?: string;
  /** 0 | 1 from SQLite's EXISTS. */
  has_unread: number;
  /** The person who signs in with this address, when it is someone's own. */
  owner_email?: string | null;
  /** Who else can open it, when it is a shared inbox. */
  shared_with?: string[];
  /** For admins: a member's own mailbox, whose mail is private to them. */
  private?: boolean;
}

/* A coral card pinned above the account row while a newer release exists. */
function UpdateCard(): ReactElement | null {
  const config = useInstanceConfig();
  const latest = useLatestVersion();
  if (!config?.version || !config.deployInstanceId || !latest || latest === config.version)
    return null;
  return (
    <div
      className="mx-3 mb-2.5 mt-2 rounded-[14px] border border-accent/20 bg-[#ffeef1] px-3.5 py-3"
      style={{
        backgroundImage: 'radial-gradient(rgba(255,77,109,0.16) 1px, transparent 1px)',
        backgroundSize: '14px 14px',
      }}
    >
      <p className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-ink-soft">
        Update available
      </p>
      <div className="mt-1 flex items-center justify-between gap-2">
        <p className="text-[19px] font-semibold leading-none tracking-[-0.03em] text-ink">
          v{latest}
        </p>
        <a
          href={updateUrl(config)}
          target="_blank"
          rel="noreferrer"
          className="flex h-7 shrink-0 items-center rounded-full bg-ink-deep px-3.5 text-[12.5px] font-semibold text-white transition hover:bg-black"
        >
          Update
        </a>
      </div>
    </div>
  );
}

/* ── brand ───────────────────────────────────────────────────────── */

function Brand({ home, admin }: { home: string; admin: boolean }): ReactElement {
  return (
    <Link to={home} className="flex h-[60px] shrink-0 items-center gap-2.5 px-5">
      <img src="/logo.svg" alt="" className="h-6 w-6" />
      <span className="text-[16.5px] font-bold leading-tight tracking-[-0.02em] text-ink">
        postey<span className="text-accent">.</span>
      </span>
      <span className="ml-0.5 border-l border-line pl-2.5 font-mono text-[10.5px] font-medium uppercase tracking-[0.12em] text-accent-deep">
        {admin ? 'Admin' : 'Member'}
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
      className="ml-auto h-[7px] w-[7px] shrink-0 animate-pulse rounded-full bg-accent motion-reduce:animate-none"
      role="img"
      aria-label="Unread mail"
    />
  ) : null;

/* The Domains sticker redrawn for 14px: at that size the sticker's own
 * outline would be a hairline. */
function DomainGlobe(): ReactElement {
  return (
    <svg viewBox="0 0 14 14" className="h-3.5 w-3.5 shrink-0" aria-hidden>
      <g fill="none" stroke="#2a2622" strokeWidth="1.2">
        <circle cx="7" cy="7" r="5.6" fill="#d5e3cf" />
        <ellipse cx="7" cy="7" rx="2.4" ry="5.6" fill="#fffaf2" />
        <path d="M1.4 7h11.2" />
      </g>
    </svg>
  );
}

function InboxNav({
  active,
  addr,
  unread,
  loading,
  byDomain,
  navLink,
  member = false,
}: {
  active: boolean;
  addr: string | undefined;
  unread: boolean;
  loading: boolean;
  byDomain: Map<string, InboxAddressRow[]>;
  navLink: (active: boolean) => string;
  /** A member's groups are "Yours" and "Shared", with full addresses, and
   *  they can't add addresses. */
  member?: boolean;
}): ReactElement {
  const allActive = active && !addr;
  const groups = [...byDomain.entries()];
  return (
    <>
      <Link to="/inbox" className={navLink(allActive)}>
        <Sticker name="inbox" className="h-5 w-5 shrink-0" />
        All mail
        {unreadDot(unread)}
      </Link>
      {loading && (
        <div aria-busy className="space-y-2 px-2.5 pl-10 pt-3">
          <Skeleton className="h-2.5 w-20" />
          <Skeleton className="h-3 w-24" />
        </div>
      )}
      {/* Each domain is a row of its own under "All mail", with its addresses
          on a short tree line dropped from the domain's globe. */}
      {(groups.length > 0 || !member) && (
        <div className="ml-[19px] flex min-w-0 flex-col">
          {groups.map(([domainName, rows]) => (
            <div key={domainName} className="flex min-w-0 flex-col">
              <div className="mt-1 flex min-w-0 items-center gap-2 py-[5px] pl-[9px] pr-1 text-[12.5px] font-semibold text-ink">
                {!member && <DomainGlobe />}
                <span className="truncate">{domainName}</span>
                {!member && rows[0] && (
                  <Link
                    to="/inbox"
                    search={{ new: true, domain: rows[0].domain_id }}
                    aria-label={`New address on ${domainName}`}
                    title={`New address on ${domainName}`}
                    className="-my-0.5 ml-auto flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-ink-soft transition hover:bg-nav-hover hover:text-ink"
                  >
                    <Plus className="h-3 w-3" strokeWidth={2.5} />
                  </Link>
                )}
              </div>
              <div
                className={`flex flex-col gap-px border-l-[1.5px] border-[#d3c9b8] pl-[9px] ${
                  member ? 'ml-[9px]' : 'ml-[15px]'
                }`}
              >
                {rows.map((a) => {
                  const rowActive = active && addr === a.id;
                  const unreadRow = Boolean(a.has_unread);
                  return (
                    <Link
                      key={a.id}
                      to="/inbox"
                      search={{ addr: a.id }}
                      className={`flex items-center gap-2 rounded-lg px-[9px] py-[5px] font-mono text-[12.5px] transition ${
                        rowActive
                          ? 'bg-nav-on font-semibold text-ink'
                          : `hover:bg-nav-hover hover:text-ink ${
                              unreadRow ? 'font-semibold text-ink' : 'text-ink-soft'
                            }`
                      }`}
                    >
                      <span className="truncate">
                        {a.local_part}@{member ? a.domain_name : ''}
                      </span>
                      {unreadDot(unreadRow)}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
          {!member && (
            <Link
              to="/inbox"
              search={{ new: true }}
              className="mt-[5px] flex items-center gap-2 rounded-lg px-[9px] py-[5px] text-[12.5px] font-medium text-ink-soft transition hover:bg-nav-hover hover:text-ink"
            >
              <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-[1.5px] border-dashed border-[#a79f92]">
                <Plus className="h-2.5 w-2.5" strokeWidth={3} />
              </span>
              New address
            </Link>
          )}
        </div>
      )}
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
  // The sign-in page and invite links render without the shell.
  const signedInPage = path !== '/login' && !path.startsWith('/invite/');
  const me = useQuery({
    queryKey: ['me'],
    queryFn: () => api.get<Me>('/api/me'),
    enabled: signedInPage,
    retry: false,
  });
  const admin = me.data?.role === 'admin';
  const navigate = useNavigate();
  // A member on an admin page (an old link, a typed URL) goes to their inbox.
  // The server refuses those pages' requests either way.
  const offLimits =
    Boolean(me.data) && !admin && !MEMBER_PATHS.some((p) => path === p || path.startsWith(`${p}/`));
  useEffect(() => {
    if (offLimits) void navigate({ to: '/inbox', replace: true });
  }, [offLimits, navigate]);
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
    enabled: signedInPage && admin,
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

  const inboxUnread = addresses.data?.some((a) => a.has_unread && !a.private) ?? false;
  const byDomain = new Map<string, InboxAddressRow[]>();
  for (const a of addresses.data ?? []) {
    // Members' own mailboxes aren't in an admin's inbox.
    if (a.private) continue;
    // A member's mailboxes group as theirs and shared; an admin's by domain.
    const group = admin
      ? a.domain_name
      : a.owner_email && a.owner_email === me.data?.email.toLowerCase()
        ? 'Yours'
        : 'Shared';
    byDomain.set(group, [...(byDomain.get(group) ?? []), a]);
  }
  if (!admin && byDomain.has('Shared') && byDomain.has('Yours')) {
    // Yours first.
    const shared = byDomain.get('Shared')!;
    byDomain.delete('Shared');
    byDomain.set('Shared', shared);
  }

  if (!signedInPage) return <Outlet />;
  if (me.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center gap-2.5 text-sm text-ink-soft">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-accent border-t-transparent motion-reduce:animate-none" />
        Loading…
      </div>
    );
  }
  if (needsSignIn || offLimits) return <></>;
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
    `flex items-center gap-2.5 rounded-[9px] px-2.5 py-[7px] text-[13.5px] transition-colors ${
      active
        ? 'bg-nav-on font-semibold text-ink'
        : 'text-ink-soft hover:bg-nav-hover hover:text-ink'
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
        className={`fixed inset-y-0 left-0 z-50 flex h-screen w-[248px] shrink-0 flex-col border-r border-[#ded5c6] bg-paper-deep transition-transform duration-200 motion-reduce:transition-none md:sticky md:top-0 md:z-auto md:w-[248px] md:translate-x-0 ${
          navOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <Brand home={admin ? '/domains' : '/inbox'} admin={admin} />
        <nav className="flex min-h-0 flex-1 flex-col gap-[18px] overflow-y-auto px-3 pb-3 pt-2">
          {(admin ? SECTIONS : MEMBER_SECTIONS).map((section, si) => (
            <div key={section.label ?? si} className="flex flex-col gap-px">
              {section.label && (
                <p className="px-2.5 pb-1.5 font-mono text-[10.5px] font-semibold uppercase tracking-[0.1em] text-ink-soft">
                  {section.label}
                </p>
              )}
              {section.inbox ? (
                <InboxNav
                  active={path.startsWith('/inbox')}
                  addr={search.addr}
                  unread={inboxUnread}
                  loading={addresses.isLoading}
                  byDomain={byDomain}
                  navLink={navLink}
                  member={!admin}
                />
              ) : (
                section.items.map((item) => {
                  const active = path.startsWith(item.to);
                  const count = item.countKey ? counts.data?.[item.countKey] : undefined;
                  return (
                    <Link key={item.to} to={item.to} className={navLink(active)}>
                      <Sticker name={item.icon} className="h-5 w-5 shrink-0" />
                      {item.label}
                      {count !== undefined && count > 0 && (
                        <span className="ml-auto font-mono text-[11px] text-ink-soft tabular-nums">
                          {count > 999 ? '1k+' : count}
                        </span>
                      )}
                    </Link>
                  );
                })
              )}
            </div>
          ))}
        </nav>
        {admin && <UpdateCard />}
        <AccountMenu email={me.data?.email} admin={admin} />
      </aside>
      {/* The inbox is a full-bleed pane against the sidebar; every other page
          sits in the padded column. */}
      <main
        className={`min-w-0 flex-1 ${path.startsWith('/inbox') ? '' : 'px-4 py-5 md:px-10 md:py-9'}`}
      >
        <Outlet />
      </main>
    </div>
  );
}
