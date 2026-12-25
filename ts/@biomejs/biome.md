---
package: "@biomejs/biome"
artifact: biome.jsonc
floor: "2.6.12"
used-by: Rethunk-Tech/canon
---

# @biomejs/biome

A setting that equals Biome's own default is not in the artifact, `lineEnding`
(ts-biomejs-biome-00003) excepted: stating a default records no decision. Glob lists and sibling keys are alphabetical wherever Biome does
not give order a meaning. An override none of whose globs matches a tracked file governs
nothing in that repository, so verify does not ask for it there, whatever its severity.

### canon ts-biomejs-biome-00001

**Rule.** Biome reads the repository's VCS ignore file and treats it as an input.
**Why.** A path is ignored in exactly one place. Biome does not do this by default, so
without the setting every ignored directory has to be restated in `files.includes`, and
the two lists drift the first time one of them is edited alone.
**Instead of.** Leaving it off and maintaining the exclusion list by hand.

An ignore file must exist. Biome treats a missing one as a configuration error and
refuses to run, rather than carrying on with nothing ignored.
implements: patterns-single-source-00001
key: biome.jsonc#vcs
severity: required

### canon ts-biomejs-biome-00002

**Rule.** The exclusion list holds only committed, machine-written trees: generated
sources, vendored code, search indexes and minified bundles. Build output is not listed.
A folder negation has no trailing `/**`: write `!**/vendor`, never `!**/vendor/**`.
**Why.** Anything a repository builds is already ignored, and `vcs.useIgnoreFile` picks
it up. Listing it again is the drift ts-biomejs-biome-00001 exists to prevent. What remains
is the set the ignore file cannot reach, because it is deliberately committed.
**Instead of.** Restating the build directories; one that is not ignored is a `.gitignore` defect.

`.claude` is committed tool output whose formatting is not the repository's to choose. `database.types.ts` is listed by name (`supabase gen types` emits it into ordinary source), never `*.types.ts`, which would silence hand-written type modules. A design canvas export is `*.dc.html` plus a generated runtime, `design/support.js`, and the `design/doc-page.js` starter the tool overwrites on each copy; the two scripts are named inside `design/` so a hand-written `support.js` elsewhere stays linted.
key: biome.jsonc#files.includes
severity: required

### canon ts-biomejs-biome-00003

**Rule.** Two-space indentation, 100-column lines, LF endings.
**Why.** 100 columns fits a side-by-side diff on an ordinary display without wrapping. `lf` is Biome's default and is stated so
that verify flags a repository that sets `auto`, under which a Windows contributor
rewrites every line of every file they touch.
**Instead of.** Biome's 80 columns and tab indentation, or `lineEnding: auto`.
key: biome.jsonc#formatter.indentStyle
key: biome.jsonc#formatter.indentWidth
key: biome.jsonc#formatter.lineEnding
key: biome.jsonc#formatter.lineWidth
severity: required

### canon ts-biomejs-biome-00004

**Rule.** Import organisation runs as an assist action.
**Why.** Import order is the largest source of diff noise in a review and is entirely
mechanical. Running it as an assist keeps it out of the linter's error channel while
still making it automatic.
**Instead of.** A separate import-sorting tool, which is a second parser to keep in step
with the first.
key: biome.jsonc#assist
severity: required

### canon ts-biomejs-biome-00005

**Rule.** Rules belonging to a framework the repository does not use are switched off
individually: `noSolidDestructuredProps`, `useQwikValidLexicalScope`, `noJsxPropsBind`,
`useSolidForComponent`, `noReactSpecificProps` and `noReactNativeRawText` (back on under Expo: ts-expo-biomejs-biome-00001).
**Why.** They can only report falsely and cost analysis time on every file. `linter.domains` cannot switch them off: under the `all` preset every rule is enabled explicitly and wins, so `domains: { solid: "none", qwik: "none" }` changes nothing; `domains` only acts under `recommended`.
**Instead of.** `linter.domains`.
key: biome.jsonc#linter.rules.correctness.noSolidDestructuredProps
key: biome.jsonc#linter.rules.correctness.useQwikValidLexicalScope
key: biome.jsonc#linter.rules.performance.noJsxPropsBind
key: biome.jsonc#linter.rules.performance.useSolidForComponent
key: biome.jsonc#linter.rules.suspicious.noReactSpecificProps
key: biome.jsonc#linter.rules.correctness.noReactNativeRawText
severity: required

### canon ts-biomejs-biome-00006

**Rule.** Every Biome rule is on by default.
**Why.** `recommended` widens silently with each Biome release. Starting from `all` makes every rule that is off one someone turned off, which is reviewable. Verify reports each until declared (DESIGN.md § Consumer model).
**Instead of.** `recommended`, which is a moving target maintained by someone else.
key: biome.jsonc#linter.rules.preset
key: biome.jsonc#linter.enabled
severity: required

