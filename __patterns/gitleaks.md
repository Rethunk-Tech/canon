---
used-by: Rethunk-Tech/canon
---

# gitleaks

### canon patterns-gitleaks-00001

**Rule.** A repository whose lefthook config runs gitleaks tracks a `.gitleaks.toml` that allowlists generated trees. The paths are the `gitleaks/.gitleaks.toml` artifact beside this file. A repository adds rules or allowlists of its own beneath them and removes none. The scan runs from the repository root (`gitleaks dir .`, `gitleaks git`): a path allowlist matches the path as given.
**Why.** `gitleaks dir` scans every file under the directory, ignored or not, so generated
trees spend the scan on code nobody authored. The artifact names each output, and `build/` is not one: it is
commonly tracked packaging source, so a blanket skip would hide real secrets.
**Instead of.** Passing `--no-git` and a path list on every invocation, which each caller
must remember, or leaving the scan to read the trees and be skipped for being slow.
key: .gitleaks.toml#allowlists
check: gitleaks-config
severity: recommended

### canon patterns-gitleaks-00002

**Rule.** The config extends gitleaks' built-in rules (`[extend] useDefault = true`), is
titled `gitleaks config`, and sets `minVersion = "v8.25.0"`.
**Why.** The default rules are the maintained detector set, so a repository's own file holds
only what differs from it. `[[allowlists]]` arrived in v8.25, and a version floor turns an
older gitleaks that would silently ignore it into an error.
**Instead of.** Copying the default rules into the repository, which freezes them at the
release they were copied from.
key: .gitleaks.toml#title
key: .gitleaks.toml#minVersion
key: .gitleaks.toml#extend.useDefault
severity: recommended

### canon patterns-gitleaks-00003

**Rule.** gitleaks runs twice: the lefthook pre-commit hook scans the staged change before
each commit, and the CI job scans the range that was pushed, with the `gitleaks/.gitleaks.toml`
config. CI scans `${{ github.event.before }}..${{ github.sha }}`, or just
`${{ github.sha }}` when the before SHA is all zeros (a new branch) or is not in the clone
(a force-push), where the range scan would pass having read nothing.
**Why.** The hook is the cheap first pass, but it can be skipped (`--no-verify`) or never
installed (a clone without lefthook, a web edit, a bot commit), so the hook alone leaves
those commits scanned nowhere. The range scan in CI covers exactly what the push added,
including anything the hook did not see, without rescanning history on every run.
**Instead of.** Trusting the pre-commit hook as the only scan, or a CI job that rescans the
whole history on every push.
severity: recommended

### canon patterns-gitleaks-00004

**Rule.** Adjacent env-example keys that trip a keyword-then-32-chars detector are
reordered or separated by a comment line; they are never allowlisted.
**Why.** Rules such as `discord-client-secret` treat whitespace, including newlines, as
allowed between `=` and the secret, so an empty `DISCORD_CHANNEL_X=` followed by a line
whose first 32 characters are `[A-Za-z0-9_=-]` (for example
`DISCORD_CHANNEL_BUILDER_EDITION=`) is reported as a leak.
**Instead of.** An allowlist entry for the false positive.
severity: recommended

### canon patterns-gitleaks-00005

**Rule.** The allowlist also covers test files: `_test.go`, `*.test.{js,ts,jsx,tsx}` (and
the `m` and `c` spellings), and any `testdata/`, `fixture/`, `fixtures/`, `demo/` or `demos/` directory.
**Why.** A test that exercises a secret scanner, an auth flow or a token parser must hold
something shaped like a credential, and a demo or fixture tree exists to show one, so the default rules report fixtures there and nowhere
a real secret would be committed.
**Instead of.** A `//gitleaks:allow` or a fingerprint entry for each fixture, which grows
with every new test.
key: .gitleaks.toml#allowlists.1
severity: recommended
