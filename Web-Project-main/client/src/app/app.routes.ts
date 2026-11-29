import { Routes } from '@angular/router';
import { CartPage } from './cart-page';
import { MenuPage } from './menu-page';
import { ScanPrompt } from './scan-prompt';

export const routes: Routes = [
  { path: 't/:qrToken/cart', component: CartPage },
  { path: 't/:qrToken', component: MenuPage },
  { path: '**', component: ScanPrompt },
];
