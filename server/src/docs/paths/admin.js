// OpenAPI paths: /admin/* (role: platform_admin only, across every restaurant).
// Source of truth for behaviour: src/routes/admin.js and adminAnalytics.js.

/**
 * @openapi
 * /admin/restaurants:
 *   get:
 *     tags: [Admin - restaurants]
 *     summary: List every restaurant with its subscription
 *     description: '**Role:** platform_admin. Sorted by name.'
 *     security: [{ cookieAuth: [] }]
 *     responses:
 *       200:
 *         description: The restaurants.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 restaurants: { type: array, items: { $ref: '#/components/schemas/Restaurant' } }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *   post:
 *     tags: [Admin - restaurants]
 *     summary: Create a restaurant (with a 14-day trial subscription)
 *     description: '**Role:** platform_admin. The subscription starts on the Starter plan when it exists.'
 *     security: [{ cookieAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, slug]
 *             properties:
 *               name: { type: string, maxLength: 80 }
 *               slug: { type: string, maxLength: 60, pattern: '^[a-z0-9-]+$' }
 *               status: { type: string, enum: [active, suspended] }
 *     responses:
 *       201:
 *         description: Created.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 restaurant: { $ref: '#/components/schemas/Restaurant' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       409:
 *         description: That slug is already used by another restaurant.
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *
 * /admin/restaurants/export.csv:
 *   get:
 *     tags: [Admin - restaurants]
 *     summary: Export restaurants as CSV
 *     description: >
 *       **Role:** platform_admin. The same status filter and search as the Restaurants page.
 *       Rate limit: 30 exports per account per 15 minutes.
 *     security: [{ cookieAuth: [] }]
 *     parameters:
 *       - name: status
 *         in: query
 *         schema: { type: string, enum: [Live, Past due, Suspended] }
 *       - name: q
 *         in: query
 *         description: Part of the name or slug (at most 80 characters).
 *         schema: { type: string, maxLength: 80 }
 *     responses:
 *       200: { $ref: '#/components/responses/CsvFile' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       429: { $ref: '#/components/responses/TooManyRequests' }
 *
 * /admin/restaurants/{id}:
 *   patch:
 *     tags: [Admin - restaurants]
 *     summary: Rename, change the slug of, or suspend a restaurant
 *     description: '**Role:** platform_admin. Send at least one field. A suspended restaurant keeps its menu visible but takes no orders.'
 *     security: [{ cookieAuth: [] }]
 *     parameters:
 *       - { $ref: '#/components/parameters/IdPath' }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name: { type: string, maxLength: 80 }
 *               slug: { type: string, maxLength: 60, pattern: '^[a-z0-9-]+$' }
 *               status: { type: string, enum: [active, suspended] }
 *     responses:
 *       200:
 *         description: The updated restaurant.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 restaurant: { $ref: '#/components/schemas/Restaurant' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { $ref: '#/components/responses/NotFound' }
 *       409:
 *         description: That slug is already used by another restaurant.
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *
 * /admin/restaurants/{id}/managers:
 *   post:
 *     tags: [Admin - restaurants]
 *     summary: Create a restaurant's manager account
 *     description: >
 *       **Role:** platform_admin. The password is temporary: the admin hands it over and the manager changes it.
 *       Counts against the plan's `maxManagers` (only active managers count).
 *     security: [{ cookieAuth: [] }]
 *     parameters:
 *       - { $ref: '#/components/parameters/IdPath' }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, email, password]
 *             properties:
 *               name: { type: string, maxLength: 80 }
 *               email: { type: string, format: email }
 *               password: { type: string, format: password, minLength: 8, maxLength: 72 }
 *     responses:
 *       201:
 *         description: Created.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 user: { $ref: '#/components/schemas/User' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { $ref: '#/components/responses/NotFound' }
 *       409:
 *         description: 'The email is already used, or the plan''s manager limit is reached (`code: PLAN_LIMIT`).'
 *         content:
 *           application/json:
 *             schema:
 *               oneOf:
 *                 - { $ref: '#/components/schemas/Error' }
 *                 - { $ref: '#/components/schemas/PlanLimitError' }
 *
 * /admin/restaurants/{id}/users:
 *   get:
 *     tags: [Admin - restaurants]
 *     summary: List a restaurant's accounts
 *     description: '**Role:** platform_admin. So the admin can pick whose password to reset.'
 *     security: [{ cookieAuth: [] }]
 *     parameters:
 *       - { $ref: '#/components/parameters/IdPath' }
 *     responses:
 *       200:
 *         description: The users, by name.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 users: { type: array, items: { $ref: '#/components/schemas/User' } }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { $ref: '#/components/responses/NotFound' }
 *
 * /admin/users/{id}:
 *   patch:
 *     tags: [Admin - restaurants]
 *     summary: Reset a staff password or switch an account on/off
 *     description: >
 *       **Role:** platform_admin. Restaurant staff only (a platform_admin id is a 404). Either change ends
 *       every session of that user. Switching a manager back on must fit the plan's manager limit.
 *     security: [{ cookieAuth: [] }]
 *     parameters:
 *       - { $ref: '#/components/parameters/IdPath' }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               password: { type: string, format: password, minLength: 8, maxLength: 72 }
 *               active: { type: boolean }
 *     responses:
 *       200:
 *         description: The updated user.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 user: { $ref: '#/components/schemas/User' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { $ref: '#/components/responses/NotFound' }
 *       409:
 *         description: 'The plan''s manager limit is reached (`code: PLAN_LIMIT`).'
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PlanLimitError' }
 *
 * /admin/payments/summary:
 *   get:
 *     tags: [Admin - payments]
 *     summary: How many payments need a refund
 *     description: '**Role:** platform_admin.'
 *     security: [{ cookieAuth: [] }]
 *     responses:
 *       200:
 *         description: The count.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 needsRefund: { type: integer }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *
 * /admin/payments:
 *   get:
 *     tags: [Admin - payments]
 *     summary: List payments (successful ones, or only those needing a refund)
 *     description: '**Role:** platform_admin. Newest first, at most 200.'
 *     security: [{ cookieAuth: [] }]
 *     parameters:
 *       - name: needsRefund
 *         in: query
 *         description: Only `true` is allowed; it lists just the payments flagged for refund.
 *         schema: { type: string, enum: ['true'] }
 *     responses:
 *       200:
 *         description: The payments.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 payments: { type: array, items: { $ref: '#/components/schemas/Payment' } }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *
 * /admin/payments/{id}:
 *   patch:
 *     tags: [Admin - payments]
 *     summary: Mark a payment as refunded
 *     description: >
 *       **Role:** platform_admin. Done after refunding in the Paymob dashboard. One atomic update on
 *       `needsRefund: true`, so it can only happen once. Records who and when.
 *     security: [{ cookieAuth: [] }]
 *     parameters:
 *       - { $ref: '#/components/parameters/IdPath' }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [needsRefund, refundNote]
 *             properties:
 *               needsRefund: { type: boolean, enum: [false] }
 *               refundNote: { type: string, maxLength: 200 }
 *     responses:
 *       200:
 *         description: The updated payment.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 payment: { $ref: '#/components/schemas/Payment' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { $ref: '#/components/responses/NotFound' }
 *       409:
 *         description: This payment doesn't need a refund (already marked).
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *
 * /admin/orders:
 *   get:
 *     tags: [Admin - orders]
 *     summary: Orders of every restaurant (paged, filtered)
 *     description: '**Role:** platform_admin. Unknown query parameters are a 400.'
 *     security: [{ cookieAuth: [] }]
 *     parameters:
 *       - { $ref: '#/components/parameters/OrderPage' }
 *       - { $ref: '#/components/parameters/OrderLimit' }
 *       - name: restaurantId
 *         in: query
 *         description: Only this restaurant.
 *         schema: { type: string, pattern: '^[a-f0-9]{24}$' }
 *       - { $ref: '#/components/parameters/OrderStatusFilter' }
 *       - { $ref: '#/components/parameters/OrderFrom' }
 *       - { $ref: '#/components/parameters/OrderTo' }
 *       - { $ref: '#/components/parameters/OrderMinTotal' }
 *       - { $ref: '#/components/parameters/OrderMaxTotal' }
 *       - { $ref: '#/components/parameters/OrderSearch' }
 *       - { $ref: '#/components/parameters/OrderSort' }
 *     responses:
 *       200:
 *         description: One page of orders.
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/OrderPage' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *
 * /admin/orders/export.csv:
 *   get:
 *     tags: [Admin - orders]
 *     summary: Export orders of every restaurant as CSV
 *     description: >
 *       **Role:** platform_admin. The same filters as the orders page; up to 10,000 rows. The file has a
 *       Restaurant column. Rate limit: 30 exports per account per 15 minutes.
 *     security: [{ cookieAuth: [] }]
 *     parameters:
 *       - name: restaurantId
 *         in: query
 *         schema: { type: string, pattern: '^[a-f0-9]{24}$' }
 *       - { $ref: '#/components/parameters/OrderStatusFilter' }
 *       - { $ref: '#/components/parameters/OrderFrom' }
 *       - { $ref: '#/components/parameters/OrderTo' }
 *       - { $ref: '#/components/parameters/OrderMinTotal' }
 *       - { $ref: '#/components/parameters/OrderMaxTotal' }
 *       - { $ref: '#/components/parameters/OrderSearch' }
 *       - { $ref: '#/components/parameters/OrderSort' }
 *     responses:
 *       200: { $ref: '#/components/responses/CsvFile' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       429: { $ref: '#/components/responses/TooManyRequests' }
 *
 * /admin/subscriptions:
 *   get:
 *     tags: [Admin - subscriptions]
 *     summary: List every restaurant's subscription
 *     description: '**Role:** platform_admin. Soonest renewal first. Platform subscriptions are a separate payment stream from meal payments.'
 *     security: [{ cookieAuth: [] }]
 *     responses:
 *       200:
 *         description: The subscriptions, each with its restaurant (null if the restaurant is gone).
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 subscriptions:
 *                   type: array
 *                   items:
 *                     allOf:
 *                       - { $ref: '#/components/schemas/Subscription' }
 *                       - type: object
 *                         properties:
 *                           restaurant:
 *                             type: object
 *                             nullable: true
 *                             properties:
 *                               name: { type: string }
 *                               slug: { type: string }
 *                               status: { type: string, enum: [active, suspended] }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *
 * /admin/subscriptions/{id}:
 *   patch:
 *     tags: [Admin - subscriptions]
 *     summary: Change a subscription's plan, price, status or renewal date
 *     description: >
 *       **Role:** platform_admin. Send at least one field. Changing `planId` also copies the plan's name; the price
 *       becomes the plan's unless `pricePiastresPerMonth` is sent too. A plan the restaurant already outgrows
 *       (more active tables or managers than it allows) is a 409. The `plan` name cannot be sent directly.
 *     security: [{ cookieAuth: [] }]
 *     parameters:
 *       - { $ref: '#/components/parameters/IdPath' }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               planId: { $ref: '#/components/schemas/ObjectId' }
 *               pricePiastresPerMonth: { $ref: '#/components/schemas/Piastres' }
 *               status: { type: string, enum: [trial, active, past_due, suspended] }
 *               currentPeriodEnd: { type: string, format: date-time }
 *     responses:
 *       200:
 *         description: The updated subscription.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 subscription: { $ref: '#/components/schemas/Subscription' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404:
 *         description: Subscription or plan not found.
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       409:
 *         description: 'The restaurant already passes the new plan''s limits (`code: PLAN_LIMIT`).'
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/PlanLimitError' }
 *
 * /admin/plans:
 *   get:
 *     tags: [Admin - plans]
 *     summary: List subscription plans
 *     description: '**Role:** platform_admin. Cheapest first. Plans are never deleted.'
 *     security: [{ cookieAuth: [] }]
 *     responses:
 *       200:
 *         description: The plans with how many restaurants use each.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 plans: { type: array, items: { $ref: '#/components/schemas/Plan' } }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *   post:
 *     tags: [Admin - plans]
 *     summary: Create a plan
 *     description: '**Role:** platform_admin. `maxTables` / `maxManagers` of `null` (or left out) mean unlimited.'
 *     security: [{ cookieAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, pricePiastresPerMonth]
 *             properties:
 *               name: { type: string, maxLength: 40 }
 *               pricePiastresPerMonth: { $ref: '#/components/schemas/Piastres' }
 *               maxTables: { type: integer, nullable: true, minimum: 1, maximum: 1000 }
 *               maxManagers: { type: integer, nullable: true, minimum: 1, maximum: 100 }
 *               features: { type: array, maxItems: 10, items: { type: string, maxLength: 80 } }
 *     responses:
 *       201:
 *         description: Created.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 plan: { $ref: '#/components/schemas/Plan' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       409:
 *         description: A plan with that name already exists (names compare without regard to capitals).
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *
 * /admin/plans/{id}:
 *   patch:
 *     tags: [Admin - plans]
 *     summary: Edit a plan
 *     description: >
 *       **Role:** platform_admin. Send at least one field. A new price applies to restaurants that move onto the
 *       plan from now on. A rename updates the plan name on its subscriptions. Lower limits do not switch anything
 *       off; they are checked the next time a restaurant adds a table or manager.
 *     security: [{ cookieAuth: [] }]
 *     parameters:
 *       - { $ref: '#/components/parameters/IdPath' }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name: { type: string, maxLength: 40 }
 *               pricePiastresPerMonth: { $ref: '#/components/schemas/Piastres' }
 *               maxTables: { type: integer, nullable: true, minimum: 1, maximum: 1000 }
 *               maxManagers: { type: integer, nullable: true, minimum: 1, maximum: 100 }
 *               features: { type: array, maxItems: 10, items: { type: string, maxLength: 80 } }
 *     responses:
 *       200:
 *         description: The updated plan.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 plan: { $ref: '#/components/schemas/Plan' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { $ref: '#/components/responses/NotFound' }
 *       409:
 *         description: A plan with that name already exists.
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *
 * /admin/analytics/summary:
 *   get:
 *     tags: [Admin - analytics]
 *     summary: Month summary against the month before
 *     description: >
 *       **Role:** platform_admin. Cairo months; money in piastres. Sales are orders that reached `paid`
 *       (paid, preparing, ready, served), counted on the day they were paid.
 *     security: [{ cookieAuth: [] }]
 *     parameters:
 *       - name: month
 *         in: query
 *         description: YYYY-MM; the current Cairo month when left out.
 *         schema: { type: string, pattern: '^\d{4}-\d{2}$' }
 *     responses:
 *       200:
 *         description: Figures for the month and the month before, with % change (null when there is nothing to compare with).
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 timeZone: { type: string, example: Africa/Cairo }
 *                 month: { $ref: '#/components/schemas/MonthFigures' }
 *                 previousMonth: { $ref: '#/components/schemas/MonthFigures' }
 *                 changePercent:
 *                   type: object
 *                   description: Same keys as the month figures (without `month`); a number, or null.
 *                   additionalProperties: { type: number, nullable: true }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *
 * /admin/analytics/daily-sales:
 *   get:
 *     tags: [Admin - analytics]
 *     summary: Sales and paid orders per day
 *     description: '**Role:** platform_admin. Days without sales are 0. Range of at most 366 days.'
 *     security: [{ cookieAuth: [] }]
 *     parameters:
 *       - { $ref: '#/components/parameters/RangeFrom' }
 *       - { $ref: '#/components/parameters/RangeTo' }
 *     responses:
 *       200:
 *         description: One entry per day.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 timeZone: { type: string }
 *                 from: { type: string, format: date }
 *                 to: { type: string, format: date }
 *                 days:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       day: { type: string, format: date }
 *                       salesPiastres: { $ref: '#/components/schemas/Piastres' }
 *                       paidOrders: { type: integer }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *
 * /admin/analytics/sales-by-restaurant:
 *   get:
 *     tags: [Admin - analytics]
 *     summary: Sales per restaurant, biggest first
 *     description: '**Role:** platform_admin. Restaurants without sales in the range are left out.'
 *     security: [{ cookieAuth: [] }]
 *     parameters:
 *       - { $ref: '#/components/parameters/RangeFrom' }
 *       - { $ref: '#/components/parameters/RangeTo' }
 *     responses:
 *       200:
 *         description: The restaurants.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 timeZone: { type: string }
 *                 from: { type: string, format: date }
 *                 to: { type: string, format: date }
 *                 restaurants:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       restaurantId: { $ref: '#/components/schemas/ObjectId' }
 *                       name: { type: string }
 *                       slug: { type: string, nullable: true }
 *                       salesPiastres: { $ref: '#/components/schemas/Piastres' }
 *                       paidOrders: { type: integer }
 *                       averageOrderPiastres: { $ref: '#/components/schemas/Piastres' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *
 * /admin/analytics/orders-by-status:
 *   get:
 *     tags: [Admin - analytics]
 *     summary: Orders placed in the range, per status
 *     description: '**Role:** platform_admin. Counts by the time the order was placed, unpaid ones included. Every status is listed.'
 *     security: [{ cookieAuth: [] }]
 *     parameters:
 *       - { $ref: '#/components/parameters/RangeFrom' }
 *       - { $ref: '#/components/parameters/RangeTo' }
 *     responses:
 *       200:
 *         description: Counts per status.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 timeZone: { type: string }
 *                 from: { type: string, format: date }
 *                 to: { type: string, format: date }
 *                 totalOrders: { type: integer }
 *                 statuses:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       status: { $ref: '#/components/schemas/OrderStatus' }
 *                       orders: { type: integer }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *
 * /admin/analytics/ratings:
 *   get:
 *     tags: [Admin - analytics]
 *     summary: Average guest rating per restaurant
 *     description: '**Role:** platform_admin. Ratings left in the range; best average first. Averages are rounded to one decimal.'
 *     security: [{ cookieAuth: [] }]
 *     parameters:
 *       - { $ref: '#/components/parameters/RangeFrom' }
 *       - { $ref: '#/components/parameters/RangeTo' }
 *     responses:
 *       200:
 *         description: The restaurants that were rated.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 from: { type: string, format: date }
 *                 to: { type: string, format: date }
 *                 restaurants:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       restaurantId: { $ref: '#/components/schemas/ObjectId' }
 *                       name: { type: string }
 *                       average: { type: number }
 *                       count: { type: integer }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *
 * components:
 *   schemas:
 *     MonthFigures:
 *       type: object
 *       properties:
 *         month: { type: string, example: 2026-12 }
 *         salesPiastres: { $ref: '#/components/schemas/Piastres' }
 *         paidOrders: { type: integer }
 *         averageOrderPiastres: { $ref: '#/components/schemas/Piastres' }
 *         activeRestaurants: { type: integer }
 *         subscriptionIncomePiastres: { $ref: '#/components/schemas/Piastres' }
 */
