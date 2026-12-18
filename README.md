# Digital Executive Diary

A premium, local-first personal diary, executive assistant, and knowledge environment.
Write daily pages, capture entries, run tasks, commitments and goals, build a curated
Knowledgebase, generate reports, and use an AI assistant that only sees records you
explicitly authorize.

**Version:** 1.1.0 · **License:** private project

## Quick start (desktop)

The fastest way to open the app and its servers is the desktop shortcut
**Digital Executive Diary** on your Desktop (also in the application menu):

- Starts the API on **http://localhost:8400** (if not already running)
- Builds the web app if sources changed and serves it with `vite preview` on
  **http://localhost:5173** (so the service worker and PWA features are active)
- Opens the app in your default browser

Right-click the shortcut → *Start servers only (no browser)* starts the servers without
opening the browser. Reinstall/refresh the shortcut at any time with:

```bash
bash scripts/install-shortcut.sh
```

Launcher logs live in `${XDG_RUNTIME_DIR:-/tmp}/ded-launcher/`.

## Manual start

```bash
npm install                 # once (if better-sqlite3 was skipped: npm rebuild better-sqlite3)
npm run build -w @ded/shared
npm run start:app           # launcher: API + web + browser (equivalent to the shortcut)
# or run the two processes separately:
npm run dev:api             # API on :8400 (tsx watch)
npm run dev:web             # Vite dev on :5173 (HMR; service worker disabled)
npm run build && npm run preview -w @ded/web   # full PWA build on :5173
```

Production-style run of the API: `npm run build -w @ded/api && npm run start -w @ded/api`.
The API stores its SQLite database, uploads, and auto-generated signing secret in
`apps/api/data/` (override with `DATA_DIR`).

## What is included

- **Diary** — daily pages with intention, highlights, accomplishments, lessons,
  outstanding items, evening reflection, mood/rating, journal blocks, rich text,
  templates, attachments, archive, history. Debounced autosave is serialized and flushes
  when you close, navigate or background the app; entry versions can be previewed and
  restored; blocks can be reordered by drag handle or keyboard with live announcements.
- **Inbox & Search** — undated captures to file later; local full-text search across
  diary pages and tags, entries and block content, tasks, commitments, goals, knowledge,
  documents and reports.
- **Calendar** — month/week/year views combining diary pages, entries, tasks,
  commitments, goals and reminders.
- **Tasks, Commitments, Goals** — list/board views, priorities, due dates, recurrence,
  subtasks, attachments, status history, follow-ups, milestones and progress updates.
  Commitments convert into linked tasks, goals prefill linked task creation, and
  recurring tasks spawn one next occurrence with an optional repeat-until date.
- **Reminders & notifications** — seeded planning/reflection reviews plus custom and
  recurring reminders; an in-app bell with read, snooze and dismiss, category and
  quiet-hour preferences, optional browser notifications, and generated nudges for due
  tasks, commitments and goal target dates.
- **Knowledgebase** — curated knowledge items, entry review queue (including block
  content), document upload and text extraction (PDF, DOCX, XLSX, TXT/MD/CSV/JSON, HTML)
  with chunking, reprocess/delete cleanup and privacy controls (`AI-accessible`,
  `KB-eligible`, `Shareable`, `Restricted`).
- **Intelligence & Reports** — deterministic insights, AI research/analysis, and
  report generation (weekly/monthly/goal/commitments/digest/custom) saved to Reports
  and exportable to Markdown, HTML, DOCX or print without duplicate titles.
- **Sharing** — share entries, reports, knowledge items or documents with role-based
  access, comments, revocation, and audit of shared access.
- **AI providers** — OpenAI, DeepSeek, custom OpenAI-compatible endpoints, Anthropic,
  Google and OpenCode native servers; primary/fallback routing, monthly token limits,
  citations, and action proposals that require confirmation. Disabled AI falls back to
  local search, provider failures are shown inline in the conversation, and confirmed
  or dismissed action states persist across reloads with duplicate-confirm guards.
