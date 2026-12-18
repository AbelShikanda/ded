# Phase 6 verification evidence

Date: 2026-12-19
Scope: Phase 6 — responsive, accessibility and performance audit.

## Device and viewport matrix

| Viewport | Coverage | Result |
| --- | --- | --- |
| Desktop — 1280×800 | All 14 authenticated routes (`/`, `/day`, `/diary`, `/inbox`, `/calendar`, `/tasks`, `/commitments`, `/goals`, `/knowledge`, `/intelligence`, `/reports`, `/search`, `/shared`, `/settings`) | Pass: axe WCAG 2 A/AA + 2.1 A/AA, zero critical/serious violations, no horizontal overflow. |
| Tablet — 820×1180 | `/`, `/diary`, `/calendar`, `/tasks`, `/settings` | Pass: axe WCAG A/AA, no horizontal overflow, compact mobile navigation shown, 44px minimum nav targets. |
| Mobile — 360×780 | All 14 authenticated routes plus notification menu, task modal and reduced-motion behavior | Pass: axe WCAG A/AA, no horizontal overflow, sidebar hidden, modal/menu contained inside viewport, 44px minimum nav targets, reduced-motion transitions collapse below 0.001s. |
| Theme matrix | Midnight, Obsidian, Executive, Leather, Paper on `/`, `/diary`, `/calendar` | Pass: axe WCAG A/AA in every theme. |

## Accessibility findings fixed

- Calendar outside-month cells used group opacity that dropped day numbers and reminder chips below 4.5:1 contrast; replaced with a subdued background/border and muted day number.
- Search page inline `Intelligence` link relied on color alone against muted text; `.link` now has an underline distinction.
- Settings email input had a visually adjacent but unassociated label; added explicit `label[for]` / input `id`.
- Markdown tables could overflow narrow screens; tables now scroll horizontally inside content instead of widening the page.
- Added global long-word wrapping, zero-min-width grid/stack children, and mobile typography/modal spacing polish.

## Performance audit

| Asset | Measured production build | Budget |
| --- | --- | --- |
| Total JS | 1,066.8 KB uncompressed across route/feature chunks | < 1,600 KB |
| Largest JS chunk | 231.5 KB (`index`), then framework 180.0 KB and export/docx 172.6 KB | < 300 KB per chunk |
| Largest CSS | 67.8 KB | < 100 KB |
| PWA precache | 177 entries / 3,899.66 KiB (includes 64 font subsets, ~1,047.6 KB) | Recorded; no runtime budget regression |
| Lazy routes | `KnowledgePage` and `ReportsPage` chunks absent initially and requested only on navigation | Verified by Playwright |
| Local navigation | DOMContentLoaded guard < 6,000 ms in production preview | Passed |

No new runtime dependencies were added. Heavy settings/export/document/AI route code remains route-level lazy-loaded; the service worker keeps API network-only.

## Commands run

| Command | Result |
| --- | --- |
| `npm run typecheck` | Passed (shared, API and web) |
| `npm run lint` | Passed: 0 errors, 46 existing unused-variable warnings |
| `npm test` | Passed: API 10 files / 36 tests; web 14 files / 68 tests |
| `npm run build` | Passed; production PWA built and `404.html` generated |
| `npx playwright test --reporter=line` | Passed: 24 E2E tests in 3.2m (including 4 Phase 6 tests) |

The expanded desktop+tablet Phase 6 test was also re-run standalone after adding tablet cases: 1 passed in 28.9s.

## Residual audit notes

- Automated axe checks and viewport/overflow/modal/touch checks passed; a manual screen-reader session and real-device Safari/Firefox matrix were not available in this environment.
- Lighthouse CLI score was not run; deterministic bundle budgets, lazy-chunk checks and local navigation timing are recorded above.
- Docker runtime/header verification remains deferred to the final verification gate where available.
