import { ManagerShell } from './manager-shell';

import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

/** Ink sidebar around the kitchen board. */
@Component({
  selector: 'app-kitchen-shell',
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  templateUrl: './manager-shell.html',
  styleUrl: './manager-shell.css',
})
export class KitchenShell extends ManagerShell {
  protected override readonly menuLabel = 'Kitchen pages';
  protected override readonly fallbackName = 'Kitchen';
  protected override readonly pages: { path: string; label: string; badge?: () => number | null }[] = [{ path: '/r/kitchen', label: 'Tickets' }];
}

/** Ink sidebar around the waiter board. */
@Component({
  selector: 'app-waiter-shell',
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  templateUrl: './manager-shell.html',
  styleUrl: './manager-shell.css',
})
export class WaiterShell extends ManagerShell {
  protected override readonly menuLabel = 'Waiter pages';
  protected override readonly fallbackName = 'Waiter';
  protected override readonly pages: { path: string; label: string; badge?: () => number | null }[] = [{ path: '/r/waiter', label: 'Tables' }];
}