- **Security & account** — email verification, password reset, PIN lock with offline
  unlock verifier, TOTP MFA with recovery codes, session management, audit events,
  2FA-ready cookies, CSRF/origin protection, Argon2id hashing, AES-256-GCM secrets.
- **Responsive accessibility** — audited at desktop 1280×800, tablet 820×1180 and mobile
  360×780 across all 14 authenticated routes and five themes with axe WCAG A/AA, no
  horizontal overflow, 44px mobile navigation targets, contained modals/menus,
  skip-link/focus management and reduced-motion support.
- **PWA** — installable, offline-first client with Dexie local database, sync outbox,
  conflict detection/resolution, and an explicit local/demo mode when the API is
  unreachable. Includes a base-aware manifest (app id, shortcuts, screenshots,
  categories, maskable icons, share target), Workbox service worker with app-shell
  precaching, network-only API caching (no private data cached), image runtime cache,
  explicit update prompt with hourly/visibility checks, install flow (native prompt +
  iOS Share → Add to Home Screen guidance), offline banner and offline-ready notice,
  persistent-storage request and storage quota panel (Settings → App & Offline).

## Repository layout

```
packages/shared   Domain types, zod schemas, version, privacy rules, AI catalog
apps/api          Fastify + SQLite API, auth, sync, files, knowledge, sharing, AI adapters
apps/web          React + Vite + Dexie PWA client
scripts           Launcher and desktop shortcut installer
.github/workflows CI and GitHub Pages deployment
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for design details and [CHANGELOG.md](CHANGELOG.md)
for release history.

## Scripts (from repo root)

| Command | Purpose |
| --- | --- |
| `npm run start:app` | Launch API (:8400) + web (:5173) and open the browser |
| `npm run shortcut` | Install/refresh the desktop and app-menu shortcut |
| `npm run dev` | Dev servers with watch (API + web via concurrently; service worker disabled) |
| `npm run build` | Build shared, API and web (web also emits `404.html` for SPA fallback) |
| `npm run typecheck` | Typecheck shared, API and web |
| `npm run lint` | ESLint across the repo |
| `npm test` | Build shared, then run API and web Vitest suites |
| `npm run test:e2e` | Build and run the Playwright end-to-end suite (auth, diary, tasks, sharing, sync conflicts, PWA/offline) |
| `npm run backup:api` | Online SQLite backup of the API database (default `apps/api/data/ded.sqlite` → `backups/`, keeps 14) |
| `npm run release` | Run semantic-release locally (CI runs it on pushes to `main`) |
| `npm run version:sync -- 1.2.3` | Sync every workspace `package.json`, lockfile and `APP_VERSION` |
| `npm run version:show` | Print the shared app version |

## PWA behaviour

- **Production build required for the service worker:** `scripts/ded-launcher.sh` (the
  desktop shortcut) builds the web app and serves the production preview on port 5173,
  so install prompts, offline caching and update notifications work out of the box.
  `npm run dev` keeps the service worker off for fast HMR.
- **Installability:** manifest with `id`, `scope`, `start_url` (all base-aware for
  GitHub Pages), 192/512 any + maskable icons, apple-touch-icon, shortcuts (Diary,
  My Day, Inbox, New task), wide/narrow screenshots, and a share target that saves
  shared text/links straight into the Entry Inbox.
- **Offline:** the app shell, fonts, icons and assets are precached so the app opens
  without a connection. API calls are `NetworkOnly` (never cached) to protect private
  data; same-origin images use a bounded stale-while-revalidate cache. Data changes go
  to IndexedDB and the sync outbox, and flush when connectivity returns. After a
  successful server sign-in a non-secret session snapshot is cached locally so cached
  diary data opens offline; it is re-validated on reconnect and cleared on sign-out.
- **Updates:** `registerType: 'prompt'` — new versions wait until you approve
  “Update now”. Checks run on load, when returning to the tab (throttled) and hourly;
  Settings → App & Offline has a manual check and offline/storage status.
- **Storage durability:** Settings → App & Offline can request persistent storage so
  the browser does not evict your local diary, and displays an IndexedDB/quota estimate.
- **Requirements:** service workers and install prompts need HTTPS or localhost.
  Lighthouse/Chrome may require a user gesture / engagement before showing
  `beforeinstallprompt`; iOS Safari uses Share → Add to Home Screen (shown in-app).
- **Mobile notes:** on iOS/iPadOS install via Safari Share → Add to Home Screen
  (push-less web apps cannot wake in the background; reminders fire while the app is
  open). On Android/Chrome use the in-app Install button or browser menu → Install app;
  installed apps get the Diary, My Day, Inbox and New task shortcuts and the Inbox share
  target. Offline edits sync when the browser regains connectivity, and the update
  prompt never reloads the app without your approval. Regular JSON exports are the
  safest backup for device-local databases, especially if storage persistence is not
  granted.

## Configuration

| Variable | Default | Notes |
| --- | --- | --- |
| `PORT` | `8400` | API port |
| `HOST` | `0.0.0.0` | API bind address |
| `DATA_DIR` | `./data` (API cwd) | SQLite DB, uploads, `.app-secret` |
| `APP_SECRET` | auto-generated | ≥32 chars; hashed to derive the encryption key |
| `WEB_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Allowed browser origins/CORS/CSRF |
| `APP_URL` | first `WEB_ORIGINS` entry | Public URL used in verification and reset emails |
| `COOKIE_SECURE` | `true` in production, else `false` | Secure session cookie flag |
| `MAIL_TRANSPORT` | `log` | `log` (local `mail.log`), `smtp` or `resend` |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` / `SMTP_USER` / `SMTP_PASS` | — | SMTP settings when `MAIL_TRANSPORT=smtp` |
| `RESEND_API_KEY` | — | API key when `MAIL_TRANSPORT=resend` |
| `MAIL_FROM` | dev default | From address for SMTP/Resend |
| `LOG_LEVEL` | `info` | Fastify/Pino log level |
| `BACKUP_DIR` / `BACKUP_KEEP` | `backups` / `14` | `backup:api` output directory and retention |
| `SESSION_TTL_DAYS` | `30` | Session lifetime |
| `MAX_UPLOAD_BYTES` | `26214400` | Upload size limit (25 MB) |
| `EXPOSE_DEV_TOKENS` | `true` outside production | Return verification/reset tokens in API responses for local development (never enable in production) |
| `VITE_API_PROXY` | `http://localhost:8400` | Vite dev proxy target |
| `VITE_BASE` | `/` | Web base path (set to `/<repo>/` for GitHub Pages) |

