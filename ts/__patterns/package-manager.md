---
used-by: Rethunk-Tech/canon
---

# package manager

### canon ts-patterns-package-manager-00001

**Rule.** Bun is the package manager and script runner: the lockfile is `bun.lock`, no `package-lock.json`, `yarn.lock` or `pnpm-lock.yaml` is tracked, and a one-off package binary runs through `bunx`. A repository held on yarn or npm by one blocker is checked for Bun compatibility and migrated.
**Why.** One manager means one lockfile format and one install behaviour across
repositories. `npx` in a Bun workspace leaves a `package-lock.json`, which Next takes as the
Turbopack root (ts-next-00003).
**Instead of.** `npx`, or working around a yarn or npm problem in place that Bun would not have.
check: bun-lockfile-only
severity: recommended
