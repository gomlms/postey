import type { ReactElement } from 'react';
import { Link, useRouter, type ErrorComponentProps } from '@tanstack/react-router';

/** A lazy page file that's gone - the instance was updated while this tab
 *  was open, and the old build's chunks were replaced. */
export const isStaleChunk = (error: unknown): boolean =>
  error instanceof Error &&
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i.test(
    error.message
  );

const RELOAD_KEY = 'postey:stale-chunk-reload';

/** Reloads once to pick up the new build. A second failure within a
 *  minute is a real problem, so it surfaces instead of looping. */
export function reloadForNewBuild(): boolean {
  let last = 0;
  try {
    last = Number(sessionStorage.getItem(RELOAD_KEY)) || 0;
    if (Date.now() - last < 60_000) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    /* storage blocked: still try once */
  }
  window.location.reload();
  return true;
}

/** Shown in place of a page that threw while rendering or loading. The
 *  sidebar stays, so the rest of the dashboard is one click away. */
export function RouteError({ error, reset }: ErrorComponentProps): ReactElement {
  const router = useRouter();
  const stale = isStaleChunk(error);
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <p className="text-[15px] font-semibold text-ink">
        {stale ? 'Postey was updated' : 'This page hit an error'}
      </p>
      <p className="mt-2 text-[13px] leading-relaxed text-ink-soft">
        {stale
          ? 'Reload to get the new version of the dashboard.'
          : error instanceof Error
            ? error.message
            : String(error)}
      </p>
      <div className="mt-5 flex justify-center gap-2">
        <button
          type="button"
          onClick={() => {
            if (stale) window.location.reload();
            else {
              reset();
              void router.invalidate();
            }
          }}
          className="rounded-[10px] bg-accent px-4 py-2 text-[13px] font-medium text-white transition hover:bg-accent-deep"
        >
          {stale ? 'Reload' : 'Try again'}
        </button>
        <Link
          to="/"
          className="rounded-[10px] border border-line bg-card px-4 py-2 text-[13px] font-medium text-ink transition hover:bg-paper"
        >
          Go to Overview
        </Link>
      </div>
    </div>
  );
}

export function RouteNotFound(): ReactElement {
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <p className="text-[15px] font-semibold text-ink">Nothing here</p>
      <p className="mt-2 text-[13px] text-ink-soft">This page doesn't exist in the dashboard.</p>
      <Link
        to="/"
        className="mt-5 inline-block rounded-[10px] border border-line bg-card px-4 py-2 text-[13px] font-medium text-ink transition hover:bg-paper"
      >
        Go to Overview
      </Link>
    </div>
  );
}
