# Architecture

Qflip is one Node.js web service. Express serves the built Angular app, the REST API and the live-updates socket on
one port, and talks to MongoDB Atlas, Paymob and Cloudinary. There is no separate front-end host.

## System overview

```mermaid
flowchart LR
    subgraph Browsers
        G["Guest phone<br/>(scans the table QR, no login)"]
        S["Staff browser<br/>(kitchen, waiter, manager, admin)"]
    end

    subgraph Express["Express server (Node.js, one process, one port)"]
        STATIC["Angular app<br/>(static files + index.html fallback)"]
        REST["REST API /api/v1<br/>(JSON, httpOnly cookie for staff)"]
        SOCK["Socket.IO<br/>namespaces /guest and /staff"]
        CRON["Cron jobs (node-cron, Cairo time)<br/>expire-orders hourly<br/>subscriptions nightly 02:00"]
        DOCS["Swagger UI /api/v1/docs<br/>(off in production unless DOCS_ENABLED=true)"]
    end

    DB[("MongoDB Atlas<br/>Mongoose")]
    PAYMOB["Paymob<br/>(card checkout, HMAC callback)"]
    CLOUD["Cloudinary<br/>(dish photos)"]

    G -->|"GET /t/:qrToken, /orders/:id"| STATIC
    S -->|"GET /r/..., /admin/..."| STATIC
    G -->|"menu, order, pay, rating"| REST
    S -->|"login, boards, menu, tables, staff, analytics"| REST
    SOCK -. "order:updated (id, status only)" .-> G
    SOCK -. "order:updated, subscription:updated" .-> S
    REST --> DB
    CRON --> DB
    CRON -->|"subscription changes"| SOCK
    REST -->|"create intention (secret key)"| PAYMOB
    G -->|"redirect to checkout"| PAYMOB
    PAYMOB -->|"POST callback with HMAC"| REST
    PAYMOB -->|"redirect guest back"| REST
    REST -->|"upload / delete photo"| CLOUD
    REST --> SOCK
```

How the pieces fit (all from `server/src`):

| Part | Where | Notes |
| --- | --- | --- |
| Angular app | `client/` built to `client/dist`, served by `app.js` | Every GET outside `/api` that is not a file gets `index.html`, so a refresh works on any page. Hashed JS/CSS are cached for a year. |
| REST API | `routes/*.js`, mounted under `/api/v1` in `app.js` | Order: middleware, routes, `/api` 404, central error handler last. Errors are always `{ "error": "..." }`. |
| Auth | `middleware/auth.js` | Staff only. JWT in an httpOnly, SameSite=Lax cookie (8 h); the user is reloaded on every request. `scoped(req)` is the only source of `restaurantId` for staff queries. |
| Live updates | `services/live.js` | Socket.IO on the same HTTP server. `/staff` authenticates with the same cookie and joins `restaurant:<id>` from the user record; `/guest` needs `{ orderId, trackingToken }`. Events carry only id, status and time; clients refetch over REST. |
| Background jobs | `jobs/` | Run inside the API process. A MongoDB lease (`JobLock`) means only one instance runs a job at a time. `JOBS_ENABLED=false` turns them off. |
| Paymob | `services/paymob.js`, `routes/payments.js` | Server creates the payment (Intention API) with the secret key; the guest pays on Paymob's hosted checkout; Paymob calls back. |
| Cloudinary | `services/cloudinary.js` | Optional. Without its three settings, photo upload answers "not set up". |
| Security | `middleware/security.js` | Helmet CSP, CORS only for the site's own origin, an Origin check on writes (CSRF defence), rate limits per address / table / order / account. |

Deployment: one Render web service (`render.yaml`, free plan, Frankfurt) with MongoDB Atlas; for the university demo
the same server runs on a laptop behind a Cloudflare quick tunnel (`docs/demo-day.md`). TODO: record the final
production address once it exists (see "Live demo" in the README).

## Payment flow

An order becomes `paid` only from a Paymob callback whose HMAC the server verified. The browser redirect never
marks anything paid, and prices are always read from the database.

```mermaid
sequenceDiagram
    autonumber
    actor Guest
    participant Web as Angular app
    participant API as Express API
    participant DB as MongoDB
    participant PM as Paymob
    participant Kitchen as Kitchen board (staff browser)

    Guest->>Web: scan table QR, pick dishes
    Web->>API: POST /api/v1/public/orders (qrToken, items, clientRequestId)
    API->>DB: price every line from MenuItem, create Order (pending_payment)
    API-->>Web: 201 orderId, trackingToken, totalPiastres
    Web->>API: POST /api/v1/public/orders/:id/pay (trackingToken)
    API->>PM: create intention (amount = order.totalPiastres from DB, special_reference = orderId-attempt)
    PM-->>API: client_secret, intention_order_id
    API->>DB: save payment attempt on the order
    API-->>Web: checkoutUrl
    Web->>PM: redirect guest to Paymob checkout
    Guest->>PM: enter card details (3-D Secure if asked)
    PM->>API: POST /api/v1/payments/paymob/callback?hmac=... (TRANSACTION)
    API->>API: verify HMAC with PAYMOB_HMAC_SECRET
    alt HMAC invalid
        API-->>PM: 401 (nothing stored, nothing changed)
    else HMAC valid
        API->>DB: store Payment once (duplicate callback = no change)
        API->>API: check amount and currency equal the stored order
        alt success
            API->>DB: findOneAndUpdate status in [pending_payment, payment_failed] to paid
            API-->>Kitchen: Socket.IO /staff order:updated (id, status)
            Kitchen->>API: GET /api/v1/staff/orders?status=paid,preparing
            API-->>Kitchen: ONE ticket with the table number
            API-->>Web: Socket.IO /guest order:updated
        else declined
            API->>DB: pending_payment to payment_failed (guest may retry)
        end
        API-->>PM: 200 received
    end
    PM->>Guest: redirect to /api/v1/payments/paymob/return
    Guest->>API: GET return?hmac=...
    API-->>Guest: 302 /orders/:id?t=trackingToken (changes nothing)
    Note over Kitchen,Guest: Kitchen marks Preparing then Ready, the waiter marks Served.<br/>Each step is a PATCH /staff/orders/:id/status, pushed live to the guest.
```

Edge cases handled in `routes/payments.js` and `jobs/expireOrders.js`:

- A callback for a successful charge that cannot pay its order (already paid, or the order expired) is stored and
  flagged `needsRefund`; the platform admin refunds it in Paymob and marks it refunded.
- Unpaid orders (`pending_payment` / `payment_failed`) older than 2 hours become `expired` (hourly job).
- Paymob's order id is inside the HMAC and is how a callback is matched to an order; `merchant_order_id` is only a
  cross-check.
- Each restaurant is the merchant of its own meal payments; subscriptions to the platform are a separate stream.
  TODO: the code uses one set of `PAYMOB_*` settings for the whole platform; confirm how per-restaurant Paymob
  accounts are meant to be configured before the pilot.

More on the Paymob integration (fields, test credentials): `docs/paymob.md`.
