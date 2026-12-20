---
used-by: Rethunk-AI/toml-patch
---

# vitest

### canon ts-vitest-00001

**Rule.** The test environment stays `node`; a file that needs the DOM declares it with a
`/** @vitest-environment jsdom */` docblock.
**Why.** Vitest builds the jsdom environment once per file, so a global `jsdom` charges
every non-DOM file for it. A shared setup file then guards DOM access with
`typeof document !== 'undefined'`.
**Instead of.** A global `environment: 'jsdom'`, or `environmentMatchGlobs`, which Vitest
ignores without an error.
severity: recommended
