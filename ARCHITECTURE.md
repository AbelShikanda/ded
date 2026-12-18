# Architecture

## High-level

```
Browser (React PWA, Dexie/IndexedDB) ──HTTP /api──▶ Fastify API ──▶ SQLite (better-sqlite3)
        │                                                │
        ├─ local/demo mode when /api/health unreachable  ├─ AES-256-GCM encrypted AI keys
        └─ outbox + cursor-based sync                    └─ uploads, text extraction, AI adapters
```

### Packages

- **`packages/shared`** — single source of truth for the domain model used by both API
  and web: entity interfaces, `SYNC_ENTITIES`, zod validation schemas, privacy helpers
  (`isAiEligible`, `isKbEligible`, `DEFAULT_PRIVACY`), user preferences/defaults, AI
  provider catalog and capability ids, and `APP_VERSION`.
- **`apps/api`** — Fastify 5 with `@fastify/cookie`, `@fastify/cors`, `@fastify/rate-limit`,
  `@fastify/multipart`. Own modules: `config`, `context` (DI of db/config/clock),
  `db/` (schema/migrations), `lib/` (crypto, http helpers), `services/` (auth, mail,
  sync, access, extract, authorized AI context), `services/ai/` (provider adapters,
  routing, usage, prompts), `routes/` (`auth`, `account`, `sync`, `files`, `knowledge`,
  `sharing`, `ai`).
- **`apps/web`** — React 18 + Vite 6 + TypeScript PWA. Dexie is the primary client
  datastore; stores are zustand; routing is `BrowserRouter` with `basename` derived from
  `BASE_URL`. `vite-plugin-pwa` handles manifest and service worker precaching.

## Data & sync model

- Every synced record has `id`, `ownerId`, `createdAt`, `updatedAt`, `deletedAt` and
  `serverVersion` (optimistic concurrency). Entities are listed in `SYNC_ENTITIES`.
- Writes go through `saveRecord`/`saveEntry`, which update Dexie immediately, emit a
  data-change event and enqueue an outbox operation when connected.
- `/api/sync/push` applies batched creates/updates/deletes in order and detects
  conflicts when `baseVersion` doesn't match the server version; conflicts can be
  resolved from Settings → Sync (`force` overwrite or keep server).
- `/api/sync/pull?cursor=&limit=` returns changes after a monotonic sequence cursor so
  clients can incrementally refresh.
- Server-side queries are always scoped to the authenticated owner; sharing access is
  re-checked on the server via `access.ts`.

## Ownership & organization tenancy

- **`user_id` is the permanent ownership boundary for every personal record.** Diary
  dates, entries, entry versions, tasks, commitments, goals, reminders, knowledge items,
  documents, AI conversations/messages, reports and templates remain personal even when
  the user belongs to an organization.
- **Organizations never inherit personal diary access.** Organization membership is
  resolved only by `checkOrganizationAccess` in `apps/api/src/services/access.ts`;
  `checkAccess`, sync queries, AI context selection and sharing do not consult
  organization membership. Access to another person's record still requires an explicit,
  revocable share.
- **Personal entity tables do not have an `organization_id` column.** Future
  organization-owned resources must use a separate explicit model rather than
  overloading personal ownership. See
  [`docs/adr/0001-organization-tenancy.md`](docs/adr/0001-organization-tenancy.md).
- **Migration `003_organizations` is additive.** It introduces `organizations`,
  `organization_members`, `organization_invitations`, `plans`, `subscriptions` and
  `usage_counters`. Invitations store only a token hash and expire. Subscriptions and
  usage counters belong to exactly one of a user or an organization, enforced by
  database checks and partial unique indexes.
- Organization membership rows use roles `owner`, `admin` and `member`; only active
  memberships in active organizations resolve successfully. Invitations and workspace
  UI are intentionally not implemented in this increment.

## Privacy & AI authorization

- Four privacy flags live on entries, knowledge items, documents and reports:
  `aiAccessible`, `kbEligible`, `shareable`, `restricted`.
- `isAiEligible` requires `aiAccessible && !restricted` (plus `approved` status and
  `kbEligible` for Knowledgebase content). `restricted` content is always excluded.
- AI requests are built by `services/context.ts` from authorized records only; every
  response carries `[S#]` citations mapped back to sources, and proposed actions are
  returned as JSON that the client must confirm before execution.
- Provider API keys are encrypted at rest with AES-256-GCM derived from `APP_SECRET`.

