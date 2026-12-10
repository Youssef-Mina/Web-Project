# Demo script: 7 minutes, university presentation

Setup: laptop + Cloudflare quick tunnel, database `qr_ordering_demo`, Paymob **test** keys.
Full setup and fixes are in `docs/demo-day.md`; the check results are in `docs/acceptance.md`.
All commands are PowerShell, from the repo root.

## Devices and who holds them

| Device | Browser | Role | Held by |
|---|---|---|---|
| Guest phone (mobile data, Wi-Fi **off**) | phone browser | Guest 1: scans the QR, orders, pays | Presenter 1, or a volunteer from the audience |
| Laptop (projected) | Chrome | Kitchen board, logged in as restaurant A's kitchen. Also runs the terminals. | Presenter 2 |
| Waiter phone | Edge | Waiter, logged in as restaurant A's waiter | Presenter 1's second hand / a third person |
| Laptop | Brave | Platform admin, logged in. Private window = Guest 2. | Presenter 2 |

Projected screen: one clear window at a time. Switch with Alt+Tab; keep Chrome (kitchen) as the main one.
Use the **tunnel address** everywhere, on the laptop too.

## Startup checklist (do 20 minutes before, at the venue)

Plug the laptop in. Nothing else on port 3000. Two terminals, both stay open.

1. [ ] **Network.** Laptop on venue Wi-Fi, or on the phone hotspot (Atlas must allow that IP).
2. [ ] **Tunnel** (terminal 1): `cf tunnels quick-start http://localhost:3000`. Copy the `https://….trycloudflare.com` address.
3. [ ] **Address** (terminal 2): `npm run demo:url -- https://xxxx.trycloudflare.com`
4. [ ] **Start** (terminal 2): `npm run demo`. Wait for `Connected to MongoDB` and `API on http://localhost:3000`.
5. [ ] **Wake-up check.** Open `https://xxxx.trycloudflare.com/api/v1/health` from the **guest phone on mobile data**, not only the laptop. It must say `"database":"connected"`. Open the menu page once on every device so nothing is cold when the audience watches.
6. [ ] **Log in** on each device (sessions are lost if the tunnel address changed): kitchen (Chrome), waiter (Edge), admin (Brave). On the kitchen board tap **Enable sound**.
7. [ ] **Reprint the QR.** The codes contain the tunnel address, so every new address makes old cards useless. Manager → Tables & QR → *Print table cards* → *Print* (100%). Or leave the print page open on the laptop and scan it from the screen. Scan one card with the guest phone to confirm it opens restaurant A and the right table.
8. [ ] **Clean state.** Dish to be sold out in step 4 is *Available*. Two dishes in the cart plan: dish A and dish B. Note one **unpaid** order code for step 5 (create it in the rehearsal, or just before the demo; see step 5).
9. [ ] **Backup ready.** The screen video is on the desktop, already open in a player. Third terminal open in the repo root.
10. [ ] Notifications off, laptop sleep off, browser zoom 125%.

## The 7 minutes

### 0:00 – 0:45 · The problem (Chrome, slides or the menu page)

**Say:** "In a restaurant, the waiter takes the order, walks to the kitchen, then comes back to take payment. Kashirak removes the walk: the guest scans a QR code on the table, orders and pays from their phone, and the order appears on the kitchen screen only after the payment is confirmed. It is multi-tenant: many restaurants share one system and never see each other's data."

**Say, one line on how it runs:** "This is the real app: Angular, Node, MongoDB Atlas and Paymob card payments in test mode. This laptop is the server and a Cloudflare tunnel gives it a public address, so the phone is on mobile data, not our Wi-Fi."

### 0:45 – 3:15 · The order, live (guest phone + Chrome kitchen)

1. **Guest phone:** scan the table card. **Say:** "The QR knows the restaurant and the table. No app, no account."
2. Add dish A and dish B. Open the cart. **Say:** "The guest never types a table number."
3. **Sold-out check first (see 1:45 below), with the cart still full.** Then tap **Place order**.
4. Tap **Pay … by card**. **Say:** "We are redirected to Paymob. We never see the card number."
5. Pay with the Paymob test card: Mastercard `5123456789012346`, Test Account, `01/39`, CVV `123`.
6. The phone comes back showing the order as **paid**. **Say:** "The phone only says paid because Paymob's server called ours, with a signed message. The browser coming back is not trusted."
7. **Laptop (Chrome):** the ticket appears on the kitchen board, with a sound. **Say:** "Appeared once the payment was confirmed, not before."
8. Kitchen: tap **Start preparing**, then **Ready**. **Phone:** it follows each step. **Waiter (Edge):** the ticket arrives under Ready; tap **Served**. **Say:** "Three roles, three devices, one order, no shouting across the room."

### 1:45 – 2:30 · Check 3, sold-out item already in the cart (done at step 3 above)

Do this with the cart full, before *Place order*.

1. **Laptop:** as restaurant A's manager (a second Brave profile or private window; the admin account can't edit menus) → Menu → turn **Available** off for dish B.
2. **Guest phone, no refresh:** tap **Place order**.
3. **Expected:** no order is created. The cart says "Sorry, <dish> is no longer available. New total: … Tap Place order to send the rest." Dish B is gone and the total is updated.
4. **Say:** "The menu changed while the guest was thinking. The server checks again at the last moment. It would never take money for something the kitchen can't make."
5. The cart now holds only dish A: continue the order with it. Turn dish B **Available** again afterwards.

*If time is short, this is the first thing to cut.*

