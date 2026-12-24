---
package: "@biomejs/biome"
artifact: biome.jsonc
floor: "2.6.12"
used-by: Rethunk-Tech/canon
---

# @biomejs/biome, in a command-line program

### canon ts-context-cli-biomejs-biome-00001

**Rule.** A repository whose root `package.json` has a `bin` may import `node:` modules:
`noNodejsModules` is off.
**Why.** The rule keeps `node:` imports out of code a bundler sends to a browser. A
command-line program reads the filesystem and spawns processes through those modules and is
never bundled for one.
**Instead of.** A `canon.toml` declaration for the program's source directory, one per
repository, each giving the same ground.
key: biome.jsonc#overrides.0
severity: required
