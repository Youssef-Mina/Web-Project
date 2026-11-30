# M8 notes (pilot readiness)

Items decided during M7 that belong to M8. Not built yet.

## Per-restaurant Paymob accounts (CLAUDE.md rule 7)

Today one Paymob account in `server/.env` takes every restaurant's meal payments
(`PAYMOB_SECRET_KEY`, `PAYMOB_PUBLIC_KEY`, `PAYMOB_HMAC_SECRET`, `PAYMOB_CARD_INTEGRATION_ID`).
Rule 7 says each restaurant is the merchant for its own meals, so before the pilot:

- Store each restaurant's Paymob keys, HMAC secret and card integration id on the restaurant,
  encrypted at rest (key from `.env`), never returned by any API.
- `/pay` creates the intention with the order's restaurant keys.
- The callback finds the order first, then checks the HMAC with that restaurant's secret.
- Manager or admin screen to enter and test the keys; a restaurant without keys can't take card orders.
- Platform subscriptions stay a separate payment stream on the platform's own account.

Found in the M7.2 security pass.
