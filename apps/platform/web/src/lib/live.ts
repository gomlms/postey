import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';

/**
 * Live inbox updates: one WebSocket to the dashboard worker, which parks it
 * in the instance's InboxHub Durable Object. When mail lands (or another tab
 * composes or replies) the hub sends an event and we invalidate the inbox
 * queries, so lists, badges and the open thread refresh without polling.
 * Reconnects with backoff; silently does nothing on instances that predate
 * the hub (the upgrade request gets a 501 and we stop).
 */
export function useInboxLive(enabled: boolean): void {
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled || typeof WebSocket === 'undefined') return;
    let socket: WebSocket | null = null;
    let timer: number | undefined;
    let delay = 1000;
    let stopped = false;

    const connect = (): void => {
      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
      socket = new WebSocket(`${proto}://${window.location.host}/api/inbox/live`);
      socket.onopen = () => {
        delay = 1000;
      };
      socket.onmessage = (e) => {
        let event: { type?: string } | null = null;
        try {
          event = JSON.parse(String(e.data)) as { type?: string };
        } catch {
          return;
        }
        if (event?.type !== 'inbox.message') return;
        void qc.invalidateQueries({ queryKey: ['inbox-addresses'] });
        void qc.invalidateQueries({ queryKey: ['inbox-messages'] });
        void qc.invalidateQueries({ queryKey: ['inbox-conversation'] });
        void qc.invalidateQueries({ queryKey: ['overview'] });
      };
      socket.onclose = (ev) => {
        socket = null;
        // 1008 (policy) and 1003 are how a missing or rejected upgrade
        // surfaces; do not hammer an instance that cannot serve us.
        if (stopped || ev.code === 1008 || ev.code === 1003) return;
        timer = window.setTimeout(connect, delay);
        delay = Math.min(delay * 2, 30_000);
      };
      socket.onerror = () => {
        socket?.close();
      };
    };

    connect();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      socket?.close();
    };
  }, [enabled, qc]);
}
