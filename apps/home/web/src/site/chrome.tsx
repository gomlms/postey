/** Marketing-site chrome (floating pill nav + footer) for content pages.
 *  Wizard routes render without this - they use WizardShell instead. */
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { Link, useLocation } from '@tanstack/react-router';
import { Menu, X } from 'lucide-react';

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

const NAV_LINK = 'rounded-full px-3 py-1.5 transition hover:bg-paper hover:text-ink';

function Wordmark(): ReactElement {
  return (
    <span className="font-display text-lg font-semibold tracking-tight text-ink">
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
      {/* Floating pill nav */}
      <header className="sticky top-4 z-50 px-4">
        <div className="mx-auto flex h-14 max-w-4xl items-center gap-2 rounded-full border border-line bg-white/90 pl-5 pr-2.5 shadow-sm backdrop-blur">
          <Link to="/" className="flex items-center gap-2">
            <img src="/logo.svg" alt="Postey" className="h-6 w-6" />
            <Wordmark />
          </Link>
          <nav className="ml-5 hidden items-center gap-1 text-[15px] font-medium text-ink-soft md:flex">
            <a href="/#send" className={NAV_LINK}>
              Sending
            </a>
            <a href="/#inbox" className={NAV_LINK}>
              Inbox
            </a>
            <a href="/#pricing" className={NAV_LINK}>
              Pricing
            </a>
            <Link to="/docs" className={NAV_LINK}>
              Docs
            </Link>
            <Link to="/changelog" className={NAV_LINK}>
              Changelog
            </Link>
          </nav>
          <div className="flex-1" />
          <Link
            to="/deploy"
            className="whitespace-nowrap rounded-full bg-ink px-4.5 py-2 text-sm font-medium text-white transition hover:bg-black"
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
            className="flex h-9 w-9 items-center justify-center rounded-full text-ink transition hover:bg-paper md:hidden"
          >
            {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
        {menuOpen && (
          <nav
            id="mobile-nav"
            className="mx-auto mt-2 grid max-w-4xl gap-0.5 rounded-3xl border border-line bg-white/95 p-2 text-[15px] font-medium text-ink shadow-sm backdrop-blur md:hidden"
          >
            {[
              ['/#send', 'Sending'],
              ['/#inbox', 'Inbox'],
              ['/#pricing', 'Pricing'],
              ['/docs', 'Docs'],
              ['/changelog', 'Changelog'],
            ].map(([href, label]) => (
              <a
                key={href}
                href={href}
                onClick={() => setMenuOpen(false)}
                className="rounded-2xl px-4 py-2.5 hover:bg-paper"
              >
                {label}
              </a>
            ))}
          </nav>
        )}
      </header>

      {children}

      <footer className="border-t border-line-soft bg-paper-deep">
        <div className="mx-auto flex max-w-6xl flex-col gap-8 px-5 py-14 md:flex-row md:items-start md:justify-between">
          <div className="max-w-xs">
            <div className="flex items-center gap-2.5">
              <img src="/logo.svg" alt="Postey" className="h-7 w-7" />
              <Wordmark />
            </div>
            <p className="mt-3 text-sm leading-relaxed text-ink-soft">
              Self-hosted email for apps and agents - send and receive from your own Cloudflare
              account.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-10 text-sm sm:grid-cols-3">
            <div>
              <p className="font-semibold text-ink">Product</p>
              <ul className="mt-3 space-y-2 text-ink-soft">
                <li>
                  <a href="/#layer" className="hover:text-ink">
                    Features
                  </a>
                </li>
                <li>
                  <a href="/#pricing" className="hover:text-ink">
                    Pricing
                  </a>
                </li>
                <li>
                  <Link to="/deploy" className="hover:text-ink">
                    Deploy
                  </Link>
                </li>
              </ul>
            </div>
            <div>
              <p className="font-semibold text-ink">Resources</p>
              <ul className="mt-3 space-y-2 text-ink-soft">
                <li>
                  <a href="/#faq" className="hover:text-ink">
                    FAQ
                  </a>
                </li>
                <li>
                  <Link to="/docs" className="hover:text-ink">
                    Docs
                  </Link>
                </li>
                <li>
                  <a href="/docs#api" className="hover:text-ink">
                    API reference
                  </a>
                </li>
                <li>
                  <Link to="/changelog" className="hover:text-ink">
                    Changelog
                  </Link>
                </li>
                <li>
                  <a href="/docs#security" className="hover:text-ink">
                    Security
                  </a>
                </li>
              </ul>
            </div>
            <div>
              <p className="font-semibold text-ink">Family</p>
              <ul className="mt-3 space-y-2 text-ink-soft">
                <li>
                  <a
                    href="https://traks.dev"
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-ink"
                  >
                    Traks - analytics
                  </a>
                </li>
              </ul>
            </div>
          </div>
        </div>
        <div className="border-t border-line py-5 text-center text-xs text-ink-soft">
          © {new Date().getFullYear()} Postey. Your mail, your infrastructure.
        </div>
      </footer>
    </>
  );
}
