# canon — design record

Prose entries plus committed reference artifacts; the CLI is tested on fixture repositories.
Repo `Rethunk-Tech/canon`, Bun + TypeScript.
`INDEX.md` is the only generated file. Licence: MIT.

Commands: [README.md](README.md). Lint of this tree is
`canon lint`; do not restate what it already fails.

## Tree

Language roots walked when present: `ts/ go/ python/ rust/ dotnet/`.

Reserved `__` directories never collide with a package name:

- `__patterns/` — cross-cutting; a `__patterns` segment ends the package path, so
  everything below it is a topic that binds every repository in the language.
- `__context/<name>/` — consumes only the selector; a normal package path continues after.

Every non-`__` segment names a literal package. A package is a `.md` file or a directory;
a directory gets a sibling `.md` when it has its own entries. A multi-file config makes
the package a directory. A `@scope/` directory keeps its scope in the ID (§ IDs). Patterns exist at root and mirror
per-language under the language root.

## IDs

Path-derived: segments verbatim, `__` stripped, `@` dropped from a scope, `.md` dropped,
five-digit tail. Any number of `-xyz` sections: `ts-00001`, `ts-biomejs-biome-00001`,
`ts-next-biomejs-biome-00001`. Only the `@` goes: dropping the scope would make
`@playwright/test` and an unscoped `playwright` package share one ID. Numbering runs from 00001 in file order with no gaps; lint
refuses a gap or an ID that does not match its path. ID→path is uniqueness gate plus
scan, not string manipulation. `INDEX.md` (from `canon index`) answers what an ID says;
`canon resolve` answers where it lives.

## Entry shape

```text
**Rule.** **Why.** **Instead of.**
optional **Counter-example.**
optional supersedes-in-context: <id>
used-by: <repo>   (file frontmatter)
key: file#path
check: <name>
implements: <pattern id>
forbids: <key> <member>
severity: <required | recommended>
```

A `key:` names an artifact beside its own file. To let one entry state what many files
share, it may be `<entry file path from the tree root>:<artifact>#path`
(`ts/react/typescript.md:tsconfig.json#extends`): lint resolves it, counts it as the
explanation of that file's setting, and verify judges it as if the entry sat in that file,
only where that file binds. `forbids:` stays beside its own file. The tsconfig `extends` entry is one
of these: `ts-types-bun-biomejs-biome-00001` covers every delta's parent link.

`**Instead of.**` rejects a setting or
approach _within the tool_, never a competing product. `used-by:` frontmatter is per file and names a public repository that follows the file. Where no public repository does yet (Next.js, Expo, Tailwind, the security headers), it names canon, and the proof is the artifact: the tests resolve it into a fixture repository and verify the result.
Counter-examples describe the mistake and name nobody. Rewriting a referenced entry lists
its referrers. Entries are edited in place; git holds history.

## Selecting a value

**The strictest setting consuming repositories can adopt, with scoped relaxations listed.** Not the most common and not the strictest that exists: `exactOptionalPropertyTypes` is out because it breaks most consuming repositories, and
`default: all` is rejected. `preset: all` is in for the same reason: every rule arrives
on, and a rule that is off is off because an entry names it and the scope it relaxes.

**A relaxation is scoped and named by kind**, never global by accident: tests (the override
`biome.jsonc#overrides.0`), tooling and generated trees, and per-framework contexts such as
Expo. An entry that turns a rule off for every consuming repository says so as its own decision, and a ceiling
is raised, never removed.

A rule canon wants but cannot run is pinned to the upstream issue; the setting goes when
that issue closes.

## Artifacts

A package's artifacts live in a directory beside its entry when the config filename is
not the package's own (`typescript` → `tsconfig.json`). Artifact is authoritative; the
entry cites it. Each non-obvious setting carries a one-line comment plus its canon ID.

Compose via the **tool's own `extends`**. Chain is **preserved, never flattened**. Where
a tool has no inheritance and the artifact is complete at each level, it declares
`inherits: none` with a reason (`pyproject.toml` does); a `turbo.json` fragment is partial
and states only the tasks it governs. Artifacts must be valid standalone configs. Per-tool
merge logic, tested against the real tool — no generic deep merge. An entry file states a
**version floor** (`floor:`) where the tool's support for what it sets has one: Biome,
golangci-lint, Next.js and Turborepo do. Two tools are delta-capable (biome, tsconfig);
elsewhere the artifact is full. Rules with no config file carry the literal inline plus a `key:`.

## Consumer model

A repository's tool config `extends` the published `@rethunk/canon` artifacts and adds only
its own keys. An artifact's package path is its tree path, as
`@rethunk/canon/ts/__context/library/@biomejs/biome.jsonc`; list every artifact that applies.
Biome artifacts other than the base carry only their own delta and do not extend the base, so
list the base first and the rest in any order: two that set one key differently are a conflict
`canon lint` reports. A tsconfig `extends` array lets later entries win, so framework artifacts come before context
ones. On a canon bump: update the package, re-run `canon verify`.

Optional root `canon.toml`:

