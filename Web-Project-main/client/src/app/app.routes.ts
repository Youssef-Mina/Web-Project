import { Route, Routes } from '@angular/router';
import { authGuard, roleGuard } from './auth.guards';
import { CartPage } from './cart-page';
import { MenuPage } from './menu-page';
import { OrderStatusPage } from './order-status-page';
import { ScanPrompt } from './scan-prompt';

// Staff screens are loaded only when opened, so guests don't download them.
const comingSoon = (path: string, heading: string): Route => ({
  path,
  loadComponent: () => import('./coming-soon-page').then((m) => m.ComingSoonPage),
  data: { heading },
});

const dishForm = (path: string): Route => ({
  path,
  loadComponent: () => import('./dish-form-page').then((m) => m.DishFormPage),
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
  {
    path: 'r', // the manager's pages, inside the side menu
    loadComponent: () => import('./manager-shell').then((m) => m.ManagerShell),
    canActivate: [authGuard, roleGuard('manager')],
    children: [
      {
        path: 'menu',
        loadComponent: () => import('./menu-manage-page').then((m) => m.MenuManagePage),
      },
      dishForm('menu/dishes/new'),
      dishForm('menu/dishes/:dishId'),
      comingSoon('tables', 'Tables & QR'),
      comingSoon('staff', 'Staff'),
      { path: '', pathMatch: 'full', redirectTo: 'menu' },
    ],
  },
  {
    path: 'admin',
    loadComponent: () => import('./staff-page').then((m) => m.StaffPage),
    canActivate: [authGuard, roleGuard('platform_admin')],
    data: { heading: 'Platform admin' },
  },
  { path: '**', component: ScanPrompt },
];
