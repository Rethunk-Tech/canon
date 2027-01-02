# Changelog

## [Unreleased]

- `canon verify` fails a Jest-style snapshot test, a LICENSE that misspells "Rethunk.Tech, LLC" and a settings allow rule that starts with a wildcard.
- The pre-commit hook rule (`patterns-hooks-00001`) allows lint and type checks on the staged content only; tests stay on pre-push.

## [0.4.0] - 2026-12-27

- GitHub heading slugs keep a doubled dash where dropped punctuation sat between words.
- `canon verify` fails a Markdown link whose `#fragment` is not a heading slug or `<a id>` in the target file.
- `canon verify` fails `@testing-library/react` in a package that is not a published library.
- `canon verify` fails a `biome format --write` script; use `biome check --write`.
- `canon verify` fails an import of `next/font/google`; fonts are self-hosted with `next/font/local`.
- Biome `noInferrableTypes`, `noProcessGlobal`, `noImplicitCoercions` and `noEqualsToNull` keep their level with `"fix": "none"` so their autofixes do not rewrite code.
- `canon verify` takes a nested project's MSBuild properties from the nearest `Directory.Build.props` above it.
- `canon verify` on a directory inside a repository judges it as part of that repository: it no longer asks a nested project for its own `lefthook.yml`, and the root `canon.toml` applies to it.

## [0.3.0] - 2026-12-24

- `canon verify` fails an inline suppression that names no rule or gives no reason.
- `canon verify` fails `tsc` without `-b` against a solution-style tsconfig; other tsconfigs may use `--noEmit` or `-p`.
- `canon verify` fails a `biome check` or `biome ci` script without `--error-on-warnings`.
- `canon verify` checks the lefthook staged gitleaks scan, the pre-push gate and a tracked `.gitleaks.toml`.
- `dependency-review.yml` and `scorecard.yml` artifacts, and `shared/actionlint`.
- `canon verify` checks banned packages, a foreign lockfile and Vercel config (new `ts-patterns-dependencies` and `patterns-deploy` entries).
- `canon verify` checks the Next.js bundler, config, typegen and proxy rules.
- `canon verify` checks the shape of `TODO.md`, which may now end with a `## Later` section of undecided ideas.
- `canon verify` checks that AGENTS.md is the only coding-agent file, with CLAUDE.md a symlink to it.
- `canon verify` checks the README, HUMANS and AGENTS tiers, the README shape and dead relative links.
- The Biome artifacts and floors are for Biome 2.6.12.
- `canon verify` reads MSBuild properties from `Directory.Build.props` as well as `.targets`, and judges a checkout's workflows once.
- `canon verify` checks the files, tool pins and manifest of a Go or TypeScript library, and its generic files against canon's copies in `__patterns/library`.

## [0.2.0] - 2026-12-19

- **Breaking:** Biome artifacts other than the base carry only their own delta and no `extends`; a consumer lists the base first and the rest in any order.

## [0.1.0] - 2026-12-19

- The entry tree: `ts/`, `go/`, `python/`, `rust/`, `dotnet/` and `__patterns/`, each entry beside the config artifact it explains; `INDEX.md` lists every entry.
- The `canon` CLI: `lint`, `index`, `verify`, `detect`, `resolve` and `diff`.
- `canon.toml` in a consuming repository: `[deviations]`, `exclude`, `exempt`, `overlays`, `contexts` and `reconciled`.
- `shared/`: scripts a repository copies verbatim; `canon verify` flags a tracked copy that differs.
