import { DurableObject } from 'cloudflare:workers';
import type { Bindings } from '../types';

/**
 * Live inbox updates. One object per instance (name "inbox"): every open
 * dashboard tab holds a WebSocket here, and the inbound worker (or a
 * dashboard compose/reply) POSTs /notify when mail lands, which fans out to
 * every socket. Hibernation-API sockets, so an idle instance costs nothing;
 * the object stores no state and needs no storage.
 *
 * The event shape is `InboxLiveEvent` in @postey/shared; the dashboard only
 * uses it to invalidate its inbox queries, never as data.
 *
 * Each socket carries who opened it and which mailboxes they may see,
 * stamped by the api worker at connect (never taken from the browser). An
 * event goes only to sockets allowed to see its address; a socket with no
 * stamp gets nothing.
 */

interface SocketScope {
  user_id: string;
  /** 'only' these addresses (a member), or all 'except' them (an admin:
   *  members' own mailboxes are private). */
  mode: 'only' | 'except';
  addresses: string[];
}

const scopeOf = (socket: WebSocket): SocketScope | null => {
  try {
    const s = socket.deserializeAttachment() as SocketScope | null;
    return s && typeof s.user_id === 'string' && Array.isArray(s.addresses) ? s : null;
  } catch {
    return null;
  }
};

const closeQuietly = (socket: WebSocket, code: number, reason: string): void => {
  try {
    socket.close(code, reason);
  } catch {
    /* already gone */
  }
};
export class InboxHub extends DurableObject<Bindings> {
  constructor(ctx: DurableObjectState, env: Bindings) {
    super(ctx, env);
    // Keep-alive pings are answered by the runtime without waking the
    // object, so an idle open tab costs nothing between real events.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/connect') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return new Response('Expected WebSocket upgrade', { status: 426 });
      }
      let scope: SocketScope;
      try {
        scope = JSON.parse(request.headers.get('X-Postey-Scope') ?? '') as SocketScope;
      } catch {
        return new Response('Missing scope', { status: 400 });
      }
      if (typeof scope?.user_id !== 'string' || !Array.isArray(scope.addresses)) {
        return new Response('Missing scope', { status: 400 });
      }
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1]);
      pair[1].serializeAttachment({
        user_id: scope.user_id,
        // Anything but an explicit 'except' is the narrow kind.
        mode: scope.mode === 'except' ? 'except' : 'only',
        addresses: scope.addresses.filter((a) => typeof a === 'string'),
      } satisfies SocketScope);
      return new Response(null, { status: 101, webSocket: pair[0] });
    }

    if (url.pathname === '/notify' && request.method === 'POST') {
      const payload = await request.text();
      let addressId: string | null = null;
      try {
        const event = JSON.parse(payload) as { address_id?: unknown };
        addressId = typeof event.address_id === 'string' ? event.address_id : null;
      } catch {
        return new Response('Bad event', { status: 400 });
      }
      for (const socket of this.ctx.getWebSockets()) {
        const scope = scopeOf(socket);
        if (!scope) continue;
        if (!addressId) continue;
        const listed = scope.addresses.includes(addressId);
        if (scope.mode === 'only' ? !listed : listed) continue;
        try {
          socket.send(payload);
        } catch {
          closeQuietly(socket, 1011, 'Delivery failed');
        }
      }
      return new Response(null, { status: 204 });
    }

    // One person's sessions ended or their access changed: their tabs
    // reconnect (or go to sign-in) with whatever they may see now.
    if (url.pathname === '/close-user' && request.method === 'POST') {
      const body = (await request.json().catch(() => null)) as { user_id?: unknown } | null;
      const userId = typeof body?.user_id === 'string' ? body.user_id : null;
      if (!userId) return new Response('Missing user', { status: 400 });
      for (const socket of this.ctx.getWebSockets()) {
        if (scopeOf(socket)?.user_id === userId) closeQuietly(socket, 4001, 'Access changed');
      }
      return new Response(null, { status: 204 });
    }

    // Everyone (kept for completeness; nothing calls it now).
    if (url.pathname === '/close-all' && request.method === 'POST') {
      for (const socket of this.ctx.getWebSockets()) closeQuietly(socket, 1008, 'Signed out');
      return new Response(null, { status: 204 });
    }

    return new Response('Not found', { status: 404 });
  }

  // Fallback only: 'ping' is auto-answered (see the constructor).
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
