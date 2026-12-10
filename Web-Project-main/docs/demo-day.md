# Demo day: the app on the laptop, behind a Cloudflare quick tunnel

The laptop runs the server on port 3000. A quick tunnel gives it a public https address, so a phone on
mobile data can order. Settings come from `server/.env.demo` and data goes to the database
`qr_ordering_demo`; the development settings and data aren't touched.

All commands are PowerShell, run **from the repo root** (the folder with `package.json` and `render.yaml`).

## Once, before demo day

1. Install the Cloudflare CLI: `npm install --global cf`.
2. Install the packages:
   ```
   npm install --prefix Web-Project-main/server
   npm install --prefix Web-Project-main/client
   ```
3. Check `server/.env.demo` exists. It is not in git and holds secrets: never share or print it.
   To make it again, copy `server/.env` to `server/.env.demo` and set:

   | Line | Value |
   |---|---|
   | `MONGO_URI` | same string, with the database name (between the host's `/` and the `?`) `qr_ordering_demo` |
   | `NODE_ENV` | `production` |
   | `TRUST_PROXY` | `1` |
   | `PAYMOB_*` | Paymob **test** keys |

   `PUBLIC_BASE_URL` and `PUBLIC_API_URL` are filled in by `npm run demo:url`.
4. Atlas → Network Access: add the current IP of every network you may use, **including your phone
   hotspot** (connect the laptop to it, then "Add current IP address").
5. Do one full rehearsal with the steps below. The first tunnel may download `cloudflared`.
6. Record a short screen video of a full order, as the last-resort backup.

## On demo day

Plug the laptop in and stop it sleeping (Settings → System → Power). Close any other server on port 3000
(`npm run dev` too). Use two terminals and keep both open until the demo is over.

### 1. Start the tunnel (terminal 1)

```
cf tunnels quick-start http://localhost:3000
```

Copy the `https://….trycloudflare.com` address it prints. It is a new address every time this command
starts, so leave it running.

### 2. Set the address (terminal 2)

```
npm run demo:url -- https://xxxx.trycloudflare.com
```

### 3. Start the demo (terminal 2)

```
npm run demo
```

It builds the client, then serves on port 3000. Wait for `Connected to MongoDB` and
`API on http://localhost:3000`. Open `https://xxxx.trycloudflare.com/api/v1/health`: it must say
`"database":"connected"`.

Always open the app through the **tunnel address**, on the laptop too. The server runs in production mode,
and logins are made for https.

### 4. Create the platform admin (once per database)

In a third terminal:

```
npm run demo:create-admin
```

Use a strong password: the login page is on the public internet. If it says an admin already exists, log in
with that one.

### 5. Set up the restaurants

Open `https://xxxx.trycloudflare.com/login`.

1. As the **admin** → Restaurants → *Add restaurant* (name and short name). Then *Accounts* → *Add manager*.
2. Log out, log in as the **manager**:
   - Menu: add categories and dishes.
   - Tables & QR: add the tables.
   - Staff: add one kitchen and one waiter account.
3. On the kitchen and waiter devices, log in and tap **Enable sound** on the kitchen board.

This data stays in `qr_ordering_demo`, so it's still there next time.

### 6. Print the QR codes

As the manager: Tables & QR → *Print table cards* → *Print* (100% scale).

The codes contain the tunnel address. **A new address makes printed cards useless**: print again, or show
the print page on the laptop screen and scan it from there.

### 7. Test on a phone, over mobile data

Turn the phone's Wi-Fi **off**, then:

1. Scan a table card. The right restaurant and table open.
2. Add a dish, order, tap *Pay by card* and pay with a Paymob test card (`docs/paymob.md`, section 5).
3. The phone comes back to the order page showing it as paid.
4. The ticket appears once on the kitchen board; mark Preparing → Ready, then Served as the waiter.
   The phone follows each step.

### Paymob callback

Every payment sends Paymob the callback and return addresses built from `PUBLIC_API_URL`, so after
`npm run demo:url` and a restart nothing else is needed. The addresses saved in the Paymob dashboard are only
a fallback; to keep them current, set them under Developers → Payment Integrations → the card integration:

- Transaction processed callback: `https://xxxx.trycloudflare.com/api/v1/payments/paymob/callback`
- Transaction response callback: `https://xxxx.trycloudflare.com/api/v1/payments/paymob/return`

An order whose payment was started before the address changed still points to the old one. Make a new order.

If an order stays unpaid after a successful payment, look in terminal 2 for
`POST /api/v1/payments/paymob/callback`. No line means the callback didn't arrive (tunnel or address). A `401`
means `PAYMOB_HMAC_SECRET` is wrong.

### After the demo

Ctrl+C in both terminals. The public address stops working.

## If something fails

### The tunnel stopped, or the address no longer opens

1. Check `http://localhost:3000/api/v1/health` on the laptop. If that fails, restart `npm run demo`.
2. Otherwise start the tunnel again (step 1), then `npm run demo:url -- <new address>`, stop the server
   (Ctrl+C) and `npm run demo`.
3. Log in again on every device, and print or show the new QR codes.

### The Wi-Fi fails

1. Connect the laptop to your **phone hotspot**.
2. Atlas must allow this network (step 4 of "Once, before demo day"). If the server can't reach the
   database, this is the first thing to check.
3. Open the tunnel address's `/api/v1/health`. The tunnel often reconnects by itself with the same address;
   if it doesn't within a minute, follow "The tunnel stopped".

Use a second phone for the guest if possible, so the guest isn't on the hotspot's own phone.

### No tunnel at all (the network blocks it, or Cloudflare is down)

Try the hotspot first. If it still fails, run the local-network version. It uses `server/.env` and the
**development** database, so the restaurants are the sample ones and payment is **simulated**: say so to
the audience.

1. Laptop and guest phone on the same network (the hotspot works). Run `ipconfig` and note the laptop's
   IPv4 address.
2. In `server/.env` set `PUBLIC_BASE_URL=http://<that address>:3000`.
3. Stop the demo server, then:
   ```
   npm run build --prefix Web-Project-main/client
   npm run seed --prefix Web-Project-main/server
   npm run dev --prefix Web-Project-main/server
   ```
   `seed` rebuilds the sample restaurants and prints their staff logins.
4. In another terminal: `npm run qr --prefix Web-Project-main/server`, then open
   `Web-Project-main/server/qr-codes/print.html`. If Windows asks, allow Node.js on private networks.
5. Order on the phone and tap *Pay by card*, then on the laptop run
   `npm run simulate-paid --prefix Web-Project-main/server -- <4-character order code>`.
   Reopen the order page on the phone.

### No internet at all

The database is online, so the app can't run. Show the recorded video.

## Messages from the demo commands

| Message | Do |
|---|---|
| `server/.env.demo is missing` | Step 3 of "Once, before demo day". |
| `MONGO_URI must name the database qr_ordering_demo` | Fix the database name in `server/.env.demo`. |
| `PUBLIC_BASE_URL must use https in production` | Run step 2. |
| `EADDRINUSE` | Another program uses port 3000: stop the other server. |
| `DB failed:` | Internet, or Atlas Network Access. |
