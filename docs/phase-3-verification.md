# Phase 3 verification evidence

Date: 2026-12-19
Scope: Phase 3 — notifications and productivity regression.

## Result summary

| Phase 3 item | Result | Evidence |
| --- | --- | --- |
| Quiet hours | Complete | Notification ticks now defer entirely while quiet hours are active, so reminders are not advanced and due tasks/commitments/goals do not alert; due items are delivered on the first tick after the window. Covered in `notifications.test.ts` and the reminder-bell Playwright flow. |
| Reminder scheduling | Complete | Recurring reminders advance from their planned `remindAt` instead of the tick time, preserving the scheduled clock time and catching up to the next future occurrence without a burst. One-time reminders disable after firing. Unit tests cover same-day firing, deduplication and multi-day catch-up. |
| Delivery preferences and deduplication | Complete | In-app/browser toggles, per-category switches and browser-only delivery are tested. Browser-only notifications use a hidden stored row so repeated ticks do not re-alert; missing browser support degrades safely. |
| Notification lifecycle | Complete | Bell read/unread, mark-all-read, 30-minute snooze wake, dismiss and owner isolation are covered. The bell exposes `aria-expanded`/`aria-haspopup` and action-specific accessible names. Linked notifications are cleared when tasks, commitments, goals or reminders are completed, disabled, rescheduled or deleted. |
| Task productivity regression | Complete | Added model tests for create/update/status history, recurring-task spawning (exactly once, including reopen), `until` cut-off and notification cleanup. Completion toast now distinguishes scheduled vs exhausted recurrence. |
| Commitment productivity regression | Complete | Status changes made through the edit modal now append status history; converting a commitment to a task links `taskIds` and records the conversion, and the commitment card shows linked-task counts. Covered by model tests and Playwright. |
| Goal productivity regression | Complete | Milestone progress derivation/override, progress update clamping, completion to 100%, milestone-based progress on reopen and stale-notification cleanup are tested. Goal “Add task” now prefills the linked goal in the task modal. Covered by model tests and Playwright. |
| Documentation sync | Complete | Acceptance gap matrix, README, architecture notes, changelog and this record updated. |

## Defects found and fixed during regression

- Quiet hours only suppressed browser alerts while still generating/advancing reminders and in-app alerts.
- Recurring reminders advanced from the current tick time, drifting their scheduled hour/minute when the app opened late.
- Browser-only notifications were not stored, so due tasks/commitments/goals could re-alert on every 20-second tick.
- Completing an already-completed recurring task could spawn a duplicate next occurrence.
- Editing commitment status did not record history, and commitment→task conversion did not link the new task back to the commitment.
- Reopening a completed milestone goal kept progress at 100%, and goal “Add task” lost the goal link.
- Stale due notifications remained in the bell after linked records were completed, cancelled, rescheduled, disabled or deleted.

## Commands run

| Command | Result |
| --- | --- |
| `npm run typecheck` | Passed (shared, API and web) |
| `npm run lint` | Passed: 0 errors, 46 existing unused-variable warnings |
| `npm test` | Passed: API 8 files / 32 tests; web 10 files / 52 tests |
| `npm run build` | Passed; production PWA built and `404.html` generated |
| `npx playwright test --reporter=line` | Passed: 14 E2E tests in 1.4m (including 3 Phase 3 tests) |

## Deferred items

- Push/background delivery while the app is closed remains Planned (Phase 3 verifies the in-app/browser foreground scheduler).
- Phase 4–7 verification gates remain as listed in `docs/acceptance-gap-matrix.md`.
- Docker runtime/header verification and Lighthouse CLI scoring remain unverified from Phase 1; Phase 6 retains the formal accessibility/performance/device review.
