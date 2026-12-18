# Phase 2 verification evidence

Date: 2026-12-18
Scope: Phase 2 — diary editor, autosave, version history and search regression.

## Result summary

| Phase 2 item | Result | Evidence |
| --- | --- | --- |
| Diary editor initialization | Complete | Fixed `RichTextEditor` so initial HTML is hydrated on mount and reopened diary pages/entries show saved rich text. Switching diary dates closes the open entry editor instead of carrying a draft to another date. |
| Autosave reliability | Complete | `DiaryPage` and `EntryEditor` now serialize IndexedDB writes, track edit revisions so in-flight saves cannot clear newer dirty state, and flush pending edits on close, unmount, `pagehide`, `beforeunload` and hidden visibility. Entry deletion waits for queued saves and blocks later autosaves from resurrecting a deleted record. Both surfaces show Saving/Unsaved/Saved state. |
| Entry version history | Complete | Version snapshots deduplicate identical content, restore snapshots the current content before rolling back, and editor state resets to the restored record. Covered by model tests and Playwright restore E2E. |
| Block editor access and drag-and-drop refinement | Complete | Drag starts only from the dedicated grip instead of the whole block containing inputs; keyboard-accessible move buttons have labeled disabled states and reorder live announcements. Covered by Playwright drag and keyboard reorder checks. |
| Search regression | Complete | Search now indexes block text, checklist items, captions, attributions and links; diary tags; and legacy `contentHtml` when `contentText` is absent. Vitest covers all eight record types, routes, AND matching, ranking, snippets, limits and block-only entries; Playwright covers block entry search and opening the editor from a result. |
| Documentation sync | Complete | Acceptance gap matrix, README, architecture notes, changelog and this verification record updated. |

## Defects found and fixed during regression

- Reopened rich-text content rendered blank because the editor's initial value matched its mount ref and skipped DOM population.
- Entry edits made before the 900 ms debounce could be lost on route unmount; concurrent autosaves and deletion had no ordering guard.
- Diary page writes could complete out of order, did not expose saving state, and did not flush on hidden visibility/`pagehide`.
- Block-only entries (the default when using Blocks mode) and diary tags were not searchable; legacy entries with only HTML also had no indexed body.
- Making the entire block draggable interfered with selecting text inside inputs and offered no keyboard status for reorder actions.

## Commands run

| Command | Result |
| --- | --- |
| `npm run typecheck` | Passed (shared, API and web) |
| `npm run lint` | Passed: 0 errors, 46 existing unused-variable warnings |
| `npm test` | Passed: API 8 files / 32 tests; web 6 files / 34 tests |
| `npm run build` | Passed; production PWA built and `404.html` generated |
| `npx playwright test --reporter=line` | Passed: 11 E2E tests in 1.2m (including 3 Phase 2 tests) |

## Deferred items

- Phase 3–7 verification gates remain as listed in `docs/acceptance-gap-matrix.md`.
- Docker runtime/header verification and Lighthouse CLI scoring remain unverified from Phase 1; Phase 6 retains the formal accessibility/performance/device review.
