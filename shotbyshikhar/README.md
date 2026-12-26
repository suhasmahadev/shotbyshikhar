# Shot by Shikhar

Portfolio site for Shikhar, wedding and event photographer.
Black and ivory; the site's one idea is the darkroom print: a blank ivory
sheet the photograph develops onto.

## Layout

```
photos/            the client's photographs, one folder per album (see photos/README.md)
frontend/          the whole site (Vite + vanilla TypeScript, no framework)
api/admin.js       serverless function behind the admin panel
vercel.json        static deploy: build frontend/, serve frontend/dist
```

## Working on it

```
cd frontend
npm install
npm run dev       # regenerates the photo manifest, then serves
npm run build     # type-checks, regenerates, builds to dist/
```

Everything is baked at build time from `/photos` — the public site uses no
runtime API and no database. To change the pictures, change `/photos` and
redeploy, or use the admin panel below.

## Admin panel (`/admin`)

A password-protected page for adding and removing photos without touching
code. It does not store files on a server: it commits them to this GitHub
repository through `api/admin.js`, which makes Vercel rebuild the site, so
changes are live a few minutes after Publish. Photos are resized to
2400 px JPEG in the browser before upload (EXIF and GPS data never leave
the admin's machine).

Set these environment variables in the Vercel project (Settings →
Environment Variables), then redeploy once:

| Variable | Value |
|---|---|
| `ADMIN_PASSWORD` | the password for `/admin` — pick a long one |
| `GITHUB_TOKEN` | a fine-grained personal access token for `suhasmahadev/shotbyshikhar` with **Contents: read and write** permission only ([create one here](https://github.com/settings/personal-access-tokens/new)) |
| `GITHUB_REPO` | `suhasmahadev/shotbyshikhar` |
| `GITHUB_BRANCH` | `main` |
| `PHOTOS_PATH` | `shotbyshikhar/photos` (the photos folder's path inside the repository) |

The Vercel project must be connected to the GitHub repository with
auto-deploy on push (the default), and its Root Directory must be
`shotbyshikhar`. The admin page is `noindex` and never linked from the site.

## Facts that still need confirming

`frontend/src/config.ts` holds the WhatsApp number, YouTube channel URL and
the form delivery endpoint. Each related button or form stays hidden (or
points to Instagram) until its value is filled in, so nothing on the site
pretends to work.
