# Changelog

## [Unreleased]

- `canon verify` fails an inline suppression that names no rule or gives no reason.
- `canon verify` fails `tsc` without `-b` against a solution-style tsconfig; other tsconfigs may use `--noEmit` or `-p`.
- `canon verify` fails a `biome check` or `biome ci` script without `--error-on-warnings`.
- `canon verify` checks the lefthook staged gitleaks scan, the pre-push gate and a tracked `.gitleaks.toml`.
- `dependency-review.yml` and `scorecard.yml` artifacts, and `shared/actionlint`.
- `canon verify` checks banned packages, a foreign lockfile and Vercel config (new `ts-patterns-dependencies` and `patterns-deploy` entries).
- `canon verify` checks the Next.js bundler, config, typegen and proxy rules.

## [0.2.0] - 2026-12-19

- **Breaking:** Biome artifacts other than the base carry only their own delta and no `extends`; a consumer lists the base first and the rest in any order.

## [0.1.0] - 2026-12-19

- The entry tree: `ts/`, `go/`, `python/`, `rust/`, `dotnet/` and `__patterns/`, each entry beside the config artifact it explains; `INDEX.md` lists every entry.
- The `canon` CLI: `lint`, `index`, `verify`, `detect`, `resolve` and `diff`.
- `canon.toml` in a consuming repository: `[deviations]`, `exclude`, `exempt`, `overlays`, `contexts` and `reconciled`.
- `shared/`: scripts a repository copies verbatim; `canon verify` flags a tracked copy that differs.