### canon ts-biomejs-biome-00007

**Rule.** A source file may run to 800 lines. One that cannot takes the highest rung that holds, and says which: (1) split at a concept seam, each module nameable in a short noun phrase without "and", "part 2", "helpers" or "utils"; (2) a scoped `off` naming the exact file, never a directory, with its ground stated. Grounds that hold, each stated and measured: one function past the limit; a facade that already delegates; generated output a tool rewrites wholesale; one cohesive corpus (message catalogue, data table, fixture array). A deviation is declared against this entry.
**Why.** Biome's default is tighter than any real module, so it fires everywhere and gets switched off. A split is tried first as usually the better design, and each rung down needs a stronger ground, so an `off` stays rare and reviewable.
**Instead of.** Turning the rule off, a repository- or directory-wide disable, deleting comments to reach the count, or a barrel re-exporting a moved module so importers keep the original specifier.
key: biome.jsonc#linter.rules.style.noExcessiveLinesPerFile
severity: recommended

### canon ts-biomejs-biome-00008

**Rule.** `++` and `--` are rejected except as a `for` loop afterthought.
**Why.** The operators are confusing in expression position, where the pre- and
post-forms differ in value. In a loop afterthought there is no value to confuse, and
`i += 1` there reads worse than the idiom everyone knows.
**Instead of.** Rejecting them everywhere, which is the rule's default and makes ordinary
loops look apologetic.
key: biome.jsonc#linter.rules.style.noIncrementDecrement
severity: recommended

### canon ts-biomejs-biome-00009

**Rule.** Filenames are camelCase, PascalCase, kebab-case, or a plain export name, and
case is not enforced strictly.
**Why.** A single filename case cannot survive a tree holding components (PascalCase),
modules (camelCase) and routes (kebab-case) at once. Allowing the three that carry
meaning still catches the accidental `MyUtils_v2.ts`.
**Instead of.** Picking one case and renaming half the tree, or turning the rule off and
catching nothing.
key: biome.jsonc#linter.rules.style.useFilenamingConvention
severity: recommended

### canon ts-biomejs-biome-00010

**Rule.** Object literal and type properties may be camelCase, snake_case or
CONSTANT_CASE; object literals may also be PascalCase. A leading `_` or `$` is stripped
before the format is checked.
**Why.** Properties that cross a wire keep the wire's casing; renaming a `snake_case` API field to satisfy a linter needs a mapping layer whose only job is the linter. The same holds for generator sigils such as `_meta` from `content-collections`. A PascalCase type property is a finding: a repository mirroring a foreign object shape scopes the exemption to those files or declares the deviation.
**Instead of.** Turning the rule off, which also stops it catching the genuinely
inconsistent local identifier.
key: biome.jsonc#linter.rules.style.useNamingConvention
severity: recommended

### canon ts-biomejs-biome-00011

**Rule.** A function may run to 100 lines, not counting blank lines or IIFEs.
**Why.** Blank lines are uncounted because counting them penalises the spacing that makes a long function readable. IIFEs are excluded so a module wrapped in one is not one enormous function.
**Instead of.** Turning the rule off, which is what happens when it counts whitespace and
fires on every well-spaced function.
key: biome.jsonc#linter.rules.complexity.noExcessiveLinesPerFunction
severity: recommended

### canon ts-biomejs-biome-00012

**Rule.** Cognitive complexity is capped at 25.
**Why.** Biome's default fires on ordinary handlers and reducers, and a cap that does that gets deleted. Raising it would silence the functions the rule exists to find.
**Instead of.** Turning the rule off, which loses the one metric that finds a function
nobody wants to touch.
key: biome.jsonc#linter.rules.complexity.noExcessiveCognitiveComplexity
severity: recommended

### canon ts-biomejs-biome-00013

**Rule.** A floating promise and a misused promise are errors.
**Why.** Both fail silently: the work is dropped, or a condition tests a Promise and is always truthy, with no stack trace. Severity is set by what listens for `unhandledrejection`: an ErrorBoundary that does swaps the UI for the error screen on any escaped rejection, so a `void somePromise()` on a decorative call crashes the app.
**Instead of.** Leaving them at their nursery default, where they report but do not fail
a gate (patterns-ci-gate-00002).
key: biome.jsonc#linter.rules.nursery.noFloatingPromises
key: biome.jsonc#linter.rules.nursery.noMisusedPromises
severity: required

### canon ts-biomejs-biome-00014

