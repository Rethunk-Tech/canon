# HUMANS

Install, run and check this repository. Agent internals live in [AGENTS.md](AGENTS.md).

## Quick start

The CLI is `bun src/cli.ts`; `bin.canon` points at that file. The package manager is the Bun that `packageManager` in `package.json` names. From a checkout only (the published package has no Makefile), `make install` compiles it with `bun build --compile` to `$(PREFIX)/bin/canon` (`PREFIX` defaults to `~/.local`). The binary bakes this checkout in as the entry tree; `CANON_HOME` overrides that path at run time, and `make install SRC_HOME=<path>` sets the baked path (default: this checkout).

```bash
bun install
bun src/cli.ts lint
make install
```

`canon --version` prints `canon <git describe> (<short commit>)` as baked by `make install`; a source or package run prints `canon <package.json version> (unknown)`. There is no `--help`; an unknown command prints the synopsis below on one line.

## Commands

```text
canon lint [--json]
canon index
canon verify [repo...] [--repo dir] [--json]
canon detect [repo...] [--repo dir] [--program path] [--packages a,b] [--contexts a,b] [--json]
canon resolve <id> [--json]
canon resolve <artifact> [--repo dir] [--program path] [--packages a,b] [--contexts a,b] [--entries] [--json]
canon diff <from> [to] [--json]
```

| Command              | What it does                                                                                                                                                                                                                                                                                                                                                         |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lint`               | Validates this tree (IDs, keys, every artifact setting has an entry).                                                                                                                                                                                                                                                                                                |
| `index`              | Writes `INDEX.md`; a stale index fails `lint`.                                                                                                                                                                                                                                                                                                                       |
| `verify`             | Compares each project's resolved config against canon (`required` = error, `recommended` = warning; `[deviations]` declares them). JS/TS configs (`next.config.*`) are read statically, never executed (a relative or workspace-package import of a factory or const is followed up to four files deep); an unreadable one produces a warning and skips its entries. |
| `detect`             | Lists programs, contexts, bound entries, uncovered packages, other languages, and `reconciled` when `--json`.                                                                                                                                                                                                                                                        |
| `resolve <id>`       | Locates an entry.                                                                                                                                                                                                                                                                                                                                                    |
| `resolve <artifact>` | Prints one standalone config per program (`--entries` lists bound entries instead).                                                                                                                                                                                                                                                                                  |
| `diff`               | Lists entries, artifact values and `shared/` files that changed between two canon refs (`to` defaults to the working tree). Needs a git checkout of canon: an installed package sits in its consumer's repository and has no refs of its own.                                                                                                                        |

`shared/` holds scripts that are copied verbatim into repositories; `verify` reports a copy that differs. How a repository takes canon's configs, and every `canon.toml` key, is [DESIGN.md § Consumer model](DESIGN.md#consumer-model); `biome.jsonc` in this repository is the worked example.

## Verify

Scripts in `package.json`; CI (`.github/workflows/ci.yml`) runs lint, typecheck and shellcheck, and `setup-bun` with `run-test: "true"`:

```bash
bun run lint
bun run typecheck
bun test
```

`bun run lint` is `bunx @biomejs/biome check --error-on-warnings .`, then `bun src/cli.ts lint`, then `bun src/cli.ts verify .`. Lefthook `pre-push` runs `gate`, which is `go install github.com/Rethunk-Tech/rethunk-gate-cli/cmd/gate@<version>` (CI pins the commit it installs). CI installs `gate` for the tests that shell out to it and for `gate run shell`; the `.gate.toml` workflows and gitleaks steps are no-ops when `$CI` is set.

## Uninstall

Delete the checkout and `~/.local/bin/canon` if you installed it. `node_modules` lives only there.