- `[deviations]` — map an entry ID, or `id group/rule`, to a reason. An exclusion or relaxation
  is declared by what it covers, one key each; a bare ID declares none of them, and a key that
  matches nothing warns as stale. golangci exclusions: `"go-golangci-lint-00014 paths:internal/rardecode"`
  for a `paths` item, `"go-golangci-lint-00014 rules:_test\\.go:gosec"` for one linter of a rule
  (`*` stands for no path or no linter), `presets:<name>`. Biome relaxations: rule plus override
  include, `"ts-biomejs-biome-00006 performance/noBarrelFile src/**"` (`**` for the top-level config).
  For a `noExcessive*` ceiling, `*` covers every override include that names one file,
  `"ts-biomejs-biome-00012 complexity/noExcessiveCognitiveComplexity *"`; a directory or the top level still needs its own key. The
  failing finding prints the exact key to add. Listed members follow the same rule: one key per
  member a repository adds to a list canon states, `"go-golangci-lint-00013 ireturn.allow:Engine"`,
  `"go-golangci-lint-00011 gomoddirectives.replace-allow-list:<module>"`, and one per gitleaks
  allowlist value, `"patterns-gitleaks-00001 paths:testdata/keys"` (also `regexes:`, `commits:`,
  `stopwords:`, `targetRules:`).
- `exclude` — project paths the repository does not own; verify and detect skip them
- `exempt` — a reason string. `canon verify` skips the whole tree and reports it exempt
  with zero errors. An upstream fork is exempt, because
  rebasing on upstream must stay cheap and canon-driven edits would conflict on every
  rebase. The same file in a subdirectory exempts that project only. `third_party/` and
  `vendor/` are never projects of the repository, so verify and detect skip them without
  a marker
- `overlays` — directories of extra entry trees, later winning on a shared key the way a path delta does; a missing source fails the run naming it
- `contexts` — declared names (added to detection) and merge order for `__context/<name>/` files
- `reconciled` — one line per source, shown by `canon detect --json`, not a gate

A user-level file (`$XDG_CONFIG_HOME/canon/canon.toml`, else `~/.config/canon/canon.toml`) supplies overlay list and context order only when the repository file omits those keys. It is not a second deviations table.

Verify compares **semantically, never positionally**. Biome applies every matching
override; relaxations are the union. Keys a repository holds beyond canon's are its own
business. Exclusion lists compare as sets. Override blocks match by the files they
govern, not index. Severity from the entry (`required` = error, `recommended` = warning).
An entry with neither key nor check is always `recommended`. Required deviations must be declared in
`canon.toml`.

An artifact named `tsconfig.json` governs a repository file of that name. JSON and JSONC
are interchangeable. A repository that does not hold the file is not governed by that
artifact.

`noNodejsModules` and `noProcessGlobal` may be relaxed where the TypeScript program
owning the paths states a `lib` without the DOM. A root Biome config binds every
workspace beneath it.

Lists of members (`javascript.globals`, `compilerOptions.types`) compare as sets. Two
globs that differ only in prefix length and govern the same files are the same override.
Enum case is not a difference when the tool case-folds.

Turning a rule off, or raising a ceiling, for paths no canon override covers is a
deviation from the stating entry, or from `ts-biomejs-biome-00006` when only the preset does —
including unstated rules under `preset: all`. Declare with the rule and the override include,
as in the key format above, so one exception does not excuse the rest.

## Shared scripts

Canon ships a small set of scripts in `shared/` (not walked as a language root, not parsed as artifacts). A `__patterns/shared-scripts.md` entry per script carries `check: shared-script-<file>`; the check reads the repository's git-tracked files outside vendored, fixture and excluded paths, and any whose basename matches is compared byte for byte with canon's file. A repository opts in by holding a file of that name, wherever it sits; the fix is to copy canon's file over it. A script a repository needs different belongs in canon, parameterised, not forked.

## Admission bar

**Defensible answer + a named alternative rejected.** A PR or issue must cite a project
that uses the rule plus justification; "We run it" does not qualify. Tool _selection_ is
entries on the root; a rejected tool gets no file of its own. canon covers whatever
packages you use. Biome/Prettier overlap is **not** detected.

## Scope

Measured non-findings are **not** recorded as entries. The artifact is the starting point; deviations are
expected.

Languages: the roots under Tree. Major version = a rule reversed or
withdrawn.

## Contexts

`__context/<name>/` selects on a repository property that cuts across language and
package. Detection from the manifest: `workspaces` or `pnpm-workspace.yaml` → `monorepo`
(`turbo.json` alone does not); otherwise `single-package`. `private: true` →
`application`. A dependency on `@lingui/*` or `i18next`, in the root or a workspace
package → `i18n`. A root `bin` → `cli`. A `bin`, `main` or `exports` entry that is built JavaScript, or a package that advertises built `.d.ts` declarations → `library`.
A package exporting `.ts` sources is bundled by its consumer, not a library. `library`
is also per program: a project that a project with sources of its own `references` must
emit (TS6310). A context directory contributes no package name.

## Which entries bind a program

An entry binds only where every package its path names is declared.
`ts/next/@biomejs/biome.md` needs `next` as well as `@biomejs/biome`.

The unit is the program, not the repository. Packages in scope are those in manifests
between the program directory and the repository root. `tsconfig` project references are
followed the way `extends` is; each workspace package is its own program.

A root `devDependency` is hoisted, so scope alone is not enough.
`supersedes-in-context` names an entry that does not apply wherever this one binds; the
more specific runtime wins.

## Generated output

A verbatim source assertion is a test of the formatter unless it normalises first
(strip quotes and statement-terminating semicolons from source and needle).

## Distribution

The npm package is `@rethunk/canon`; the command is `canon`, or `bun src/cli.ts` in a checkout.
A consumer's config reaches an artifact through the tool's own `extends` (§ Consumer model).