**Rule.** Awaiting inside a loop is allowed.
**Why.** Sequencing is usually the reason the loop awaits: rate limits, ordered writes,
backpressure. The rule cannot tell that apart from an accidental serialisation, so it
reports the intentional case as often as the mistake. An awaited loop is not converted to
`Promise.all` without proving the iterations independent: a sequential-dependent setup
turned into a parallel one changes behaviour, not style.
**Instead of.** Leaving it on and having every deliberate sequential loop carry a
suppression (patterns-suppressions-00001).
key: biome.jsonc#linter.rules.performance.noAwaitInLoops
severity: recommended

### canon ts-biomejs-biome-00015

**Rule.** Test files (`*.test.*` and `*.spec.*` in every JavaScript and TypeScript spelling, `*.pw.ts`, `__tests__/`, `test/` and `tests/`) may use Node builtins, `process`, literal secrets, top-level regexes, magic numbers, `process.env`, bitwise operators, misplaced assertions, skipped tests, `console`, `${}` in an ordinary string, namespace imports, `async` functions with no `await`, and components exported beside other values. A test file may run to 1500 lines rather than 800, a test function to 150 lines rather than 100, and its cognitive complexity to 30 rather than 25.
**Why.** Each rule protects shipped code in a way a test does not need: a fixture secret is not a leak, a magic number in an assertion is the assertion, a `${name}` in a quoted string is the template text under test, a double must match the `async` signature it replaces, `spyOn` needs the module namespace, and a fixture component lives beside its test. Ceilings are raised, not removed, so a test file does not become a grab bag.
**Instead of.** Relaxing them repository-wide, which removes the protection from the code
that needs it.
key: biome.jsonc#overrides.0
severity: required

### canon ts-biomejs-biome-00016

**Rule.** End-to-end specs and their config (`e2e/`, `playwright.config.ts`, `playwright.*.config.ts`) may use Node builtins, `process`, literal secrets, top-level regexes, `process.env`, magic numbers, `console` and a default export. A spec there is a test file by its name and takes the test override (ts-biomejs-biome-00015) as well; the runner config and any helper get none of that override's assertion-shape and ceiling relaxations.
**Why.** E2E specs are tests by every property that matters to the linter, but they are
driven by a runner config that is ordinary code, so the assertion rules still earn their
place there.
**Instead of.** Folding them into the unit-test override, whose glob would then have to
match a config file and would quietly cover production paths sharing the name.

The default export is the runner's requirement: `playwright.config.ts` is resolved by
taking the module's default.
key: biome.jsonc#overrides.1
severity: required

### canon ts-biomejs-biome-00017

**Rule.** `scripts/` and `bin/` directories at any depth, root-level `tools/` and `build/`, `*.mjs` modules and `*.config.{js,mjs,cjs,ts,mts,cts}` files may use Node builtins, `process`,
top-level regexes, `process.env`, `console` and a default export.
**Why.** This code runs on a developer's machine or a CI runner, never in a browser.
`console` is its user interface and `process.env` is its input, and a config file's
export shape is dictated by the tool that loads it, not chosen.
**Instead of.** A repository-wide exemption for `console`, which then hides a stray
`console.log` in shipped code.
key: biome.jsonc#overrides.2
severity: required

### canon ts-biomejs-biome-00018

**Rule.** Server-only paths may use Node builtins and `process`: server apps and workers, route handlers, Pages Router API routes, and a `server/` directory under `src/` or `lib/`.
**Why.** The rules exist to keep Node APIs out of code that will be bundled for a
browser. Server routes and workers are never bundled for a browser.
**Instead of.** Turning the rules off globally, which is what makes a `node:fs` import
reachable from a client component.
key: biome.jsonc#overrides.3
severity: required

### canon ts-biomejs-biome-00019

**Rule.** `noUnnecessaryConditions` is an error.
**Why.** A guard the types prove can never fire is dead code or a sign the types lie (an `undefined` check on a non-nullable value). Below error level the dead guards accumulate and hide the ones that expose a wrong type.
**Instead of.** Leaving it off or at warning, or suppressing it per call site (patterns-suppressions-00001).
key: biome.jsonc#linter.rules.suspicious.noUnnecessaryConditions
severity: required

### canon ts-biomejs-biome-00020

**Rule.** `noUnresolvedImports` is off.
**Why.** The resolver cannot see `const` members of a package whose types use an `export =` namespace (`import { StrictMode } from "react"` reports while `useState` resolves) and fails on packages with a `main` field and no `exports` map. `tsc` accepts both and the program runs, so no source change satisfies the rule.
**Instead of.** Suppressing it per import (patterns-suppressions-00001), or rewriting a correct import
to appease a resolver that is wrong about it.
key: biome.jsonc#linter.rules.correctness.noUnresolvedImports
severity: required

### canon ts-biomejs-biome-00021

