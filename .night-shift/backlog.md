# Backlog 2026-12-22
value 1-5 · effort S/M/L · risk

| # | Task | Type | V | E | Risk | Status |
|---|---|---|---|---|---|---|
| 01 | Category rules respect direction (money in / out) | bug | 4 | S | low | done |
| 02 | Safe writes: queue, no double upload, update-now lock and retry, keep unknown settings keys | bug | 5 | M | med | done |
| 03 | Honest numbers: future rows, end of short month, refunds, stale and merged installments, late bills | bug | 5 | M | med | done |
| 04 | Transaction sheet: category first, feedback, back button closes, scroll lock, focus, errors visible | design | 4 | M | med | done |
| 05 | Small layout fixes: scroll to top on tab change, singular counts, empty month, 320px breaks, bidi | design | 3 | S | low | done |
| 06 | Per-card freshness on home (a card that stopped updating is noticed) | bug | 5 | S | low | done |
| 07 | Offline: precache build, own caches only, update bar, maskable icon, shortcuts | bug | 4 | M | med | own draft PR 13 (needs the phone) |
| 08 | Alerts: two at a time, tap opens the transaction | design | 3 | S | low | done |
| 09 | "Why more / less" under the monthly delta | feature | 5 | S | low | done |
| 10 | Guided triage of everything in "other" | feature | 4 | M | low | done |
| 11 | Bank file: reminder when old, shortcut from income card, settings order | design | 4 | S | low | done |
| 12 | Renaming a category keeps its transactions | bug | 3 | M | med | done |
| 13 | Budget per category | feature | 4 | M | low | done |
| 14 | "New since you last opened" card | feature | 4 | S | low | done |
| 15 | Desktop layout: two columns in months and settings | design | 2 | M | med | building |
| 16 | "Not a subscription": hide a wrong recurring detection | feature | 3 | S | low | done |
| 17 | Load the Excel reader only on upload; synthetic codes in tests and comments | perf | 2 | S | low | done |
| 18 | One simulated user run (user-test, personal) and its fixes | check | 3 | M | low | running |
| 19 | Bank charges stay "active" between monthly uploads (rent looked stopped after 40 days) | bug | 4 | S | low | done |
| 20 | More built-in merchant names (common chains landed in "other"; gas company counted as groceries) | bug | 3 | S | low | done |
| M | Moonshot: "הכסף הפנוי", six months forward: committed vs free money, what-if on subscriptions | feature | 5 | L | med | draft PR 12 |

## Ruled out tonight
- "New merchant" alert: Yonatan decided against it in the spec.
- Next bill per card: needs a column the app does not have.
- Anything in workflows, sign-in and token handling: in the report for Yonatan.