## Auth & security

- Sessions use an httpOnly, SameSite=Lax cookie containing a random token; only its
  SHA-256 hash is stored server-side, with expiration and revocation support.
- Passwords and PINs use Argon2id on the server; PINs also maintain a PBKDF2 verifier
  locally so offline unlock works in the PWA.
- Mutating cookie-authenticated requests require the `x-requested-with: ded-web` CSRF
  header and an allowed `Origin`; CORS is restricted to `WEB_ORIGINS`.
- TOTP MFA with hashed recovery codes, email verification and password reset tokens
  (dev mode can expose tokens via `EXPOSE_DEV_TOKENS`), security audit events, and
  rate limits on sensitive endpoints.
- API responses default to `Cache-Control: no-store` (file downloads set an explicit
  private cache policy). API and nginx send nosniff/frame/referrer/permissions/CORP
  headers; nginx adds a strict CSP and `server_tokens off`; the optional Caddy HTTPS
  profile adds HSTS. The service worker never caches `/api` responses.
- In production: set `APP_SECRET`, `WEB_ORIGINS`, `APP_URL`, `COOKIE_SECURE=true`,
  `EXPOSE_DEV_TOKENS=false`, and configure real email delivery (`MAIL_TRANSPORT=smtp`
  or `resend`; `log` remains the development default). Docker/npm deployment, HTTPS
  proxy, readiness endpoint, SQLite backups and monitoring are documented in the README.
- PIN lock is a screen-lock convenience, not database encryption at rest. The security
  review, residual risks and staged at-rest encryption plan are in
  [`docs/security-review.md`](docs/security-review.md); the unlock/WebAuthn decision is in
  [`docs/adr/0002-diary-unlock-and-webauthn.md`](docs/adr/0002-diary-unlock-and-webauthn.md).

## Local-first & offline

- When `/api/health` is unreachable the web client runs in explicitly labeled local
  mode against IndexedDB with full feature access except server-dependent operations
  (document extraction, sharing with other users, server AI provider calls).
- If the device previously signed in to a server account, a non-secret session snapshot
  is cached locally so the cached diary still opens offline; it is re-validated with
  `/api/auth/me` when the server returns, and cleared on sign-out or a 401.
- Local PIN unlock uses the stored PBKDF2 verifier; auto-lock runs while idle.
- The PWA service worker precaches the app shell and uses network-only for `/api`.
- Notifications and reminders are generated locally. Quiet hours defer the whole
  scheduler tick; recurring reminders advance from their planned time (not tick time)
  and catch up to the next future occurrence; per-category and in-app/browser switches
  are applied before delivery. Browser-only notifications keep a hidden dedupe row so
  repeated ticks cannot re-alert. Completing, cancelling, rescheduling, disabling or
  deleting linked reminders/tasks/commitments/goals clears their active notifications.
- Productivity links: commitment→task conversion records the task ID on the commitment
  and keeps status history; goal “Add task” prefills the goal link; milestone changes
  roll up into goal progress (completion is 100%, reopening recomputes from milestones);
  recurring task completion is idempotent and respects `until`.

## Accessibility & navigation

- The authenticated shell provides a skip link to `#main-content`, updates
  `document.title` per route and moves focus to the main landmark after route changes.
- The shared `Modal` names itself with `aria-labelledby`, focuses the first control,
  traps Tab/Shift+Tab, closes on Escape and restores focus on close.
- PIN unlock uses a labeled keypad group and live status/error announcements.
- Mobile bottom navigation uses 44px minimum touch targets and `NavLink` supplies
  `aria-current`; focus-visible outlines are defined globally and reduced-motion
  preferences disable transitions/animations.
- Automated WCAG A/AA checks (axe) run in Playwright on login, home, diary and settings.
  Phase 1 evidence is recorded in [`docs/phase-1-verification.md`](docs/phase-1-verification.md).
- Phase 6 audits all 14 authenticated routes at desktop/mobile, a representative tablet
  matrix, notification menu/modal fit, reduced-motion behavior and all five themes with
  axe; calendar contrast, search link styling and settings label defects were fixed.
  Mobile CSS collapses grids/sidebar, keeps 44px nav targets and scrolls wide markdown
  tables inside content. Evidence: [`docs/phase-6-verification.md`](docs/phase-6-verification.md).

## Diary editing, autosave and history

