---
package: "@biomejs/biome"
artifact: biome.jsonc
floor: "2.6.11"
used-by: Rethunk-Tech/canon
---

# @biomejs/biome, in a workspace root

### canon ts-context-monorepo-biomejs-biome-00001

**Rule.** A workspace package exposes its modules through subpath exports, not a barrel:
`"exports": { "./*": "./src/*.ts" }`, imported as `@scope/package/module`.
**Why.** A barrel is a second list of every module the package has, edited by hand beside
the modules themselves, and `noBarrelFile` rejects it. The wildcard export states the
package's surface once, as the file tree it already is.
**Instead of.** A barrel that re-exports everything, which is only justified for a
package published outside the repository (`ts-context-library-biomejs-biome-00001`).
severity: recommended
