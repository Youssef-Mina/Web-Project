# QR Restaurant Ordering SaaS

Guests scan a table QR code, order and pay by card in EGP, and the kitchen gets one paid ticket.
Ordering works up to a `pending_payment` order; payment, the kitchen board and staff login come later.

## Layout

The git repo root holds one project folder, `Web-Project-main/`. Paths below are relative to it.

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

Run `npm test` in `server` and in `client`.

## API so far

| Method | Path | Does | Status |
| --- | --- | --- | --- |
| GET | `/api/health` | server + database status | 200 |
| GET | `/api/public/tables/:qrToken` | restaurant, table number and menu for a QR code | 200 / 404 |
| POST | `/api/public/orders` | creates an order priced by the server | 201 / 200 (repeat) / 400 / 403 / 404 / 409 |

Errors always look like `{ "error": "clear message" }`.

Money is stored as whole **piastres** (EGP × 100): `8550` = 85.50 EGP.
