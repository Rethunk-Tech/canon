---
package: golangci-lint
artifact: .golangci.yml
floor: "2.14.0"
used-by: Rethunk-Tech/rethunk-git-cli
---

# golangci-lint

A module declares golangci-lint by holding its config (or naming it in a `tool`
directive), so these entries bind only modules that lint with it.

### canon go-golangci-lint-00001

**Rule.** The config is golangci-lint's version 2 format.
**Why.** Version 1 configs are read through a migration layer that version 2 is removing;
every configuration key canon states is a version 2 key.
**Instead of.** Leaving the version unstated, which golangci-lint v2 refuses to load
(`unsupported version of the configuration: ""`).
key: .golangci.yml#version
severity: required

### canon go-golangci-lint-00002

**Rule.** The standard linter set runs, plus every linter that names a failure mode and
costs a mechanical fix: the linters beside `standard` are listed in the artifact.
**Why.** Each enabled linter names a defect or a hazard a reader would otherwise check by
hand. Linters that are only a length or
wrapping threshold, a naming or whitespace style, a micro-optimisation, an i18n
policy, or `noinlineerr` (it bans `if err := f(); err != nil`) stay off.

**Instead of.** `default: all`, which buries the defect linters under style findings
nobody will fix and lands a new golangci release's linters on every module unreviewed.
A `linters.disable` list switches one of them off again, and `run.tests: false` leaves
every `_test.go` file unlinted, so neither is allowed.

key: .golangci.yml#linters.default
key: .golangci.yml#linters.enable
key: .golangci.yml#linters.disable
key: .golangci.yml#run.tests
severity: required

### canon go-golangci-lint-00003

**Rule.** Every finding is reported: no per-linter or same-issue cap.
**Why.** golangci-lint's defaults stop at 50 findings per linter and 3 identical ones, so
a module with 51 problems reports 50, and the count a gate shows is not the count there is.
**Instead of.** The defaults, which make a partial fix look like a complete one.
key: .golangci.yml#issues.max-issues-per-linter
key: .golangci.yml#issues.max-same-issues
severity: required

### canon go-golangci-lint-00004

**Rule.** `errcheck` does not report `fmt.Fprint`, `fmt.Fprintf` or `fmt.Fprintln`, nor `Rollback` on a `database/sql` `*sql.Tx` or a pgx v5 `Tx`.
**Why.** These write a program's own output. A failed write to its stdout or stderr has
nowhere left to be reported, so handling the error is `_, _ =` at every call. A deferred
`Rollback` after a `Commit` returns an error by design, and one before it is best-effort
cleanup of a transaction already failing with its own error.
**Instead of.** Discarding the error by hand at each call, which adds a line of noise per
print and hides the calls that do write somewhere a failure matters, such as a file.
key: .golangci.yml#linters.settings.errcheck.exclude-functions
severity: required

### canon go-golangci-lint-00005

**Rule.** `staticcheck` runs every check, not only its default set, and no check is
subtracted (`-SA1019`).
**Why.** The non-default checks are documentation (`ST1000`-series) and simplification
quick-fixes; each has a mechanical fix.
**Instead of.** staticcheck's default set, which leaves out checks the tool's authors ship
precisely because some projects want them.
key: .golangci.yml#linters.settings.staticcheck.checks
severity: required

### canon go-golangci-lint-00006

**Rule.** A `//nolint` directive names the linter it silences and says why
(patterns-suppressions-00001).
**Why.** patterns-suppressions-00001: a bare `//nolint` silences every linter on the line.
**Instead of.** Allowing bare directives.
key: .golangci.yml#linters.settings.nolintlint.require-explanation
key: .golangci.yml#linters.settings.nolintlint.require-specific
severity: required

### canon go-golangci-lint-00007

**Rule.** `gofumpt` and `goimports` format every module.
**Why.** `gofumpt` is a strict superset of `gofmt`: any gofumpt-formatted file is also gofmt-
formatted, so the stricter one leaves nothing to disagree about. `goimports` groups imports,
which gofumpt does not. Every difference is a mechanical rewrite by `golangci-lint fmt`.
**Instead of.** `gofmt` alone, which permits the spacing and grouping choices gofumpt settles,
or `golines`, which rewrites files by line length alone.
key: .golangci.yml#formatters.enable
severity: required

### canon go-golangci-lint-00008

**Rule.** govet runs every analyzer except `fieldalignment` and `shadow`.
**Why.** The analyzers outside govet's default set include `nilness` (a nil dereference
the compiler can prove) and `unusedwrite` (a field written to a copy and lost).
**Instead of.** govet's default set, which leaves those two out. `fieldalignment` reorders
struct fields for memory layout, a performance choice for hot structs only; `shadow`
mostly reports the idiomatic `err` redeclared in an inner scope.
key: .golangci.yml#linters.settings.govet.enable-all
key: .golangci.yml#linters.settings.govet.disable
severity: required