### 3:15 – 4:30 · Check 4, two guests at the same table (guest phone + Brave private window)

1. Open the same table's QR link in a **private Brave window** (Guest 2). **Say:** "Two people at table 2, each ordering separately."
2. Guest 2 adds a different dish. Both carts show only their own dishes.
3. Both place the order; two **different** order codes. Guest 1 pays, one ticket on the kitchen board. **Guest 2 is not paid yet, so it is not there.**
4. Guest 2 pays: two tickets with the same table number. Kitchen starts only guest 1's: only guest 1's phone moves to *Preparing*.
5. **Say:** "Orders belong to a guest, not to the table. Two people can't see or change each other's order."

### 4:30 – 5:45 · Check 2, repeated payment confirmation (laptop, terminal 3)

1. **Guest phone:** a new order, tap *Pay … by card*, then press **Back** on the Paymob page without paying. Note the order code (shown on the order page).
2. **Laptop, terminal 3:**
   ```
   npm run demo:repeat-callback -- <code>
   ```
3. **Expected on the screen:** delivery 1 `HTTP 200 {"received":true}`, delivery 2 `HTTP 200 {"received":true,"duplicate":true}`, then `PASS`. Status `paid`, one payment stored, one `paid` entry in the history. **Kitchen board: exactly one ticket.**
4. **Say:** "Paymob sometimes sends the same confirmation twice. Our server recognises the second one and ignores it, so the kitchen never cooks the same meal twice. The script signs a fake callback with our secret and sends it twice; it only runs against the demo database."

Be honest if asked: "This is a simulated callback. It tests our server, not Paymob."

### 5:45 – 6:30 · Check 5, isolation between restaurants (Edge, restaurant B)

1. **Control (Chrome, restaurant A's kitchen):** open `https://<tunnel>/api/v1/staff/orders/<id>` for a known order. **Expected:** the order (HTTP 200).
2. **Edge, restaurant B's kitchen** (log in beforehand): open the same address. **Expected:** `{"error":"Order not found"}`, 404. B's board is empty.
3. **Say:** "A different restaurant is told the order doesn't exist, not 'forbidden'. They can't even tell it's there."

Also try `https://<tunnel>/api/v1/staff/orders?restaurantId=<A's restaurantId>&status=paid,preparing,ready,served` as B: still `{"orders":[]}`. **Say:** "Even if B names restaurant A in the address, the server uses the restaurant from B's login, not from the request." Changing another restaurant's order status is covered by an automated test, not shown live; say so if asked.

### 6:30 – 7:00 · Wrap-up

**Say:** "Of the five checks, we showed three live. The declined payment was checked with a real Paymob decline: the guest sees *Payment failed* and *Try again*, and the kitchen never sees the order. What's next: moving the server from this laptop to a hosted service. Questions?"

## Which acceptance checks to show live

| # | Check | Live? | Why |
|---|---|---|---|
| 4 | Two guests, same table | **Yes** | Visual, two devices, clearly shows the model |
| 2 | Repeated payment confirmation | **Yes** | Fast, script-driven, shows payment safety |
| 3 | Sold-out item in the cart | **Yes** (cut first) | Quick, one screen |
| 5 | Staff reading another restaurant's orders | Optional (45s) | Shows tenancy; passed on 2026-12-03 (status change covered by an automated test) |
| 1 | Declined payment | **No**, say it from the record | Paymob has no declined test card; the real decline on 2026-12-01 (order `Y4P5`) is in `docs/acceptance.md` |

## Backup plan

### Cloudflare or the Wi-Fi goes down

1. Say nothing dramatic: "Live demos love the internet. We'll switch."
2. Switch the laptop to the **phone hotspot** (it is already allowed in Atlas). Check `https://<tunnel>/api/v1/health`. The tunnel usually reconnects by itself with the same address within a minute.
3. If the address changed: restart the tunnel, `npm run demo:url -- <new address>`, Ctrl+C the server, `npm run demo`. Log in again on all devices and scan the **new** QR from the print page on the laptop.
4. Still stuck after ~1 minute: **play the screen recording** and narrate over it (use the same script below). Don't spend more than a minute debugging in front of the audience.

### No internet at all

The database is online, so the app can't run. **Play the recording**, and show `docs/acceptance.md` for the checks.

### Paymob fails (the page doesn't load, or the payment is stuck)

Keep the demo going with the **simulated callback**, which doesn't need Paymob:

1. On the guest phone: order, tap *Pay … by card*, press **Back**. The order is left unpaid.
2. Laptop, terminal 3: `npm run demo:repeat-callback -- <code>`
3. Phone: reopen the order. It shows **paid**; the ticket appears on the kitchen board; carry on from step 7.
4. **Say:** "Paymob's test environment isn't answering, so I'm sending the confirmation myself. This is the same signed message Paymob would send; it also shows why we ignore duplicates." Don't pretend it was a real payment.

If the phone itself is the problem, use the private Brave window on the laptop as the guest.

### Local-network version (last resort before the video)

Only if the tunnel is blocked and the hotspot doesn't help: see "No tunnel at all" in `docs/demo-day.md`. It uses the **development** database and a simulated payment (`npm run simulate-paid`). Tell the audience.

### The recording

Record a full order (QR, cart, pay, kitchen, waiter, served) as the very last item of the rehearsal. Keep it under 2 minutes and fast enough to narrate in the same time as the live demo.

## After the demo

Ctrl+C in both terminals. The public address stops working, and old QR cards stop working with it.
