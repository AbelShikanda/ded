## [1.1.0](https://github.com/AbelShikanda/ded/compare/v1.0.0...v1.1.0) (2026-12-18)

### Features

* **api:** add organization-ready tenancy ([7313310](https://github.com/AbelShikanda/ded/commit/7313310f1b2af43b161aff45ced4da16d6efaeb3))
* **web:** refine block reordering and search indexing ([0ec08a1](https://github.com/AbelShikanda/ded/commit/0ec08a1d315d8332364545f22aa02b12649aac38))

### Bug Fixes

* **api:** add no-store and hardening response headers ([d677180](https://github.com/AbelShikanda/ded/commit/d67718032ca01bb516c8af45373709a528075e33))
* **security:** add CSP and HSTS deployment headers ([dea48dc](https://github.com/AbelShikanda/ded/commit/dea48dc9592f45c1923ddb2187f0bad95856577c))
* **web:** harden diary autosave and version restore ([2e12957](https://github.com/AbelShikanda/ded/commit/2e129579d7ba96d2aa34c45f13b9850c7469b311))
* **web:** improve navigation and accessibility ([825cedd](https://github.com/AbelShikanda/ded/commit/825ceddca4f638cb7b2d35b1b249cefb7f542210))

# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Phase 7 final verification: CI/release workflows now install Playwright Chromium and
  run the full E2E suite before release; final acceptance evidence (`docs/phase-7-verification.md`)
  records 24/24 E2E, 36 API tests, 68 web tests and workflow/version validation.
- Phase 6 responsive/accessibility/performance audit: all-route desktop+mobile axe/
  overflow coverage, tablet and five-theme checks, 44px nav, modal/menu fit and
  reduced-motion assertions, production JS/CSS budgets and lazy-route chunk checks.
- Phase 5 knowledge/report regression: block-aware approval and previews with
  idempotent approval/restricted preservation, document upload/extract/search/reprocess/
  delete API coverage, refresh merge preserving extracted text/versions, report
  persistence/privacy defaults and non-duplicating MD/DOCX exports.
- Phase 4 AI regression: pure availability evaluation, disabled-AI local fallback,
  inline provider-failure/recovery, persisted confirmed/dismissed action states,
  duplicate-confirm busy guard, action ownership checks and Phase 4 API/web/E2E coverage.
- Phase 3 notifications/productivity regression: quiet-hours deferral, reminder cadence
  preservation, browser-only dedupe, owner-scoped notifications, linked-notification
  cleanup, bell accessibility labels and Playwright coverage for reminders,
  commitment→task linking and goal milestone/task flows.
- Phase 2 diary editing regression: serialized autosave queues with unmount/visibility
  flush, Saving/Unsaved/Saved status, version snapshot preview/restore E2E, accessible
  block reorder controls with live announcements and Phase 2 Playwright coverage.
- Additive `003_organizations` migration: organizations, memberships, hashed/expiring
  invitations, plans, single-owner user/organization subscriptions and per-owner usage
  counters. Personal entity tables remain owned only by `user_id`.
- Tenant authorization seam (`checkOrganizationAccess`, `isPersonalRecordOwner`) kept
  separate from personal/shared record access, with tests proving organization
  membership never grants access to another member's diary records.
- Accessibility and navigation pass: skip link, route-change focus management,
  route-specific document titles, accessible modal focus trap/restore, labeled PIN keypad
  with live status/error announcements, 44px mobile bottom-nav targets and
  `prefers-reduced-motion` support.
- API auth regression coverage for password change (other sessions revoked), logout-all
  and security/no-store headers; account deletion now verifies upload cleanup and cascade
  of files/sessions in tests.

### Changed
- API responses default to `Cache-Control: no-store` while preserving explicit private
  cache policy for file downloads.
- Local search now indexes block text/items/captions/links, diary tags and legacy
  `contentHtml` fallback; block drag starts from a dedicated grip.

### Fixed
- Phase 6 accessibility polish: outside-month calendar contrast, underlined inline
  search link, settings email label association, mobile markdown-table scrolling and
  long-word overflow prevention; removed a duplicate menu CSS rule.
- Generated reports now persist before preview and default to not AI-accessible;
  Markdown and DOCX exports no longer duplicate the report title; approving block entries
  creates populated items, preserves restricted flags and ignores duplicate clicks;
  refreshing knowledge documents no longer drops cached extracted text/server versions.
- Provider failure on the first assistant message in a new conversation now records an
  inline assistant failure (instead of only a transient toast); action confirmations
  persist across reloads and cannot be executed twice by rapid clicks.
- Notification quiet hours now defer all due notifications and reminders until the
  window ends; recurring reminders no longer drift to tick time; browser-only alerts no
  longer repeat every tick; stale notifications are cleared when linked work is closed
  or rescheduled.
- Recurring tasks spawn at most one next occurrence for repeated completion; commitment
  edits record status history and commitment→task conversion links the new task; goal
  reopening recomputes milestone progress and goal “Add task” prefills the goal.
- Reopened diary pages and entries now display saved rich-text HTML on initial mount.
- Autosave no longer loses sub-debounce edits on navigation/unmount, clears newer dirty
  state from stale saves, or races entry deletion; switching diary dates closes the
  entry editor instead of moving a draft to another date.
- Restoring an entry version resets editor dirty/saved state and syncs the restored body.

### Security
- nginx adds Content-Security-Policy, COOP, CORP, cross-domain policy and server-token
  suppression; optional Caddy HTTPS profile adds HSTS.
- PIN copy now states that the PIN is a screen lock and does not encrypt diary data at
  rest.

### Documentation
- ADR 0001 documenting the organization tenancy and personal-ownership boundary.
- ADR 0002 documenting the PIN unlock decision, WebAuthn requirements and the distinction
  between authentication unlock and at-rest encryption.
- Security review with residual risks and a staged at-rest encryption plan
  (`docs/security-review.md`).
- Phase 1 verification evidence (`docs/phase-1-verification.md`).
- Phase 2 verification evidence (`docs/phase-2-verification.md`) plus search/model
  regression tests (`search.test.ts`, `model.test.ts`) and diary Phase 2 E2E.
- Phase 3 verification evidence (`docs/phase-3-verification.md`) plus notification,
  task, commitment and goal model tests and productivity Phase 3 E2E.
- Phase 4 verification evidence (`docs/phase-4-verification.md`) plus AI availability/
  action tests, API AI-disabled/outage regression tests and Phase 4 E2E.
- Phase 5 verification evidence (`docs/phase-5-verification.md`) plus knowledge model,
  export, API document-lifecycle tests and Phase 5 E2E.
- Phase 6 verification evidence (`docs/phase-6-verification.md`) with device/theme
  matrix, performance budgets and Phase 6 E2E.
- Phase 7 final acceptance/CI/release verification (`docs/phase-7-verification.md`).
- Acceptance gap matrix covering all 20 final acceptance criteria and remaining
  non-blocking product gaps.
- Architecture ownership, security, accessibility and organization tenancy rules.

## [1.0.0] - 2026-12-18

### Added
- Monorepo with shared domain package, Fastify/SQLite API and React/Vite/Dexie PWA client.
- Diary pages, entries, templates, history, attachments, archive and rich-text/block editing.
- Inbox capture and local full-text search across all record types.
- Calendar with month, week and year views aggregating diary pages, entries, tasks,
  commitments, goals and reminders.
- Tasks (list/board, recurrence, subtasks, attachments, history), commitments with
  follow-ups and task conversion, and goals with milestones and updates.
- Knowledgebase items, entry review queue, document upload/extraction/chunking and privacy controls.
- Deterministic intelligence insights, AI research/analysis, and report generation with
  Markdown/HTML/DOCX/print export.
- Sharing with role-based access, comments, revocation and access auditing.
- Multi-provider AI assistant (OpenAI, DeepSeek, OpenAI-compatible, Anthropic, Google,
  OpenCode native) with primary/fallback routing, token limits, citations and confirmable actions.
- Account security: Argon2id passwords/PINs, TOTP MFA with recovery codes, session
  management, audit events, CSRF/origin protection, offline PIN verification and auto-lock.
- PWA offline-first support: base-aware manifest with shortcuts, screenshots, maskable
  icons and share target; Workbox app-shell precaching with network-only API; install
  prompt with iOS guidance; update prompt with manual/hourly checks; offline banner and
  offline-ready notice; persistent-storage request and storage panel; sync outbox,
  cursor pull and conflict resolution.
- One-click launcher and desktop shortcut (`scripts/ded-launcher.sh`,
  `scripts/install-shortcut.sh`) starting the API on port 8400 and web app on port 5173.
- Offline-first session snapshot: previously signed-in server accounts reopen cached
  diary data offline, re-validate on reconnect and clear the snapshot on sign-out.
- Backup restore in Settings → Data & Privacy: validate, preview and merge JSON exports
  (server or local format), preserving IDs, applying preferences/profile and queuing sync.
- Route-level code splitting for all authenticated pages, reducing the initial JS bundle.
- Production hardening: Dockerfile multi-stage API/PWA images, docker-compose with
  optional Caddy HTTPS, nginx SPA/reverse-proxy config, `.env.example`, SMTP/Resend mail
  transports, `/api/ready`, security headers, online SQLite backup script with retention.
- Playwright E2E suite (auth/diary, tasks, sharing, sync conflicts, PWA offline/share
  target, backup restore/sync, accessibility checks), expanded API tests, GitHub
  Actions release workflow with semantic-release, version sync script, CHANGELOG and
  automated tagging.
- Accessibility pass: WCAG A/AA contrast fixes across all five themes and the diary
  paper surface, verified by axe-core in Playwright.
- ESLint flat config, web Vitest suite, README/ARCHITECTURE/CHANGELOG documentation,
  GitHub Actions CI and GitHub Pages deployment workflow.