Email delivery defaults to a local `mail.log` via `apps/api/src/services/mail.ts` for
development. Set `MAIL_TRANSPORT=smtp` (or `resend`) with the variables in
`.env.example` for real verification and password-reset emails, and keep
`EXPOSE_DEV_TOKENS=false` in production.

## Data export, restore and backups

- **Export / restore in the app:** Settings → Data & Privacy exports every synced entity,
  preferences and profile as JSON. **Choose backup file…** validates a server or
  local-mode export, previews the record counts, then merges records by ID (updates
  matching IDs, keeps data not in the backup, skips tombstones/duplicates), restores
  preferences/profile and queues server-account records for sync. Server conflicts are
  surfaced in Settings → Sync rather than silently overwritten.
- **Server database backups:** `npm run backup:api` performs an online SQLite backup
  using `better-sqlite3`'s backup API after an integrity check, writes
  `backups/ded-<timestamp>.sqlite` and prunes older copies. Schedule it with cron, e.g.
  `15 2 * * * cd /path/to/ded && npm run backup:api`. In Docker:
  `docker compose exec api node /app/scripts/backup-api.mjs --db /data/ded.sqlite --out /backups`.

## Production deployment (Docker + HTTPS)

`.env.example` lists every production setting; copy it to `.env` and set at least
`APP_SECRET` (32+ random chars), `WEB_ORIGINS`, `APP_URL`, `COOKIE_SECURE=true`,
`EXPOSE_DEV_TOKENS=false` and your mail transport.

```bash
cp .env.example .env        # edit secrets/origins/mail settings
docker compose up -d --build # web on http://localhost:${WEB_PORT:-8080}, API internal only
# HTTPS with automatic Let's Encrypt certificates (Caddy):
DOMAIN=diary.example.com docker compose --profile https up -d
```

