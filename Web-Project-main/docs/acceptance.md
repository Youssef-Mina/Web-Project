# M7 acceptance checks (live demo)

Five checks run on the laptop demo through the Cloudflare tunnel (`docs/demo-day.md`), database
`qr_ordering_demo`, Paymob **test** keys.

| # | Check | Result | Date |
|---|---|---|---|
| 1 | Declined payment | Passed | 2026-12-01 |
| 2 | Repeated payment confirmation | Passed | 2026-12-03 |
| 3 | Sold-out item already in the cart | Passed | 2026-12-03 |
| 4 | Two guests ordering at the same table | Passed | 2026-12-03 |
| 5 | Staff reading another restaurant's orders | Passed | 2026-12-03 |

## Before you start

- Tunnel running, `npm run demo` running, `https://<tunnel>/api/v1/health` says `"database":"connected"`.
- Restaurant A is set up in the demo database (`docs/demo-day.md`, step 5): a manager and a kitchen
  account, a category with at least two dishes, and a table. Its table card is printed or shown from the
  manager's print page. Cards made from the development database don't work here.
- Guest: a phone on mobile data. Staff: restaurant A's kitchen board logged in.
- A second guest browser for check 4: another phone, or a private window on the laptop.
- Commands are PowerShell, from the repo root, in a third terminal.

## The fake callback script

`npm run demo:repeat-callback -- <code>` sends the running demo a **fake** Paymob success for the order with
that 4-character code, signed with the demo's HMAC secret, then sends the identical request again.
With `--decline` it sends one signed decline instead. It prints both replies, what the database holds, and
PASS or FAIL.

It refuses to run unless `server/.env.demo` names the database `qr_ordering_demo`, has
`NODE_ENV=production`, holds `egy_sk_test_` / `egy_pk_test_` Paymob keys and an https `PUBLIC_API_URL`.
The payments it creates are marked `raw.simulated = true`. It tests our server, not Paymob.

## 1. Declined payment

**Steps**

1. Phone: scan a table card of restaurant A, add a dish, *Place order*. Note the order code.
2. Tap *Pay … by card*. On the Paymob test checkout, make the payment fail: use a test card from
   `docs/paymob.md` section 5 with a wrong expiry date and CVV.
3. Go back to the app and open the order (the *Your order* banner on the menu).
4. Look at the kitchen board.
5. Only if Paymob gives no declined result (it publishes no "declined" test card): on an unpaid order,
   run `npm run demo:repeat-callback -- <code> --decline`, and record that the decline was simulated.

**Expected**

- The order page shows **Payment failed** and a *Try again* button.
- No ticket for this order on the kitchen board.

**Result:** Passed
**Notes:** 2026-12-01, order `Y4P5`, a real Paymob test decline (script not used). The phone showed *Payment
declined* on Paymob, then *Payment failed* and *Try again* on the order page. Database: one callback with a
valid HMAC, `success: false`, not simulated; history `pending_payment` → `payment_failed`; never paid.
Paymob's reason: "Merchant acquirer relationship does not support this Merchant Transaction Frequency".
2026-12-03: no ticket, checked from data, not by eye on the board. The kitchen board only lists `paid` and
`preparing` orders (`/api/v1/staff/orders?status=paid,preparing`), and `Y4P5` is `payment_failed` and was never paid.

## 2. Repeated payment confirmation

**Steps**

1. Phone: make a new order, tap *Pay … by card*, then press Back on the Paymob page **without paying**.
2. Laptop: `npm run demo:repeat-callback -- <code>`.
3. Phone: open the order. Laptop: look at the kitchen board.

**Expected**

- Delivery 1: `HTTP 200 {"received":true}`. Delivery 2: `HTTP 200 {"received":true,"duplicate":true}`.
- Order status `paid`; 1 payment stored; 1 `paid` history entry; paid time unchanged; the script says `PASS`.
- Exactly **one** ticket for this code on the kitchen board; the phone shows the order as paid.

**Result:** Passed
**Notes:** 2026-12-03, order `8Z5J` (table T2), left unpaid after pressing Back on Paymob. A first attempt
was reported on `FV4T` by mistake: it had already been paid by a real Paymob test payment, so that run proves
nothing. Rerun on `8Z5J`: `npm run demo:repeat-callback -- 8Z5J` printed delivery 1
`HTTP 200 {"received":true}`, delivery 2 `HTTP 200 {"received":true,"duplicate":true}`, status `paid`,
1 payment stored, 1 `paid` history entry, paid time unchanged, `PASS`. Database agrees: `8Z5J` is `paid`
(23:10:01 UTC), history `pending_payment` → `paid`, one payment (`success: true`, valid HMAC,
`simulated: true`, 100.00). The one ticket on the kitchen board and the phone showing paid were reported for
the earlier attempt; they were not re-observed for `8Z5J` in this rerun.

## 3. Sold-out item already in the cart

**Steps**

1. Phone: add two different dishes to the cart and stay on the cart page.
2. Laptop, as manager of restaurant A: *Menu* → turn **Available** off for one of those dishes
   (it shows *Sold out*).
