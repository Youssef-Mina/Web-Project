// OpenAPI paths: /manager/* (role: manager). Every query is limited to the logged-in manager's restaurant:
// restaurantId comes from the session, never from params, query or body; another restaurant's record is a 404.
// Source of truth for behaviour: src/routes/manager.js, managerTables.js, managerStaff.js.

/**
 * @openapi
 * /manager/orders:
 *   get:
 *     tags: [Manager]
 *     summary: Orders of my restaurant (paged, filtered)
 *     description: >
 *       **Role:** manager. Any `restaurantId` in the query is ignored. Unknown query parameters are a 400.
 *     security: [{ cookieAuth: [] }]
 *     parameters:
 *       - { $ref: '#/components/parameters/OrderPage' }
 *       - { $ref: '#/components/parameters/OrderLimit' }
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
 * /manager/orders/export.csv:
 *   get:
 *     tags: [Manager]
 *     summary: Export my restaurant's orders as CSV
 *     description: >
 *       **Role:** manager. The same filters as the orders page (`page` and `limit` are accepted and ignored);
 *       up to 10,000 rows. Rate limit: 30 exports per account per 15 minutes.
 *     security: [{ cookieAuth: [] }]
 *     parameters:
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
 * /manager/analytics:
 *   get:
 *     tags: [Manager]
 *     summary: Overview figures for my restaurant
 *     description: >
 *       **Role:** manager. Today's figures (Cairo day), orders per hour, last 7 days against the 7 before,
 *       and today's ratings. Takes no query parameters (any is a 400).
 *     security: [{ cookieAuth: [] }]
 *     responses:
 *       200:
 *         description: The figures. Money in piastres.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 timeZone: { type: string, example: Africa/Cairo }
 *                 day: { type: string, format: date }
 *                 todayRevenuePiastres: { $ref: '#/components/schemas/Piastres' }
 *                 paidOrdersToday: { type: integer }
 *                 ordersToday: { type: integer }
 *                 averageOrderPiastres: { $ref: '#/components/schemas/Piastres' }
 *                 liveOrders: { type: integer, description: Orders still in progress on the boards. }
 *                 ordersPerHour:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       hour: { type: integer, minimum: 0, maximum: 23 }
 *                       orders: { type: integer }
 *                 last7Days: { type: array, items: { $ref: '#/components/schemas/DayFigures' } }
 *                 last7DaysRevenuePiastres: { $ref: '#/components/schemas/Piastres' }
 *                 previous7DaysRevenuePiastres: { $ref: '#/components/schemas/Piastres' }
 *                 changePercent: { type: number, nullable: true, description: Null when the week before had no sales. }
 *                 ratings:
 *                   type: object
 *                   properties:
 *                     averageToday: { type: number, nullable: true }
 *                     countToday: { type: integer }
 *                     latest:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           stars: { type: integer }
 *                           comment: { type: string }
 *                           createdAt: { type: string, format: date-time }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *
 * /manager/categories:
 *   get:
 *     tags: [Manager - menu]
 *     summary: List my categories (including hidden ones)
 *     description: '**Role:** manager.'
 *     security: [{ cookieAuth: [] }]
 *     responses:
 *       200:
 *         description: Categories by sort order, then name.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 categories: { type: array, items: { $ref: '#/components/schemas/Category' } }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *   post:
 *     tags: [Manager - menu]
 *     summary: Create a category
 *     description: '**Role:** manager.'
 *     security: [{ cookieAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name]
 *             properties:
 *               name: { type: string, maxLength: 50 }
 *               sortOrder: { type: integer, minimum: 0, maximum: 10000 }
 *               active: { type: boolean }
 *     responses:
 *       201:
 *         description: Created.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 category: { $ref: '#/components/schemas/Category' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *
 * /manager/categories/{id}:
 *   patch:
 *     tags: [Manager - menu]
 *     summary: Rename, reorder, hide or show a category
 *     description: '**Role:** manager. Send at least one field. Nothing is hard-deleted: hide with `active: false`.'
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
 *               name: { type: string, maxLength: 50 }
 *               sortOrder: { type: integer, minimum: 0, maximum: 10000 }
 *               active: { type: boolean }
 *     responses:
 *       200:
 *         description: The updated category.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 category: { $ref: '#/components/schemas/Category' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { $ref: '#/components/responses/NotFound' }
 *
 * /manager/menu-items:
 *   get:
 *     tags: [Manager - menu]
 *     summary: List my menu items (including sold-out and hidden ones)
 *     description: '**Role:** manager.'
 *     security: [{ cookieAuth: [] }]
 *     parameters:
 *       - name: categoryId
 *         in: query
 *         description: Only this category (must be mine, otherwise 404).
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Items by sort order, then name.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 menuItems: { type: array, items: { $ref: '#/components/schemas/MenuItem' } }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { $ref: '#/components/responses/NotFound' }
 *   post:
 *     tags: [Manager - menu]
 *     summary: Create a menu item
 *     description: '**Role:** manager. The price is sent in EGP (`priceEgp`) and stored as whole piastres.'
 *     security: [{ cookieAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, categoryId, priceEgp]
 *             properties:
 *               name: { type: string, maxLength: 80 }
 *               description: { type: string, maxLength: 300 }
 *               categoryId: { $ref: '#/components/schemas/ObjectId' }
 *               priceEgp: { type: number, description: 'Price in EGP, at most 2 decimals.', example: 85.5 }
 *               sortOrder: { type: integer, minimum: 0, maximum: 10000 }
 *               active: { type: boolean }
 *     responses:
 *       201:
 *         description: Created.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 menuItem: { $ref: '#/components/schemas/MenuItem' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404:
 *         description: The category is not one of mine.
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *
 * /manager/menu-items/{id}:
 *   patch:
 *     tags: [Manager - menu]
 *     summary: Edit a menu item
 *     description: '**Role:** manager. Send at least one field. Hide with `active: false`; use the availability route for sold out.'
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
 *               description: { type: string, maxLength: 300 }
 *               categoryId: { $ref: '#/components/schemas/ObjectId' }
 *               priceEgp: { type: number, example: 85.5 }
 *               sortOrder: { type: integer }
 *               active: { type: boolean }
 *     responses:
 *       200:
 *         description: The updated item.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 menuItem: { $ref: '#/components/schemas/MenuItem' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { $ref: '#/components/responses/NotFound' }
 *
 * /manager/menu-items/{id}/availability:
 *   patch:
 *     tags: [Manager - menu]
 *     summary: Mark an item sold out or available again
 *     description: '**Role:** manager.'
 *     security: [{ cookieAuth: [] }]
 *     parameters:
 *       - { $ref: '#/components/parameters/IdPath' }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [isAvailable]
 *             properties:
 *               isAvailable: { type: boolean }
 *     responses:
 *       200:
 *         description: The updated item.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 menuItem: { $ref: '#/components/schemas/MenuItem' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { $ref: '#/components/responses/NotFound' }
 *
 * /manager/menu-items/{id}/photo:
 *   post:
 *     tags: [Manager - menu]
 *     summary: Upload or replace a dish photo (Cloudinary)
 *     description: >
 *       **Role:** manager. Multipart field `photo`: a JPG, PNG or WebP of at most 2 MB (the file type is checked
 *       from its bytes). Replaces the old photo. Needs the three `CLOUDINARY_*` settings; without them the answer is 500.
 *     security: [{ cookieAuth: [] }]
 *     parameters:
 *       - { $ref: '#/components/parameters/IdPath' }
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [photo]
 *             properties:
 *               photo: { type: string, format: binary }
 *     responses:
 *       200:
 *         description: The item with its new photo.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 menuItem: { $ref: '#/components/schemas/MenuItem' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { $ref: '#/components/responses/NotFound' }
 *       500:
 *         description: Photo uploads are not set up on this server (Cloudinary), or a server error.
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *   delete:
 *     tags: [Manager - menu]
 *     summary: Remove a dish photo
 *     description: '**Role:** manager. Clears the item''s photo and deletes the file from Cloudinary (best effort).'
 *     security: [{ cookieAuth: [] }]
 *     parameters:
 *       - { $ref: '#/components/parameters/IdPath' }
 *     responses:
 *       200:
 *         description: The item without a photo.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 menuItem: { $ref: '#/components/schemas/MenuItem' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { $ref: '#/components/responses/NotFound' }
 *
 * /manager/tables:
 *   get:
 *     tags: [Manager - tables]
 *     summary: List my tables (including switched-off ones)
 *     description: '**Role:** manager. Sorted by table number (numeric order).'
 *     security: [{ cookieAuth: [] }]
 *     responses:
 *       200:
 *         description: The tables.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 tables: { type: array, items: { $ref: '#/components/schemas/Table' } }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *   post:
 *     tags: [Manager - tables]
 *     summary: Add a table
 *     description: >
 *       **Role:** manager. A new random `qrToken` is generated. Counts against the plan's `maxTables`
 *       (only active tables count).
 *     security: [{ cookieAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [number]
 *             properties:
 *               number: { type: string, maxLength: 10, example: '12A' }
 *               active: { type: boolean }
 *     responses:
 *       201:
 *         description: Created.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 table: { $ref: '#/components/schemas/Table' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       409:
 *         description: 'That table number already exists, or the plan''s table limit is reached (`code: PLAN_LIMIT`).'
 *         content:
 *           application/json:
 *             schema:
 *               oneOf:
 *                 - { $ref: '#/components/schemas/Error' }
 *                 - { $ref: '#/components/schemas/PlanLimitError' }
 *
 * /manager/tables/{id}:
 *   patch:
 *     tags: [Manager - tables]
 *     summary: Rename, switch off or switch on a table
 *     description: >
 *       **Role:** manager. Send at least one field. The QR token stays the same. Switching a table back on
 *       takes a place under the plan.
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
 *               number: { type: string, maxLength: 10 }
 *               active: { type: boolean }
 *     responses:
 *       200:
 *         description: The updated table.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 table: { $ref: '#/components/schemas/Table' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { $ref: '#/components/responses/NotFound' }
 *       409:
 *         description: 'Duplicate table number, or the plan''s table limit is reached (`code: PLAN_LIMIT`).'
 *         content:
 *           application/json:
 *             schema:
 *               oneOf:
 *                 - { $ref: '#/components/schemas/Error' }
 *                 - { $ref: '#/components/schemas/PlanLimitError' }
 *
 * /manager/tables/{id}/rotate-token:
 *   post:
 *     tags: [Manager - tables]
 *     summary: Replace a table's QR token
 *     description: '**Role:** manager. The old printed QR code stops working at once; print the new one.'
 *     security: [{ cookieAuth: [] }]
 *     parameters:
 *       - { $ref: '#/components/parameters/IdPath' }
 *     responses:
 *       200:
 *         description: The table with its new `qrToken`.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 table: { $ref: '#/components/schemas/Table' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { $ref: '#/components/responses/NotFound' }
 *
 * /manager/tables/{id}/qr.png:
 *   get:
 *     tags: [Manager - tables]
 *     summary: QR code image for a table
 *     description: '**Role:** manager. A PNG of `PUBLIC_BASE_URL/t/<qrToken>`. Never cached.'
 *     security: [{ cookieAuth: [] }]
 *     parameters:
 *       - { $ref: '#/components/parameters/IdPath' }
 *     responses:
 *       200:
 *         description: The PNG image.
 *         content:
 *           image/png:
 *             schema: { type: string, format: binary }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { $ref: '#/components/responses/NotFound' }
 *
 * /manager/staff:
 *   get:
 *     tags: [Manager - staff]
 *     summary: List the accounts of my restaurant
 *     description: '**Role:** manager. Managers are included (read-only).'
 *     security: [{ cookieAuth: [] }]
 *     responses:
 *       200:
 *         description: The users, by role then name.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 users: { type: array, items: { $ref: '#/components/schemas/User' } }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *   post:
 *     tags: [Manager - staff]
 *     summary: Create a kitchen or waiter account
 *     description: >
 *       **Role:** manager. Only `kitchen` or `waiter`; asking for `manager` or `platform_admin` is a 403.
 *       The account belongs to the manager's restaurant.
 *     security: [{ cookieAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, email, password, role]
 *             properties:
 *               name: { type: string, maxLength: 80 }
 *               email: { type: string, format: email }
 *               password: { type: string, format: password, minLength: 8, maxLength: 72 }
 *               role: { type: string, enum: [kitchen, waiter] }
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
 *       409:
 *         description: That email is already used by another account.
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *
 * /manager/staff/{id}:
 *   patch:
 *     tags: [Manager - staff]
 *     summary: Edit, reset the password of, or deactivate a kitchen/waiter account
 *     description: >
 *       **Role:** manager. Send at least one field. Only kitchen and waiter accounts of my restaurant can be
 *       changed (managers: 403). A manager cannot deactivate their own account. A password change or
 *       deactivation ends that user's sessions.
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
 *               role: { type: string, enum: [kitchen, waiter] }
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
 *
 * components:
 *   schemas:
 *     DayFigures:
 *       type: object
 *       properties:
 *         day: { type: string, format: date }
 *         revenuePiastres: { $ref: '#/components/schemas/Piastres' }
 *         paidOrders: { type: integer }
 */
