---
used-by: Rethunk-Tech/react-load-hooks
---

# Libraries

A Go library is a root `go.mod` module with a public Go file (outside `internal/`, `cmd/`,
`examples/` and tests) and no command of its own: no `package main` at the root and no
`cmd/<module name>/`. A TypeScript library is a root `package.json` with `exports` that is not
`private`.

### canon patterns-library-00001

**Rule.** A library holds `README.md`, `HUMANS.md`, `AGENTS.md`, `CONTRIBUTING.md`,
`SECURITY.md`, `CHANGELOG.md`, `LICENSE`, `.editorconfig`, `.gitattributes`, `.gitignore`,
`lefthook.yml`, `.gate.toml`, `.gitleaks.toml`, and under `.github/` a `CODEOWNERS`, a pull
request template, `ISSUE_TEMPLATE/config.yml` and the `ci`, `codeql`, `scorecard` and
`dependency-review` workflows. A Go library adds `.golangci.yml`; a TypeScript library adds
`biome.jsonc`, `tsconfig.json`, `scripts/actionlint` and a `release` workflow.
**Why.** Strangers depend on a library, so its policy, security contact and checks are present
before the first report.
**Instead of.** Adding each file when its absence is noticed.
check: library-files
severity: required

### canon patterns-library-00002

**Rule.** A library keeps no `<!-- scaffold:` marker in its Markdown.
**Why.** A marker is a section nobody has written.
**Instead of.** Shipping the template's prompt as documentation.
check: library-scaffold-markers
severity: required

### canon patterns-library-00003

**Rule.** A Go library pins `golangci-lint`, `govulncheck` and `actionlint` as `tool`
dependencies, in `go.mod` or in `tools.mod`.
**Why.** A linter bump then arrives as a diff rather than as a changed verdict.
**Instead of.** Whatever version the machine or the CI image has installed.
check: go-library-tools
severity: required

### canon patterns-library-00004

**Rule.** A TypeScript library's `package.json` sets `"type": "module"` and `"sideEffects": false`,
lists `dist` and `src` in `files`, exports each entry as `types` and `default` of one `dist` stem
(or a `./src/` passthrough), and takes `react` and `react-dom` as peers.
**Why.** A consumer's bundler can drop unused code, resolves types beside the script, and loads one
copy of React.
**Instead of.** CommonJS output, a bare `main`, or React as a dependency.
check: ts-library-manifest
severity: required

### canon patterns-library-00005

**Rule.** A library's `.editorconfig`, `.gitattributes` and pull request template are canon's
copies in `__patterns/library/`, one set for Go and one for TypeScript.
**Why.** They hold nothing about the module, so any difference is drift, and a missing LF pin
breaks byte-exact fixtures on Windows.
**Instead of.** A copy edited in one library.
check: library-shared-files
severity: required
