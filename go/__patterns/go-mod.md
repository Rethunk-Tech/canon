---
used-by: Rethunk-Tech/go-semverish
---

# go.mod

### canon go-patterns-go-mod-00001

**Rule.** A module's `go` directive is at least the latest Go release: the value in the
`go-mod/go.mod` artifact beside this file is the floor.
**Why.** The `go` line sets the language version the module compiles as, so an old one
turns off language changes (range-over-int, per-iteration loop variables) and the
analyzers that assume them, and `modernize` cannot apply its rewrites. A module that needs
an older release declares the deviation in its `canon.toml`.
**Instead of.** Leaving the directive at whatever release the module was created with,
which drifts silently further behind with every release.

A `go.work` file's `go` directive moves with the modules it lists. A module raised above
it fails `go build` with "module … listed in go.work file requires go >= X, but go.work
lists go Y".
key: go.mod#go
severity: required
