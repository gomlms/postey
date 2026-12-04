/** Marketing-site chrome (sticky framed nav + dark footer) for content pages.
 *  Wizard routes render without this - they use WizardShell instead. */
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { Link, useLocation } from '@tanstack/react-router';
import { Menu, X } from 'lucide-react';
import { track } from './track';

/** Sets the tab title for a page and puts the site's back when it leaves. */
export function usePageTitle(title: string): void {
  useEffect(() => {
    const previous = document.title;
    document.title = `${title} · Postey`;
    return () => {
      document.title = previous;
    };
  }, [title]);
}

export const GITHUB_URL = 'https://github.com/shivamanupadi/postey';

const NAV: [string, string][] = [
  ['/#inbox', 'Inbox'],
  ['/#team', 'Shared inboxes'],
  ['/#agents', 'Agents'],
  ['/#send', 'Sending'],
  ['/#pricing', 'Pricing'],
  ['/docs', 'Docs'],
  ['/changelog', 'Changelog'],
];

function Wordmark({ light = false }: { light?: boolean }): ReactElement {
  return (
    <span className={`font-display text-lg font-semibold tracking-tight ${light ? 'text-cream' : 'text-ink'}`}>
      postey<span className="text-accent">.</span>
    </span>
  );
}

export function SiteChrome({ children }: { children: ReactNode }): ReactElement {
  const [menuOpen, setMenuOpen] = useState(false);
  // A route change (Docs, Changelog) closes the menu
  const { pathname } = useLocation();
  useEffect(() => setMenuOpen(false), [pathname]);
  return (
    <>
      <header className="sticky top-0 z-50 border-b border-line bg-paper/90 backdrop-blur-md">
        <div className="mx-auto flex min-h-16 max-w-[1092px] items-center gap-7 px-5 sm:px-6 lg:border-x lg:border-line">
          <Link to="/" className="flex items-center gap-2">
            <img src="/logo.svg" alt="Postey" className="h-6 w-6" />
            <Wordmark />
          </Link>
          <nav className="hidden items-center gap-5 text-sm text-ink-soft lg:flex">
            {NAV.map(([href, label]) => (
              <a key={href} href={href} className="transition hover:text-ink">
                {label}
              </a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2.5">
            <a
              href={GITHUB_URL}
              onClick={() => track('github_click', { where: 'header' })}
              className="hidden rounded-full border border-line bg-white px-3.5 py-2 text-sm text-ink transition hover:border-ink-soft sm:inline-block"
            >
              GitHub
            </a>
            <Link
              to="/deploy"
              onClick={() => track('cta_deploy_click', { where: 'header' })}
              className="whitespace-nowrap rounded-full bg-ink px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-black"
            >
              <span className="sm:hidden">Deploy</span>
              <span className="hidden sm:inline">Deploy to Cloudflare</span>
            </Link>
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={menuOpen}
              aria-controls="mobile-nav"
              className="flex h-10 w-10 items-center justify-center rounded-full text-ink transition hover:bg-paper-deep lg:hidden"
            >
              {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>
        {menuOpen && (
          <nav
            id="mobile-nav"
            className="grid gap-0.5 border-t border-line px-3 py-2 text-[15px] font-medium text-ink lg:hidden"
          >
            {[...NAV, [GITHUB_URL, 'GitHub'] as [string, string]].map(([href, label]) => (
              <a
                key={href}
                href={href}
                onClick={() => setMenuOpen(false)}
                className="rounded-xl px-4 py-2.5 hover:bg-paper-deep"
              >
                {label}
              </a>
            ))}
          </nav>
        )}
      </header>

      {children}

      <footer className="bg-[#16130f] text-cream">
        <div className="mx-auto max-w-[1092px] px-5 pb-10 pt-20 sm:px-14">
          <div className="flex flex-wrap items-end justify-between gap-8">
            <h2 className="max-w-[600px] text-4xl font-bold leading-[1.05] tracking-[-0.03em] sm:text-5xl">
              Set up Postey in five minutes.
            </h2>
            <Link
              to="/deploy"
              onClick={() => track('cta_deploy_click', { where: 'footer' })}
              className="rounded-xl bg-accent px-6 py-4 text-base font-semibold text-ink transition hover:bg-accent-deep"
            >
              Deploy to Cloudflare
            </Link>
          </div>
          <div className="mt-16 flex flex-wrap justify-between gap-4 border-t border-cream/10 pt-6 text-[13px] text-cream/60">
            <span className="flex items-center gap-2.5">
              <img src="/logo-dark.svg" alt="" className="h-6 w-6" />
              <Wordmark light />
              <span>· MIT licensed · built on Cloudflare Email Service</span>
            </span>
            <span className="flex flex-wrap gap-5">
              <Link to="/docs" className="hover:text-cream">
                Docs
              </Link>
              <a href="/docs#api" className="hover:text-cream">
                API
              </a>
              <Link to="/changelog" className="hover:text-cream">
                Changelog
              </Link>
              <a href="/docs#security" className="hover:text-cream">
                Security
              </a>
              <a
                href={GITHUB_URL}
                onClick={() => track('github_click', { where: 'footer' })}
                className="hover:text-cream"
              >
                GitHub
              </a>
              <a
                href="mailto:hello@postey.app"
                onClick={() => track('contact_click', { where: 'footer' })}
                className="hover:text-cream"
              >
                hello@postey.app
              </a>
              <a href="https://traks.dev" target="_blank" rel="noreferrer" className="hover:text-cream">
                Traks
              </a>
            </span>
          </div>
        </div>
      </footer>
    </>
  );
}
