// OpenAPI paths: login/session and the kitchen/waiter order board.
// Source of truth for behaviour: src/routes/auth.js and staff.js.

/**
 * @openapi
 * /auth/login:
 *   post:
 *     tags: [Auth]
 *     summary: Staff login
 *     description: >
 *       **Role:** none. Sets the httpOnly session cookie `token` (8 hours). Guests never log in.
 *       Rate limit: 10 failed attempts per address per 15 minutes (successful logins do not count).
 *     security: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, password]
 *             properties:
 *               email: { type: string, format: email }
 *               password: { type: string, format: password }
 *     responses:
 *       200:
 *         description: Logged in; the cookie is set.
 *         headers:
 *           Set-Cookie:
 *             schema: { type: string }
 *             description: token=<JWT>; HttpOnly; SameSite=Lax
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Session' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401:
 *         description: Wrong email or password (same answer for an unknown email or a deactivated account).
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example: { error: Wrong email or password }
 *       429: { $ref: '#/components/responses/TooManyRequests' }
 *
 * /auth/me:
 *   get:
 *     tags: [Auth]
 *     summary: Who am I (current session)
 *     description: '**Role:** any logged-in staff (manager, kitchen, waiter, platform_admin).'
 *     security: [{ cookieAuth: [] }]
 *     responses:
 *       200:
 *         description: The logged-in user and their restaurant.
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Session' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *
 * /auth/me/password:
 *   put:
 *     tags: [Auth]
 *     summary: Change my own password
 *     description: >
 *       **Role:** any logged-in staff, own account only. Every other session of this user is ended; this one
 *       receives a fresh cookie. A wrong current password is 400 (not 401, which would mean "session ended").
 *       Rate limit: 10 wrong attempts per account per 15 minutes.
 *     security: [{ cookieAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [currentPassword, newPassword]
 *             properties:
 *               currentPassword: { type: string, format: password }
 *               newPassword: { type: string, format: password, minLength: 8, maxLength: 72 }
 *     responses:
 *       200:
 *         description: Password changed; a new cookie is set.
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Session' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       429: { $ref: '#/components/responses/TooManyRequests' }
 *
 * /auth/logout:
 *   post:
 *     tags: [Auth]
 *     summary: Log out (clears the cookie)
 *     description: '**Role:** none required.'
 *     security: []
 *     responses:
 *       200:
 *         description: Cookie cleared.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 ok: { type: boolean, example: true }
 *
 * /staff/orders:
 *   get:
 *     tags: [Staff board]
 *     summary: Orders of my restaurant (kitchen / waiter board)
 *     description: >
 *       **Role:** manager, kitchen, waiter. Always limited to the logged-in user's restaurant; newest first,
 *       at most 100.
 *     security: [{ cookieAuth: [] }]
 *     parameters:
 *       - name: status
 *         in: query
 *         description: Comma list of statuses, e.g. `paid,preparing`.
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: The orders.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 orders: { type: array, items: { $ref: '#/components/schemas/Order' } }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *
 * /staff/orders/{id}:
 *   get:
 *     tags: [Staff board]
 *     summary: One order of my restaurant
 *     description: '**Role:** manager, kitchen, waiter. Another restaurant''s order is a 404.'
 *     security: [{ cookieAuth: [] }]
 *     parameters:
 *       - { $ref: '#/components/parameters/IdPath' }
 *     responses:
 *       200:
 *         description: The order.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 order: { $ref: '#/components/schemas/Order' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { $ref: '#/components/responses/NotFound' }
 *
 * /staff/orders/{id}/status:
 *   patch:
 *     tags: [Staff board]
 *     summary: Move an order forward (Preparing, Ready, Served)
 *     description: >
 *       **Role:** `preparing` and `ready` - kitchen or manager; `served` - waiter or manager.
 *       Allowed moves: paid to preparing, preparing to ready, ready to served. One atomic update on the expected
 *       current status, so two people tapping at once cannot both win (the second gets 409). Staff cannot
 *       set any other status. Pushes a live update to the restaurant's staff and the guest.
 *     security: [{ cookieAuth: [] }]
 *     parameters:
 *       - { $ref: '#/components/parameters/IdPath' }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [status]
 *             properties:
 *               status: { type: string, enum: [preparing, ready, served] }
 *     responses:
 *       200:
 *         description: The updated order.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 order: { $ref: '#/components/schemas/Order' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403:
 *         description: This role may not make that move (for example a waiter marking an order preparing).
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       404: { $ref: '#/components/responses/NotFound' }
 *       409:
 *         description: The order is not in the status this move needs, or staff cannot set that status.
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
