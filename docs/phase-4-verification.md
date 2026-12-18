# Phase 4 verification evidence

Date: 2026-12-19
Scope: Phase 4 — AI disabled, provider failure and action-confirmation regression.

## Result summary

| Phase 4 item | Result | Evidence |
| --- | --- | --- |
| AI disabled behavior | Complete | API tests cover global `ai.enabled=false`, capability-off and monthly-limit guards on chat, analysis, research and briefing. Web availability logic now explains local-mode, switched-off, record-access, unconfigured, missing-primary and status-check states. Playwright verifies disabled AI falls back to on-device search with zero `/api/ai/chat` calls. |
| Provider failure handling | Complete | API regression tests verify 502 provider-unavailable responses for briefing/research, failed-usage records and no API-key leakage. Web Playwright verifies the first message in a new conversation shows an inline failure (fixing stale `activeId` handling), keeps the user message, and recovers on a subsequent successful response. |
| Action confirmation safety | Complete | Actions remain inert until Confirm; confirmation has an in-flight guard preventing duplicate execution; Dismiss records that no changes were made. Confirmation/dismissal state is persisted to the message row (local-first + sync), survives reload and hides action buttons on restored cards. Covered by action/model tests and Playwright with a double-click attempt and exactly-one server record assertion. |
| Action execution validation | Complete | Unit tests cover entry/task/reminder/commitment creation, goal updates by ID/title, progress clamping, deterministic report generation, unsupported types and ownership checks (foreign goal links are dropped). Search action is safe when no browser window is present. |
| Documentation sync | Complete | Acceptance gap matrix, README, architecture notes, changelog and this record updated. |

## Defects found and fixed during regression

- Provider failure on the very first message of a new conversation used stale `activeId`/null `conversationId`, so the failure was only toasted and never recorded inline.
- Confirmed/dismissed action state lived only in component memory; navigating or reloading made the same action look pending and allowed duplicate execution.
- Confirm buttons had no in-flight busy guard, so rapid double activation could execute an action twice.
- AI task actions could attach a task to a goal ID belonging to another account or a missing goal.
- A missing AI status response produced no explanatory reason on Home/Intelligence; the availability logic is now pure and tested.

## Commands run

| Command | Result |
| --- | --- |
| `npm run typecheck` | Passed (shared, API and web) |
| `npm run lint` | Passed: 0 errors, 46 existing unused-variable warnings |
| `npm test` | Passed: API 9 files / 34 tests; web 12 files / 60 tests |
| `npm run build` | Passed; production PWA built and `404.html` generated |
| `npx playwright test --reporter=line` | Passed: 17 E2E tests in 1.5m (including 3 Phase 4 tests) |

## Deferred items

- External web research and push/background delivery remain Planned.
- Phase 5–7 verification gates remain as listed in `docs/acceptance-gap-matrix.md`.
- Docker runtime/header verification and Lighthouse CLI scoring remain unverified from Phase 1; Phase 6 retains the formal accessibility/performance/device review.
