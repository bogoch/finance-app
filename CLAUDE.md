# הכסף שלי (finance-app)

Yonatan's personal, read-only finance PWA. Live at https://bogoch.github.io/finance-app/.
Project state, decisions and operations live in the private repo `bogoch/Finance-manager`
(`PROJECT.md`, `DECISIONS.md`, `OPERATIONS.md`, `CLAUDE.md`): read them before changing anything.

**This repo is public.** Never commit financial data, the sheet id or link, tokens, account
numbers or names of accounts. The sheet link and the GitHub token live only in the device's localStorage.

## Run, test, build, release
- `npm ci`, `npm run dev`, `npm test` (node --test on `tests/*.test.ts`), `npm run build`
- CI (`ci.yml`) tests and builds every branch and PR; push to `main` deploys to Pages (`deploy.yml`).
- Version: short commit + build date, shown at the bottom of Settings.
- Hebrew changelog for Yonatan: `CHANGELOG.md`; add a line for every user-visible change.

## UI rules
- Hebrew RTL, phone first (check 320/360/390 and 1280), auto light/dark.
- Design direction: calm, exact, private. Warm neutrals, one teal accent, Noto Sans Hebrew, weights <= 600.
- Verify UI with Playwright, routing `sheets.googleapis.com` to synthetic rows (never real data).
  Use Android `isMobile` emulation: it is what exposed past overflow bugs.
- UI changes: show Yonatan before/after screenshots.

## Merge mode
`main` (personal project): verified changes may go straight in. Always wait for Yonatan's explicit OK on:
changes to the sheet's structure (tabs, columns), sign-in and permissions, anything that deletes
user data (rows, rules, settings), and production config (Pages, OAuth client, deploy workflow).
