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
- Password stored only as a scrypt hash. Five wrong logins per IP lock that IP out for 15 minutes.
- Writes also require an `x-admin-request` header, which a cross-site form cannot send.
- Uploads: max 15 MB each, 20 per request, and the file's bytes must be a real JPEG, PNG, WebP or
  AVIF. Files get random names; the original name is never used on disk.

## Data

- `data/albums.json` is created from `data/seed.json` on first start. It and `uploads/` are
  your content: back them up, they are git-ignored.