- `DiaryPage` and `EntryEditor` serialize IndexedDB writes through a promise queue,
  track edit revisions so in-flight saves cannot clear newer dirty state, and flush
  pending edits on close, unmount, `pagehide`, `beforeunload` and hidden visibility.
- `RichTextEditor` hydrates its initial HTML on mount; entry deletion waits for queued
  saves so an autosave cannot resurrect a deleted record.
- `entry_versions` snapshots are deduplicated, restore snapshots current content before
  rolling back, and restore updates the editor's dirty/saved state.
- `BlockEditor` starts drag only from its grip, keeps labeled move buttons for keyboard
  users and announces reorder actions; local search indexes block content and diary tags.
- Phase 2 evidence is recorded in [`docs/phase-2-verification.md`](docs/phase-2-verification.md).

## Knowledge extraction

- Uploads are limited by `MAX_UPLOAD_BYTES` and processed asynchronously: PDF (unpdf),
  DOCX (mammoth), XLSX (xlsx), and text/markdown/csv/json/html are extracted, chunked,
  stored with a status (`pending`/`processing`/`ready`/`failed`) and searchable.
- Local mode disables document processing and directs users to knowledge items.

## AI guardrails

- `runUserCompletion` checks global enablement, the requested capability flag, monthly
  token limits and configured providers before any outbound request. Primary/fallback
  candidates are tried in order; failures record failed usage and surface a clear 502
  without returning provider API keys.
- When AI is disabled/unconfigured, the web UI explains the reason and Home falls back to
  on-device full-text search. Provider failures on the first or later conversation message
  are saved inline as an assistant failure message so the history is preserved and can
  recover on retry.
- Proposed actions are inert until Confirm. Confirmation is guarded against duplicate
  clicks, validates linked goal ownership and persists `status`/`result` on the message
  actions so reloads do not re-enable completed or dismissed actions.
- Phase 4 evidence is recorded in [`docs/phase-4-verification.md`](docs/phase-4-verification.md).

## Knowledge & document lifecycle

- Document uploads are bounded by `MAX_UPLOAD_BYTES`, stored under the owner's upload
  directory, extracted/chunked, and synced as `knowledge_documents` with chunks in
  `knowledge_chunks`. Detail/reprocess/delete routes enforce ownership; delete removes
  chunks, file rows and the stored file.
- Knowledge approval extracts content from plain text, HTML fallback or block markdown,
  links `sourceEntryId`, preserves restricted privacy flags, and reuses an existing item
  for repeat/idempotent approval. Web document list merges preserve cached extracted text
  and server versions instead of overwriting them with list metadata.
- Phase 5 evidence is recorded in [`docs/phase-5-verification.md`](docs/phase-5-verification.md).

## Reports & Intelligence

- Report generation is deterministic by default (`features/reports/generate.ts`),
  producing markdown plus source references for the chosen period and kind. Generated
  reports persist before preview and default to `aiAccessible: false`.
- AI enhancement is optional and uses the `reportGeneration` capability with
  authorized context only.
- Markdown/HTML/DOCX exports avoid duplicate titles and preserve source metadata.
- Intelligence computes deterministic insights from local data and can run AI
  research/analysis sessions; results can be saved as reports.

## Testing & quality

- API: Vitest (forks, single fork) covers auth, privacy/AI authorization, sync
  conflicts, account changes, extraction and AI provider routing (mock provider).
- Web: Vitest covers date/recurrence logic, formatting, deterministic report generation,
  diary/search models, notification scheduling/preferences/lifecycle, task/commitment/goal
  models, AI availability/action execution, knowledge approval/document merging and
  report export fidelity. TypeScript strict mode and ESLint cover the whole monorepo.
- Playwright E2E covers auth/diary, Phase 2 autosave/history/blocks/search, Phase 3
  notification bell and commitment/goal linking, Phase 4 AI-disabled/provider-failure/
  action confirmation, Phase 5 knowledge approval/document lifecycle/report exports,
  Phase 6 desktop/tablet/mobile-theme axe and bundle/lazy-route performance budgets,
  tasks, sharing, sync conflicts, PWA offline/share target, backup restore/sync and
  automated WCAG A/AA checks (axe-core).
- Phase evidence is recorded under `docs/phase-{3,4,5,6}-verification.md`; final
  acceptance and CI/release verification are in `docs/phase-7-verification.md`.
- CI runs lint, typecheck, API tests, web tests, full build and Playwright Chromium E2E
  on pushes/PRs; the release workflow runs semantic-release on `main` to bump/tag/publish
  versions.
