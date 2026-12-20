---
package: pyproject
artifact: pyproject.toml
used-by: Rethunk-Tech/repo-ops
---

# pyproject.toml

A project declares itself Python by holding a `pyproject.toml`, so these entries bind
every directory that has one. Tool tables live in that file, so the artifact beside this
one carries the values and a project states the keys itself.

### canon python-pyproject-00001

**Rule.** `requires-python` is `>=3.12`.
**Why.** The floor is the oldest interpreter the project promises to run on, and the
resolver finds versions of every dependency that support it, so a lower floor holds the
whole lock back and keeps compatibility code in the project.
**Instead of.** Leaving it unstated, which declares support for every interpreter and
lets the resolver pick versions nothing has tested.
key: pyproject.toml#project.requires-python
severity: required

### canon python-pyproject-00002

**Rule.** ruff's `target-version` is the floor, `py312`.
**Why.** `target-version` defaults to `requires-python`; stating it equal makes the rules ruff
applies legible and keeps a stray explicit value from drifting.
`.python-version` is only the interpreter a developer runs and is not the floor.
**Instead of.** Raising `target-version` to the development interpreter, which makes ruff
rewrite code to syntax the floor cannot run.
key: pyproject.toml#tool.ruff.target-version
severity: required

### canon python-pyproject-00003

**Rule.** ruff's `line-length` is 100.
**Why.** One width for the formatter and the linter, wide enough that signatures and
type annotations stay on a line, narrow enough for a side-by-side diff.
**Instead of.** The default of 88, which wraps annotated signatures that read better whole.
key: pyproject.toml#tool.ruff.line-length
severity: required

### canon python-pyproject-00004

**Rule.** ruff selects `E`, `F`, `I`, `UP`, `B`, `C4`, `SIM`, `RUF` and `S`; a project may
select more.
**Why.** Each set names a defect or a hazard: pycodestyle errors, pyflakes, import order,
syntax the floor makes obsolete, likely bugs, comprehension and simplification rewrites,
ruff's own checks, and bandit's security checks (`S`) for `subprocess`, `eval`,
hardcoded temp paths and unsafe deserialisation.
**Instead of.** ruff's own default set, which changes between releases, so what a project checks would depend on the ruff that happens to be
installed.
key: pyproject.toml#tool.ruff.lint.select
severity: recommended

### canon python-pyproject-00005

**Rule.** `ignore` holds `E501` and otherwise only rules the formatter owns or the project
does by design, each with a comment naming the cause.
**Why.** `E501` is the formatter's job once `line-length` is set, so the linter reporting it
too is a second opinion on text the formatter will not change. A by-design ignore
(for example `S603` in a tool whose purpose is running other tools) needs its cause to be reviewable.
**Instead of.** An ignore list with no comments, or one that silences a rule to make a
finding go away.
key: pyproject.toml#tool.ruff.lint.ignore
severity: recommended

### canon python-pyproject-00006

**Rule.** A path or test exemption is a `per-file-ignores` entry naming the file glob and
the rule, with a comment giving its cause. Canon states one: `S101` (use of `assert`) is off
under `tests/**`.
**Why.** A pytest assertion is a bare `assert`, so S101 reports every test. A per-file entry scopes the exception to the code it excuses, where a global
ignore weakens the rule everywhere. The comment is what a reader checks to decide whether
the cause still holds.
**Instead of.** A global `ignore` for a rule only some files break, or an inline
suppression comment on each line; a one-line exception still follows
patterns-suppressions-00001.
key: pyproject.toml#tool.ruff.lint.per-file-ignores
severity: recommended

### canon python-pyproject-00007

**Rule.** The type checker is pyrefly, and a project declares exactly one.
**Why.** It is a native binary with no Node runtime, fast enough to run in the gate on
every change. Two checkers disagree on the same tree and leave a finding to be
argued rather than fixed.
**Instead of.** A second type checker beside it, or a checker configured out of the
`[tool.pyrefly]` table.
check: python-type-checker
severity: recommended

