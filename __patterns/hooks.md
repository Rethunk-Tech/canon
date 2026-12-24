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

**Rule.** The lefthook config has a pre-commit job that runs the staged gitleaks scan (`gitleaks git --pre-commit --staged`, patterns-gitleaks-00003). pre-commit carries only checks too fast to notice and scoped to the staged change; the full gate runs on pre-push.
**Why.** A slow pre-commit is what people skip with `--no-verify`. A repository-wide check
on commit also blocks every writer while any one file in the tree is mid-edit, including
files the commit does not contain. Editors already format files as they are saved.
**Instead of.** Lint, typecheck or tests of the whole tree on pre-commit.
check: hooks-staged-scan
severity: required

### canon patterns-hooks-00002

**Rule.** The lefthook config has a pre-push job that runs the repository's gate: `gate`, or a script that wraps it such as `bun run ci`.
**Why.** A push with no gate reaches CI unchecked. The gate is one command that detects the project's checks, so a hook that runs it cannot drift from what CI runs (patterns-ci-gate-00005).
**Instead of.** A pre-push job per tool, which is a second list of checks.
check: hooks-pre-push-gate
severity: recommended

### canon patterns-hooks-00003

**Rule.** Hooks run offline. A check that needs a live service (a database, a local
Supabase stack) runs in CI, which starts and resets its own.
**Why.** patterns-ci-gate-00009: the stack on those ports may be another project's.
**Instead of.** A hook that assumes a running service.
severity: recommended
