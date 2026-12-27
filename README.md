# PickSnap

Studios share a shoot online; clients pick the photos to print; the studio gets the list of
selected files. Photos are compressed in the browser into one small WebP per photo (at most
40 KB, used as both thumbnail and preview) plus an HQ copy (at most 400 KB, 2048 px) that loads
when a photo is opened: always for the studio, and for clients when the studio turns on
"Show photos in HD to the client" for the event. RAW originals never leave the studio's computer.
Studios can also import from a Google Drive folder shared as "Anyone with the link"
(set `GOOGLE_API_KEY`); the server then makes the same small images.

Stack: React (Vite) + Django 5.2 + Django REST Framework + PostgreSQL, Procrastinate for
background jobs, Cloudflare R2 for storage. One monolith: Django serves the built React app.

## Run it locally

Needs Docker.

```bash
cp .env.example .env
docker compose up --build
```

| What | Where |
| --- | --- |
| App (Vite dev server) | http://localhost:5173 |
| Django API and admin | http://localhost:8000 |
| Email inbox (Mailpit) | http://localhost:8025 |
| Local S3 storage (SeaweedFS) | http://localhost:8333, keys `devkey` / `devsecret` |
| PostgreSQL | localhost:5433, database `photo`; app role `photo_app` / `photo_app` |

The web container runs migrations and creates the storage bucket on start. Local storage uses
SeaweedFS as an S3-compatible stand-in for R2, because MinIO no longer publishes images.

The app connects as `photo_app`, which is **not** a PostgreSQL superuser, so row-level security
applies (see `backend/apps/core/tenancy.py`). If you created the database volume before this
role existed, reset it once with `docker compose down -v`.

### Demo data

```bash
docker compose exec web python manage.py seed_demo
```

Creates two studios with an owner, a staff member and two events each, plus a platform admin.
All demo accounts use the password `demo-pass-2026` (override with `DEMO_PASSWORD`).

| Account | Email |
| --- | --- |
| Studio 1 owner / staff (Studio plan) | `owner@lensandlight.test` / `staff@lensandlight.test` |
| Studio 2 owner / staff (free trial) | `owner@goldenhour.test` / `staff@goldenhour.test` |
| Platform admin (Django admin) | `admin@platform.test`, plus an authenticator code: run `python manage.py setup_admin_2fa admin@platform.test` first |

Other local test accounts (created during development, not by `seed_demo`):

| Account | Login | Password |
| --- | --- | --- |
| Browser Test Studio owner | `owner@browsertest.test` | the demo password |
| Client gallery for "Priya and Arun Wedding" | username `priya-5685` at /gallery/login | the demo password |
| Load-test studio owner (after `seed_load_test`) | `loadowner@loadtest.test` | `load-test-pass-2026` (`LOAD_TEST_PASSWORD`) |
| Load-test client gallery | username `loadclient` | same as above |

These exist only in your local database. Never use these passwords on a real server.

Emails sent by the app (verification, password reset, staff invitations) appear in Mailpit.
The client gallery is at http://localhost:5173/gallery/login; share an event from its page to get a login.
The Sprint 0 spike page is at http://localhost:5173/dev/spikes (development only).

## Deploying

Album Design needs `./scripts/get-photocraft.sh` once for local work; see
[docs/album-design.md](docs/album-design.md).

See [docs/deployment.md](docs/deployment.md) for what hosting needs, the environment variables and
the first-deploy checklist, [docs/security.md](docs/security.md) for the security model, and
[docs/runbook.md](docs/runbook.md) for backups, load tests and incidents.

## Tests and checks

```bash
docker compose exec web pytest                                    # backend tests
docker compose exec web python manage.py makemigrations --check   # no missing migrations
cd backend && uv run ruff check . && uv run ruff format --check . # backend lint
cd frontend && npm run lint && npm test && npm run build          # frontend
cd frontend && npm run coverage                                   # frontend, with a coverage table
```

There are 376 automated tests (220 backend, 156 frontend). What they cannot check, such as
real RAW files, Safari, real phones and real payments, is listed as manual cases in the
"PickSnap: Test Cases" document.

The `copy-tool/` folder is a separate small app (see `copy-tool/README.md`) that the production image serves at `/copy/`, and the event page's "Copy selected files to local" button opens it; with its own `npm run lint`, `npm test` and `npm run build`.

CI runs all of these on every pull request (`.github/workflows/ci.yml`) and builds the
production image.

## Layout

```text
backend/            Django project
  config/           settings (all from environment variables), urls, wsgi
  apps/core/        tenant scoping and row-level security, storage, health check, SPA view
  apps/studios/     Studio (the tenant)
  apps/accounts/    users (email login, Owner and Staff roles), auth and staff API
  apps/events/      events and albums (row-level security on)
  apps/photos/      upload manifest, signed upload URLs, size checks (40 KB, HQ 400 KB), Drive import, photo list, clean-up jobs
  apps/clients/     client logins, gallery API, selections (limit enforced), submission,
                    selection review, exports (CSV, list, Lightroom, copy scripts), archive
  apps/billing/     plans, subscriptions, trial and plan limits, Razorpay checkout and webhooks
  apps/audit/       append-only log of shares, submissions, exports, staff changes
  apps/notifications/ emails, sent as background jobs
  apps/spikes/      Sprint 0 storage spike endpoints (only when SPIKES_ENABLED=true)
frontend/           React app (TypeScript, Vite, React Router)
  src/pages/        sign-in, sign-up, password, email confirmation, events, event, staff screens
  src/gallery/      client gallery: login, grid, swipe viewer, select, notes, submit
  src/upload/       folder uploader: compress, upload, confirm in batches; pause and resume
  src/auth/         logged-in user state
  src/compression/  RAW preview extraction, WebP compression to 40 KB and HQ 400 KB, worker pool
  src/api/          API client (session cookie and CSRF)
docker/             Dockerfile (dev and production targets), local DB role, SeaweedFS, R2 CORS template
docs/               deployment guide, security notes, operations runbook
scripts/            database backup and restore drill
loadtest/           Locust load test
```

## Sprint 0 spikes

The spike page (http://localhost:5173/dev/spikes) is used to settle the Sprint 0 exit criteria.

1. **Compression.** Choose a folder of real RAW and JPEG files from the studios' cameras. The page
   extracts each RAW file's embedded JPEG preview, compresses one image (up to 1200 px) to WebP
   under 40 KB, and reports success by file type, sizes, quality
   and time per photo. Click a row to judge quality full screen. **Download CSV report** saves the
   results to share with the team.
2. **Storage.** Uploads five previews straight to storage with signed URLs, has the server check
   each size (anything over 40 KB is refused or deleted), and shows them through 15-minute signed
   delivery URLs.

Still to do in Sprint 0: run the compression page on real camera files from at least three brands,
review image quality with studios, test on Safari (WebP encoding support), and choose the hosting
provider, then point staging at a real R2 bucket.

## Production image

```bash
docker build -f docker/Dockerfile --target production -t photo-selection .
```

The same image runs the web process (Gunicorn, the default command) and the worker
(`python manage.py procrastinate worker`).