**Rule.** `any` is an error.
**Why.** `any` does not widen a type, it switches the checker off for every expression it
touches, and the failure surfaces at runtime somewhere else. Biome reports it at warning
by default (patterns-ci-gate-00002).
`unknown` plus a narrowing guard expresses the same uncertainty and keeps the check.
**Instead of.** Leaving it at the default warning, where it accumulates.
key: biome.jsonc#linter.rules.suspicious.noExplicitAny
severity: required

### canon ts-biomejs-biome-00022

**Rule.** A type-only import is marked as one, and failing to is an error.
**Why.** An unmarked type import survives into the emitted module graph, which defeats
`isolatedModules` and leaves a bundler unable to drop it. The correction is mechanical and
Biome applies it itself, so the only cost of raising this above the default warning is the
one-time sweep.
**Instead of.** The default warning (patterns-ci-gate-00002).
key: biome.jsonc#linter.rules.style.useImportType
severity: required

### canon ts-biomejs-biome-00023

**Rule.** A non-null assertion is an error.
**Why.** `!` is a claim the type system cannot verify and the runtime does not enforce; it
converts a checked possibility into an unchecked one, and when the value is null it throws
somewhere that no longer names the assertion. A guard or an early return states the same
invariant in a form that survives a refactor.
**Instead of.** The default warning (patterns-ci-gate-00002).
key: biome.jsonc#linter.rules.style.noNonNullAssertion
severity: required

### canon ts-biomejs-biome-00024

**Rule.** Single quotes, semicolons only where the grammar needs them, trailing commas
everywhere they are legal.
**Why.** Each has two defensible answers and no failure mode, so the fact of a choice matters more than the value: an unset option is re-argued per repository and re-diffed per editor. Trailing commas also make adding a list item a one-line diff.
**Instead of.** Leaving them unset and inheriting Biome's defaults, which differ from all
three and are not a decision anyone made. A consumer that disagrees declares a deviation.
key: biome.jsonc#javascript.formatter.quoteStyle
key: biome.jsonc#javascript.formatter.semicolons
key: biome.jsonc#javascript.formatter.trailingCommas
severity: recommended

### canon ts-biomejs-biome-00025

**Rule.** Consecutive capitals are allowed inside an identifier.
**Why.** The platform's own names are initialisms (`baseURL`, `innerHTML`, `parseJSON`, `toISOString`), and Biome's `strictCase` default rejects every one, spending the rule's findings on spelling the platform dictates.
**Instead of.** Renaming `baseURL` to `baseUrl`, which disagrees with the API it names,
or turning the whole rule off to escape one of its options.
key: biome.jsonc#linter.rules.style.useNamingConvention.options.strictCase
severity: recommended

### canon ts-biomejs-biome-00026

**Rule.** `noUselessReturn` is off.
**Why.** Its safe fix deletes a function's final bare `return`, which is what satisfies `ts-typescript-00004`: `noImplicitReturns` accepts `return` on a path that yields nothing and rejects falling off the end (TS7030), so `biome check --write` breaks a compiling function. It also deletes the only statement of an unbraced `if`, leaving unparseable code, and drops the comment above the `return`. `noUselessUndefined` stays on: `return undefined` to `return` changes nothing the compiler checks.
**Instead of.** Turning off `noUselessUndefined`, or dropping `noImplicitReturns`.
key: biome.jsonc#linter.rules.complexity.noUselessReturn
severity: required

### canon ts-biomejs-biome-00027

**Rule.** A declaration file may use a default export, and `useConsistentTypeDefinitions` is off in it.
**Why.** `declare module '*.svg' { export default … }` describes what a bundler hands back
for an asset import, and the module it describes has a default export whether or not
this file says so. The declaration has no other way to state it. An augmentation (`declare global { interface Window }`) only merges as an interface, so the rule that prefers `type` cannot apply.
**Instead of.** A named export the importing code would then have to use, which
describes a module that does not exist.
key: biome.jsonc#overrides.4
severity: required

### canon ts-biomejs-biome-00028

**Rule.** A program's entry point and its logger may write to the console: `cli.ts`,
`main.ts`, `logger.ts` and `log.ts`.
**Why.** A CLI or daemon exists to write to the terminal, and a logger is the one module
whose job is the console. `noConsole` catches the stray debugging call left anywhere else,
which is where it stays on. The names are the ones repositories already use
for these files.
**Instead of.** `process.stdout.write` in their place, which is the same output with the
newline handled by hand; or a per-file list in each repository.
key: biome.jsonc#overrides.5
severity: required

### canon ts-biomejs-biome-00029

**Rule.** `noImgElement` is off outside Next.js.
**Why.** The rule belongs to Biome's `next` domain and its remedy is `next/image`, which a
Vite or React Native program does not have; `preset: all` runs it everywhere anyway, so
in any other program every `<img>` is a finding with no fix (ts-next-biomejs-biome-00002).
**Instead of.** A declared deviation in every non-Next repository with an image in it.
key: biome.jsonc#linter.rules.performance.noImgElement
severity: required

