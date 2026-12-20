---
used-by: Rethunk-Tech/rethunk-git-cli
---

# go cli

### canon go-patterns-cli-00001

**Rule.** A git-shaped CLI parses flags with `spf13/pflag`.
**Why.** The standard library `flag` package, `ff` and `ffcli` silently misparse flags
that follow a positional argument, so a flag after a subcommand is dropped or attached
to the wrong place.
**Instead of.** `flag`, `ff` or `ffcli` for a CLI whose flags may follow a subcommand or
positional argument.
severity: recommended