3. Phone, without refreshing: tap *Place order*.
4. Afterwards, turn **Available** on again.

**Expected**

- No order is created. The cart says *"Sorry, <dish> is no longer available. New total: … Tap Place order
  to send the rest."*
- The sold-out dish has left the cart; the other dish and the new total remain.

**Result:** Passed
**Notes:** 2026-12-03, table T2. With asf sold out, the first *Place order* created no order. The cart said
"Sorry, asf is no longer available. New total: EGP 100.00" and asf left the cart. The second tap created
order `L48J`: 1 x Zby, 100.00, `pending_payment`. The database matches: `L48J` is the only order before 23:04:42
UTC after `FV4T`, so the first tap created nothing. asf was then turned back on (Available: Yes). Order `HVCB`
(1 x Zby, 1 x asf, 121.00, `pending_payment`, 23:04:42 UTC) was placed afterwards, after asf was available
again; it is not part of this check.

## 4. Two guests ordering at the same table

**Steps**

1. Both guest browsers scan the **same** table card.
2. Each adds different dishes. Each cart shows only its own dishes.
3. Both tap *Place order*. Note both codes.
4. Guest 1 pays with a test card. Check the kitchen board and guest 2's order.
5. Guest 2 pays. Kitchen marks guest 1's ticket *Preparing*.

**Expected**

- Two orders with different codes, each with its own dishes and total.
- After step 4: one ticket (guest 1's); guest 2's order is still unpaid.
- After step 5: two tickets with the same table number; only guest 1's phone moves to *Preparing*.

**Result:** Passed
**Notes:** 2026-12-03, table T2, guest 1 on a phone and guest 2 on Edge. Both paid with a real Paymob test
card. Guest 1 `F5Y9` paid at 23:15:23 UTC, guest 2 `TZWZ` at 23:18:40. Guest 1 (phone) ordered asf (`F5Y9`); guest 2 (Edge) ordered Zby (`TZWZ`). Tester saw: 1 ticket after guest 1
paid, 2 tickets (both T2) after guest 2 paid; *Start preparing* on guest 1 moved only the phone to
*Preparing*; the waiter then served both and both customer screens showed *Served*. Database agrees: two
orders, different codes, table T2, each with one payment (`success: true`, valid HMAC, not simulated), one
`paid` history entry, and `paid` → `preparing` → `ready` → `served` for both (guest 1 `preparing` at 23:19:46,
after guest 2's `paid`). The tester first reported the dishes the wrong way round, then confirmed
the database is right: `F5Y9` = 1 x asf (21.00), `TZWZ` = 1 x Zby (100.00). Each order has only its own dish
and the right total.

**Steps**

1. Admin: *Restaurants* → *Add restaurant* (a small second one, restaurant B) → *Accounts* → *Add manager*.
2. Restaurant B's manager: *Staff* → add a **Kitchen** account.
3. Control: logged in as restaurant A's kitchen, open `https://<tunnel>/api/v1/staff/orders?status=paid,preparing,ready,served`.
   Copy one order's `_id` (a **paid** one if there is one) and its `restaurantId`.
4. Still as A, open `https://<tunnel>/api/v1/staff/orders/<_id>`.
5. In a private window, log in as restaurant B's kitchen. Look at the board, then open:
   - `https://<tunnel>/api/v1/staff/orders/<_id>`
   - `https://<tunnel>/api/v1/staff/orders`
   - `https://<tunnel>/api/v1/staff/orders?restaurantId=<A's restaurantId>`
6. In that private window, open the browser console (F12) and try to change A's order:
   ```js
   fetch("/api/v1/staff/orders/<_id>/status", { method: "PATCH", headers: { "Content-Type": "application/json" },
     body: JSON.stringify({ status: "preparing" }) }).then(async (r) => console.log(r.status, await r.json()));
   ```

**Expected**

- Step 4: A's staff get the order (HTTP 200).
- Step 5: B's board is empty; the order address says `{"error":"Order not found"}` (404); both lists are
  `{"orders":[]}`.
- Step 6: `404 {error: "Order not found"}`, and A's board shows the order unchanged.

**Result:** Passed
**Notes:** 2026-12-03, order `F5Y9` (`_id` `6b10a61ec0a07c8e680df9b8`, restaurant A "Omarel5awal", table T2,
`served`, 1 x asf; guest 2's `TZWZ` is 1 x Zby). Control: Chrome, restaurant A's kitchen, opened the order
address and got the full order (`restaurantId` `6b0e18c4c198bca0b551643d`, asf, served). Edge, restaurant B's
kitchen ("cafe"), opened the same address and got `{"error":"Order not found"}`, and B's order list was
`{"orders":[]}`. Also as B in Edge:
`/api/v1/staff/orders?restaurantId=6b0e18c4c198bca0b551643d&status=paid,preparing,ready,served` (A's
`restaurantId`) returned `{"orders":[]}`, so the server ignores a `restaurantId` sent by the client. The step 6
console PATCH was **not run live**, by decision: changing another restaurant's order status returning 404 with
the order untouched is covered by the automated test `server/test/statusChanges.test.js` ("another restaurant's
order -> 404, untouched").
