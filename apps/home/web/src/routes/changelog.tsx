import type { ReactElement } from 'react';
import { createFileRoute, Link } from '@tanstack/react-router';
import { SiteChrome, usePageTitle } from '../site/chrome';
import {
  Bullet,
  formatDate,
  SECTION_ORDER,
  useChangelog,
  type ReleaseEntry,
} from '../changelog/shared';

export const Route = createFileRoute('/changelog')({
  component: ChangelogPage,
});

/**
 * Every published platform release, newest first, as a timeline: a rail down
 * the left with one node per release, the version and date pinned beside it,
 * and the notes in a card to the right. Same data as the "what this update
 * brings" block on /update; this is the shareable, linkable version.
 */
function ChangelogPage(): ReactElement {
  usePageTitle('Changelog');
  const entries = useChangelog();
  return (
    <SiteChrome>
      <main className="mx-auto w-full max-w-[960px] px-5 pb-28 pt-16">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-ink-soft">
              Platform releases
            </p>
            <h1 className="display mt-2 font-display text-[40px] text-ink">Changelog</h1>
            <p className="mt-3 max-w-[56ch] text-[15px] leading-relaxed text-ink-soft">
              What a self-hosted instance receives when it updates. Apply any release from the{' '}
              <Link
                to="/update"
                className="text-ink underline decoration-line underline-offset-2 hover:text-accent-deep"
              >
                update wizard
              </Link>
              .
            </p>
          </div>
          {entries && entries.length > 0 && (
            <p className="text-[12.5px] text-ink-soft">
              {entries.length} releases · latest{' '}
              <span className="font-mono font-medium text-ink">v{entries[0].version}</span>
            </p>
          )}
        </div>

        {entries === null && (
          <p className="mt-12 text-[13px] text-ink-soft">Loading release notes…</p>
        )}
        {entries !== null && entries.length === 0 && (
          <p className="mt-12 rounded-xl bg-paper-deep px-4 py-3 text-[13px] text-ink-soft">
            No release notes have been published yet.
          </p>
        )}

        {entries && entries.length > 0 && (
          <ol className="mt-12">
            {entries.map((entry, i) => (
              <ReleaseRow
                key={entry.version}
                entry={entry}
                latest={i === 0}
                last={i === entries.length - 1}
              />
            ))}
          </ol>
        )}
      </main>
    </SiteChrome>
  );
}

function ReleaseRow({
  entry,
  latest,
  last,
}: {
  entry: ReleaseEntry;
  latest: boolean;
  last: boolean;
}): ReactElement {
  const sections = SECTION_ORDER.filter((s) => entry.sections[s.key]?.length);
  return (
    <li id={`v${entry.version}`} className="relative grid gap-4 sm:grid-cols-[200px_minmax(0,1fr)]">
      {/* rail: node + connector */}
      <div
        aria-hidden
        className="absolute left-[7px] top-0 hidden h-full w-px bg-line sm:block"
        style={last ? { height: '28px' } : undefined}
      />
      <div
        aria-hidden
        className={`absolute left-0 top-[22px] hidden h-[15px] w-[15px] rounded-full border-2 border-paper sm:block ${
          latest ? 'bg-accent ring-1 ring-accent/40' : 'bg-line'
        }`}
      />

      {/* left: version + date, pinned while the card scrolls */}
      <div className="sm:sticky sm:top-[88px] sm:self-start sm:pl-8 sm:pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`#v${entry.version}`}
            className="font-mono text-[15px] font-semibold tracking-tight text-ink hover:underline"
          >
            v{entry.version}
          </a>
          {latest && (
            <span className="rounded-full bg-accent-soft px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-accent-deep">
              Latest
            </span>
          )}
        </div>
        <time dateTime={entry.date} className="mt-1 block text-[12.5px] text-ink-soft">
          {formatDate(entry.date)}
        </time>
      </div>

      {/* right: notes card */}
      <div className={last ? 'pb-2' : 'pb-10'}>
        <div className="rounded-2xl border border-line-soft bg-white shadow-[0_12px_40px_-16px_rgba(30,25,18,0.18)]">
          <div className="divide-y divide-line-soft">
            {sections.map((s) => (
              <div key={s.key} className="flex gap-4 px-6 py-4">
                <span
                  className={`mt-0.5 h-fit w-[72px] shrink-0 rounded-full px-2 py-0.5 text-center text-[10.5px] font-semibold uppercase tracking-[0.06em] ${s.tone}`}
                >
                  {s.label}
                </span>
                <ul className="min-w-0 flex-1 space-y-2 text-[13.5px] leading-relaxed text-ink-soft">
                  {entry.sections[s.key].map((b, i) => (
                    <li key={i} className="flex gap-2.5">
                      <span
                        aria-hidden
                        className="mt-[10px] h-1 w-1 shrink-0 rounded-full bg-line"
                      />
                      <span>
                        <Bullet text={b} />
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </div>
    </li>
  );
}
