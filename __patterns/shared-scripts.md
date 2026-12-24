---
used-by: Rethunk-Tech/canon
---

# shared scripts

Canon ships these files under `shared/` (DESIGN.md § Shared scripts).

### canon patterns-shared-scripts-00001

**Rule.** `check-package-coverage.sh` is canon's copy: it implements go-patterns-gate-00003 and -00004 (`COVERAGE_MIN`, `COVERAGE_SKIP_REGEX`).
**Why.** A hand copy drifts; the floor must mean the same thing in every Go module.
**Instead of.** A per-repository reimplementation.
check: shared-script-check-package-coverage.sh
severity: recommended

### canon patterns-shared-scripts-00002

**Rule.** `pinned.sh` is canon's copy: a release binary pinned by version and sha256, whose checksum is re-checked on every run.
**Why.** A cache trusted for existing runs whatever something overwrote it.
**Instead of.** `[ -x "$bin" ] && return 0`.
check: shared-script-pinned.sh
severity: recommended

### canon patterns-shared-scripts-00003

**Rule.** `check-pack.ts` is canon's copy: it fails when `npm pack --dry-run` omits the files a TypeScript library publishes.
**Why.** A package without `dist` or `src` fails consumers only after publish.
**Instead of.** Reading the tarball by hand at release time.
check: shared-script-check-pack.ts
severity: recommended

### canon patterns-shared-scripts-00004

**Rule.** `erasable-bindings.ts` is canon's copy: it rewrites wails3 `export enum` output into a const object plus a value union, run from a `scripts/` directory that sits beside `frontend/` or beside `bindings/`.
**Why.** `erasableSyntaxOnly` forbids enums, and one file serves both layouts.
**Instead of.** A copy per repository with the bindings path edited in.
check: shared-script-erasable-bindings.ts
severity: recommended

### canon patterns-shared-scripts-00005

**Rule.** `verify-sums.sh` is canon's copy: it accepts a checksum signature only as a VALIDSIG from exactly the pinned fingerprint, never from an expired or revoked key.
**Why.** gpg exits 0 and prints VALIDSIG for a signature by an expired or revoked key.
**Instead of.** Trusting gpg's exit status.
check: shared-script-verify-sums.sh
severity: recommended

### canon patterns-shared-scripts-00006

**Rule.** `actionlint` is canon's copy: the pinned release, fetched and checked through `pinned.sh` beside it.
**Why.** A workflow linter from `PATH` is whatever version the machine has, and an unchecked cache runs whatever overwrote it.
**Instead of.** A per-repository download script.
check: shared-script-actionlint
severity: recommended
