---
used-by: Rethunk-Tech/rethunk-git-cli
---

# go cgo

### canon go-patterns-cgo-00001

**Rule.** CGO is allowed where it wins on performance, dependencies or security.
**Why.** A pure-Go rewrite of a C library pays in speed, missing features, or a security
surface the C library has already had reviewed; those costs are not a default worth
paying to avoid CGO.
**Instead of.** Banning CGO, or rewriting a C dependency in pure Go as a default.
severity: recommended
