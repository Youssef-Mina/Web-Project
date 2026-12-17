// Live order updates over Socket.IO (server/src/services/live.js), same origin as the API.
// Staff: the session cookie decides the restaurant. Guest: the order id + tracking token.
// Pages refetch over REST when an update arrives, and fall back to slow polling while offline.
import { Injectable, Signal, signal } from '@angular/core';
import { Socket, io } from 'socket.io-client';
import { OrderStatus } from './order-api';

/** Polling interval while the live connection is down. */
export const FALLBACK_POLL_MS = 30_000;
/** A refused handshake isn't retried by Socket.IO itself; try again after this long. */
const RETRY_REFUSED_MS = 30_000;

export type LiveState = 'connecting' | 'live' | 'reconnecting';

/** Payload of "order:updated": only these fields, never items, prices or tokens. */
export interface OrderUpdate {
  orderId: string;
  status: OrderStatus;
  at: string;
}

export interface LiveHandlers {
  /** An order changed. */
  update(event: OrderUpdate): void;
  /** Connected (first time or again): updates may have been missed, so refetch. */
  connected(): void;
  /** Connection lost: start the slow polling fallback. */
  disconnected(): void;
}

export interface LiveFeed {
  readonly state: Signal<LiveState>;
  close(): void;
}

@Injectable({ providedIn: 'root' })
export class Live {
  /** The signed-in staff member's restaurant. */
  staff(handlers: LiveHandlers): LiveFeed {
    return this.open('/staff', undefined, handlers);
  }

  /** One guest order, proven by its tracking token. */
  guest(orderId: string, trackingToken: string, handlers: LiveHandlers): LiveFeed {
    return this.open('/guest', { orderId, trackingToken }, handlers);
  }

  private open(namespace: string, auth: Record<string, string> | undefined, handlers: LiveHandlers): LiveFeed {
    const state = signal<LiveState>('connecting');
    const socket: Socket = io(namespace, { auth, withCredentials: true });
    let retry: ReturnType<typeof setTimeout> | undefined;

    const lost = () => {
      if (state() === 'live') handlers.disconnected();
      state.set('reconnecting');
    };
    socket.on('connect', () => {
      state.set('live');
      handlers.connected();
    });
    socket.on('disconnect', lost);
    socket.on('connect_error', () => {
      lost();
      // Refused by the server (e.g. session not ready yet): Socket.IO won't retry on its own
      if (!socket.active) {
        clearTimeout(retry);
        retry = setTimeout(() => socket.connect(), RETRY_REFUSED_MS);
      }
    });
    socket.on('order:updated', (event: OrderUpdate) => handlers.update(event));

    return {
      state: state.asReadonly(),
      close: () => {
        clearTimeout(retry);
        socket.removeAllListeners();
        socket.disconnect();
      },
    };
  }
}
