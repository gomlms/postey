import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';

/**
 * Live inbox updates: one WebSocket to the dashboard worker, which parks it
 * in the instance's InboxHub Durable Object. When mail lands (or another tab
 * composes or replies) the hub sends an event and we invalidate the inbox
 * queries, so lists, badges and the open thread refresh without polling.
 * Reconnects with backoff. A failed upgrade (instances that predate the
 * hub answer 501; an expired session 401) surfaces only as code 1006, the
 * same as a dropped network - so after a few attempts in a row that never
 * opened, we stop instead of retrying every 30 s forever. A connection that
 * opened and later dropped always reconnects.
 */
const MAX_FAILED_OPENS = 5;
export function useInboxLive(enabled: boolean): void {
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled || typeof WebSocket === 'undefined') return;
    let socket: WebSocket | null = null;
    let timer: number | undefined;
    let delay = 1000;
    let stopped = false;
    let failedOpens = 0;
    /* A keep-alive every 45 s: the hub answers 'ping' without waking
     * (setWebSocketAutoResponse), and a dead connection surfaces as a close
     * instead of a tab that silently stops updating. */
    let heartbeat: number | undefined;

    const connect = (): void => {
      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
      socket = new WebSocket(`${proto}://${window.location.host}/api/inbox/live`);
      let opened = false;
      socket.onopen = () => {
        opened = true;
        failedOpens = 0;
        delay = 1000;
        window.clearInterval(heartbeat);
        heartbeat = window.setInterval(() => {
          if (socket?.readyState === WebSocket.OPEN) socket.send('ping');
        }, 45_000);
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
        window.clearInterval(heartbeat);
        // 1008 (policy) and 1003 are how a missing or rejected upgrade
        // surfaces; do not hammer an instance that cannot serve us.
        if (stopped || ev.code === 1008 || ev.code === 1003) return;
        if (!opened && ++failedOpens >= MAX_FAILED_OPENS) return;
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
      window.clearInterval(heartbeat);
      socket?.close();
    };
  }, [enabled, qc]);
}
