---
used-by: Rethunk-Tech/canon
---

# build hygiene

### canon patterns-build-hygiene-00001

**Rule.** A tool that keeps rewriting a tracked file is a config defect. Make the tool and the committed shape agree, run it over everything it covers, and commit that rewrite alone as `style(...)`.
**Why.** Reverting the rewrite each time leaves the disagreement in place, so the next run dirties the tree again and hides real edits in the noise.
**Instead of.** Reverting the tool's rewrite as if it were noise, or mixing the style rewrite into a behaviour commit.
severity: recommended
