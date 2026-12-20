---
used-by: Rethunk-Tech/canon
---

# typescript

The compiler is the first gate a change passes. Every option here has a failure mode that
reaches runtime when the option is off; options that only pick a target, a module system
or a library set are the repository's own and canon states none of them.

TypeScript has no `overrides`: a setting that must differ for part of the tree goes in a
second `tsconfig.json` that `extends` this one, which is the tool's own mechanism.

### canon ts-typescript-00001

**Rule.** `strict` is on.
**Why.** It is the switch that makes the type system describe the program rather than
approximate it. With it off, `null` and `undefined` inhabit every type, `this` is `any`
inside a callback, and a class field the constructor forgets is still typed as set — so
the checker agrees with code that throws.
**Instead of.** Enabling the individual flags it implies, which drifts as TypeScript adds
more and leaves the new ones off by default.
key: tsconfig.json#compilerOptions.strict
severity: required

### canon ts-typescript-00002

**Rule.** Indexed access yields `T | undefined`.
**Why.** `strict` leaves this hole: `arr[i]` is typed `T` at any index, so reading past the end, a missed map lookup or an unmatched capture group type-checks and crashes a line later as `undefined`.
**Instead of.** Asserting at each call site with `!` or a cast, which moves the claim from
the compiler to the author and stops being checked.
key: tsconfig.json#compilerOptions.noUncheckedIndexedAccess
severity: required

### canon ts-typescript-00003

**Rule.** Unused locals, unused parameters, unused labels and unreachable code are errors.
**Why.** Each is residue of an unfinished edit (a variable from a removed branch, a parameter no longer passed, a `return` moved above its code). The compiler knows; if it stays silent the next reader must work out whether the dead code was load-bearing.
**Instead of.** Leaving it to the linter, which sees one file at a time and cannot tell an
unused export from an unused local.
key: tsconfig.json#compilerOptions.noUnusedLocals
key: tsconfig.json#compilerOptions.noUnusedParameters
key: tsconfig.json#compilerOptions.allowUnusedLabels
key: tsconfig.json#compilerOptions.allowUnreachableCode
severity: required

### canon ts-typescript-00004

**Rule.** Overriding a base member requires `override`, every code path returns, and a
non-empty `switch` case may not fall through.
**Why.** In each the compiler can see an intent the syntax does not state: a renamed base method silently becomes a new subclass method; a function returning on three branches and falling off the fourth is typed as returning; a missing `break` reads like a deliberate fall-through.
**Instead of.** Catching them in review.
key: tsconfig.json#compilerOptions.noImplicitOverride
key: tsconfig.json#compilerOptions.noImplicitReturns
key: tsconfig.json#compilerOptions.noFallthroughCasesInSwitch
severity: required

### canon ts-typescript-00005

**Rule.** Every file is independently transpilable, type-only imports say so, and module
detection does not depend on whether a file happens to contain an import.
**Why.** Bundlers, `bun` and Node's type stripping transpile one file at a time with no type information, so a re-exported type is emitted as a runtime import of a binding that does not exist, and a module with no import or export is treated as a global script. These settings make the compiler reject what the transpiler cannot represent, instead of failing at load.
**Instead of.** Trusting that `tsc` and the bundler agree, which they do until a type is
re-exported.
key: tsconfig.json#compilerOptions.isolatedModules
key: tsconfig.json#compilerOptions.verbatimModuleSyntax
key: tsconfig.json#compilerOptions.moduleDetection
severity: required

### canon ts-typescript-00006