### canon python-pyproject-00008

**Rule.** `[tool.pyrefly]` sets `check-unannotated-defs = true`.
**Why.** With it off pyrefly skips the body of a function with no annotations, so code that
is untyped is also unchecked. `true` is the default once the table exists; it is stated so
verify flags a repository that turns it off.
**Instead of.** `false`, or the `basic` preset a project with no pyrefly configuration gets,
either of which reports a clean tree for code it never read.
key: pyproject.toml#tool.pyrefly.check-unannotated-defs
severity: recommended

### canon python-pyproject-00009

**Rule.** `deptry` runs in the gate over the source root.
**Why.** It reports imports with no declared dependency and declared dependencies nothing
imports. A tool that reads the lock or the installed tree cannot tell an import from an
install. Naming the source root as the scan root makes the project's own packages
first-party without listing them.
**Instead of.** `uv tree`, which shows what resolved and says nothing about what the code
imports.
severity: recommended

### canon python-pyproject-00010

**Rule.** Vulnerabilities are checked with `uv audit`.
**Why.** It audits `uv.lock`, so it sees pinned dependencies that are not installed,
optional extras included; run through a throwaway tool environment, it audits that
environment instead of the project's.
**Instead of.** Auditing the installed environment, which reports on whatever happens to be
installed rather than on what the project resolves to.
severity: recommended

### canon python-pyproject-00011

**Rule.** Development dependencies are a `[dependency-groups]` table, with `pytest`, `ruff`,
`pyrefly` and `deptry` installed from it.
**Why.** A dependency group is not part of the published metadata, so tooling is never
offered to a consumer as an installable extra. Tests run through the project's own
`pytest`, so the plugins match.
**Instead of.** `optional-dependencies`, which publishes dev tooling as an extra and adds
every one of its advisories to a consumer's lock.
check: python-dependency-groups
key: pyproject.toml#dependency-groups.dev
severity: recommended

### canon python-pyproject-00012

**Rule.** uv runs everything: each project has its own `uv venv`, tools run with `uv run`
or `uv tool`, and nothing installs into user or system site-packages. A PEP 668 refusal
is left in place.
**Why.** One resolver and one lock means a developer and CI run the same versions. A system
interpreter that refuses an install is protecting the host (PEP 668), and routing around
that refusal trades the protection for a mixed environment.
**Instead of.** `--break-system-packages`, or a system package manager owning Python tools.
severity: recommended

### canon python-pyproject-00013

**Rule.** Git hooks come from lefthook, not from `pre-commit` or `prek`.
**Why.** The hook frameworks stash the unstaged diff and reapply it as a patch, which loses
unstaged work when a hook rewrites a file inside that patch. lefthook touches only the files
a job names.
**Instead of.** A `.pre-commit-config.yaml`, in any hook runner that reads one.
check: python-pre-commit
severity: recommended

### canon python-pyproject-00014

**Rule.** An optional extra is only for dependencies the project itself installs; a service that
builds its own venv is not declared as one.
**Why.** An extra provisions nothing for a process that installs from its own setup step,
and it still adds every advisory of that stack to the project's lock. That extra can also
pull a vendor-specific GPU build.
**Instead of.** Declaring an external service's runtime as an extra of the consuming
project.
severity: recommended

### canon python-pyproject-00015

**Rule.** A `.gate.toml` pytest gate passes `-n auto --maxprocesses=8` when parallel
collection is measured to win.
**Why.** xdist workers each re-import the app, so parallel collection wins only when that cost is below the tests'; the cap stops a large machine oversubscribing. It is a gate argument, not `addopts`, which would need xdist in the dev group and break every `pytest` run without it.
**Instead of.** Uncapped `-n auto`, or adding xdist without measuring.
severity: recommended
