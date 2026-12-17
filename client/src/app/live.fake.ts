// For specs only: a Live stand-in the test drives by hand (no real socket).
import { signal } from '@angular/core';
import { LiveFeed, LiveHandlers, LiveState, OrderUpdate } from './live';

export class FakeLive {
  readonly state = signal<LiveState>('connecting');
  handlers: LiveHandlers | null = null;
  opened: { namespace: 'staff' | 'guest'; orderId?: string; trackingToken?: string }[] = [];
  closed = 0;

  staff(handlers: LiveHandlers): LiveFeed {
    this.opened.push({ namespace: 'staff' });
    return this.feed(handlers);
  }

  guest(orderId: string, trackingToken: string, handlers: LiveHandlers): LiveFeed {
    this.opened.push({ namespace: 'guest', orderId, trackingToken });
    return this.feed(handlers);
  }

  connect(): void {
    this.state.set('live');
    this.handlers?.connected();
  }

  drop(): void {
    const wasLive = this.state() === 'live';
    this.state.set('reconnecting');
    if (wasLive) this.handlers?.disconnected();
  }

  push(event: OrderUpdate): void {
    this.handlers?.update(event);
  }

  private feed(handlers: LiveHandlers): LiveFeed {
    this.handlers = handlers;
    this.state.set('connecting');
    return {
      state: this.state.asReadonly(),
      close: () => {
        this.closed++;
        this.handlers = null;
      },
    };
  }
}
