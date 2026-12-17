# Qflip: QR restaurant ordering

[![CI](https://github.com/Youssef-Mina/Web-Project/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Youssef-Mina/Web-Project/actions/workflows/ci.yml)

Qflip lets guests in Egyptian restaurants and cafés scan the QR code on their table, order from the menu and pay
by card in EGP, with no account and no app to install. Only after the server has verified the payment with Paymob
does the kitchen get **one** ticket, with the table number. The kitchen marks it Preparing and Ready, the waiter
marks it Served, and the guest follows the status live on their phone. Each restaurant's staff see only their own
restaurant; a platform admin runs all restaurants, their subscriptions and refunds.

## Demo video

[Watch the demo (MP4, about 10 MB)](docs/demo/Qflip-Terrace-demo.mp4)

<video src="https://github.com/Youssef-Mina/qflip/raw/main/docs/demo/Qflip-Terrace-demo.mp4" controls muted width="100%"></video>

## Live demo

- **Address:** LIVE_URL
- **Test logins:** TEST_LOGINS
- **Guest:** open a table's QR code (`npm run qr` makes printable ones) or the `/t/<qrToken>` address it holds.

> TODO: fill in `LIVE_URL` and `TEST_LOGINS` before sharing. Do not put real passwords in a public repository.

### Paying in the demo (Paymob test mode)

The demo uses Paymob **test** keys, so no real money moves. At Paymob's checkout use a test card from
[docs/paymob.md](docs/paymob.md), for example Mastercard `5123456789012346`, name `Test Account`, expiry `01/39`,
CVV `123`. Paymob publishes no "declined" test card, so a failed payment cannot be shown on demand
(see [docs/acceptance.md](docs/acceptance.md) for the real decline that was recorded). Never enter a real card.

## Features by role

| Role | What they can do |
| --- | --- |
| **Guest** (no login) | Scan the table QR code. Browse the menu with photos; sold-out dishes show greyed. Build a cart, add a note, place the order. Pay by card through Paymob. Follow the order live (paid, preparing, ready, served) and open a receipt. Rate a served order, 1 to 5 stars with an optional comment. |
| **Kitchen** | Live board of paid orders (one ticket per order, with the table number). Mark Preparing, then Ready. |
| **Waiter** | Live board of ready orders. Mark Served. |
| **Manager** | Overview: today's sales, orders per hour, last 7 days against the week before, today's ratings. Menu: categories, dishes, prices, sold-out switch, dish photos. Orders list with filters and CSV export. Tables: add, switch off, print QR codes, replace a QR token. Staff: create and manage kitchen and waiter accounts. Change own password. |
| **Platform admin** | Dashboard (sales, orders by status, ratings). Orders across all restaurants (CSV export). Restaurants: create, rename, suspend, create a manager, reset or switch off accounts. Subscriptions and plans (table and manager limits). Refunds: payments that Paymob took but that could not pay their order. |

Every role except the guest logs in at `/login`. Rules that hold everywhere: money is whole piastres, the server
prices every order from the database, and a restaurant's staff can never read another restaurant's records.

## Security design

| Risk | How Qflip handles it |
| --- | --- |
| Forged "payment succeeded" requests | Paymob callbacks are verified with an HMAC (SHA-512, constant-time compare). The kitchen gets a ticket only after the server has verified the payment |
| Price tampering by the client | The server prices every order from the database. Money is stored as whole piastres |
| One restaurant reading another's data | Tenant isolation: `restaurantId` for staff queries comes only from the verified session, never from the request |
| Script injection (XSS) | Helmet with a Content Security Policy |
| Stolen or guessed credentials | Passwords hashed with bcrypt, sessions in an httpOnly JWT cookie, rate limiting on the API |
| Cross-site requests that change data | Origin check on every write (on top of SameSite=Lax cookies) |
| Untested or undocumented API routes | A test fails if a route is added without OpenAPI documentation |

## Tech stack

| Part | Technology |
| --- | --- |
| Front end | Angular 22 (standalone components, signals), TypeScript, plain CSS, Vitest + jsdom for tests |
| Back end | Node.js 26, Express 4, Mongoose 8 (JavaScript, CommonJS), `node:test` + supertest + `mongodb-memory-server` for tests |
| Database | MongoDB Atlas, migrations with migrate-mongo |
| Live updates | Socket.IO (same server and port) |
| Payments | Paymob (Egypt), card checkout, HMAC-verified callback |
| Images | Cloudinary (optional dish photos) |
| Security | Helmet CSP, httpOnly JWT cookie, bcrypt, rate limits, Origin check on writes |
| Jobs | node-cron (expire unpaid orders hourly, subscriptions nightly) |
| API docs | OpenAPI 3 via swagger-jsdoc + swagger-ui-express |
| CI / hosting | GitHub Actions; Render (`render.yaml`) |

## Documentation

- [Architecture](docs/architecture.md): system diagram and the payment flow (sequence diagram)
- [Data model / ERD](docs/erd.md): every Mongoose model, relations and indexes
- **API reference (Swagger UI):** `/api/v1/docs` on a running server, for example `http://localhost:3000/api/v1/docs`;
  the raw OpenAPI JSON is at `/api/v1/docs/openapi.json`. It is on in development and off in production unless
  `DOCS_ENABLED=true`. The source is in `server/src/docs/`, and a test fails if a route is added without documenting it.
- [Paymob integration](docs/paymob.md), [demo day](docs/demo-day.md), [acceptance record](docs/acceptance.md)
- [CLAUDE.md](CLAUDE.md): project rules

## Team

- Youssef Mina
- Tawfik Hegazy

## Layout

The git repo root holds one project folder, `Web-Project-main/`, plus `package.json` (production
build and start) and `render.yaml` (deployment). Paths below are relative to the project folder.

```
Web-Project-main/
  CLAUDE.md                 project rules and how we work
  README.md
  client/                   Angular guest app
    src/app/                menu page, cart page, cart and order services
    proxy.conf.json         sends /api to http://localhost:3000 during development
    dist/                   build output (not in git)
  server/                   Node.js + Express + MongoDB (Mongoose) API
    src/
      server.js             loads .env, connects to MongoDB, then listens
      app.js                middleware -> routes -> error handlers
      middleware/           logger, notFound, errorHandler
      models/               Restaurant, Table, Category, MenuItem, Order
      routes/               health, public (guest) routes
      services/             pricing.js
      docs/                 OpenAPI source for Swagger UI (swagger-jsdoc)
      scripts/              seed.js, makeQr.js
    migrations/             database migrations (npm run migrate:up / down / status)
    public/                 landing page at /
    test/                   node:test tests
    .env                    secrets (not in git)
    qr-codes/               generated QR codes (not in git)
  docs/                     design specs and plans
```

## Run it on Windows (VS Code terminal, starting at the repo root)

1. Check Node: `node -v` and `npm -v` should print versions.
2. Install packages:
   ```
   cd Web-Project-main\server
   npm install
   cd ..\client
   npm install
   ```
3. Create `Web-Project-main\server\.env` with:
   - `MONGO_URI` — Atlas: Connect → Drivers. Use your **database user**, and put `qr_ordering` as the database name.
   - `PORT` — optional, default `3000`.
   - `PUBLIC_BASE_URL` — the address inside the QR codes. Run `ipconfig`, take the **IPv4 Address** of your Wi-Fi adapter, e.g. `http://192.168.1.10:3000`.
4. In Atlas → Network Access, allow your current IP.
5. Build the guest app (still in `client`): `npm run build`
6. Go to the server: `cd ..\server`
7. Seed the two sample restaurants: `npm run seed`
8. Make the QR codes: `npm run qr` → open `server\qr-codes\print.html`.
9. Start the server: `npm run dev`
10. The first time, Windows asks whether Node.js may use the network: allow **Private networks**.
11. Connect your phone to the same Wi-Fi and scan each Table 7 code.

While changing the Angular app, keep the server running and run `npm start` in `Web-Project-main\client`,
then open `http://localhost:4200/t/<qrToken>`.

## Environment variables

Set in `server/.env` (git-ignored; copy `server/.env.example`). **Names only here; never commit or paste values.**

| Name | Needed | What for |
| --- | --- | --- |
| `MONGO_URI` | required | MongoDB Atlas connection string |
| `JWT_SECRET` | required | signs staff session cookies (at least 32 characters) |
| `PUBLIC_BASE_URL` | required | address inside the QR codes and Paymob return redirect |
| `PUBLIC_API_URL` | required | public https address Paymob calls back |
| `PAYMOB_SECRET_KEY` | required | Paymob secret key (server only) |
| `PAYMOB_PUBLIC_KEY` | required | Paymob public key (in the checkout address) |
| `PAYMOB_HMAC_SECRET` | required | verifies Paymob callbacks |
| `PAYMOB_CARD_INTEGRATION_ID` | required | the Online Card integration (a number) |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | optional, all three or none | dish photo uploads |
| `PORT` | optional | default 3000 (Render sets it) |
| `NODE_ENV` | optional | `production` turns on secure cookies and HSTS, requires https URLs, blocks `npm run seed` |
| `TRUST_PROXY` | deploy | number of proxies in front of the API, so rate limits see each guest |
| `JOBS_ENABLED` | optional | `false` turns the background jobs off on this instance |
| `DOCS_ENABLED` | optional | `true` serves Swagger UI in production |
| `ENV_FILE` | optional | scripts only: use another settings file, e.g. `.env.demo` |
| `CLIENT_DIST` | optional | where the built Angular app is (tests point it elsewhere) |

## npm scripts

From the repo root:

| Script | Does |
| --- | --- |
| `npm run build` | installs the client packages and builds the Angular app into `client/dist` |
| `npm start` | starts the API, which also serves the built app |
| `npm run demo`, `demo:url`, `demo:create-admin`, `demo:migrate`, `demo:repeat-callback` | the laptop demo (see "Demo from the laptop") |

In `Web-Project-main/server`:

| Script | Does |
| --- | --- |
| `npm run dev` / `npm start` | API with nodemon / plain |
| `npm run seed` | two sample restaurants, each with Table 7 (refuses in production) |
| `npm run qr` | QR images and `qr-codes/print.html` |
| `npm run create-admin` | create the platform admin account |
| `npm run seed-history` | about 60 days of made-up past orders for dashboards (`-- --remove` deletes them) |
| `npm run job -- expire-orders` (or `subscriptions`) | run a background job by hand |
| `npm run migrate:status` / `migrate:up` / `migrate:down` | database migrations |
| `npm run simulate-paid`, `backfill-subscriptions` | helper scripts (see their files) |
| `npm test` | server tests |

In `Web-Project-main/client`: `npm start` (dev server on port 4200, `/api` proxied to 3000), `npm run build`,
`npm run watch`, `npm test`.

## Tests

Run `npm test` in `server` and in `client`. The server tests use an in-memory MongoDB, so they need no database or
secrets. GitHub Actions (`.github/workflows/ci.yml` in the repo root)
runs both and the client build on every push and pull request to `main`.

## Database migrations

Changes to existing data and indexes are migrations ([migrate-mongo](https://github.com/seppevs/migrate-mongo)),
one file each in `server/migrations`, applied oldest first and recorded in the `changelog` collection.
Every migration is safe to run twice. In `server`:

```
npm run migrate:status          # which ran on this database, which are PENDING
npm run migrate:up              # run the PENDING ones
npm run migrate:down            # undo the LAST one only
npm run migrate:up -- --demo    # the same on server/.env.demo (qr_ordering_demo); from the repo root: npm run demo:migrate
```

They use the database in `MONGO_URI` (`server/.env`). Run `migrate:up` after pulling code that adds a
migration, and against production before (or right after) deploying it. A new one:
`npx migrate-mongo create <what-it-does>` in `server`, then write `up` (safe to run twice) and `down`.
`down` undoes what can be undone safely: the index migration drops the performance indexes but keeps the
unique ones; the data backfills are not undone (the app reads both shapes).

## Production build

From the repo root:

```
npm run build
npm start
```

`npm run build` installs the client packages and builds the app into `client/dist`. `npm start` runs the
API, which also serves that build: every GET that isn't under `/api` and isn't a file gets the app, so
a refresh works on any page. The server's packages are installed separately (`npm install` in `server`).

## Demo from the laptop

The university demo runs on the laptop behind a Cloudflare quick tunnel, with its own settings file
(`server/.env.demo`) and database. From the repo root: `npm run demo`, `npm run demo:url -- <https address>`
and `npm run demo:create-admin`. Follow `docs/demo-day.md`.

## Deploy to Render

`render.yaml` in the repo root describes one web service (free plan, Frankfurt).

| Setting | Value |
| --- | --- |
| Root directory | repo root (leave empty) |
| Build command | `npm ci --prefix Web-Project-main/server --omit=dev && npm run build` |
| Start command | `npm start` |
| Health check path | `/api/health` (unversioned alias of `/api/v1/health`) |
| Node version | `26.13.1` (`NODE_VERSION`) |

### Environment variables

| Name | Value |
| --- | --- |
| `NODE_VERSION` | `26.13.1` |
| `NODE_ENV` | `production` |
| `TRUST_PROXY` | `1` (check it after deploying, step 6) |
| `MONGO_URI` | Atlas connection string, database `qr_ordering` |
| `JWT_SECRET` | at least 32 random characters (the Blueprint generates it) |
| `PUBLIC_BASE_URL` | the service's https address, e.g. `https://qr-ordering.onrender.com` |
| `PUBLIC_API_URL` | the same address |
| `PAYMOB_SECRET_KEY` | Paymob **test** secret key |
| `PAYMOB_PUBLIC_KEY` | Paymob **test** public key |
| `PAYMOB_HMAC_SECRET` | Paymob HMAC secret |
| `PAYMOB_CARD_INTEGRATION_ID` | test Online Card integration id (number) |

Don't set `PORT` (Render sets it). `CLIENT_DIST` and `PAYMOB_API_KEY` aren't needed.
With `NODE_ENV=production` the server refuses to start unless both public URLs are https.

### Steps

1. Push the branch you want to deploy to GitHub.
2. Render dashboard → New → Blueprint → pick the repository and that branch. Enter the values it asks for.
3. If Render gave the service a different address than you typed, fix `PUBLIC_BASE_URL` and
   `PUBLIC_API_URL` and redeploy.
4. Atlas → Network Access: allow the service's outbound IP addresses (shown on the service's Connect menu).
5. Paymob dashboard → the card integration: set the two callback URLs listed in `docs/paymob.md`.
6. Check `TRUST_PROXY`: send `POST /api/v1/payments/paymob/callback?hmac=bad` a few times from your Wi-Fi,
   then once from mobile data, and read the `RateLimit` response header. The remaining count (`r=`) must
   go down by one per call on the same network and start fresh on the other. If not, the number of
   proxies is wrong.
7. QR codes: on your laptop set `PUBLIC_BASE_URL` in `server/.env` to the Render address, run
   `npm run qr`, and print the new cards.

Run `npm run migrate:up` against the production database (your laptop with `MONGO_URI` set to it) when a
deploy brings new migrations.

`npm run seed` refuses to run in production. If the database is new, seed it and run
`npm run create-admin` from your laptop before using the deployed app (the seed's demo logins share one
public password, so change them). A free service sleeps when idle; open it a few minutes before a demo.

## API so far

The full, always-current reference (every route, role, body and error) is the Swagger UI at `/api/v1/docs`.
The tables below are a short summary.

Every route is under **`/api/v1`**. A breaking change would go to `/api/v2` next to it.

- `/api/health` stays as an alias of `/api/v1/health` for uptime monitors and Render's health check.
- Old addresses (`/api/public/...`, `/api/auth/...`, ...) answer **308 Permanent Redirect** to the same
  address under `/api/v1` for one release (308 keeps the method and body). Printed QR codes are not
  affected: they open `/t/<qrToken>`, a page, not an API address.
- Paymob's old callback and return addresses (`/api/payments/paymob/...`) are served as they are, not
  redirected (see `docs/paymob.md`).

| Method | Path | Does | Status |
| --- | --- | --- | --- |
| GET | `/api/v1/health` | server + database status | 200 |
| GET | `/api/v1/public/tables/:qrToken` | restaurant, table number and menu for a QR code | 200 / 404 |
| POST | `/api/v1/public/orders` | creates an order priced by the server | 201 / 200 (repeat) / 400 / 403 / 404 / 409 |

Admin analytics (platform_admin only, Cairo days and months, money in piastres):

| Method | Path | Does |
| --- | --- | --- |
| GET | `/api/v1/admin/analytics/summary?month=YYYY-MM` | sales, paid orders, average order, active restaurants, subscription income for the month and the month before, with % change |
| GET | `/api/v1/admin/analytics/daily-sales?from=YYYY-MM-DD&to=YYYY-MM-DD` | sales and paid orders per day (empty days are 0) |
| GET | `/api/v1/admin/analytics/sales-by-restaurant?from&to` | sales per restaurant, biggest first |
| GET | `/api/v1/admin/analytics/orders-by-status?from&to` | orders placed in the range, per status |

Ranges include both days and are at most 366 days. Sales are orders that reached `paid`
(`paid`, `preparing`, `ready`, `served`), counted on the day they were paid.

For a dashboard with data, `npm run seed-history` (in `server`) adds about 60 days of past orders to the
restaurants already in the database, marked `seeded: true`; `npm run seed-history -- --remove` deletes them.
It refuses production databases except the demo one (`$env:ENV_FILE=".env.demo"; npm run seed-history`).

Errors always look like `{ "error": "clear message" }`.

Money is stored as whole **piastres** (EGP × 100): `8550` = 85.50 EGP.
