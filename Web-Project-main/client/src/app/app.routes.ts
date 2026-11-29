import { Route, Routes } from '@angular/router';
import { authGuard, roleGuard } from './auth.guards';
import { Role } from './auth.service';
import { CartPage } from './cart-page';
import { MenuPage } from './menu-page';
import { OrderStatusPage } from './order-status-page';
import { ScanPrompt } from './scan-prompt';

// Staff screens are loaded only when opened, so guests don't download them.
const staffPage = (path: string, role: Role, heading: string): Route => ({
  path,
  loadComponent: () => import('./staff-page').then((m) => m.StaffPage),
  canActivate: [authGuard, roleGuard(role)],
  data: { heading },
});

export const routes: Routes = [
  { path: 't/:qrToken/cart', component: CartPage },
  { path: 't/:qrToken', component: MenuPage },
  { path: 'orders/:id', component: OrderStatusPage }, // ?t=<trackingToken>
  { path: 'login', loadComponent: () => import('./login-page').then((m) => m.LoginPage) },
  {
    path: 'r/kitchen',
    loadComponent: () => import('./kitchen-board').then((m) => m.KitchenBoard),
    canActivate: [authGuard, roleGuard('kitchen')],
  },
  {
    path: 'r/waiter',
    loadComponent: () => import('./waiter-board').then((m) => m.WaiterBoard),
    canActivate: [authGuard, roleGuard('waiter')],
  },
  staffPage('r/menu', 'manager', 'Menu management'),
  staffPage('admin', 'platform_admin', 'Platform admin'),
  { path: '**', component: ScanPrompt },
];
