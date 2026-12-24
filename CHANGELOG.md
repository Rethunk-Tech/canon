# Changelog

## [Unreleased]

- `canon verify` checks the shape of `TODO.md`, which may now end with a `## Later` section of undecided ideas.
- `canon verify` checks that AGENTS.md is the only coding-agent file, with CLAUDE.md a symlink to it.
- `canon verify` checks the README, HUMANS and AGENTS tiers, the README shape and dead relative links.
- `canon verify` checks the files, tool pins and manifest of a Go or TypeScript library.

## [0.2.0] - 2026-12-19

- **Breaking:** Biome artifacts other than the base carry only their own delta and no `extends`; a consumer lists the base first and the rest in any order.

## [0.1.0] - 2026-12-19

- The entry tree: `ts/`, `go/`, `python/`, `rust/`, `dotnet/` and `__patterns/`, each entry beside the config artifact it explains; `INDEX.md` lists every entry.
- The `canon` CLI: `lint`, `index`, `verify`, `detect`, `resolve` and `diff`.
- `canon.toml` in a consuming repository: `[deviations]`, `exclude`, `exempt`, `overlays`, `contexts` and `reconciled`.
- `shared/`: scripts a repository copies verbatim; `canon verify` flags a tracked copy that differs.
