---
used-by: Rethunk-Tech/gh-actions
artifact: release.yml
---

# release

### canon patterns-release-00001

**Rule.** Pushing a `v*` tag publishes the GitHub Release, whose body is the tag's annotation; a rerun of the same tag does not fail.
**Why.** The annotation is written once, with the tag, so the release notes need no second
step that can be forgotten; the release job checks out with `fetch-depth: 0` so the tag
object is present. Consumers are sent to the releases page for a version's notes and builds; a tag without
a Release leaves that page with nothing for it.
**Instead of.** Hand-written Releases after the tag, or generated notes that ignore the
annotation.

A caller job that only `uses:` a reusable release workflow
(`<owner>/<repo>/.github/workflows/release*.yml@<ref>`) conforms: that workflow holds the
steps and the permissions this entry states. A local `./` callee is judged by its own jobs.
key: release.yml#name
key: release.yml#on
key: release.yml#concurrency
key: release.yml#permissions
key: release.yml#jobs
severity: recommended

### canon patterns-release-00002

**Rule.** A floating major tag (`v1`) moves to a release only when that release is the
newest `vN.M` of its major. The job checks out with `persist-credentials: false`, and only
the push step gets `GH_TOKEN: ${{ github.token }}`, which it passes as a one-shot
`http.https://github.com/.extraheader` on the `git push` (patterns-ci-workflow-00008).
**Why.** Consumers pinning `@v1` expect the newest `v1` release; backfilling an older
release otherwise drags the major backwards and pins every consumer of `@vN` to a stale
tree.
**Instead of.** Moving the major to whichever tag was pushed last.
severity: recommended

### canon patterns-release-00003

**Rule.** The job that builds and attests release artefacts has `id-token` and
`attestations` write and no `contents: write`; a separate job with that scope publishes
them.
**Why.** The build job runs checkout, shared actions and the build itself. The token that
can publish a release stays out of scope while that code runs (patterns-ci-workflow-00004).
**Instead of.** One release job holding `contents: write` from checkout to upload, or
giving the build job `contents: write` because the publish job later needs it.
key: release.yml#jobs.build.permissions
severity: recommended

### canon patterns-release-00004

**Rule.** When commits since the latest tag include a conventional `fix:` or `feat:` subject (any scope, `!` included), the `## [Unreleased]` section of `CHANGELOG.md` holds at least one entry.
**Why.** The release notes are written from the changelog. A fix that lands without an entry is found at tag time by someone reconstructing it from `git log`, or not found at all.
**Instead of.** Backfilling the changelog from the log when the tag is cut.
check: changelog-unreleased
severity: required
