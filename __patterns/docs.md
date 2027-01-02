---
used-by: Rethunk-Tech/canon
---

# Docs

### canon patterns-docs-00001

**Rule.** In a repository with an `AGENTS.md`, that file is the only one written for coding
agents. `CLAUDE.md` is a symlink to it, and `GEMINI.md`, `.cursorrules` and `.cursor/rules/`
are not tracked.
**Why.** Each agent reads its own file name, so a second copy gives two agents two different
instructions once either is edited.
**Instead of.** One hand-kept instruction file per agent.
check: agent-docs
severity: required

### canon patterns-docs-00002

**Rule.** A repository with an `AGENTS.md` or a `HUMANS.md` holds both and a `README.md` that
links to them. This and the README rules below do not bind a repository with a README alone, nor
an organisation's `.github` and `.github-private` repositories, which hold templates.
**Why.** A reader looks for the run instructions and the internals in the same place in every
repository.
**Instead of.** One README that serves users, operators and contributors at once.
check: doc-tiers
severity: required

### canon patterns-docs-00003

**Rule.** The README is orientation. Install, uninstall, environment variables and usage steps
live in `HUMANS.md`; a README quick start is one command block and a link to it. Commit
conventions live in `CONTRIBUTING.md`, not `AGENTS.md`.
**Why.** Instructions kept in two places disagree after the first edit to one.
**Instead of.** A full runbook in the README.
check: doc-readme-content
severity: required

### canon patterns-docs-00004

**Rule.** A README has seven parts: a centred `<h1>` title, centred badges, a `---` separator, a
summary with `## Quick start`, `## Highlights` or `## Features`, a `## Documentation` table, and a
license or copyright footer.
**Why.** A fixed shape is scanned without reading.
**Instead of.** A layout chosen per repository.
check: doc-readme-shape
severity: recommended

### canon patterns-docs-00005

**Rule.** No `##` heading appears in both `README.md` and `HUMANS.md`, apart from
`Documentation`, `Further reading`, `Requirements` and the quick start.
**Why.** A repeated heading is the same section written twice.
**Instead of.** Summarising each runbook section again in the README.
check: doc-duplicate-heading
severity: required

### canon patterns-docs-00006

**Rule.** A relative link in a Markdown file names a file that exists, and a `#fragment` names a
GitHub heading slug or an `<a id>`/`name` in that file. `tests/` and `fixtures/` are not judged.
`AGENTS.md` does not claim there are no tests while `tests/` exists. Changelogs are history
and are not judged.
**Why.** A dead reference sends the reader looking for something that is gone.
**Instead of.** Finding it when someone follows the link.
check: doc-stale-ref
severity: required

### canon patterns-docs-00007

**Rule.** A LICENSE line that names Rethunk Tech spells it `Rethunk.Tech, LLC`.
**Why.** It is the legal name of the holder.
**Instead of.** "Rethunk Tech", "Rethunk-Tech" or "Rethunk Technologies".
check: license-holder
severity: required

### canon patterns-docs-00008

**Rule.** No allow rule in a tracked `settings.json` or `settings.local.json` starts with a
wildcard; deny and ask rules may.
**Why.** A leading wildcard in a command pattern matches any program.
**Instead of.** Allowing `* --version`.
check: allow-leading-wildcard
severity: required
