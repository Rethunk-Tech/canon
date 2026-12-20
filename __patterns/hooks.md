---
used-by: Rethunk-Tech/canon
---

# hooks

Git hooks are managed by lefthook. The shape:

```yaml
pre-commit:
  jobs:
    - name: gitleaks
      run: gitleaks git --pre-commit --staged --redact --no-banner --log-level warn

pre-push:
  jobs:
    - name: gate
      run: gate
```

### canon patterns-hooks-00001

**Rule.** pre-commit carries only checks too fast to notice and scoped to the staged
change, by default the staged gitleaks scan (patterns-gitleaks-00003). The full gate runs
on pre-push.
**Why.** A slow pre-commit is what people skip with `--no-verify`. A repository-wide check
on commit also blocks every writer while any one file in the tree is mid-edit, including
files the commit does not contain. Editors already format files as they are saved.
**Instead of.** Lint, typecheck or tests of the whole tree on pre-commit.
severity: recommended

### canon patterns-hooks-00002

**Rule.** pre-push runs bare `gate`, which detects the project's gates.
**Why.** A hook that enumerates commands is a second list that drifts from what CI and
`gate --list` run (patterns-ci-gate-00005).
**Instead of.** A pre-push job per tool.
severity: recommended

### canon patterns-hooks-00003

**Rule.** Hooks run offline. A check that needs a live service (a database, a local
Supabase stack) runs in CI, which starts and resets its own.
**Why.** patterns-ci-gate-00009: the stack on those ports may be another project's.
**Instead of.** A hook that assumes a running service.
severity: recommended
