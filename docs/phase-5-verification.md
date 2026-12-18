# Phase 5 verification evidence

Date: 2026-12-19
Scope: Phase 5 — document processing, knowledge approval and report exports.

## Result summary

| Phase 5 item | Result | Evidence |
| --- | --- | --- |
| Document upload and extraction | Complete | API lifecycle tests upload multipart text with title/category/tags/privacy, verify extraction, chunk counts, stored-file cleanup, detail chunks, reconstruction and ownership isolation. Existing extraction tests cover TXT/CSV/XLSX/PPTX, unsupported formats and overlap chunking. Empty extraction is recorded as `failed` with a clear error. |
| Document search and refresh | Complete | API knowledge search returns matching chunks and owned knowledge items and isolates other accounts. Web refresh merges remote metadata with cached rows so extracted text and sync versions are not dropped; Playwright uploads a file, refreshes, searches a token present only in content, opens the extracted text and confirms server storage. |
| Reprocess and delete | Complete | API tests reprocess ready text, verify chunk count, and delete document/chunks/file. Web reprocess re-fetches document detail before updating local rows so new extracted text is kept. |
| Knowledge approval queue | Complete | Approval now derives item text from plain text, HTML fallback or block/checklist/link content, preserves restricted privacy flags, links `sourceEntryId`, records approval on the source entry, reuses an existing source item and blocks duplicate clicks. Pending review previews also show block content. Covered by model tests and Playwright with a double-click attempt and exactly-one server item. |
| Report generation and persistence | Complete | Fixed a regression where generated reports showed “saved” but were never written to IndexedDB/outbox. Reports now save before preview, default to not AI-accessible matching UI copy, and sync to the server. |
| Report exports | Complete | Markdown export no longer duplicates a leading report H1; DOCX export no longer duplicates the document title when markdown already starts with it. Playwright downloads MD, HTML and DOCX from a generated report and checks filenames/content; unit tests inspect the DOCX XML title count. |
| Documentation sync | Complete | Acceptance gap matrix, README, architecture notes, changelog and this record updated. |

## Defects found and fixed during regression

- `GenerateModal` created a report object and preview but never called `saveRecord`, so generated reports disappeared on reload.
- Generated reports were marked `aiAccessible: true` despite modal copy promising they were not AI-accessible by default.
- Markdown export prepended the report title to content that already began with the same H1; DOCX export added a duplicate title paragraph in the same case.
- Approving a block-mode entry stored an empty knowledge item and the review queue preview was blank because only `contentText` was used.
- Knowledge approval forced `restricted: false` instead of preserving the entry's restricted flag and had no duplicate-click guard/idempotent source lookup.
- KnowledgePage document list refreshes overwrote cached `extractedText` and reset `serverVersion` to 0; reprocess did not fetch updated extracted text.

## Commands run

| Command | Result |
| --- | --- |
| `npm run typecheck` | Passed (shared, API and web) |
| `npm run lint` | Passed: 0 errors, 46 existing unused-variable warnings |
| `npm test` | Passed: API 10 files / 36 tests; web 14 files / 68 tests |
| `npm run build` | Passed; production PWA built and `404.html` generated |
| `npx playwright test --reporter=line` | Passed: 20 E2E tests in 1.8m (including 3 Phase 5 tests) |

## Deferred items

- Direct PDF generation remains Planned; reports support print-to-PDF, Markdown, HTML and DOCX.
- Phase 6–7 verification gates remain as listed in `docs/acceptance-gap-matrix.md`.
- Docker runtime/header verification and Lighthouse CLI scoring remain unverified from Phase 1; Phase 6 retains the formal accessibility/performance/device review.