**Rule.** TypeScript syntax that has runtime behaviour of its own is rejected, and class
fields are defined rather than assigned.
**Why.** `enum`, `namespace` and constructor parameter properties emit code, so a type-stripping runtime (Node's default, `tsc --isolatedModules`) cannot run them; Bun, esbuild, SWC and Oxc can. `useDefineForClassFields`: the standard defines fields, TypeScript's legacy mode assigns them, and they differ when a field shadows a base-class accessor.
**Instead of.** An `enum` for convenience: a union of string literals is the same code at
runtime, minus the emitted object.
key: tsconfig.json#compilerOptions.erasableSyntaxOnly
key: tsconfig.json#compilerOptions.useDefineForClassFields
severity: required

### canon ts-typescript-00007

**Rule.** A side-effect-only import must resolve.
**Why.** `import './styles.css'` for a file that does not exist is silently ignored, so
the page ships unstyled with nothing reported.
**Instead of.** Finding out from the deploy.
key: tsconfig.json#compilerOptions.noUncheckedSideEffectImports
severity: required

### canon ts-typescript-00008

**Rule.** Declaration files from dependencies are not type-checked.
**Why.** They are not yours to fix: a dependency's `.d.ts` error stops your build in code you cannot edit, leaving only a version pin. Types still apply at your call sites; only the declarations' self-check is skipped.
**Instead of.** Leaving it off and treating other people's declaration files as part of
your gate, which makes a green build a property of the registry.
key: tsconfig.json#compilerOptions.skipLibCheck
severity: required

### canon ts-typescript-00009

**Rule.** The compiler does not emit.
**Why.** Something else already builds the output (a bundler, `bun`, the framework); two emitters into one tree ship whichever ran last, and `tsc` writing `.js` beside its sources leaves a stale copy that resolves ahead of the source and keeps working after the source stops.
**Instead of.** Pointing `outDir` somewhere harmless, which leaves a second build to keep in step.

The library context displaces this entry (ts-context-library-typescript-00001).
key: tsconfig.json#compilerOptions.noEmit
severity: required

### canon ts-typescript-00010

**Rule.** Modules resolve the way a bundler resolves them: `bundler` resolution, and `.ts`
specifiers allowed.
**Why.** Both describe one position: the compiler resolves imports the way the thing that
actually runs the code does. `bundler` is the only mode that reads the `exports` field the
way every bundler reads it; without `allowImportingTsExtensions` the explicit
`./x.ts` specifier that `verbatimModuleSyntax` and runtime type-stripping both want is an
error.
**Instead of.** `node16`, which is correct for a package published to run under Node's own
resolver and wrong for everything a bundler builds.

The library context displaces this entry (ts-context-library-typescript-00001). `bundler` is
incompatible with `module: "NodeNext"` (TS5095); `ESNext`, `Preserve` and `ES2022` all
accept it.
key: tsconfig.json#compilerOptions.moduleResolution
key: tsconfig.json#compilerOptions.allowImportingTsExtensions
severity: required

### canon ts-typescript-00011

**Rule.** JSON files can be imported.
**Why.** Without it, `import pkg from './package.json'` is an error, and the workaround is
`readFileSync` plus a hand-written type — which is the same data with the checking removed
and a runtime file read added.
**Instead of.** A generated `.ts` module holding the same literal, which is a build step
and a second copy to keep in step.
key: tsconfig.json#compilerOptions.resolveJsonModule
severity: required

### canon ts-typescript-00012

**Rule.** A default import of a CommonJS module is interoperable.
**Why.** Without `esModuleInterop` a default import of a CommonJS dependency type-checks as
a namespace and fails at runtime, or type-checks as a failure and works at runtime. Every
bundler and every supported Node version applies the interop, so the checker has to
apply it too.
**Instead of.** `import * as x` for a module whose single export is the default, which is
the checker's spelling of the problem rather than a fix for it.
key: tsconfig.json#compilerOptions.esModuleInterop
severity: required

### canon ts-typescript-00013

**Rule.** JavaScript files are not part of the program.
**Why.** With `allowJs` on and `checkJs` off, a `.js` file joins the program unchecked, importable by strict TypeScript while no flag above looks at it. A scaffold can turn it on unnoticed. Stating it lets verify report a repository that re-enables it. Next writes `allowJs: true` into any tsconfig that leaves it unset, so a Next program states `false`.
**Instead of.** `allowJs` with `checkJs`, which type-checks JavaScript through JSDoc
inference that is looser than the strict TypeScript beside it. A file that must stay
JavaScript, because the tool that loads it reads nothing else, is a declared deviation.
key: tsconfig.json#compilerOptions.allowJs
severity: required

### canon ts-typescript-00014

**Rule.** A workspace whose tool needs TypeScript's JavaScript compiler API stays on
TypeScript 6 while the rest of the repository moves to 7, held per workspace (a repo-ops
`[[hold]]` naming its `workspace`). A command-line tool that reaches TypeScript only
through a peer dependency runs as a versioned `bunx <tool>@<version>`, which installs it
with the TypeScript it ships.
**Why.** TypeScript 7 is the native compiler with no JavaScript compiler API in its package entry, so `astro check`, `ts-node` and anything calling `ts.sys` fail under it. Under the hoisted linker a peer dependency resolves the root TypeScript, so such a tool loads TypeScript 7 and fails.
**Instead of.** Holding the whole repository on TypeScript 6 for one workspace's tool,
which keeps every other program on TypeScript 6; or adding the tool as a
dependency of the repository, where the hoisted peer resolves TypeScript 7 again.
severity: recommended

### canon ts-typescript-00015

**Rule.** The compiler keeps incremental state.
**Why.** Without emit, the build-info file is the only record of what was checked and nothing reads it unless `incremental` is on, so every run re-checks everything. A program emitting to an `outDir` can tell itself up to date from its output; `composite` implies the setting.
**Instead of.** Running `tsc -b` alone, which writes a build-info file it never reuses
when nothing emits.
key: tsconfig.json#compilerOptions.incremental
severity: required

### canon ts-typescript-00016

**Rule.** A package that emits sets `declarationMap`.
**Why.** The maps make "go to definition" from a consumer land in this package's source
instead of its emitted declarations; the library context keys it
(ts-context-library-typescript-00001).
**Instead of.** Emitting `.d.ts` files alone, which leaves navigation ending in generated
output.
severity: recommended

### canon ts-typescript-00017

**Rule.** An emitting package with `incremental` on keeps its `tsBuildInfoFile` inside its own `outDir`.
**Why.** Build state is then cleaned with the output it describes and is never shared
between packages, where one package's cache would mark another's stale output as current.
**Instead of.** The default location beside the tsconfig, or one build-info path shared by
several packages.
severity: recommended

### canon ts-typescript-00018

**Rule.** Sibling workspace packages import each other through workspace links
(`workspace:*`), never through `paths` that point into another package's `outDir`.
**Why.** A link resolves through the package's own `exports`, the same way a consumer
resolves it, while a `paths` entry into `outDir` reads build output that may be stale or
absent and bypasses the package boundary.
**Instead of.** `paths` aliases into a sibling's `dist`.
severity: recommended
