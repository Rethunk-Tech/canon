---
used-by: Rethunk-Tech/canon
---

# single source

### canon patterns-single-source-00001

**Rule.** Where a tool can read a list the repository already keeps, it reads that list
rather than being handed a second copy.
**Why.** Two lists that must agree are one list and a bug waiting for the first edit that touches only one. The copy goes stale silently: the tool keeps working, on the wrong set of files.
**Instead of.** Generating the copy, which keeps the drift and adds a step that has to be
run before the drift is visible.
severity: recommended
