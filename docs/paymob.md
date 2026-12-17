# Paymob (Egypt): what we use and where it comes from

Checked 2026-11-29. Sources:

- Context7 `/paymobaccept/paymob-node` (Paymob's official Node SDK): Intention payload shape.
- Paymob developer docs (developers.paymob.com):
  - Create Intention: `/paymob-docs/developers/intention-apis/create-intention`
  - Unified Checkout (Redirection): `/paymob-docs/developers/checkout-experiences/unified-checkout-redirection`
  - HMAC Transaction Callback: `/paymob-docs/developers/webhook-callbacks-and-hmac/hmac/hmac-transaction-callback` (last updated June 1, 2026)
  - Test Credentials: `/paymob-docs/need-help/faq/test-credentials`, as copied in Paymob's GitHub repo
    `PaymobAccept/Paymob-AI-Integration-Skill` → `skills/paymob-integration/references/test-credentials.md`

## 1. Create a payment: Intention API

```
POST https://accept.paymob.com/v1/intention/
Authorization: Token <PAYMOB_SECRET_KEY>
Content-Type: application/json
```

| Field | Our value |
|---|---|
| `amount` | `order.totalPiastres` from MongoDB. Paymob says "cents" and means piastres. Integer. |
| `currency` | `"EGP"` (must match the integration's currency) |
| `payment_methods` | `[PAYMOB_CARD_INTEGRATION_ID]` as a number. Test key → test integration id, or Paymob returns 404. |
| `items` | order lines: `name` (≤ 50 chars), `amount` (unit piastres), `quantity`, `description`. They must add up to `amount`. |
| `billing_data` | Guests don't log in, so we send placeholders: `"NA"` fields, `country: "EG"`, `email: "guest@example.com"`. **Paymob rejects `"NA"` as an email** (tested: 400 "Enter a valid email address"). |
| `special_reference` | `<orderId>-<attemptNumber>`, e.g. `6b0c…f93e8-2`. It comes back in the callback as `obj.order.merchant_order_id`. |
| `notification_url` | `${PUBLIC_API_URL}/api/v1/payments/paymob/callback` (server-to-server POST) |
| `redirection_url` | `${PUBLIC_API_URL}/api/v1/payments/paymob/return`. The guest is redirected there with transaction query params (card and wallet only). |

The response fields we use: `client_secret` (`egy_csk_test_…`), `intention_order_id` (the Paymob order id we
save as `paymobOrderId`) and `id` (`pi_test_…`).

**`special_reference` must be unique.** A second intention with the same reference fails with
`400 {"merchant_order_id":"An Order with ref: … already exists"}` (tested). So:

- `POST /orders/:id/pay` while `pending_payment` with an open attempt reuses the saved client secret.
- After `payment_failed`, it creates attempt n+1 with reference `<orderId>-<n+1>`, pushes it to
  `order.paymentAttempts` and sets the order back to `pending_payment`.
- Callbacks are matched to the order by `obj.order.id` (Paymob's order id, which the HMAC covers) against
  `paymentAttempts[].paymobOrderId`. `merchant_order_id` is not in the HMAC, so it is only a cross-check.
  (Orders from M4.1 used the plain order id as reference and have no attempts; they match on `order.paymobOrderId`.)

## 2. Send the guest to Unified Checkout

```
https://eg.checkout.paymob.com/?publicKey=<PAYMOB_PUBLIC_KEY>&clientSecret=<client_secret>
```

The public key is meant to be in this URL. The secret key and the HMAC secret must never be in it.

## 3. Callbacks (built in M4.2: `server/src/routes/payments.js`)

URLs for the Paymob dashboard (Developers → Payment Integrations → the card integration):

- Transaction processed callback: `${PUBLIC_API_URL}/api/v1/payments/paymob/callback`
- Transaction response callback: `${PUBLIC_API_URL}/api/v1/payments/paymob/return`

Both are also sent with every intention, so the dashboard values are a fallback.

**Moved to `/api/v1` (December 2026).** The old addresses `/api/payments/paymob/callback` and
`/api/payments/paymob/return` still work for one release: they are served directly, not redirected, because
Paymob's dashboard and intentions created before the move still hold them and a server-to-server callback
may not follow a redirect. Update the two dashboard values to the `/api/v1/...` addresses above.

- **Transaction processed callback**: POST JSON to `notification_url`, shaped `{ "type": "TRANSACTION", "obj": { ... } }`.
  `hmac` comes as a **query parameter** (`?hmac=...`). This is the only callback that may mark an order paid.
  Its body is several KB, so this router parses JSON with a 256kb limit (the rest of the app uses 20kb).
- **Transaction response callback**: GET to the redirection URL with the same values as query params
  (`id`, `order_id`, etc.). It only drives what the guest sees. It never marks anything paid (CLAUDE.md rule 5).

Useful fields in `obj`: `id` (transaction id), `success`, `pending`, `amount_cents`, `currency`,
`order.id` (Paymob order id), `order.merchant_order_id` (our order id), `is_refunded`, `is_voided`, `error_occured`.

## 4. HMAC check

1. Take these values in **this exact order** (POST names; the GET callback uses `id` for `obj.id` and `order_id` for `order.id`):

   ```
   amount_cents, created_at, currency, error_occured, has_parent_transaction, obj.id,
   integration_id, is_3d_secure, is_auth, is_capture, is_refunded, is_standalone_payment,
   is_voided, order.id, owner, pending, source_data.pan, source_data.sub_type,
   source_data.type, success
   ```

   All of them except `obj.id` are read from inside `obj`, e.g. `obj.amount_cents`, `obj.order.id`, `obj.source_data.pan`.
2. Concatenate them as strings with no separator. Booleans are `true`/`false` in lower case.
   A missing or null value adds nothing (empty string). Paymob doesn't document this; it matches its PHP sample.
   Paymob's sample:
   `1000002024-06-13T11:33:44.592345EGPfalsefalse1920364654097558truefalsefalsefalsetruefalse217503754302852false2346MasterCardcardtrue`
3. HMAC-SHA512 of that string with `PAYMOB_HMAC_SECRET`, as hex.
4. Compare it with the `hmac` query param using a constant-time compare. If they differ, reject the callback.

What the callback does after the HMAC check (bad HMAC → 401, nothing stored):

1. Find the order by `obj.order.id`. If it's unknown, reply 200 and ignore it.
2. Store a `Payment`. A duplicate `paymobTransactionId` → 200, nothing else happens.
3. `amount_cents !== order.totalPiastres` or `currency !== "EGP"` → stored, order unchanged.
4. `pending: true` → wait for the final callback.
5. Success → one `findOneAndUpdate({ _id, status: { $in: ["pending_payment", "payment_failed"] } })` → `paid`, `paidAt`, history.
   `payment_failed` is included because a guest can retry on the same checkout page after a decline,
   and Paymob then sends a success for the same intention. `paid` is not in the filter, so this runs once.
   A second success (e.g. old and new attempt both paid) is logged as a possible refund.
6. Failure → `findOneAndUpdate({ _id, status: "pending_payment", paymobOrderId: <this attempt> })` → `payment_failed`.
   A late decline for an older attempt can't fail the current one.

The return redirect (GET) verifies its HMAC too, but only to decide whether to hand out the tracking link
(`PUBLIC_BASE_URL/orders/<id>?t=<trackingToken>`). It never changes an order.

## 5. Test credentials (test keys and test integration id only)

| Card | Number | Name | Expiry | CVV |
|---|---|---|---|---|
| Mastercard | `5123456789012346` | Test Account | 01/39 | 123 |
| Mastercard | `5123450000000008` | Test Account | 01/39 | 123 |
| Visa | `4111111111111111` | Test Account | 01/39 | 123 |

Test mobile wallet: `01010101010`, MPIN `123456`, OTP `123456`.

- Paymob publishes no "declined" test card. To test failures, ask Paymob support; don't guess.
- Test intentions and transactions are kept for 30 days.
- Kiosk, BNPL, Apple Pay and Google Pay can't be tested in sandbox.

### Paying without Paymob (development only)

`npm run simulate-paid -- <shortCode>` (in `server/`, with `npm run dev` running) sends our callback route a signed
success callback for the newest `pending_payment` order with that code. Tap "Pay by card" for the order first.
The stored `Payment.raw.simulated` is `true`. It refuses when `NODE_ENV=production` or the Paymob keys are live.
It is not proof that a real Paymob success works.

## 6. Our `.env` keys

`PAYMOB_SECRET_KEY`, `PAYMOB_PUBLIC_KEY`, `PAYMOB_HMAC_SECRET`, `PAYMOB_CARD_INTEGRATION_ID`, `PUBLIC_API_URL`
(the public HTTPS address of this API, which Paymob calls back). `PAYMOB_API_KEY` belongs to the older auth-token flow,
isn't used by the Intention API, and should not be in `.env`.

For now there is one Paymob account in `.env` for all restaurants. CLAUDE.md rule 7 (each restaurant is its own merchant)
means keys will move to each restaurant in M8: see `docs/m8-notes.md`.
