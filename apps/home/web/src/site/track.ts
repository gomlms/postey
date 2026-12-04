/** Custom events for Traks (loaded in index.html; calls queue until the
 *  script arrives). Page views, outbound links and 404s are tracked by
 *  Traks itself. Event names are the ones the Traks goals and funnels for
 *  postey.app are built on: rename one there before renaming it here. */
import { useEffect, useRef } from 'react';

type Props = Record<string, string | number | boolean>;

export function track(name: string, props?: Props, value?: number): void {
  const traks = (window as unknown as { traks?: (...a: unknown[]) => void }).traks;
  if (!traks) return;
  if (value !== undefined) traks(name, props ?? {}, value);
  else if (props) traks(name, props);
  else traks(name);
}

/** Sends the event mapped to each wizard phase the first time the page
 *  reaches it, so a funnel counts each step once per visit. */
export function usePhaseEvents<P extends string>(phase: P, events: Partial<Record<P, string>>): void {
  const sent = useRef(new Set<string>());
  useEffect(() => {
    const name = events[phase];
    if (name && !sent.current.has(name)) {
      sent.current.add(name);
      track(name);
    }
    // events is a constant map per page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);
}
