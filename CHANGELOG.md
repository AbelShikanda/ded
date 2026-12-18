# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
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
