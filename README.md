<h1 align="center">canon</h1>

<div align="center">

[![CI](https://img.shields.io/github/actions/workflow/status/Rethunk-Tech/canon/ci.yml?branch=main)](https://github.com/Rethunk-Tech/canon/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/github/license/Rethunk-Tech/canon)](LICENSE)

</div>

---

Canon is a Bun CLI plus a tree of markdown entries paired with committed config artifacts, plus a few executable scripts under `shared/` that repositories copy and `canon verify` keeps identical. Each entry records one decision; the artifact beside it holds the values. The CLI is tested on fixture repositories, and canon lints and type-checks itself with the configs it resolves.

Every entry is listed in [INDEX.md](INDEX.md). The design record is [DESIGN.md](DESIGN.md).

## Quick start

In a repository that uses canon:

```bash
bun add -d @rethunk/canon
bunx canon verify .
```

In a checkout of this repository:

```bash
bun install
bun src/cli.ts lint
```

Install, commands and verify steps are in [HUMANS.md](HUMANS.md).

## Highlights

- Commands: `lint`, `index`, `verify`, `detect`, `resolve`, `diff` (`bun src/cli.ts`; `package.json` `bin.canon`)
- Language trees under `ts/`, `go/`, `python/`, `rust/` and `dotnet/`, plus `__patterns/` for cross-cutting entries
- `canon.toml` for `[deviations]`, `exclude`, `exempt`, `overlays`, `contexts` and `reconciled`
- An ID is its path: segments verbatim, `__` stripped, `@` dropped from a scope, `.md` dropped, five-digit tail. `ts/@biomejs/biome.md` is `ts-biomejs-biome-NNNNN`

## Documentation

| Doc                    | Role                                  |
| ---------------------- | ------------------------------------- |
| [HUMANS.md](HUMANS.md) | Install, commands, verify, uninstall  |
| [AGENTS.md](AGENTS.md) | Gate, overlay rule                    |
| [DESIGN.md](DESIGN.md) | Design record                         |
| [INDEX.md](INDEX.md)   | Every entry, written by `canon index` |
| [LICENSE](LICENSE)     | MIT                                   |

## License

MIT. Copyright (c) 2026 Rethunk.Tech, LLC.