### canon ts-biomejs-biome-00030

**Rule.** `noSecrets` flags a string only above entropy 55.
**Why.** At Biome's default of 41 it reports CSS selectors, class lists, protocol literals and union tags, none a credential; at 55 it reports almost nothing and still catches every patterned key tried (GitHub, AWS, Stripe, OpenAI, Slack, JWTs, Supabase service keys). It stops catching a bare 32-character hex string with no prefix.
**Instead of.** Keeping the default and declaring a file list in every repository, which
turns the rule into a per-repository exception list nobody audits.
key: biome.jsonc#linter.rules.security.noSecrets
severity: required

### canon ts-biomejs-biome-00031

**Rule.** `useImportExtensions` runs with its defaults: a relative import names the file it
resolves to, `./x.ts` for TypeScript.
**Why.** `ts-typescript-00010` allows `.ts` specifiers because what runs the code reads the sources. `forceJsExtensions` names a `.js` file that does not exist and rewrites `./index.css` to `./index.js` and `./data.json` to `./data.js` (`extensionMappings` names those extensions). A library keeps `./x.ts` too: its tsconfig delta sets `rewriteRelativeImportExtensions`, so emitted code says `./x.js`.
**Instead of.** `forceJsExtensions`, or moving a stylesheet import into `index.html` to get
it past the rewrite.
key: biome.jsonc#linter.rules.correctness.useImportExtensions
severity: required

### canon ts-biomejs-biome-00032

**Rule.** A horizontally scrolling container is rendered by one component per repository,
in a file named `scroll-region.tsx`: a labelled region (`aria-label` is a required prop)
with `tabIndex={0}`. `noNoninteractiveTabindex` is off in that file and nowhere else.
**Why.** Sideways-overflowing content is keyboard-reachable only if its container takes focus (WCAG 2.1.1). Some browsers do not focus scroll containers themselves, so the tab stop is the only way in. A region is not an interactive role, so the rule reports the fix as a defect, with no option that recognises a scroller. One component gives the relaxation one file and makes the accessible name hard to forget.
**Instead of.** A per-file override listing every scroller, which grows with each one and relaxes every file it names; or turning the rule off repository-wide.
key: biome.jsonc#overrides.6
severity: recommended

### canon ts-biomejs-biome-00033

**Rule.** `noJsxLiterals` is off. A program that depends on `@lingui/*` or `i18next` is in
the `i18n` context, which turns it on (ts-context-i18n-biomejs-biome-00001).
**Why.** Most programs are single-language, where a literal in JSX is the text and the rule
only reports it. A program with a translation catalogue is the one the rule protects.
**Instead of.** Leaving the rule on everywhere, which every single-language program then
declares off.
key: biome.jsonc#linter.rules.style.noJsxLiterals
severity: recommended

### canon ts-biomejs-biome-00034

**Rule.** `noTernary`, `noContinue`, `useExportsLast`, `noMagicNumbers` and
`noBitwiseOperators` are off.
**Why.** None of these catches a defect class. `noNestedTernary` reports the real defect, nesting; the `noContinue` fix turns a guard clause into a nested block; `useExportsLast` is pure ordering; `noMagicNumbers` and `noBitwiseOperators` flag code where the number or operator is the point.
**Instead of.** Restructuring concise branches and loops or moving related helpers to
satisfy style findings that identify no defect.
key: biome.jsonc#linter.rules.style.noTernary
key: biome.jsonc#linter.rules.style.noContinue
key: biome.jsonc#linter.rules.style.useExportsLast
key: biome.jsonc#linter.rules.style.noMagicNumbers
key: biome.jsonc#linter.rules.suspicious.noBitwiseOperators
severity: recommended

### canon ts-biomejs-biome-00035

**Rule.** The Markdown parser reads frontmatter.
**Why.** Biome leaves it off by default, so the formatter reads a `---` block as a setext
heading and rewrites `description: …` to `## description: …`. That breaks every file whose
frontmatter is its contract: Claude Code commands and skills, Astro and docs-site pages.
**Instead of.** Excluding those files from Biome, which drops their body formatting too.
key: biome.jsonc#markdown.parser.frontmatter
severity: required

### canon ts-biomejs-biome-00036

**Rule.** `useBaseline` is off.
**Why.** Consuming repositories target evergreen browsers, and the CSS it reports (`text-wrap: balance`
and its kind) is progressive enhancement: a browser without the feature ignores the
declaration and renders the fallback layout.
**Instead of.** Removing those declarations, or pinning a Baseline year that every new CSS
feature trips until the year is bumped again.
key: biome.jsonc#linter.rules.suspicious.useBaseline
severity: recommended

