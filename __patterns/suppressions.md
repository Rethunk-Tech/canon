---
used-by: Rethunk-Tech/canon
---

# Inline suppressions

### canon patterns-suppressions-00001

**Rule.** An inline suppression (`// biome-ignore`, `//nolint`, `# noqa`, `# type: ignore`; never gosec's `#nosec`, go-golangci-lint-00023)
names the rule it silences and gives a reason on the same line. A bare one is an error. A
reason that three or more repositories share is not a suppression: the rule changes in
canon, and the suppressions are removed.
**Why.** A suppression that names its rule cannot silence a rule added later, and a reason
is what a reader checks to decide whether the exception still holds. The same reason in
three repositories says the rule is wrong for that code, and carrying it as a comment at
each site hides that from the one place that can fix it.
**Instead of.** Banning suppressions, which makes a rare true exception unwritable and
moves it to a file-wide or repository-wide `off`; or a bare suppression, which silences
every rule on the line.
check: suppression-reasoned
severity: recommended