### canon go-golangci-lint-00009

**Rule.** gocritic runs its diagnostic checks only.
**Why.** The diagnostic checks name bugs: `exitAfterDefer` (an `os.Exit` that skips the
deferred cleanup above it), `appendAssign` (an `append` result stored to the wrong slice),
`dupBranchBody`, `dupArg` and their kin.
**Instead of.** gocritic's default set, which adds style checks (`ifElseChain`,
`singleCaseSwitch`, `commentFormatting`, `captLocal`) that name no failure mode, or its
performance and opinionated tags, which trade readability for micro-optimisation.
key: .golangci.yml#linters.settings.gocritic.disabled-tags
key: .golangci.yml#linters.settings.gocritic.disabled-checks
severity: required

### canon go-golangci-lint-00010

**Rule.** exhaustive checks map literals keyed by an enum as well as switches.
**Why.** A map from an enum to a value is the same decision as a switch over it, and a
missing key returns the zero value silently where a missing case at least falls through
visibly.
**Instead of.** exhaustive's default of switches only, which leaves lookup tables free to
fall behind the enum they index.
key: .golangci.yml#linters.settings.exhaustive.check
severity: required

### canon go-golangci-lint-00011

**Rule.** gomoddirectives allows local `replace` directives, and a `replace` of
`github.com/wailsapp/wails/v3`, and nothing else it checks.
**Why.** A module that replaces its siblings with local paths by design has a sibling
change built and tested before it is published. A Wails v3 app built against a fork that keeps upstream's module path can reach it only
through a `replace`. The
other directives the linter polices (`retract`, `exclude`, `toolchain` overrides, any other
non-local `replace`) change what a module resolves without a reader of the import noticing.
**Instead of.** Banning local replaces, which forces a `go.work` workspace the module
layout does not have, or leaving gomoddirectives off, which lets the other directives in
silently.
key: .golangci.yml#linters.settings.gomoddirectives
severity: required

### canon go-golangci-lint-00012

**Rule.** gofumpt runs with its extra `group-params` rule.
**Why.** The extra rules group adjacent parameters of one type (`func(a, b string)`), the
last formatting choice gofumpt leaves open.
**Instead of.** gofumpt's default rules, which accept both spellings side by side.
key: .golangci.yml#formatters.settings.gofumpt
severity: required

### canon go-golangci-lint-00013

**Rule.** ireturn allows its defaults plus generic type parameters. A repository whose registry or factory returns an interface by design adds that interface to `allow`, one declaration each (`go-golangci-lint-00013 ireturn.allow:Engine`).
**Why.** A function returning its own type parameter returns whatever concrete type the
caller instantiated, not an interface, so the finding names no hidden type. The defaults
(`anon`, `empty`, `error`, `stdlib`) stay allowed for the same reason. A registry or factory returns an interface because choosing the implementation is its job; the declaration names which interface does that and why.
**Instead of.** A `//nolint:ireturn` at every generic function, which reads as an
exception where there is none.
key: .golangci.yml#linters.settings.ireturn.allow
severity: required

### canon go-golangci-lint-00014

**Rule.** Generated files are excluded with `generated: lax`, stated because golangci-lint's own default is `strict`, plus the rules go-golangci-lint-00017 to -00019 state; anything else in a repository's
`linters.exclusions` `paths` and `rules` is a deviation from canon.
**Why.** An exclusion silences a linter and nothing in the config says whether the reason still holds. Declaring each in `canon.toml` under this entry puts the reason in the deviation list; a declaration names what it covers (`go-golangci-lint-00014 paths:internal/rardecode`, `go-golangci-lint-00014 rules:<path regex>:<linter>`), so a new exclusion is a new deviation. Generated files are golangci-lint's default exclusion.
**Instead of.** Exclusions with no recorded reason, which outlive it; or `//nolint`
comments at each site, which `nolintlint` already requires to carry one.
key: .golangci.yml#linters.exclusions
severity: required

### canon go-golangci-lint-00015

**Rule.** CI restores golangci-lint's analysis cache (`~/.cache/golangci-lint`) under a key
built from `go.sum`, the lint config and the workflow or action that installs the linter,
with a prefix restore-key so a run whose key changed still starts from the last cache.
**Why.** Without the cache every pass re-checks every package. Changed packages are re-checked atop the cache, so the key needs only inputs that touch every package.
**Instead of.** Running golangci-lint with no cache in CI, which pays the cold cost on
every push; or keying the cache on every source file, which misses on every commit.
implements: patterns-ci-gate-00001
severity: recommended

### canon go-golangci-lint-00016

**Rule.** `usetesting` also reports `context.Background()` and `context.TODO()` in tests.
**Why.** Inside a test `t.Context()` is cancelled just before cleanup functions run, so a
leaked goroutine or a blocked call ends with the test instead of hanging the package.
Both options are off by default, so a module reports nothing without them.
**Instead of.** `usetesting`'s defaults, which leave the two context options off.

