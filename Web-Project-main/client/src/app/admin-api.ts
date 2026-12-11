import { Injectable, inject, signal } from '@angular/core';
import { AuthService, Role } from './auth.service';
import { LOAD_ERROR, SAVE_ERROR, apiRequest, jsonBody } from './manager-api';
import { OrderStatus } from './order-api';

// Shapes and requests of the routes in server/src/routes/admin.js.
export type RestaurantStatus = 'active' | 'suspended';
export type SubscriptionStatus = 'trial' | 'active' | 'past_due' | 'suspended';

export const SUBSCRIPTION_LABELS: Record<SubscriptionStatus, string> = {
  trial: 'Trial',
  active: 'Active',
  past_due: 'Past due',
  suspended: 'Suspended',
};

export interface Subscription {
  _id: string;
  /** The plan it is on; null for an old subscription the plans migration has not linked yet. */
  planId?: string | null;
  /** The plan's name. */
  plan: string;
  pricePiastresPerMonth: number;
  status: SubscriptionStatus;
  /** ISO date and time. */
  currentPeriodEnd: string;
}

export interface AdminRestaurant {
  _id: string;
  name: string;
  slug: string;
  status: RestaurantStatus;
  subscription: Subscription | null;
}

/** A row of the subscriptions list. restaurant is null if it no longer exists. */
export interface AdminSubscription extends Subscription {
  restaurantId: string | null;
  restaurant: Pick<AdminRestaurant, 'name' | 'slug' | 'status'> | null;
}

export interface AdminUser {
  _id: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
}

export interface NewManager {
  name: string;
  email: string;
  password: string;
}

/** A successful payment. needsRefund: the money was taken but couldn't pay for its order. */
export interface AdminPayment {
  _id: string;
  orderCode: string | null;
  restaurant: { _id: string; name: string } | null;
  amountPiastres: number;
  needsRefund: boolean;
  /** Why it needs a refund, in words; null if it doesn't. */
  reason: string | null;
  /** The note an admin left when marking it refunded. */
  refundNote: string | null;
  refundedAt: string | null;
  receivedAt: string;
}

export type SubscriptionChanges = Partial<Omit<Subscription, '_id' | 'plan' | 'planId'>> & { planId?: string };

/** A subscription plan (server/src/models/Plan.js). null limits mean unlimited. */
export interface Plan {
  _id: string;
  name: string;
  pricePiastresPerMonth: number;
  maxTables: number | null;
  maxManagers: number | null;
  features: string[];
  restaurantCount: number;
}

export type PlanFields = Omit<Plan, '_id' | 'restaurantCount'>;

// Analytics (server/src/routes/adminAnalytics.js). Money in piastres, days and months in Cairo time.
export interface MonthFigures {
  month: string;
  salesPiastres: number;
  paidOrders: number;
  averageOrderPiastres: number;
  /** Restaurants with at least one sale that month: shown as "Restaurants with sales". */
  activeRestaurants: number;
  subscriptionIncomePiastres: number;
}

export type SummaryField = Exclude<keyof MonthFigures, 'month'>;

export interface AnalyticsSummary {
  month: MonthFigures;
  previousMonth: MonthFigures;
  /** One decimal; null when last month was 0 and this month isn't. */
  changePercent: Record<SummaryField, number | null>;
}

export interface RestaurantRating {
  restaurantId: string;
  name: string;
  /** One decimal. */
  average: number;
  count: number;
}

export interface DailySale {
  day: string;
  salesPiastres: number;
  paidOrders: number;
}

export interface RestaurantSales {
  restaurantId: string;
  name: string;
  slug: string | null;
  salesPiastres: number;
  paidOrders: number;
  averageOrderPiastres: number;
}

export interface StatusCount {
  status: OrderStatus;
  orders: number;
}

/** Both days included, "YYYY-MM-DD". */
export interface DayRange {
  from: string;
  to: string;
}

const dayFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC', // the same day as the date field on the edit form
});
export const periodEndLabel = (iso: string) => dayFormat.format(new Date(iso));

