---
used-by: Rethunk-Tech/canon
---

# greenfield

### canon patterns-greenfield-00001

**Rule.** A repository is greenfield unless its `AGENTS.md` carries a `Brownfield: <reason>` line. Greenfield means no legacy paths, deprecated-but-kept fields, transition shims, backward-compat layers, dead exports, or unreferenced files. Removing deadwood in files a change already touches is part of the change; deadwood outside that set is a separate entry.
**Why.** Legacy paths and shims accumulate because each change treats them as someone else's problem, and the cost of carrying them is paid on every later read.
**Instead of.** Keeping transition shims, dead exports, or deprecated-but-kept fields without a `Brownfield:` line.
severity: recommended
