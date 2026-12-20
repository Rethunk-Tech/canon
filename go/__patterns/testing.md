---
used-by: Rethunk-Tech/mortar
---

# go testing

### canon go-patterns-testing-00001

**Rule.** Refactor so an error branch is reachable without a mock; driver error branches
are reached with a pre-cancelled context.
**Why.** A mock that exists only to hit an error branch usually means the production code
has too many untestable paths. Consolidating those paths deletes the branches and the
bugs they hide. A pre-cancelled context is the driver's own error path, so the test
exercises the real client instead of a stand-in.
**Instead of.** Introducing a pool or client interface solely so a test can inject a
failure, or fault-injecting at the driver boundary.
severity: recommended