A test that binds a unix socket is the exception: `sun_path` holds 107 bytes and `t.TempDir()`
under a long `TMPDIR` overflows it. Such tests take their directory from one helper per
package: a symlink under `os.TempDir()` to `t.TempDir()` (no suppression needed), or
`os.MkdirTemp("/tmp", ...)` carrying `//nolint:usetesting // t.TempDir is too long for sun_path`.
`rethunk-git-cli` `internal/lsp/dial_test.go` (`shortTempDir`, `shortBase`) is the reference.
key: .golangci.yml#linters.settings.usetesting
severity: required

### canon go-golangci-lint-00017

**Rule.** `gocognit` runs at `min-complexity: 30` on production code, and `gosec` runs on
production code only: test files (`_test\.go`) and the helper packages the artifact's `path` lists are excluded for both.
**Why.** Cognitive complexity names functions a reader cannot hold in their head, and 30
is golangci-lint's default. `gosec` reports test fixtures (weak random numbers, loose file modes, literal credentials) that are no attack surface.
**Instead of.** A threshold of 15, which flags several times as many functions; leaving
complexity off, which lets the worst functions grow unreviewed; or an inline `//nolint:gosec` on each fixture.
key: .golangci.yml#linters.settings.gocognit
key: .golangci.yml#linters.exclusions.rules.0
severity: required

### canon go-golangci-lint-00018

**Rule.** `gosec` G703 (path traversal through tainted input) and G704 (request forgery through tainted input) are excluded in the module's
root package, the `.go` files beside `go.mod`. Packages below the root keep it.
**Why.** A library whose public API takes a path (`Rename(from, to)`, `RemoveAll(path)`)
puts that path (or URL) in the root package, and passing the caller's argument to `os` or `net/http` is its
contract; G703 and G704 report each one as tainted and no check inside the function can resolve it.
Application code and internal packages sit below the root, where a path from outside is a
real finding.
**Instead of.** An inline `//nolint:gosec` on every `os` call of a path-taking library, or
turning `gosec` off for the module.
key: .golangci.yml#linters.exclusions.rules.1
severity: required

### canon go-golangci-lint-00019

**Rule.** `gosec` G103 (use of `unsafe`) is excluded in files named `*_windows.go` and `*_linux.go`.
**Why.** Calling a syscall or a Win32 API means passing `unsafe.Pointer` or `uintptr`, and
those files are the only place a module can; G103 reports every one and no check inside
the function can resolve it. Portable files keep it.
**Instead of.** An inline `//nolint:gosec` on every syscall, or turning `gosec` off for the module.
key: .golangci.yml#linters.exclusions.rules.2
severity: required

### canon go-golangci-lint-00020

**Rule.** A file that implements an external format fixing a weak hash (MD5 or SHA-1: an ETag, a git object ID, a legacy signature) excludes `gosec` G401, G501 and G505 for that file only: a rule on its path with `linters: [gosec]` and `text: ^G(401|501|505)`, declared under go-golangci-lint-00014 as `rules:<path regex>:gosec`.
**Why.** The format dictates the algorithm and the code cannot choose another, so the finding has no fix. Naming the file keeps the rule on for every other use of a weak hash, which is a real finding.
**Instead of.** Excluding the three rules module-wide, or an inline `//nolint:gosec` at every call, which reads as an exception where the format leaves none.
severity: recommended

### canon go-golangci-lint-00021

**Rule.** `gosec` G115 (integer overflow conversion) is off.
**Why.** It reports every conversion between integer widths, including those a bounds check on the line above already guards and those an API fixes (a `len` passed as `uint32`, a file mode); it does not follow the check, so the finding has no fix but a suppression.
**Instead of.** An inline `//nolint:gosec` at each conversion, or excluding it only in platform files, which leaves the same conversions reported everywhere else.
key: .golangci.yml#linters.settings.gosec.excludes
severity: required

### canon go-golangci-lint-00022

**Rule.** `gosec` G301 accepts a directory mode up to `0755`. G302 and G306 keep their defaults for files.
**Why.** A directory a tool creates in a checkout, a cache or an install prefix is read by other users and services the way every directory beside it is; `0750`, the default, reports each such `MkdirAll`. A mode above `0755` is still a finding.
**Instead of.** An inline `//nolint:gosec` on every `MkdirAll(path, 0o755)`.
key: .golangci.yml#linters.settings.gosec.config.G301
severity: required

### canon go-golangci-lint-00023

**Rule.** `gosec` ignores `#nosec` comments; a finding is suppressed with `//nolint:gosec` and a reason (go-golangci-lint-00006).
**Why.** `#nosec` is a second suppression form that `nolintlint` never sees: it needs no rule and no reason, and one left behind after the code changes is not reported as unused.
**Instead of.** Accepting both forms.
key: .golangci.yml#linters.settings.gosec.config.global.nosec
severity: required
