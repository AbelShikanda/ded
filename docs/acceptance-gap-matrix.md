# Acceptance gap matrix

Baseline: Digital Executive Diary **1.0.0** (commit `4ee94d6`).

Status meanings:

- **Met** — implemented and covered by automated or documented manual verification.
- **Partial** — implemented with a known limitation that does not break the core flow.
- **Planned** — not implemented; tracked in the phase backlog.

| # | Acceptance criterion | Status | Evidence / remaining gap |
| --- | --- | --- | --- |
| 1 | Users register and access independent personal diaries | Met | Registration/login/session tests in `apps/api/tests/auth.test.ts`; all personal rows scoped by `user_id`. |
| 2 | Authentication and diary unlocking work | Met | Email verification, password reset, password change, TOTP MFA, recovery codes, PIN set/verify/change/remove, auto-lock and session revocation are implemented and covered by `apps/api/tests/auth.test.ts`. PIN/WebAuthn decision: ADR 0002. WebAuthn/biometric unlock is **Planned**. |
| 3 | Continuous journals and multiple entries per date | Met | `diary_dates` holds one journal per date; `diary_entries` holds independent entries with optional date/time. Autosave flush and version restore covered in `apps/web/e2e/phase2-diary.spec.ts`; base create/sync E2E in `apps/web/e2e/auth-diary.spec.ts`. |
| 4 | Rich text and flexible content blocks | Met | `RichTextEditor`, `BlockEditor`, block schema in `packages/shared/src/entities.ts`; Phase 2 added initial rich-text hydration, grip-only drag-and-drop, labeled keyboard reorder controls with live announcements, and block-content search indexing. Covered in `phase2-diary.spec.ts`, `search.test.ts` and `model.test.ts`. |
| 5 | Entries can be created and edited offline | Met | Dexie-first writes and outbox; diary/entry autosave queues writes and flushes on leave; PWA/offline E2E in `apps/web/e2e/pwa.spec.ts` and `sync-conflict.spec.ts`, plus Phase 2 autosave E2E. |
| 6 | Sync preserves records and handles conflicts | Met | Cursor pull, optimistic versions, conflict detection and explicit resolution; API and E2E tests. |
| 7 | Daily, weekly, monthly and annual views | Met | `apps/web/src/pages/CalendarPage.tsx` implements all four views with navigation and activity indicators. |
| 8 | Undated entries can be assigned to dates | Met | Entry Inbox and date assignment flow in `apps/web/src/pages/InboxPage.tsx`; covered by diary E2E. |
| 9 | My Day provides a useful overview | Met | `apps/web/src/pages/MyDayPage.tsx` combines schedule, priorities, deadlines, commitments, goals, reflection and optional AI briefing. |
| 10 | Tasks, commitments and goals connect to diary records | Met | Domain models in `apps/web/src/features/{tasks,commitments,goals}` with entry/goal/task links and history. Phase 3 verifies commitment→task linking, goal-prefilled task creation, milestone progress and idempotent recurrence in `tasks/__tests__`, `commitments/__tests__`, `goals/__tests__` and `phase3-productivity.spec.ts`. |
| 11 | Notifications respect preferences | Partial | In-app and browser notifications, category switches, quiet-hours deferral, snooze/read/dismiss, linked-record cleanup and deduplication are covered by `notifications.test.ts` and `phase3-productivity.spec.ts`. Push/background delivery while the app is closed remains **Planned**. |
| 12 | Assistant works with authorized information | Met | Server-built context honors privacy flags and returns citations; AI authorization tests in `apps/api/tests/ai.test.ts`, `ai-regression.test.ts` and `privacy.test.ts`. Phase 4 verifies disabled fallback, inline provider-failure/recovery and confirmed action persistence in `phase4-ai.spec.ts` and `actions.test.ts`. |
| 13 | AI providers configured independently | Met | Provider catalog and adapters for OpenAI, Anthropic, OpenCode, Google, DeepSeek and custom endpoints; connection testing and routing. Phase 4 adds provider-outage 502/usage tests across chat/research/briefing and web inline failure/recovery coverage. |
| 14 | Knowledgebase supports user-managed information and documents | Met | Knowledge items, document upload/extraction/chunking, review queue and privacy controls. Phase 5 adds full upload/search/reprocess/delete API tests, block-aware approval/previews, restricted-flag preservation, duplicate-click protection and document refresh merge tests; Playwright in `phase5-knowledge-reports.spec.ts`. |
| 15 | Diary entries selectively included in intelligence | Met | Independent `aiAccessible`, `kbEligible`, `shareable` and `restricted` flags; server-side eligibility checks. |
| 16 | Intelligence reports reference underlying sources | Met | Deterministic reports carry `SourceRef`s; AI responses include `[S#]` citations. Phase 5 fixes report persistence and default privacy, and verifies Markdown/HTML/DOCX exports (no duplicate titles) in `export.test.ts` and `phase5-knowledge-reports.spec.ts`. |
| 17 | Privacy and access permissions enforced server-side | Met | Ownership checks in sync/access routes; sharing re-checks privacy and permissions; isolation tests. Organization tenancy is additive and documented in ADR 0001. |
| 18 | Application installable as a PWA | Met | Manifest, service worker, install prompt, offline shell and update flow; PWA E2E. |
| 19 | Interface works across desktop, tablet and mobile | Met | Responsive shell/navigation and writing layout. Phase 6 audited desktop (1280×800), tablet (820×1180) and mobile (360×780) routes for axe WCAG A/AA, overflow, 44px targets, modal/menu fit and reduced motion; all five themes pass core-view axe checks. Evidence in `docs/phase-6-verification.md` and `phase6-responsive-a11y.spec.ts`. |
| 20 | Semantic versioning and automated GitHub deployment work | Met | Shared `APP_VERSION`, semantic-release, changelog, CI and GitHub Pages deployment verified in Actions. Phase 7 adds Playwright E2E to CI/release workflows, validates workflow YAML and aligns versions to 1.0.0. |

