import { Component, input } from '@angular/core';
import { LiveState } from './live';

const LABELS: Record<LiveState, string> = {
  connecting: 'Connecting…',
  live: 'Live',
  reconnecting: 'Reconnecting…',
};

/** Small "Live" / "Reconnecting…" pill. The dot is decoration; the word carries the meaning. */
@Component({
  selector: 'app-live-badge',
  template: `<span class="badge" [class.on]="state() === 'live'" role="status"
    ><span class="dot" aria-hidden="true"></span>{{ label() }}</span
  >`,
  styles: `
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 2px 10px;
      border-radius: 999px;
      font-size: 0.8rem;
      font-weight: 600;
      white-space: nowrap;
      color: #7a4b00;
      background: #fff3d6;
    }
    .badge.on {
      color: #0f5a2c;
      background: #e1f5e8;
    }
    .dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: currentColor;
    }
  `,
})
export class LiveBadge {
  readonly state = input.required<LiveState>();
  protected label = () => LABELS[this.state()];
}
