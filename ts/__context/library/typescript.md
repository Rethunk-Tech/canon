---
used-by: Rethunk-Tech/canon
---

# typescript, in a library

### canon ts-context-library-typescript-00001

**Rule.** A library emits its own declarations, with maps.
**Why.** `ts-typescript-00009` assumes something downstream builds the output; a library has none, so a consumer's bundler reads what was published, and JavaScript with no `.d.ts` gives it `any` at every import. The maps (ts-typescript-00016) point at `../src/*.ts`, so the package publishes `src` (`files: ["dist", "src"]`).

The delta turns emit on (`noEmit: false`) and swaps `allowImportingTsExtensions`, which an emitting program cannot have (TS5096), for `rewriteRelativeImportExtensions`: sources keep `./x.ts` specifiers and emitted `.js` and `.d.ts` say `./x.js`. `incremental` stays on: `composite` implies it, and `incremental: false` beside `composite` is an error (TS6379). Its build-info lives in the package's own `outDir` (ts-typescript-00017). `outDir` and `rootDir` are the package's own.
**Instead of.** Publishing the TypeScript sources and letting each consumer compile them,
which makes every consumer's build depend on this package's `compilerOptions`.
key: tsconfig.json#compilerOptions.declaration
key: tsconfig.json#compilerOptions.declarationMap
key: tsconfig.json#compilerOptions.noEmit
key: tsconfig.json#compilerOptions.allowImportingTsExtensions
key: tsconfig.json#compilerOptions.rewriteRelativeImportExtensions
severity: required
supersedes-in-context: ts-typescript-00009
supersedes-in-context: ts-typescript-00010
