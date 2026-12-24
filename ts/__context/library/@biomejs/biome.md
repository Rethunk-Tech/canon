---
package: "@biomejs/biome"
artifact: biome.jsonc
floor: "2.6.12"
used-by: Rethunk-Tech/canon
---

# @biomejs/biome, in a library

### canon ts-context-library-biomejs-biome-00001

**Rule.** A library's entry point may be a barrel.
**Why.** A consumer outside the repository imports the package by name and should not
have to know its file layout, so the entry point re-exports the public surface. Inside a
repository the same barrel is only a second list of every module to keep in step, which
is why `noBarrelFile` stays on everywhere else.
**Instead of.** Subpath exports for published code, which make every internal move a
breaking change for consumers.
key: biome.jsonc#overrides.0
severity: required
