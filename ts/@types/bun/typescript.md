---
used-by: Rethunk-Tech/canon
---

# typescript, with bun's types

### canon ts-types-bun-typescript-00001

**Rule.** `types` is stated, it includes `bun`, and it never includes `node`.
**Why.** Unset `types` makes every `@types/*` package in the tree ambient, so a transitive dependency's declarations reach code that never imported it. `node` beside `bun` double-declares globals, since `@types/bun` already re-exports the Node surface Bun implements.
**Instead of.** Pinning the list to `["bun"]` exactly, which bans ambient declarations a bundler legitimately supplies.
key: tsconfig.json#compilerOptions.types
forbids: tsconfig.json#compilerOptions.types node
severity: required