### canon ts-biomejs-biome-00037

**Rule.** `noLoopFunc` is off.
**Why.** The closure bug needs a `var` or shared mutable loop binding, which `const` bindings plus `noVar` already rule out. What it reports instead are synchronous callbacks (`filter`, `map`), parametrized-test callbacks declared in the case loop, and callbacks that read a mutable flag on purpose.
**Instead of.** Hoisting each callback out of its loop, which separates it from the code it
belongs to without fixing a defect.
key: biome.jsonc#linter.rules.suspicious.noLoopFunc
severity: recommended

### canon ts-biomejs-biome-00038

**Rule.** Biome formats Markdown.
**Why.** One formatter covers code and documents, so a document's tables, lists and
indentation follow one style that `biome check` enforces. The formatter keeps the
blank line between a paragraph and the list that follows it, as markdownlint's MD032 wants.
**Instead of.** Leaving documents unformatted, which lets tables and list indentation drift
with each editor that touches them.
key: biome.jsonc#markdown.formatter.enabled
severity: required

### canon ts-biomejs-biome-00039

**Rule.** `useDomNodeTextContent` is off.
**Why.** `innerText` and `textContent` are not interchangeable: `innerText` follows layout, so
it leaves out hidden text and keeps the line breaks between blocks, while `textContent`
returns every text node and no line breaks. A scraper or an end-to-end check that reads
`innerText` reads what the user sees, and the rewrite changes what it gets back.
**Instead of.** Rewriting each read and checking every page it runs against.
key: biome.jsonc#linter.rules.performance.useDomNodeTextContent
severity: required

### canon ts-biomejs-biome-00040

**Rule.** Tests are declared with `test`, at the top level and inside `describe` alike.
**Why.** One spelling is searchable and needs no aliasing: Playwright exports `test` and no
`it`, while `bun:test`, Vitest and `node:test` export both.
**Instead of.** The rule's default split (`test` at the top, `it` inside `describe`), which
makes the same call change name when it moves into a block.
key: biome.jsonc#linter.rules.style.useConsistentTestIt
severity: required

### canon ts-biomejs-biome-00041

**Rule.** `useUnicodeRegex` and `useNamedCaptureGroup` are off.
**Why.** Neither reports a defect. The `u` flag changes what a pattern accepts (escapes that
are legal without it become syntax errors, and `\w`-style classes stay ASCII either way), so
adding it is a semantic change, and the rule's safe fix applies it blind.
Named groups are a readability choice for patterns that are read once.
**Instead of.** Adding `u` and names to every pattern.
key: biome.jsonc#linter.rules.style.useUnicodeRegex
key: biome.jsonc#linter.rules.style.useNamedCaptureGroup
severity: recommended

### canon ts-biomejs-biome-00042

**Rule.** Imports come before any other statement, except in test files.
**Why.** Imports are hoisted, so one written below a statement runs before it anyway and the
file reads in an order it does not execute in. A test file may call a mocking API before the
import it intercepts, where the written order is the point.
**Instead of.** Leaving import blocks interleaved with constants.
key: biome.jsonc#linter.rules.style.useImportsFirst
key: biome.jsonc#overrides.0
severity: required

### canon ts-biomejs-biome-00043

**Rule.** `noInlineStyles`, `useDomQuerySelector`, `useThisInClassMethods`,
`noReactNativeLiteralColors`, `useDestructuring`, `noHexColors`,
`useConsistentMethodSignatures`, `useTestHooksInOrder`, `useTestHooksOnTop`,
`useExplicitLengthCheck`, `useVarsOnTop` and `noExportedImports` are off.
**Why.** Each reports a style preference or a framework consuming repositories do not use, not a defect:
`getElementById` is the faster lookup, a computed inline style is how React sets one-off
values, and converting a method shorthand to a property changes its variance.
`noReactNativeLiteralColors` is back on under Expo (ts-expo-biomejs-biome-00002).
**Instead of.** Keeping them at Biome's info level (patterns-ci-gate-00002), which buries the
findings that matter.
key: biome.jsonc#linter.rules.style.noInlineStyles
key: biome.jsonc#linter.rules.style.useDomQuerySelector
key: biome.jsonc#linter.rules.style.useThisInClassMethods
key: biome.jsonc#linter.rules.style.noReactNativeLiteralColors
key: biome.jsonc#linter.rules.style.useDestructuring
key: biome.jsonc#linter.rules.style.noHexColors
key: biome.jsonc#linter.rules.style.useConsistentMethodSignatures
key: biome.jsonc#linter.rules.style.useTestHooksInOrder
key: biome.jsonc#linter.rules.style.useTestHooksOnTop
key: biome.jsonc#linter.rules.style.useExplicitLengthCheck
key: biome.jsonc#linter.rules.style.useVarsOnTop
key: biome.jsonc#linter.rules.style.noExportedImports
severity: recommended

