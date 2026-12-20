---
used-by: Rethunk-Tech/mortar
---

# @axe-core/playwright

### canon ts-axe-core-playwright-00001

**Rule.** An accessibility audit runs `@axe-core/playwright` inside one Playwright browser
per run, each theme set through the browser context's `colorScheme`, and every theme the
site ships is audited.
**Why.** One browser serves every page check where the axe CLI launches a Chrome per page. `colorScheme` sets `prefers-color-scheme`, which next-themes reads in system mode; the CLI's theme flag does not apply the light theme.
**Instead of.** `@axe-core/cli` per page, which pays a browser launch for every route and
theme; or auditing one theme, which leaves the other unchecked.
severity: recommended