## Material gaps not blocking 1.0.0 acceptance

1. **Organizations/workspaces UI** — schema and authorization seams only; no member or invitation UI.
2. **WebAuthn/biometric unlock** — PIN unlock is available; platform authenticator support is planned.
3. **Push/background notifications** — reminders currently fire while the app is open.
4. **Encryption at rest** — AI credentials and MFA secrets are encrypted; diary SQLite content and uploads rely on host disk encryption. Staged plan in `docs/security-review.md`.
5. **External web research** — intelligence uses only user-authorized records.
6. **Generated PDF** — reports support print-to-PDF, DOCX, Markdown and HTML; direct PDF generation is planned.

## Verification gates

- Phase 1: complete — verification evidence in `docs/phase-1-verification.md` (organization migration, tenant seams, auth/security/accessibility/PWA/account audits).
- Phase 2: complete — verification evidence in `docs/phase-2-verification.md` (autosave flush, version restore, block drag/reorder, search indexing regression).
- Phase 3: complete — verification evidence in `docs/phase-3-verification.md` (quiet hours, reminder cadence, delivery preferences, bell lifecycle, task/commitment/goal regression).
- Phase 4: complete — verification evidence in `docs/phase-4-verification.md` (disabled/local fallback, provider outage/recovery, action confirmation once + persisted state).
- Phase 5: complete — verification evidence in `docs/phase-5-verification.md` (document lifecycle/search, block-aware approval, report persistence and MD/HTML/DOCX exports).
- Phase 6: complete — verification evidence in `docs/phase-6-verification.md` (desktop/tablet/mobile matrix, five-theme axe checks, contrast/label fixes, bundle budgets and lazy-route verification).
- Phase 7: complete — final verification and acceptance evidence in `docs/phase-7-verification.md` (typecheck/lint/API+web unit/build, 24/24 E2E, CI/release/workflow/version checks).

## Final acceptance status

All 20 criteria are verified for the 1.0.0 scope: **19 Met**, **1 Partial (#11 Notifications)** because push/background delivery while the app is closed remains Planned. The six material post-1.0.0 gaps listed above are documented and non-blocking. See `docs/phase-7-verification.md`.
