# QR Restaurant Ordering SaaS

[![CI](https://github.com/Youssef-Mina/Web-Project/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Youssef-Mina/Web-Project/actions/workflows/ci.yml)

Guests scan a table QR code, order and pay by card in EGP, and the kitchen gets one paid ticket.
Ordering works up to a `pending_payment` order; payment, the kitchen board and staff login come later.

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

## Tests

Run `npm test` in `server` and in `client`. GitHub Actions (`.github/workflows/ci.yml` in the repo root)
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