### canon ts-biomejs-biome-00044

**Rule.** `noNestedTernary`, `useReduceTypeParameter`, `noUnnecessaryTemplateExpression`,
`noUselessStringConcat`, `noUselessUndefined`, `noPlaywrightUselessAwait`,
`noExcessiveNestedCallbacks`, `useArraySome` and `noNoninteractiveElementInteractions` are
errors.
**Why.** Their default severity is info (patterns-ci-gate-00002). Each reports code that does
nothing, hides a type, nests past reading, or puts a handler where keyboard and assistive
technology cannot reach it.
**Instead of.** Leaving them as hints.
key: biome.jsonc#linter.rules.style.noNestedTernary
key: biome.jsonc#linter.rules.style.useReduceTypeParameter
key: biome.jsonc#linter.rules.complexity.noUnnecessaryTemplateExpression
key: biome.jsonc#linter.rules.complexity.noUselessStringConcat
key: biome.jsonc#linter.rules.complexity.noUselessUndefined
key: biome.jsonc#linter.rules.complexity.noPlaywrightUselessAwait
key: biome.jsonc#linter.rules.complexity.noExcessiveNestedCallbacks
key: biome.jsonc#linter.rules.complexity.useArraySome
key: biome.jsonc#linter.rules.a11y.noNoninteractiveElementInteractions
severity: required

### canon ts-biomejs-biome-00045

**Rule.** Merging a repository onto canon takes the union of strictness: never trade a
repository's stricter setting for uniformity, raise anything looser than canon, and keep
every existing `overrides` entry.
**Why.** `noRestrictedImports` architecture fences and other overrides are load-bearing.
Matching canon by loosening a repository that is already stricter deletes a decision the
repository made on purpose.
**Instead of.** Copying canon's artifact over the repository's, which drops overrides and
lowers any setting the repository had raised.
severity: recommended

### canon ts-biomejs-biome-00046

**Rule.** A finding that fires only in test files gets an `overrides` entry on the test glob
in ts-biomejs-biome-00015, not a reshape of the test, once the same rule is seen not to fire in
production code.
**Why.** ts-biomejs-biome-00015: the rule protects shipped code in a way a test does not need.
**Instead of.** Rewriting the test to silence a production rule, or relaxing the rule
repository-wide.
severity: recommended

### canon ts-biomejs-biome-00047

**Rule.** `useIframeSandbox` on a PDF frame and `noUntrustedLicenses` on npm's
`SEE LICENSE IN <file>` form each get a file-scoped override plus a `canon.toml` deviation.
**Why.** Chrome renders no PDF inside a sandboxed iframe, whatever the `allow-*` tokens.
`noUntrustedLicenses` cannot `allow` that license spelling. Neither is a reason to turn the
rule off.
**Instead of.** Disabling the rule repository-wide, or leaving the finding with no declared
deviation.
severity: recommended

### canon ts-biomejs-biome-00048

**Rule.** An `overrides[].includes` glob that should match only at the repository root is
written without a leading `**/`. The scripts override is `tools/**`, not `**/tools/**`.
**Why.** A glob starting `**/` matches at any depth: `**/tools/**` also exempts
user-facing `src/pages/tools/` routes.
**Instead of.** Prefixing every override glob with `**/` out of habit.
severity: recommended

### canon ts-biomejs-biome-00049

**Rule.** `useComponentExportOnlyModules` flags `export type { X }` beside a component. Move
the type to its own module; do not disable the rule.
**Why.** A type-only export is erased before any bundler sees it and cannot affect Fast
Refresh, so the finding is a false positive.
**Instead of.** Turning the rule off, which also stops it catching a value export that does
break Fast Refresh.
severity: recommended

### canon ts-biomejs-biome-00050

**Rule.** `noProcessEnv` is off in `env.ts`, `env-public.ts`, `server/env.ts` and any file
under an `env/` directory: the modules that read `process.env` and export it validated. Every other file imports from them.
**Why.** `noProcessEnv` exists to keep unvalidated reads out of the code; the env module is
the one place that reads and validates, so the rule has nothing to report there but the
read itself.
**Instead of.** A per-repository override naming the same files, or an inline suppression on
each read.
key: biome.jsonc#overrides.7
severity: recommended

### canon ts-biomejs-biome-00051

**Rule.** `useConsistentTypeDefinitions` prefers `type`: an object shape is declared with
`type`, not `interface`.
**Why.** Biome's default is `interface`. A `type` alias cannot be merged by a later
declaration of the same name, takes unions and intersections in the same form, and gives
one spelling to every shape, so types read alike everywhere.
**Instead of.** The default, which every repository that writes `type` declares off, or a
mix of the two spellings.
key: biome.jsonc#linter.rules.style.useConsistentTypeDefinitions
severity: recommended

