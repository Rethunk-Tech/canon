---
used-by: Rethunk-Tech/dom-input-nav
---

# @playwright/test

### canon ts-playwright-test-00001

**Rule.** A repository with a Playwright suite runs it in the CI gate (patterns-ci-gate-00001), in
Chromium alone, and a run that finds no tests fails.
**Why.** A suite that runs only on a developer's machine rots unseen. Playwright already exits non-zero on "No tests found", so the guard is free as long as CI does not override it. Chromium alone catches rendering and flow regressions at a third of three engines' time.
**Instead of.** Keeping the suite local-only because it is expensive per push, or adding WebKit and Firefox projects for engine differences these applications do not depend on.

A Bun repository names its Playwright specs `*.pw.ts`: `bun test` collects every `*.spec.ts` and fails on one that imports `@playwright/test`.
implements: patterns-ci-gate-00001
severity: recommended

### canon ts-playwright-test-00002

**Rule.** An end-to-end test acts only after the page signals hydration. The application
sets `document.documentElement.dataset.hydrated` in a client effect rendered last in the
root layout, and the test helper waits for `html[data-hydrated="true"]`.
**Why.** A server-rendered page is clickable before its client handlers attach, so an early click does nothing and the later assertion fails at random. An effect runs only once hydration commits, so the attribute marks when handlers exist.
**Instead of.** Waiting for `networkidle`, which tracks requests rather than hydration, or a fixed sleep, too short on a starved runner and wasted time elsewhere.
severity: recommended