const API = '/api/v1/admin';
const days = (range: DayRange) => new URLSearchParams({ from: range.from, to: range.to }).toString();

@Injectable({ providedIn: 'root' })
export class AdminApi {
  private readonly auth = inject(AuthService);

  restaurants() {
    return this.get<AdminRestaurant[]>('/restaurants', 'restaurants');
  }

  /** Starts with a trial subscription. */
  addRestaurant(fields: { name: string; slug: string }) {
    return this.save<AdminRestaurant>('POST', '/restaurants', fields, 'restaurant');
  }

  setRestaurantStatus(id: string, status: RestaurantStatus) {
    return this.save<AdminRestaurant>('PATCH', `/restaurants/${id}`, { status }, 'restaurant');
  }

  users(restaurantId: string) {
    return this.get<AdminUser[]>(`/restaurants/${restaurantId}/users`, 'users');
  }

  addManager(restaurantId: string, fields: NewManager) {
    const path = `/restaurants/${restaurantId}/managers`;
    return this.save<AdminUser>('POST', path, fields, 'user');
  }

  /** A new password or a deactivation signs the user out everywhere. */
  updateUser(id: string, fields: { password?: string; active?: boolean }) {
    return this.save<AdminUser>('PATCH', `/users/${id}`, fields, 'user');
  }

  /** Payments flagged needsRefund, for the menu badge; null until first loaded. */
  readonly needsRefund = signal<number | null>(null);

  /** Loads the count into needsRefund too. */
  async needsRefundCount() {
    const reply = await this.get<number>('/payments/summary', 'needsRefund');
    if (reply.ok) this.needsRefund.set(reply.data);
    return reply;
  }

  /** After refunding in Paymob. The note is kept with who marked it and when. */
  markRefunded(id: string, refundNote: string) {
    return this.save<AdminPayment>('PATCH', `/payments/${id}`, { needsRefund: false, refundNote }, 'payment');
  }

  payments(needsRefundOnly: boolean) {
    return this.get<AdminPayment[]>(`/payments${needsRefundOnly ? '?needsRefund=true' : ''}`, 'payments');
  }

  subscriptions() {
    return this.get<AdminSubscription[]>('/subscriptions', 'subscriptions');
  }

  plans() {
    return this.get<Plan[]>('/plans', 'plans');
  }

  addPlan(fields: PlanFields) {
    return this.save<Plan>('POST', '/plans', fields, 'plan');
  }

  updatePlan(id: string, fields: Partial<PlanFields>) {
    return this.save<Plan>('PATCH', `/plans/${id}`, fields, 'plan');
  }

  updateSubscription(id: string, changes: SubscriptionChanges) {
    return this.save<Subscription>('PATCH', `/subscriptions/${id}`, changes, 'subscription');
  }

  analyticsSummary(month: string) {
    return this.get<AnalyticsSummary>(`/analytics/summary?month=${month}`, null);
  }

  /** Every day of the range, 0 on days without sales. */
  dailySales(range: DayRange) {
    return this.get<DailySale[]>(`/analytics/daily-sales?${days(range)}`, 'days');
  }

  /** Biggest first; restaurants without sales are left out. */
  salesByRestaurant(range: DayRange) {
    return this.get<RestaurantSales[]>(`/analytics/sales-by-restaurant?${days(range)}`, 'restaurants');
  }

  /** Average stars per restaurant for ratings given in the range, best first. */
  ratingsByRestaurant(range: DayRange) {
    return this.get<RestaurantRating[]>(`/analytics/ratings?${days(range)}`, 'restaurants');
  }

  /** Orders placed in the range, every status listed. */
  ordersByStatus(range: DayRange) {
    return this.get<StatusCount[]>(`/analytics/orders-by-status?${days(range)}`, 'statuses');
  }

  private get<T>(path: string, key: string | null) {
    return apiRequest<T>(this.auth, API + path, {}, key, LOAD_ERROR);
  }

  private save<T>(method: string, path: string, body: unknown, key: string) {
    return apiRequest<T>(this.auth, API + path, jsonBody(method, body), key, SAVE_ERROR);
  }
}
