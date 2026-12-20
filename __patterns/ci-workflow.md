---
used-by: Rethunk-Tech/canon
---

# ci workflow

### canon patterns-ci-workflow-00001

**Rule.** Every third-party action is pinned by its full 40-character commit SHA, with the
release it resolves to in a trailing comment: `uses: actions/checkout@<sha> # v6`.
**Why.** A tag or branch is mutable, so the code a workflow runs can change with no commit
in the repository, and a compromised action runs with the workflow's token. A SHA names one
tree. The comment keeps the version readable and lets a bump tool update both together.
**Instead of.** Pinning to a tag or major version (`@v6`), which moves under the workflow.
Local `./` actions and `docker://` references are exempt.
check: workflow-action-pins
severity: required

### canon patterns-ci-workflow-00002

**Rule.** Every workflow that runs on `push` or `pull_request` declares a workflow-level
`concurrency` group with `cancel-in-progress: true`. A workflow whose only trigger is a
tag push (`on: push: tags:`) sets `cancel-in-progress: false` instead.
**Why.** A second push to the same ref makes the first run's result moot; without
cancellation both bill runner minutes to completion. Cancelling a tag-triggered release
mid-publish can leave a GitHub Release half-published, so that run must finish and a
rerun of the same tag queues behind it.
**Instead of.** Letting superseded runs finish, or a per-job `concurrency` block that leaves
the other jobs of the stale run running; or cancelling a tag release in progress.
check: workflow-concurrency
severity: recommended

### canon patterns-ci-workflow-00003

**Rule.** Every job sets `timeout-minutes`, sized to a little over the job's normal run.
**Why.** The default is six hours, so a hung step bills a full six hours of runner time
before it fails. A short ceiling turns a hang into a prompt red.
**Instead of.** Relying on the default ceiling, or one workflow-wide value too large for the
quick jobs.
check: workflow-timeouts
severity: recommended

### canon patterns-ci-workflow-00004

**Rule.** Every workflow's top-level `permissions:` is read-only: `contents: read`, or an
empty mapping. Any `write` scope at that level names the scope and is a finding — move it to
the job that needs it, with only the scopes it uses.
**Why.** Without the key the token takes the repository default, which can be read-write for every scope in every job. A top-level write scope beside `contents: read` hands it to every step of every job, including those that only check out and test.
**Instead of.** Widening at the workflow level because one job needs a write scope.
check: workflow-permissions
severity: recommended

### canon patterns-ci-workflow-00005

**Rule.** No workflow in a consuming repository uses a macOS runner, and Lighthouse runs only from a
`workflow_dispatch` workflow of its own, never on push or pull request.
**Why.** macOS bills above Linux (billing: patterns-ci-workflow-00006). Lighthouse audits are long and gate nothing a push can break.
**Instead of.** A macOS matrix leg for portability the Linux leg already shows, or a
Lighthouse job in the push workflow.
check: workflow-no-macos
severity: required

### canon patterns-ci-workflow-00006

**Rule.** A workflow runs its checks as steps of one job; a second job is split out only
when it is long enough to save wall-clock time that justifies its billed minutes. Change
detection runs as a step in that job, and a path filter skips steps, never the job.
**Why.** GitHub bills each job rounded up to a whole minute, plus its runner and install
setup, so short jobs cost more than the work in them. The Actions minutes of a consuming repository cannot be topped up (public repositories' standard runners are free), so billable minutes outrank wall-clock. A job skipped by a workflow-level
path filter never reports, which leaves a required check pending.
**Instead of.** A job per check, a separate "changes" job, or `paths:` on the trigger of a
required workflow.
severity: recommended

### canon patterns-ci-workflow-00007

**Rule.** Bun, Next.js, Go, Python and Rust are set up through the composite actions in
`Rethunk-Tech/gh-actions`, pinned by SHA (patterns-ci-workflow-00001).
**Why.** Their caches are keyed on purpose: the Bun store on the Bun version and `bun.lock` with no `restore-keys`, since Bun never prunes and restoring an older store keeps every stale version; `actions/setup-go`'s own cache is off because its key has no job component and every job of a run races for one entry. Each key's comment states what breaks without it.
**Instead of.** Hand-rolled setup and cache steps copied between repositories.
severity: recommended

### canon patterns-ci-workflow-00008

**Rule.** Every `actions/checkout` step sets `persist-credentials: false`.
**Why.** Checkout writes the job's `GITHUB_TOKEN` into `.git/config` so later steps can
push with it. A compromised or merely careless later step then holds a credentials-backed
remote. The workflow that needs to push sets the token on that step alone.
**Instead of.** Leaving the default `true`, which plants the token in the checkout for
every subsequent step.
check: workflow-persist-credentials
severity: required
