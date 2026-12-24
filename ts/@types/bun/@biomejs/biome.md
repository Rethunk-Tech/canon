---
package: "@types/bun"
artifact: biome.jsonc
floor: "2.6.12"
used-by: Rethunk-Tech/canon
---

# @biomejs/biome, on Bun

### canon ts-types-bun-biomejs-biome-00001

**Rule.** A tsconfig delta extends its parent artifact rather than restating it.
**Why.** Restating the parent is a second copy that drifts; the chain is the single source ([DESIGN.md](../../../../DESIGN.md) Artifacts). A delta that adds one array member would restate the list, since `extends` replaces arrays.
**Instead of.** Flattening the parent into the delta.
implements: patterns-single-source-00001
key: ts/@types/bun/typescript.md:tsconfig.json#extends
key: ts/__context/library/typescript.md:tsconfig.json#extends
key: ts/expo/typescript.md:tsconfig.json#extends
key: ts/next/typescript.md:tsconfig.json#extends
key: ts/react/typescript.md:tsconfig.json#extends
severity: recommended

### canon ts-types-bun-biomejs-biome-00002

**Rule.** `Bun` is declared as a global.
**Why.** The linter reads type declarations for imports, not the ambient globals a
runtime injects. Without this, `preset: all` reports `noUndeclaredVariables` on every
`Bun.file`, `Bun.serve` and `Bun.spawn` in the repository — a rule that is otherwise
worth keeping, reporting only false positives.
**Instead of.** Turning `noUndeclaredVariables` off, which is the usual response and
which also stops it catching the typo it exists for.
key: biome.jsonc#javascript.globals
severity: required
