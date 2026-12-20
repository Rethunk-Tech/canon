# Changelog

## [Unreleased]

- The entry tree: `ts/`, `go/`, `python/`, `rust/`, `dotnet/` and `__patterns/`, each entry beside the config artifact it explains; `INDEX.md` lists every entry.
- The `canon` CLI: `lint`, `index`, `verify`, `detect`, `resolve` and `diff`.
- `canon.toml` in a consuming repository: `[deviations]`, `exclude`, `exempt`, `overlays`, `contexts` and `reconciled`.
- `shared/`: scripts a repository copies verbatim; `canon verify` flags a tracked copy that differs.
