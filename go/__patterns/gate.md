---
used-by: Rethunk-Tech/rethunk-git-cli
---

# go gate

`canon verify` asks `gate doctor` for the race and govulncheck rules instead of reading a module's gate, and a rule fails with the reason when `gate` is not on PATH or its output is not doctor's JSON.

### canon go-patterns-gate-00001

**Rule.** A Go module's gate runs its tests with the race detector: `go test -race ./...`.
**Why.** A data race is undefined behaviour that passes an ordinary test run until the
scheduling changes, and the race detector finds it only in code a test executes under
`-race`.
**Instead of.** A plain `go test`, which reports green on a racy program, or a race run
only in a nightly job, which finds the race after it has shipped.
check: go-test-race
severity: required

### canon go-patterns-gate-00002

**Rule.** A Go module's gate runs `govulncheck ./...`.
**Why.** govulncheck reports only the known vulnerabilities whose affected functions the
module actually calls, so a finding is one to act on, not a dependency-list alert.
**Instead of.** Relying on dependency alerts alone, which flag every vulnerable module in
the graph whether or not the vulnerable code is reachable.
check: govulncheck
severity: required

### canon go-patterns-gate-00003

**Rule.** A coverage run passes `-coverpkg=./...`: `go test -coverpkg=./... -coverprofile=coverage.out ./...`.
**Why.** Without it a package is credited only for lines its own tests execute, so the number
understates the covered code, and a floor set on it measures where the tests sit rather than
what they reach.
**Instead of.** Reading the default per-package figure as the module's coverage, or
trimming the report by hand to the packages that look right.
severity: recommended

### canon go-patterns-gate-00004

**Rule.** Coverage is a floor on each package, not on the module's average: a package below
75% statement coverage fails the gate, and a package that cannot reach it is excluded by a
named pattern, never by lowering the floor.
**Why.** An average lets a well-tested package pay for an untested one, so the number holds
while a package at zero ships. A per-package floor names the package that slipped, and a
named exclusion keeps each exemption visible and reviewable.
**Instead of.** A single module-wide percentage, or a floor lowered until the weakest
package passes.
severity: recommended

### canon go-patterns-gate-00005

**Rule.** A published Go library's CI checks its exported API against the latest release with gorelease; a break that CHANGELOG `[Unreleased]` does not declare (a `### Removed` heading or a `Breaking:` line) fails.
**Why.** A signature change to an exported function is found at tagging time otherwise, after
the commit that made it has merged and with consumers one `go get` away. Declaring a
deliberate break in the changelog keeps an intended one passing and an accidental one red.
**Instead of.** Reading the diff for exported-symbol changes by hand, or running gorelease
only when cutting the release.
severity: recommended
