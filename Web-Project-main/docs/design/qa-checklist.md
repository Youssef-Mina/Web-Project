# Redesign R5: QA checklist

Branch `redesign-mustard`. Checked in Chromium at 390px (guest), 820px and 1280px (guest, staff, manager, admin).
API calls were mocked in the browser (no login, no database writes). Automated checks per screen: horizontal scroll,
text contrast (WCAG AA 4.5:1, 3:1 for large text, computed against the real background), accessible names on
buttons, links and fields, one font family, colour scan, console errors. Keyboard: Tab through each shell,
focus ring is 3px ink, 3:1 or better on its background.

Compared against `docs/design/pages/*.png` for look: mustard/ink/cream palette, Bricolage Grotesque, pill buttons, status badges.

| Screen | 390 | 820 | 1280 | Result |
|---|---|---|---|---|
| Scan prompt (unknown URL) | ok | ok | ok | fixed: serif heading → Bricolage |
| Guest welcome `/t/:token` | ok | ok | ok | pass |
| Guest menu (list and grid) | ok | ok | ok | fixed: dish icon link was default blue |
| Guest dish detail | ok | ok | ok | fixed: hard-coded brown → `--warn-fg` |
| Guest cart | ok | ok | ok | pass |
| Order status | ok | ok | ok | pass (live badge colours now use tokens) |
| Receipt | ok | ok | ok | pass |
| Staff sign in | ok | ok | ok | pass |
| Kitchen board | n/a | ok | ok | fixed: live badge used hard-coded colours |
| Waiter board | n/a | ok | ok | fixed: same as kitchen |
| My account (all staff) | n/a | ok | ok | fixed: still old teal button/links, serif heading, old inputs → restyled with UiButton + tokens |
| Manager overview | n/a | ok | ok | pass |
| Manager menu / dish form | n/a | ok | ok | pass |
| Manager orders | n/a | ok | ok | pass |
| Manager tables and QR | n/a | ok | ok | pass |
| Manager staff | n/a | ok | ok | pass |
| Admin dashboard | n/a | ok | ok | pass |
| Admin orders | n/a | ok | ok | pass |
| Admin restaurants | n/a | ok | ok | pass |
| Admin subscriptions | n/a | ok | ok | pass |
| Admin refunds | n/a | ok | ok | pass |

## Global fixes
- `styles.css`: removed the old tokens (`--nile`, `--nile-wash`, `--mist*`, `--sand*`, `--sold-out`, `--line-strong`,
  `--line-input`, `--quiet`, `--serif`, `--sans`). Nothing uses them any more.
- Keyboard focus ring changed from teal (`--nile`) to ink.
- Charts (`hour-bars`, `line-chart`) use `--muted`.

## Results
- Horizontal scroll: none on any screen/size.
- Contrast: no text under AA. Ink on mustard is about 9:1; muted on cream is above 6:1.
- Screen readers: every button, link and field has a name or label.
- Loading and error states (tables, kitchen board, guest menu) use the new alert/empty-state styles.
- Console: no app errors. Only a 401 from `/auth/me` for a guest (expected, handled).

## Not verified
- Real data and real sign-in: the user will check with the demo accounts.
- Pixel-level comparison with the PNGs was visual, not automated.
