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
severity: recommended
