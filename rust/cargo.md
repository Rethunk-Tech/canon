---
package: cargo
artifact: Cargo.toml
used-by: Rethunk-Tech/heft
---

# cargo

A crate declares itself Rust by holding a `Cargo.toml`, so these entries bind every
directory that has one.

### canon rust-cargo-00001

**Rule.** Clippy denials in `[lints.clippy]` ratchet lints that are already at zero: the
artifact's twelve are the floor, and a crate where one still fires declares it.
Pedantic, nursery and cargo groups stay off.
**Why.** A group not at zero would fail the build on the first clippy run.
**Instead of.** Denying a lint that still fires, which turns the ratchet into a backlog, or
leaving an at-zero lint at warn, which lets it return.
key: Cargo.toml#lints.clippy
severity: recommended
