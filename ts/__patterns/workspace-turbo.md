---
used-by: Rethunk-Tech/engined
---

# workspace turbo

### canon ts-patterns-workspace-turbo-00001

**Rule.** A workspace root (a `package.json` with `workspaces`, or a `pnpm-workspace.yaml`)
has a `turbo.json`, and its root scripts run tasks through `turbo run`.
**Why.** Turbo is what orders tasks by the package graph and caches their outputs, so an
unchanged package is not retyped, relinted or retested. A root script that loops over the
packages itself, or runs one tool across the whole tree, redoes every package on every run
and leaves CI with nothing to restore.
**Instead of.** Root scripts that call `bun run --cwd` per package or a bare `tsc --build`,
or dropping `turbo.json` because the task graph looks small.
check: workspace-turbo
severity: required
