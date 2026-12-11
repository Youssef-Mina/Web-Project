// OpenAPI components shared by every path: schemas, reusable error responses, parameters.
// Read by swagger-jsdoc (see openapi.js). Field names and rules are copied from src/models and src/routes.

/**
 * @openapi
 * components:
 *   securitySchemes:
 *     cookieAuth:
 *       type: apiKey
 *       in: cookie
 *       name: token
 *       description: >
 *         Staff session: a signed JWT in the httpOnly cookie `token`, set by `POST /auth/login`
 *         (8 hours, SameSite=Lax, `Secure` in production). The server loads the user on every
 *         request, so a deactivated account or a password change ends old sessions at once.
 *         Swagger UI cannot set a cookie itself: log in with `POST /auth/login` here first, then the
 *         browser sends the cookie on "Try it out" (same origin). Write requests that carry an
 *         `Origin` header must come from this site (CSRF defence), otherwise 403.
 *
 *   parameters:
 *     IdPath:
 *       name: id
 *       in: path
 *       required: true
 *       description: MongoDB ObjectId (24 hex characters). An invalid id is answered like a missing record (404).
 *       schema: { type: string, pattern: '^[a-f0-9]{24}$' }
 *     OrderPage:
 *       name: page
 *       in: query
 *       schema: { type: integer, minimum: 1, maximum: 10000, default: 1 }
 *     OrderLimit:
 *       name: limit
 *       in: query
 *       description: Rows per page (above 50 is capped at 50).
 *       schema: { type: integer, minimum: 1, maximum: 50, default: 20 }
 *     OrderStatusFilter:
 *       name: status
 *       in: query
 *       description: Comma list of order statuses.
 *       example: paid,preparing
 *       schema: { type: string }
 *     OrderFrom:
 *       name: from
 *       in: query
 *       description: First Cairo day to include (YYYY-MM-DD), by the time the order was placed.
 *       schema: { type: string, format: date }
 *     OrderTo:
 *       name: to
 *       in: query
 *       description: Last Cairo day to include (YYYY-MM-DD).
 *       schema: { type: string, format: date }
 *     OrderMinTotal:
 *       name: minTotal
 *       in: query
 *       description: Minimum total in EGP, e.g. `70` or `70.50`.
 *       schema: { type: string }
 *     OrderMaxTotal:
 *       name: maxTotal
 *       in: query
 *       description: Maximum total in EGP, e.g. `70` or `70.50`.
 *       schema: { type: string }
 *     OrderSearch:
 *       name: q
 *       in: query
 *       description: Start of the 4-character order short code (1 to 4 characters).
 *       schema: { type: string, maxLength: 4 }
 *     OrderSort:
 *       name: sort
 *       in: query
 *       schema: { type: string, enum: [newest, oldest, total], default: newest }
 *     RangeFrom:
 *       name: from
 *       in: query
 *       required: true
 *       description: First Cairo day (YYYY-MM-DD). The range is at most 366 days, both ends included.
 *       schema: { type: string, format: date }
 *     RangeTo:
 *       name: to
 *       in: query
 *       required: true
 *       description: Last Cairo day (YYYY-MM-DD).
 *       schema: { type: string, format: date }
 *
 *   responses:
 *     BadRequest:
 *       description: Input failed validation (also malformed JSON or an invalid id).
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/Error' }
 *           example: { error: name is required }
 *     Unauthorized:
 *       description: No valid session cookie (not logged in, expired, or the account was deactivated).
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/Error' }
 *           example: { error: Please log in }
 *     Forbidden:
 *       description: Logged in, but the role is not allowed here, or the request came from another origin.
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/Error' }
 *           example: { error: You don't have access to this }
 *     NotFound:
 *       description: No such record, or it belongs to another restaurant (never revealed).
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/Error' }
 *           example: { error: Not found }
 *     Conflict:
 *       description: The request conflicts with the current state (duplicate, wrong status, plan limit, ...).
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/Error' }
 *     TooManyRequests:
 *       description: Rate limit reached (15-minute window). See the `RateLimit` response headers.
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/Error' }
 *           example: { error: Too many requests. Please wait a few minutes and try again }
 *     CsvFile:
 *       description: >
 *         A CSV file for Excel (UTF-8 with BOM, CRLF lines, formula-safe cells), at most 10,000 rows.
 *         The header `X-Export-Truncated: true` is set when there were more matches.
 *       headers:
 *         Content-Disposition:
 *           schema: { type: string }
 *           description: attachment with the file name
 *         X-Export-Truncated:
 *           schema: { type: string, example: 'true' }
 *       content:
 *         text/csv:
 *           schema: { type: string, format: binary }
 *
 *   schemas:
 *     Error:
 *       type: object
 *       required: [error]
 *       properties:
 *         error: { type: string, description: Clear message for the user. }
 *     ItemsError:
 *       type: object
 *       required: [error, code, items]
 *       properties:
 *         error: { type: string }
 *         code: { type: string, enum: [UNKNOWN_ITEMS, ITEMS_UNAVAILABLE] }
 *         items:
 *           type: array
 *           items:
 *             type: object
 *             properties:
 *               id: { type: string }
 *               name: { type: string, description: Not present for UNKNOWN_ITEMS. }
 *     PlanLimitError:
 *       type: object
 *       required: [error, code]
 *       properties:
 *         error: { type: string }
 *         code: { type: string, enum: [PLAN_LIMIT] }
 *     ObjectId:
 *       type: string
 *       pattern: '^[a-f0-9]{24}$'
 *     Piastres:
 *       type: integer
 *       minimum: 0
 *       description: Money as whole piastres (EGP x 100). 8550 = 85.50 EGP. Never a decimal.
 *     OrderStatus:
 *       type: string
 *       enum: [pending_payment, payment_failed, paid, preparing, ready, served, refunded, expired]
 *     Role:
 *       type: string
 *       enum: [platform_admin, manager, kitchen, waiter]
 *     OrderLine:
 *       type: object
 *       properties:
 *         menuItemId: { $ref: '#/components/schemas/ObjectId' }
 *         name: { type: string, description: Copied at order time. }
 *         unitPricePiastres: { $ref: '#/components/schemas/Piastres' }
 *         qty: { type: integer, minimum: 1, maximum: 20 }
 *         lineTotalPiastres: { $ref: '#/components/schemas/Piastres' }
 *     StatusHistoryEntry:
 *       type: object
 *       properties:
 *         status: { $ref: '#/components/schemas/OrderStatus' }
 *         at: { type: string, format: date-time }
 *         byUserId: { $ref: '#/components/schemas/ObjectId' }
 *     Order:
 *       description: >
 *         An order as staff see it. `trackingToken`, `clientRequestId` and `paymobClientSecret`
 *         are never included.
 *       type: object
 *       properties:
 *         _id: { $ref: '#/components/schemas/ObjectId' }
 *         restaurantId: { $ref: '#/components/schemas/ObjectId' }
 *         tableId: { $ref: '#/components/schemas/ObjectId' }
 *         tableNumber: { type: string }
 *         shortCode: { type: string, pattern: '^[A-Z2-9]{4}$', example: Y4P5 }
 *         day: { type: string, format: date, description: Cairo day the order was placed. }
 *         items: { type: array, items: { $ref: '#/components/schemas/OrderLine' } }
 *         note: { type: string, maxLength: 200 }
 *         totalPiastres: { $ref: '#/components/schemas/Piastres' }
 *         status: { $ref: '#/components/schemas/OrderStatus' }
 *         paymobOrderId: { type: string }
 *         paymentAttempts:
 *           type: array
 *           items:
 *             type: object
 *             properties:
 *               reference: { type: string }
 *               paymobOrderId: { type: string }
 *               createdAt: { type: string, format: date-time }
 *         paidAt: { type: string, format: date-time }
 *         expiredAt: { type: string, format: date-time }
 *         statusHistory: { type: array, items: { $ref: '#/components/schemas/StatusHistoryEntry' } }
 *         createdAt: { type: string, format: date-time }
 *         updatedAt: { type: string, format: date-time }
 *     OrderListRow:
 *       type: object
 *       description: One row of an orders page. No tracking token, request id or Paymob fields.
 *       properties:
 *         _id: { $ref: '#/components/schemas/ObjectId' }
 *         restaurantId: { $ref: '#/components/schemas/ObjectId' }
 *         tableNumber: { type: string }
 *         shortCode: { type: string }
 *         day: { type: string, format: date }
 *         items: { type: array, items: { $ref: '#/components/schemas/OrderLine' } }
 *         note: { type: string }
 *         totalPiastres: { $ref: '#/components/schemas/Piastres' }
 *         status: { $ref: '#/components/schemas/OrderStatus' }
 *         paidAt: { type: string, format: date-time }
 *         createdAt: { type: string, format: date-time }
 *         updatedAt: { type: string, format: date-time }
 *     OrderPage:
 *       type: object
 *       properties:
 *         items: { type: array, items: { $ref: '#/components/schemas/OrderListRow' } }
 *         page: { type: integer }
 *         limit: { type: integer }
 *         total: { type: integer }
 *         pages: { type: integer }
 *     Category:
 *       type: object
 *       properties:
 *         _id: { $ref: '#/components/schemas/ObjectId' }
 *         restaurantId: { $ref: '#/components/schemas/ObjectId' }
 *         name: { type: string, maxLength: 50 }
 *         sortOrder: { type: integer, minimum: 0, maximum: 10000 }
 *         active: { type: boolean, description: false = hidden from guests (nothing is hard-deleted). }
 *         createdAt: { type: string, format: date-time }
 *         updatedAt: { type: string, format: date-time }
 *     MenuItem:
 *       type: object
 *       properties:
 *         _id: { $ref: '#/components/schemas/ObjectId' }
 *         restaurantId: { $ref: '#/components/schemas/ObjectId' }
 *         categoryId: { $ref: '#/components/schemas/ObjectId' }
 *         name: { type: string, maxLength: 80 }
 *         description: { type: string, maxLength: 300 }
 *         pricePiastres: { $ref: '#/components/schemas/Piastres' }
 *         isAvailable: { type: boolean, description: false = sold out (guests see it greyed). }
 *         active: { type: boolean, description: false = off the menu. }
 *         sortOrder: { type: integer }
 *         imageUrl: { type: string, description: 'Cloudinary URL, empty when there is no photo.' }
 *         imagePublicId: { type: string }
 *         createdAt: { type: string, format: date-time }
 *         updatedAt: { type: string, format: date-time }
 *     Table:
 *       type: object
 *       properties:
 *         _id: { $ref: '#/components/schemas/ObjectId' }
 *         restaurantId: { $ref: '#/components/schemas/ObjectId' }
 *         number: { type: string, maxLength: 10, example: '7' }
 *         qrToken: { type: string, description: Random 24-character token inside the QR code. }
 *         active: { type: boolean }
 *         createdAt: { type: string, format: date-time }
 *         updatedAt: { type: string, format: date-time }
 *     User:
 *       type: object
 *       description: A staff account. The password hash is never returned.
 *       properties:
 *         _id: { $ref: '#/components/schemas/ObjectId' }
 *         restaurantId: { type: string, nullable: true, description: null only for platform_admin. }
 *         name: { type: string }
 *         email: { type: string, format: email }
 *         role: { $ref: '#/components/schemas/Role' }
 *         active: { type: boolean }
 *         createdAt: { type: string, format: date-time }
 *         updatedAt: { type: string, format: date-time }
 *     Session:
 *       type: object
 *       properties:
 *         user: { $ref: '#/components/schemas/User' }
 *         restaurant:
 *           type: object
 *           nullable: true
 *           description: The user's restaurant, null for platform_admin.
 *           properties:
 *             name: { type: string }
 *     Plan:
 *       type: object
 *       properties:
 *         _id: { $ref: '#/components/schemas/ObjectId' }
 *         name: { type: string, maxLength: 40 }
 *         pricePiastresPerMonth: { $ref: '#/components/schemas/Piastres' }
 *         maxTables: { type: integer, nullable: true, description: null = unlimited. }
 *         maxManagers: { type: integer, nullable: true, description: null = unlimited. }
 *         features: { type: array, maxItems: 10, items: { type: string, maxLength: 80 } }
 *         restaurantCount: { type: integer, description: Restaurants whose subscription uses this plan. }
 *         createdAt: { type: string, format: date-time }
 *         updatedAt: { type: string, format: date-time }
 *     Subscription:
 *       type: object
 *       properties:
 *         _id: { $ref: '#/components/schemas/ObjectId' }
 *         restaurantId: { $ref: '#/components/schemas/ObjectId' }
 *         planId: { type: string, nullable: true }
 *         plan: { type: string, description: 'The plan''s name, copied here.' }
 *         pricePiastresPerMonth: { $ref: '#/components/schemas/Piastres' }
 *         status: { type: string, enum: [trial, active, past_due, suspended] }
 *         currentPeriodEnd: { type: string, format: date-time }
 *         createdAt: { type: string, format: date-time }
 *         updatedAt: { type: string, format: date-time }
 *     Restaurant:
 *       type: object
 *       properties:
 *         _id: { $ref: '#/components/schemas/ObjectId' }
 *         name: { type: string }
 *         slug: { type: string, pattern: '^[a-z0-9-]+$', example: nile-cafe }
 *         status: { type: string, enum: [active, suspended] }
 *         currency: { type: string, enum: [EGP] }
 *         subscription: { allOf: [{ $ref: '#/components/schemas/Subscription' }], nullable: true }
 *         createdAt: { type: string, format: date-time }
 *         updatedAt: { type: string, format: date-time }
 *     Payment:
 *       type: object
 *       description: One successful Paymob payment, or one that needs a refund.
 *       properties:
 *         _id: { $ref: '#/components/schemas/ObjectId' }
 *         orderCode: { type: string, nullable: true, description: The order's short code. }
 *         restaurant:
 *           type: object
 *           nullable: true
 *           properties:
 *             _id: { $ref: '#/components/schemas/ObjectId' }
 *             name: { type: string }
 *         amountPiastres: { $ref: '#/components/schemas/Piastres' }
 *         needsRefund: { type: boolean }
 *         reason: { type: string, nullable: true, enum: [Order had expired, Order was already paid, null] }
 *         refundNote: { type: string, nullable: true }
 *         refundedAt: { type: string, format: date-time, nullable: true }
 *         receivedAt: { type: string, format: date-time }
 */
