import { DurableObject } from 'cloudflare:workers';

/**
 * Live inbox updates. One object per instance (name "inbox"): every open
 * dashboard tab holds a WebSocket here, and the inbound worker (or a
 * dashboard compose/reply) POSTs /notify when mail lands, which fans out to
 * every socket. Hibernation-API sockets, so an idle instance costs nothing;
 * the object stores no state and needs no storage.
 *
 * The event shape is `InboxLiveEvent` in @postey/shared; the dashboard only
 * uses it to invalidate its inbox queries, never as data.
 */
export class InboxHub extends DurableObject {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/connect') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return new Response('Expected WebSocket upgrade', { status: 426 });
      }
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1]);
      return new Response(null, { status: 101, webSocket: pair[0] });
    }

    if (url.pathname === '/notify' && request.method === 'POST') {
      const payload = await request.text();
      for (const socket of this.ctx.getWebSockets()) {
        try {
          socket.send(payload);
        } catch {
          try {
            socket.close(1011, 'Delivery failed');
          } catch {
            /* already gone */
          }
        }
      }
      return new Response(null, { status: 204 });
    }

    return new Response('Not found', { status: 404 });
  }

  webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): void {
    if (message === 'ping') socket.send('pong');
  }

  webSocketClose(socket: WebSocket, code: number): void {
    try {
      socket.close(code === 1005 ? 1000 : code);
    } catch {
      /* already closed */
    }
  }

  webSocketError(socket: WebSocket): void {
    try {
      socket.close(1011, 'Socket error');
    } catch {
      /* already closed */
    }
  }
}
