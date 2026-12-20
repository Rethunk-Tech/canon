---
used-by: Rethunk-Tech/mortar
---

# logging

### canon patterns-logging-00001

**Rule.** A background job logs an info line per step with that step's counts, including the cases where nothing is due and where the count is 0.
**Why.** Errors-only logging leaves a successful empty run indistinguishable from a job that never ran, so the next person cannot tell whether the job is healthy.
**Instead of.** Logging only failures, or omitting the line when the count is zero.
severity: recommended