- The `api` image runs as a non-root user with `/data` persisted in the `ded-data`
  volume, exposes `/api/health` and `/api/ready` (database readiness), and has a
  container healthcheck. Logs are JSON via Pino on stdout (`docker compose logs -f api`).
- The `web` image serves the production PWA with nginx, SPA fallback, long-lived hashed
  assets, no-cache `index.html`/`sw.js`, gzip and `/api` reverse proxy (including upload
  size and forwarded proto headers). The optional `caddy` profile terminates TLS and
  proxies to `web`; set `WEB_ORIGINS=https://$DOMAIN` and `APP_URL=https://$DOMAIN`.
- Use `docker compose ps` and `curl -fsS http://localhost:${WEB_PORT:-8080}/api/ready`
  for monitoring. For non-Docker hosts put the same nginx/Caddy rules in front of the API
  and static build (`npm run build`), and run the API with `NODE_ENV=production`.
- Credit-card-free hardening built in: Argon2id hashes, httpOnly SameSite cookies,
  CSRF/origin checks, rate limits, no-store API caching, security headers on API and nginx
  (including CSP/COOP/CORP and HSTS via Caddy), upload limits, secrets encrypted at rest,
  and no API response caching in the service worker. The Phase 1 security review,
  residual risks and at-rest encryption plan are in
  [`docs/security-review.md`](docs/security-review.md); unlock/WebAuthn decisions are in
  [`docs/adr/0002-diary-unlock-and-webauthn.md`](docs/adr/0002-diary-unlock-and-webauthn.md).

## GitHub Pages deployment

`.github/workflows/pages.yml` builds `apps/web` with `VITE_BASE=/<repo-name>/` and
deploys `apps/web/dist` to Pages on pushes to `master`/`main` or `v*` tags. Because the
Pages build is static with no `/api` backend, it opens in clearly labeled local mode;
run the API separately (e.g. locally on port 8400) for full multi-user sync, sharing
and server-side AI features.

## CI, E2E and semantic versioning

`.github/workflows/ci.yml` runs lint, typecheck, API/web tests, the full build, installs
Playwright Chromium and runs the full E2E suite on pushes and pull requests. `npm run test:e2e` runs Playwright against the production
build with an isolated API database (covering auth/diary, Phase 2 autosave/version/history,
block reorder and search flows, Phase 3 reminders/notification bell and commitment/goal
linking, Phase 4 AI-disabled/provider-failure/action-confirmation flows, Phase 5
knowledge approval/document lifecycle/report export, task recurrence, sharing/revocation,
sync conflicts, PWA installability/offline/share target, backup restore/sync, Phase 6
desktop/tablet/mobile and five-theme axe audits, bundle budgets/lazy-route checks, and
automated WCAG A/AA checks with axe on login, home, diary and settings). Phase 2 evidence
is in [`docs/phase-2-verification.md`](docs/phase-2-verification.md), Phase 3 in
[`docs/phase-3-verification.md`](docs/phase-3-verification.md), Phase 4 in
[`docs/phase-4-verification.md`](docs/phase-4-verification.md), Phase 5 in
[`docs/phase-5-verification.md`](docs/phase-5-verification.md), Phase 6 in
[`docs/phase-6-verification.md`](docs/phase-6-verification.md) and final acceptance in
[`docs/phase-7-verification.md`](docs/phase-7-verification.md) (24/24 E2E, 36 API tests,
68 web tests, CI/release workflow verification).

`.github/workflows/release.yml` runs typecheck, lint, unit tests, build and the Playwright
E2E suite before running `semantic-release` on pushes to `main` using Conventional Commits (`feat:` minor, `fix:` patch, `BREAKING CHANGE:` major). It
updates `CHANGELOG.md`, syncs all workspace versions and `APP_VERSION` via
`scripts/set-version.mjs`, commits the release, tags `vX.Y.Z`, creates the GitHub
Release; the push to `main` deploys Pages (Pages is not tag-triggered). Releases
`v1.0.0` and `v1.1.0` are already tagged.
