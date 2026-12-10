import { inject } from '@angular/core';
import { CanActivateFn, Route, Router, Routes } from '@angular/router';
import { authGuard, roleGuard } from './auth.guards';
import { CartPage } from './cart-page';
import { ItemPage } from './item-page';
import { MenuPage } from './menu-page';
import { OrderStatusPage } from './order-status-page';
import { ScanPrompt } from './scan-prompt';
import { WelcomePage } from './welcome-page';
import { GuestShell } from './shells/guest-shell';

// Staff screens are loaded only when opened, so guests don't download them.
const dishForm = (path: string): Route => ({
  path,
  loadComponent: () => import('./dish-form-page').then((m) => m.DishFormPage),
});

const STAFF_AREAS = ['login', 'account', 'r', 'admin'];

/**
 * /LOGIN, /Login, /R/KITCHEN ... -> the lowercase staff route. Guest links (/t/<qrToken>, /orders/<id>)
 * are never touched: QR tokens and tracking tokens are case-sensitive. Query string and #fragment are kept.
 */
export const lowercaseStaffUrl: CanActivateFn = (_route, state) => {
  const [path, ...rest] = state.url.split(/(?=[?#])/);
  const first = path.split('/')[1]?.toLowerCase() ?? '';
  const lower = path.toLowerCase();
  if (!STAFF_AREAS.includes(first) || lower === path) return true; // show the scan prompt
  return inject(Router).parseUrl(lower + rest.join(''));
};

export const routes: Routes = [
  {
    path: '', // guest pages, inside the mobile shell
    component: GuestShell,
    children: [
      { path: 't/:qrToken/cart', component: CartPage },
      { path: 't/:qrToken/menu', component: MenuPage },
      { path: 't/:qrToken/item/:itemId', component: ItemPage },
      { path: 't/:qrToken', component: WelcomePage },
      { path: 'orders/:id/receipt', loadComponent: () => import('./receipt-page').then((m) => m.ReceiptPage) },
      { path: 'orders/:id', component: OrderStatusPage }, // ?t=<trackingToken>
    ],
  },
  { path: 'login', loadComponent: () => import('./login-page').then((m) => m.LoginPage) },
  {
    path: 'account', // any logged-in staff member: change their own password
    loadComponent: () => import('./account-page').then((m) => m.AccountPage),
    canActivate: [authGuard],
  },
  {
    path: 'r/kitchen',
    loadComponent: () => import('./kitchen-shell').then((m) => m.KitchenShell),
    canActivate: [authGuard, roleGuard('kitchen')],
    children: [
      { path: '', loadComponent: () => import('./kitchen-board').then((m) => m.KitchenBoard) },
    ],
  },
  {
    path: 'r/waiter',
    loadComponent: () => import('./kitchen-shell').then((m) => m.WaiterShell),
    canActivate: [authGuard, roleGuard('waiter')],
    children: [
      { path: '', loadComponent: () => import('./waiter-board').then((m) => m.WaiterBoard) },
    ],
  },
  {
    path: 'r/tables/print', // a page of its own: no side menu on paper
    loadComponent: () => import('./table-cards-page').then((m) => m.TableCardsPage),
    canActivate: [authGuard, roleGuard('manager')],
  },
  {
    path: 'r', // the manager's pages, inside the side menu
    loadComponent: () => import('./manager-shell').then((m) => m.ManagerShell),
    canActivate: [authGuard, roleGuard('manager')],
    children: [
      {
        path: 'overview',
        loadComponent: () => import('./manager-overview-page').then((m) => m.ManagerOverviewPage),
      },
      {
        path: 'menu',
        loadComponent: () => import('./menu-manage-page').then((m) => m.MenuManagePage),
      },
      dishForm('menu/dishes/new'),
      dishForm('menu/dishes/:dishId'),
      {
        path: 'orders',
        loadComponent: () => import('./orders-page').then((m) => m.OrdersPage),
      },
      {
        path: 'tables',
        loadComponent: () => import('./tables-page').then((m) => m.TablesPage),
      },
      {
        path: 'staff',
        loadComponent: () => import('./staff-manage-page').then((m) => m.StaffManagePage),
      },
      { path: '', pathMatch: 'full', redirectTo: 'overview' },
    ],
  },
  {
    path: 'admin', // the platform admin's pages, inside the same side menu
    loadComponent: () => import('./admin-shell').then((m) => m.AdminShell),
    canActivate: [authGuard, roleGuard('platform_admin')],
    children: [
      {
        path: 'dashboard',
        loadComponent: () => import('./admin-dashboard-page').then((m) => m.AdminDashboardPage),
      },
      {
        path: 'orders',
        data: { admin: true },
        loadComponent: () => import('./orders-page').then((m) => m.OrdersPage),
      },
      {
        path: 'restaurants',
        loadComponent: () => import('./admin-restaurants-page').then((m) => m.AdminRestaurantsPage),
      },
      {
        path: 'subscriptions',
        loadComponent: () =>
          import('./admin-subscriptions-page').then((m) => m.AdminSubscriptionsPage),
      },
      {
        path: 'refunds',
        loadComponent: () => import('./admin-refunds-page').then((m) => m.AdminRefundsPage),
      },
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
    ],
  },
  { path: '**', component: ScanPrompt, canActivate: [lowercaseStaffUrl] },
];
