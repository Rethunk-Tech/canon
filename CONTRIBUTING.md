# Contributing

Read [`AGENTS.md`](AGENTS.md) first; [`DESIGN.md`](DESIGN.md) holds the ID grammar, the entry format and the bar an entry has to meet.

## Commits

`type(scope): subject`: imperative, about 72 characters, one logical unit, why in the body, no AI
trailers.

## Gate

```bash
gate
```

`gate` is what the `pre-push` hook runs and what CI repeats step by step. Install it with
`go install github.com/Rethunk-Tech/rethunk-gate-cli/cmd/gate@<version>`; without it, run the three
commands under Verify in [`HUMANS.md`](HUMANS.md).

## Entries

An entry sits beside the artifact it explains and carries **Rule.**, **Why.** and **Instead of.** lines.
`bun src/cli.ts lint` checks the tree; `bun src/cli.ts index` rewrites `INDEX.md`, and a stale index
fails lint. An ID is never reused or renumbered: a withdrawn entry leaves its number unused.

A change to what `verify` reports needs a test that fails without it.

## Changelog

[`CHANGELOG.md`](CHANGELOG.md): Keep a Changelog, newest first. Add to Unreleased in the same commit
as a behaviour change. Refactors, tests and docs do not.
