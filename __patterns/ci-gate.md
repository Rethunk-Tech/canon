---
used-by: Rethunk-Tech/canon
---

# ci gate

### canon patterns-ci-gate-00001

**Rule.** Every repository runs its full gate in CI on every push: lint, typecheck, test
and build, whichever of them it has. A private
repository whose organisation's included minutes would not cover that may instead run it on
pull requests, once a day when the default branch changed, and by hand.
**Why.** A local gate proves one machine's caches, tools and uncommitted files passed, and a pre-push hook is skipped by one flag or a clone that never installed it. CI runs the same steps from a clean checkout of exactly what was pushed, with nothing skippable and the result visible to every reader of the commit.
**Instead of.** Relying on the local gate or a pre-push hook alone, which leaves a broken
default branch undetected until someone else pulls it; or running a subset in CI to save
minutes, which reports green on the steps that were never run. The private-repository
schedule changes when the gate runs, never what it runs.
severity: recommended

### canon patterns-ci-gate-00002

**Rule.** The lint step fails on a warning: a script that runs `biome check` or `biome ci` without `--write` or `--fix` passes `--error-on-warnings`.
**Why.** `biome check` and `biome ci` both exit 0 on a warning, so a warning never turns
the gate red and accumulates unseen. `--error-on-warnings` fails on a warning but passes
info-level diagnostics, so a rule that must fail the gate is set to `error`; that is why
the size and complexity ceilings are error level.
**Instead of.** Relying on every warning being a rule canon pins off, which holds only
until the next rule that warns is added.
check: biome-error-on-warnings
severity: required

### canon patterns-ci-gate-00003

**Rule.** A solution-style tsconfig (`files: []` plus `references`) is only ever typechecked with `tsc -b`. Any other tsconfig may use `tsc --noEmit` or `tsc -p <file>`.
**Why.** Without `-b` a solution-style root checks nothing and exits 0. `--pretty false` keeps diagnostics one per line. A referenced project cannot disable emit (TS6310) and `-b` can pass clean until a change surfaces that error instead of the real type error, so a change to the typecheck step is probed by injecting a type error and confirming that exact diagnostic prints.
**Instead of.** Passing a path to `tsc` (`tsc --noEmit .` errors with TS5112 because
the `tsconfig.json` is then not loaded), or trusting the exit code alone.
check: tsc-solution-build
severity: required

### canon patterns-ci-gate-00004

**Rule.** One failing check never stops the others. Either every check step sets
`if: ${{ !cancelled() }}`, or every check step sets `continue-on-error: true` with an `id`
and one final step fails the job on any outcome that is not `success`.
**Why.** By default the first red step ends the job, and every later check never runs, so
one failure hides the rest until it is fixed.
**Instead of.** Fail-fast steps in a gate job, or a job per check to get the same
independence (patterns-ci-workflow-00006).
severity: recommended

### canon patterns-ci-gate-00005

**Rule.** CI runs the same named gates as the local gate, and every CI check has a local
counterpart. A check detection cannot infer is declared in `.gate.toml`.
**Why.** A CI step with no local counterpart passes every local run and turns the default
branch red on push.
**Instead of.** A CI command list restated beside the local one.
severity: recommended

### canon patterns-ci-gate-00006

**Rule.** Gates that write the same output directory run serially, declared where the gate
runs (`serial = true` in `.gate.toml`) with the reason beside it. `next build` and
`next typegen` both write `.next`.
**Why.** Left to overlap, they clobber each other's files and the failure is
nondeterministic.
**Instead of.** Relying on the order a runner happens to schedule them.
severity: recommended

### canon patterns-ci-gate-00007

**Rule.** The dependency audit fails only on an advisory whose fix has shipped. One with no
patched release prints as a warning with the dependency chain that pulls it in.
**Why.** An advisory nobody can act on otherwise holds the gate red until upstream ships,
and a gate that is always red stops being read.
**Instead of.** Failing on every advisory, or turning the audit off.
severity: recommended

### canon patterns-ci-gate-00008

**Rule.** A warning that names its own remedy gets that remedy, applied at every sibling site with the same shape. An info-level lint finding is fixed, or the rule is turned off as a declared deviation.
**Why.** A named remedy applied at one site and left at the others is the same defect in a different file, and an info-level finding that is neither fixed nor disabled is a finding the gate has already made and nobody acted on.
**Instead of.** Silencing a warning at one site and leaving sibling sites, or leaving an info-level lint standing because it does not fail the gate.
severity: recommended

### canon patterns-ci-gate-00009

**Rule.** A gate does not need a running database or BaaS. DB-backed suites live outside
the gate, named so a default run skips them (`*.integration.test.ts`,
`test:integration`, `gate:db`). Prerenders degrade to empty rather than failing, and
do not wait on a rejected request.
**Why.** Repositories share one machine's stack ports, so whatever is bound to 54321 is not this project's and a gate talking to it tests someone else's stack. postgrest-js retries a rejected GET with 1s + 2s + 4s backoff (`db.retry`, on by default), turning a closed port into a multi-second hang in a production build.
**Instead of.** Expecting Supabase on loopback during the gate, or leaving `db.retry` on
for `phase-production-build` against loopback or `.invalid` hosts.
severity: recommended

### canon patterns-ci-gate-00010

**Rule.** A script that writes with Biome runs `biome check --write`, not `biome format --write`.
**Why.** `format --write` skips lint and import organization, so a format-only write leaves
findings `check --write` would have fixed.
**Instead of.** A format script beside a separate lint that nobody runs before commit.
check: biome-check-write
severity: required

### canon patterns-ci-gate-00011

**Rule.** No snapshot tests: no `toMatchSnapshot` family call and no `__snapshots__` directory.
**Why.** A snapshot is rewritten to match whatever the code now does.
**Instead of.** Recording output and reviewing its diff.
check: no-snapshot-tests
severity: required