### canon ts-biomejs-biome-00052

**Rule.** `noArrayIndexKey` is off.
**Why.** The key matters when a list reorders, inserts or removes items while their state
lives on. A list rendered once from a fixed array, or appended to and never reordered, has
nothing for an index key to get wrong, and a stable id the data does not carry would be
invented only to satisfy the rule.
**Instead of.** Inventing ids for static lists, or an inline suppression at each `map`.
key: biome.jsonc#linter.rules.suspicious.noArrayIndexKey
severity: recommended

### canon ts-biomejs-biome-00053

**Rule.** A pan, zoom or media surface that takes keyboard focus is rendered by one component
per repository, in a file named `application-surface.tsx`: a `<div role="application">` with
`tabIndex={0}`, an `aria-label` and its key handlers. `noNoninteractiveElementInteractions`
and `noNoninteractiveTabindex` are off in that file and nowhere else. The role goes on a
`div` that wraps the `<canvas>` or `<video>`, never on the element itself.
**Why.** The surface handles arrow keys and wheel input itself, so a screen reader has to
pass them through (WCAG 2.1.1). Biome counts `application` as a non-interactive role, so it
reports the focus and the handlers as defects, with no option that recognises the pattern; on a `<canvas>` or `<video>` it reports `noInteractiveElementToNoninteractiveRole` instead. One component gives the
relaxation one file, and the same override form as `scroll-region.tsx`.
**Instead of.** A per-file override or an inline suppression at each surface, or turning the
rules off repository-wide.
key: biome.jsonc#overrides.8
severity: recommended

### canon ts-biomejs-biome-00054

**Rule.** Code that must run again when a value changes calls a `useOnChange(trigger, fn)`
helper (kept in the repository's react-load-hooks module) instead of a `useEffect` whose
dependency array holds a value the body never reads.
**Why.** Biome's `useExhaustiveDependencies` reports a dependency the effect body does not
use, and the fix it offers drops the trigger. `useOnChange` is not a hook Biome knows, so the
rule neither reports the trigger nor checks the helper's callback; the helper owns the
`useEffect` and its single suppression.
**Instead of.** A `// biome-ignore lint/correctness/useExhaustiveDependencies` at each effect
that re-runs on a trigger, or a `hooks` option listing the helper, which makes the rule judge
it the same way.
severity: recommended

### canon ts-biomejs-biome-00055

**Rule.** A module a host loads by its default export may use one: `content-collections.ts` and a plugin or extension entry (`plugins/index.ts`, `*-extension/index.ts`). A lazily loaded component keeps its named export and loads as `lazy(() => import('./x').then((m) => ({ default: m.X })))`.
**Why.** The host picks the module's default, so the export shape is its requirement, as for a config file. A component module is the repository's own and gets no such exemption, so the `then` form keeps `noDefaultExport` on for it.
**Instead of.** A default export on every lazily loaded component, or `noDefaultExport` off repository-wide.
key: biome.jsonc#overrides.9
severity: required

### canon ts-biomejs-biome-00056

**Rule.** The root component and entry modules of a client-rendered app, `src/App.tsx` and `src/entry-*.tsx`, may give an element a literal `id`. Anywhere else a scroll or fragment target is an `AnchorSection`, the one component `useUniqueElementIds` excludes, which a repository exports from a single `anchor-section.tsx`.
**Why.** Each renders once per document, and a literal `id` there is a skip-link or anchor target that has to be a known string. A target deeper in the tree has to be a known string too, and one named component makes every such site greppable. `useUniqueElementIds` stays on for every other element and component, where a second instance would repeat the id.
**Instead of.** A `useId` whose value no link can name, or an inline suppression on each landmark.
key: biome.jsonc#overrides.10
key: biome.jsonc#linter.rules.correctness.useUniqueElementIds
severity: recommended

### canon ts-biomejs-biome-00057

**Rule.** `noInferrableTypes`, `noProcessGlobal`, `noImplicitCoercions` and `noEqualsToNull`
keep reporting at their default level, with `"fix": "none"`.
**Why.** Their autofixes break code: Biome 2.6.12 `--write` strips an explicit `: boolean`
and injects `node:process` into a client file; the other two change meaning under `--unsafe`.
**Instead of.** Leaving the safe or unsafe autofix on, or turning the rules off.
key: biome.jsonc#linter.rules.style.noInferrableTypes
key: biome.jsonc#linter.rules.correctness.noProcessGlobal
key: biome.jsonc#linter.rules.complexity.noImplicitCoercions
key: biome.jsonc#linter.rules.suspicious.noEqualsToNull
severity: recommended
