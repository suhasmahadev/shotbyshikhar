# shotbyshikhar backend

Serves the albums API, the uploaded photos and the hidden `/admin` panel.
Needs Node 22.9 or newer.

## First run

```bash
cd backend
npm install
cp .env.example .env            # Windows: copy .env.example .env
npm run hash-password -- "choose-a-long-password"
```

Paste the printed `scrypt$...` value into `ADMIN_PASSWORD_HASH` in `.env`, set `ADMIN_USER`,
and put a long random string in `SESSION_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

## Develop

Two terminals:

```bash
cd backend  && npm run dev      # API on http://localhost:8787
cd frontend && npm run dev      # site on http://localhost:5173, proxies /api and /uploads
```

Admin panel: http://localhost:5173/admin (not linked anywhere on the site).

## Adding photos in bulk

Put your photos in the drop folder, `backend/import/`. It has one folder per album, named after the
album: `Weddings`, `Pre-Wedding`, `Portraits`, `Corporate`, `Candid`, `Aerial`. The folder is
git-ignored, so on a fresh copy of the project create it yourself. Then run:

```bash
cd backend
npm run import-photos
```

- JPG, PNG, WebP and AVIF files are added to the matching album in name order. If the album has no
  cover yet, the first photo added becomes the cover.
- Your files stay where they are; the site uses optimised copies in `uploads/`.
- Run it again whenever you add files. Photos already imported are skipped, including ones you later
  deleted in the admin panel (the list is kept in `data/imported.json`).
- A folder that matches no album is skipped. Create the album in the admin panel first.
- Stop the backend before importing and start it again afterwards. A running backend does not see
  the new photos, and saving something in the admin panel would overwrite them.

## Production

```bash
cd frontend && npm run build
cd ../backend && NODE_ENV=production npm start
```

The backend then serves the built site, `/admin` and the API on one port. Run it behind HTTPS:
with `NODE_ENV=production` the session cookie is `Secure` and is not sent over plain HTTP.

## Security, in short

- `/admin` being unlinked is not the protection. Every write endpoint checks a signed,
  HttpOnly, SameSite=Strict session cookie issued only after a correct password.
- Password stored only as a scrypt hash. Each wrong login is slowed down, and five per IP lock that IP
  out for 15 minutes (on Vercel the count is per running instance).
- Writes also require an `x-admin-request` header, which a cross-site form cannot send.
- Uploads: max 15 MB each, 20 per request, and the file's bytes must be a real JPEG, PNG, WebP or
  AVIF. Files get random names; the original name is never used on disk.

## Tests

`npm test` in `backend/`. It needs no Vercel account; the Blob store is replaced by one in memory.

## Data

- `data/albums.json` is created from `data/seed.json` on first start. It and `uploads/` are
  your content: back them up, they are git-ignored.

## Deploying the admin on Vercel

Do this once in the Vercel project that serves the site:

1. **Storage** tab > **Create Storage** > **Blob** > set the access to **Public** (it cannot be changed
   later). Connect the store to this project. If the dialog offers **Add a read-write token env var to
   this connection**, tick it: that adds `BLOB_READ_WRITE_TOKEN`. Without it the backend uses
   `BLOB_STORE_ID`, which Vercel adds by itself. Keep the default variable names.
2. **Settings** > **Environment Variables**, for Production:
   - `ADMIN_USER`: the login name
   - `ADMIN_PASSWORD_HASH`: the `scrypt$...` line printed by `npm run hash-password -- "your-password"`
     (without quotes)
   - `SESSION_SECRET`: a random string of 32 or more characters (command under "First run")
3. Redeploy. New variables only apply to new deployments.

Then open `/admin` on the site. If something is missing, the page says what. The public site keeps
working either way.

How it behaves there:

- New photos go to the Blob store. The album list is saved there as `data/albums.json`; every saved
  version is also kept under `data/versions/`. Until the first save, the list comes from the exported
  photos (`data/static-albums.js`).
- An edit shows in the admin at once and on the public site within about a minute.
- Photos over 3.5 MB are shrunk in the browser before upload, because Vercel rejects requests over 4.5 MB.
- If two people save at the same moment, the last save wins.
- Preview deployments connected to the same store edit the live albums. Connect the store to Production
  only to avoid that.
- On the free plan, going over the Blob limits (1 GB, 10,000 simple and 2,000 advanced operations a
  month) blocks the store for 30 days. One photo upload uses about three advanced operations.

## Admin or import script?

- **Live site:** use `/admin` on the live site. Once something has been saved there, the Blob store is
  the album list, and `import-photos` / `export-photos` no longer change what the live site shows.
- **Before the first live save** you can still work locally: `npm run import-photos`, then
  `npm run export-photos`, then commit `frontend/public/photos/` and `backend/data/static-albums.js`.
- `export-photos` empties `frontend/public/photos/` first. The live album list still points at those
  files, so do not commit an export in which photos are missing that the live site shows.
