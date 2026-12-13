# הכסף שלי

Personal, read-only finance PWA. Signs in with Google and reads a private Google Sheet
that a separate scraper fills. This repo holds only app code: no financial data, no
sheet ID, no secrets. The sheet link is entered on the device and kept in its local storage.

- `npm run dev` / `npm test` / `npm run build`
- Deployed to GitHub Pages by `.github/workflows/deploy.yml` on every push to `main`.
