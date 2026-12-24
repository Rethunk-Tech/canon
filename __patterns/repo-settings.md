---
used-by: Rethunk-Tech/go-archive
artifact: codeql.yml
---

# repo settings

### canon patterns-repo-settings-00001

**Rule.** CodeQL runs as the repository's own `.github/workflows/codeql.yml` (advanced setup: every language the repository holds, `security-and-quality`, Go autobuilt, the rest without a build), with default setup off. It runs on `pull_request` and a weekly `schedule`, never `push`, and ends with an `all-checks` job, the single required check for branch protection, so a matrix leg that never ran does not pass.
**Why.** CodeQL as a workflow is re-runnable from the Actions tab; default setup is not.
**Instead of.** GitHub's default CodeQL setup.
key: codeql.yml#name
key: codeql.yml#on
key: codeql.yml#concurrency
key: codeql.yml#permissions
key: codeql.yml#jobs
severity: required

### canon patterns-repo-settings-00002

**Rule.** Enable every free GitHub security feature and nothing billable. Public repositories: dependency graph with autosubmit and Dependabot alerts. Forks get no secret scanning, push protection or private vulnerability reporting. Private and internal repositories: dependency graph and Dependabot alerts only. Secret scanning is the CI range scan (patterns-gitleaks-00003). Each org enforces an org-level security configuration per visibility, attached to new repositories.
**Why.** Org-enforced configs make a per-repo change on an attached setting return 422, so the floor cannot drift.
**Instead of.** Setting the floor per repository on an org that already enforces it.
severity: recommended

### canon patterns-repo-settings-00003

**Rule.** Automated security fixes stay off and no repository has a `.github/dependabot.yml`; `repo-ops apply` (github.com/Rethunk-Tech/repo-ops, which plans and applies verified dependency upgrades) owns version updates.
**Why.** Dependabot version updates duplicate `repo-ops apply` and fail on private feeds while CI stays green; automated security fixes open the same competing PRs.
**Instead of.** Dependabot version updates or automated security fixes.
check: no-dependabot-config
severity: required

### canon patterns-repo-settings-00004

**Rule.** A repository that reviews dependency changes does it with `.github/workflows/dependency-review.yml` as the artifact beside this file states it. Action pins are the repository's own.
**Why.** A pull request is where a vulnerable or wrongly licensed dependency is cheapest to refuse.
**Instead of.** Finding it in an audit after the merge.
key: dependency-review.yml#name
key: dependency-review.yml#on
key: dependency-review.yml#concurrency
key: dependency-review.yml#permissions
key: dependency-review.yml#jobs
severity: required

### canon patterns-repo-settings-00005

**Rule.** A repository that runs OpenSSF Scorecard does it with `.github/workflows/scorecard.yml` as the artifact beside this file states it. Action pins are the repository's own.
**Why.** The signed result is what the public score reads, and a workflow that drifts stops publishing it.
**Instead of.** A hand-edited copy in each repository.
key: scorecard.yml#name
key: scorecard.yml#on
key: scorecard.yml#concurrency
key: scorecard.yml#permissions
key: scorecard.yml#jobs
severity: recommended
