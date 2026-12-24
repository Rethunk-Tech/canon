import { afterAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { projectRoots } from './detect.ts'
import { parseConfig } from './jsonc.ts'
import { resolveChain } from './programs.ts'
import { verifyInProcess } from './test-verify.ts'
import { loadTree, TREE_ROOTS } from './tree.ts'
import { type Deviation, verifyRepo } from './verify.ts'

const scratch: string[] = []
afterAll(() => {
  for (const dir of scratch) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function trackedRepo(tree: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'canon-fp-'))
  scratch.push(dir)
  for (const [path, body] of Object.entries(tree)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), body)
  }
  Bun.spawnSync(['git', 'init', '-q', dir])
  Bun.spawnSync(['git', '-C', dir, 'add', '.'])
  return dir
}

const emptyXdg = (() => {
  const dir = mkdtempSync(join(tmpdir(), 'canon-xdg-'))
  scratch.push(dir)
  mkdirSync(join(dir, 'canon'), { recursive: true })
  return dir
})()

function runCanon(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const run = Bun.spawnSync(['bun', join(import.meta.dir, 'cli.ts'), ...args], {
    stdout: 'pipe',
    stderr: 'pipe',
    env: { ...process.env, XDG_CONFIG_HOME: emptyXdg },
  })
  return { status: run.exitCode, stdout: run.stdout.toString(), stderr: run.stderr.toString() }
}

const files = loadTree(join(import.meta.dir, '..'), TREE_ROOTS)

/** What `canon verify` reports for a checkout: every project's deviations. */
function verifyAll(repo: string): Deviation[] {
  return projectRoots(repo).flatMap((project) => verifyRepo(project, files, repo).deviations)
}

const ids = (deviations: Deviation[]): string[] => deviations.map((d) => d.id)

const GO_MOD = 'module example.com/x\n\ngo 1.27.5\n'

describe('workflow checks read the checkout, not a project', () => {
  const macos =
    'name: ci\non: push\njobs:\n  t:\n    runs-on: macos-latest\n    steps:\n      - run: true\n'

  test('a root workflow is judged when the only project sits in a subdirectory', () => {
    const repo = trackedRepo({ '.github/workflows/ci.yml': macos, 'backend/go.mod': GO_MOD })
    expect(ids(verifyAll(repo))).toContain('patterns-ci-workflow-00005')
  })

  test('a root project and a nested one report each finding once', () => {
    const repo = trackedRepo({
      '.github/workflows/ci.yml': macos,
      'go.mod': GO_MOD,
      'backend/go.mod': GO_MOD,
    })
    const hits = verifyAll(repo).filter((d) => d.id === 'patterns-ci-workflow-00005')
    expect(hits).toHaveLength(1)
  })
})

describe('changelog-unreleased reads the checkout, not a nested project', () => {
  function git(dir: string, ...args: string[]): void {
    const run = Bun.spawnSync(
      ['git', '-c', 'user.name=t', '-c', 'user.email=t@t', '-C', dir, ...args],
      { stderr: 'pipe' },
    )
    expect(run.exitCode, run.stderr.toString()).toBe(0)
  }

  test('a root CHANGELOG.md is judged when the only project sits in a subdirectory', () => {
    const repo = trackedRepo({
      'CHANGELOG.md': '# Changelog\n\n## [Unreleased]\n\n## [1.0.0]\n- first\n',
      'backend/go.mod': GO_MOD,
    })
    git(repo, 'commit', '-q', '-m', 'chore: init')
    git(repo, 'tag', '-m', 'r', 'v1.0.0')
    writeFileSync(join(repo, 'backend', 'x'), 'x')
    git(repo, 'add', 'backend/x')
    git(repo, 'commit', '-q', '-m', 'feat: y')
    expect(ids(verifyAll(repo))).toContain('patterns-release-00004')
  })
})

describe('Lighthouse runs only from a workflow_dispatch workflow', () => {
  const lighthouse = (on: string): string =>
    `name: lh\non:\n${on}\njobs:\n  lh:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: treosh/lighthouse-ci-action@2f8dda6cf4de7d73b29853c3f29e73a01e297bd8 # v12\n`
  const flagged = (on: string): boolean =>
    ids(
      verifyAll(trackedRepo({ '.github/workflows/lh.yml': lighthouse(on), 'go.mod': GO_MOD })),
    ).includes('patterns-ci-workflow-00005')

  test('a push trigger is flagged', () => {
    expect(flagged('  push:\n    branches: [main]')).toBe(true)
  })

  test('a dispatch plus a schedule is flagged', () => {
    expect(flagged('  workflow_dispatch:\n  schedule:\n    - cron: "0 0 * * 0"')).toBe(true)
  })

  test('a dispatch-only workflow passes', () => {
    expect(flagged('  workflow_dispatch:')).toBe(false)
  })
})

describe('the Biome linter switched off at the root', () => {
  test('linter.enabled false is a deviation', () => {
    const repo = trackedRepo({
      'package.json': JSON.stringify({ name: 'x', devDependencies: { '@biomejs/biome': '2' } }),
      'biome.json': JSON.stringify({ linter: { enabled: false, rules: { preset: 'all' } } }),
    })
    expect(verifyAll(repo).map((d) => d.key)).toContain('linter.enabled')
  })
})

describe("a workspace member's Biome config", () => {
  const off = (rule: string) => ({ linter: { rules: { suspicious: { [rule]: 'off' } } } })
  const relaxed = (member: object): unknown[] => {
    const repo = trackedRepo({
      'package.json': JSON.stringify({
        private: true,
        workspaces: ['apps/*'],
        devDependencies: { '@biomejs/biome': '2' },
      }),
      'biome.json': JSON.stringify(off('noDebugger')),
      'apps/web/package.json': '{"name": "web"}',
      'apps/web/biome.json': JSON.stringify({ root: false, ...member }),
    })
    return verifyAll(repo)
      .filter((d) => d.key === 'overrides' && d.detail.includes('suspicious/'))
      .map((d) => d.actual)
  }

  test('is checked for relaxations, its globs named from the repository root', () => {
    expect(relaxed(off('noConsole'))).toEqual([['**'], ['apps/web/**']])
  })

  test('inherits the root config through "//" without repeating its findings', () => {
    expect(relaxed({ extends: '//', ...off('noConsole') })).toEqual([['**'], ['apps/web/**']])
    expect(relaxed({ extends: '//' })).toEqual([['**']])
    const repo = trackedRepo({
      'biome.json': '{"formatter": {"lineWidth": 100}}',
      'apps/web/biome.json': '{"root": false, "extends": "//"}',
    })
    const member = resolveChain(join(repo, 'apps/web/biome.json'), repo)
    expect(member.formatter).toEqual({ lineWidth: 100 })
  })
})

describe('one declaration for a ceiling', () => {
  const Rule = 'complexity/noExcessiveCognitiveComplexity'
  const verify = (key: string, includes: string[], rules: object) =>
    verifyRepo(
      trackedRepo({
        'package.json': JSON.stringify({ name: 'x', devDependencies: { '@biomejs/biome': '2' } }),
        'biome.json': JSON.stringify({ overrides: [{ includes, linter: { rules } }] }),
        'canon.toml': `[deviations]\n"${key}" = "why"\n`,
      }),
      files,
    )
  const ceiling = { complexity: { noExcessiveCognitiveComplexity: 'off' } }
  const undeclared = (r: ReturnType<typeof verify>) =>
    r.deviations.filter((d) => d.key === 'overrides' && !d.declared).map((d) => d.declareKeys)

  test('covers every listed file, and nothing wider than a file', () => {
    const key = `ts-biomejs-biome-00012 ${Rule} *`
    const listed = verify(key, ['src/a.ts', '**/src/b.tsx'], ceiling)
    expect(undeclared(listed)).toEqual([])
    expect(listed.warnings.filter((w) => w.includes('matches nothing'))).toEqual([])
    expect(undeclared(verify(key, ['src/a.ts', 'src/**', '**'], ceiling))).toEqual([
      [`ts-biomejs-biome-00012 ${Rule} src/**`, `ts-biomejs-biome-00012 ${Rule} **`],
    ])
  })

  test('is refused for a rule that is not a ceiling', () => {
    const key = 'ts-biomejs-biome-00006 suspicious/noDebugger'
    expect(
      undeclared(verify(`${key} *`, ['src/a.ts'], { suspicious: { noDebugger: 'off' } })),
    ).toEqual([[`${key} src/a.ts`]])
  })
})

describe('golangci settings that switch linters off', () => {
  const canonYml = readFileSync(
    join(import.meta.dir, '..', 'go', 'golangci-lint', '.golangci.yml'),
    'utf8',
  )
  const keysFor = (yml: string): string[] =>
    verifyAll(trackedRepo({ 'go.mod': GO_MOD, '.golangci.yml': yml }))
      .filter((d) => d.id.startsWith('go-golangci-lint-'))
      .map((d) => d.key)

  test("canon's own file is clean", () => {
    expect(keysFor(canonYml)).toEqual([])
  })

  test('the test-helper path matches helper packages and not a name that merely contains test', () => {
    const path = new RegExp(/^ {6}- path: (\(_test.*)$/mu.exec(canonYml)?.[1] ?? '(?!)', 'u')
    for (const hit of [
      'a_test.go',
      'internal/testutil/x.go',
      'oidc-test/x.go',
      'lariantest/x.go',
    ]) {
      expect(path.test(hit)).toBe(true)
    }
    for (const miss of ['latest/x.go', 'internal/attestation/x.go', 'contest/x.go']) {
      expect(path.test(miss)).toBe(false)
    }
  })

  test('a text-filtered canon rule is not met by the same path with a different filter', () => {
    expect(keysFor(canonYml.replace('text: ^G(703|704)', 'text: ^G304'))).toEqual([
      'linters.exclusions',
      'linters.exclusions.rules.1',
    ])
  })

  test("canon's linters split across repository rules for one target are met", () => {
    const path = /^ {6}- path: (\(_test.*)$/mu.exec(canonYml)?.[1] ?? ''
    const split = canonYml.replace(
      `      - path: ${path}\n        linters:\n          - gocognit\n          - gosec\n`,
      `      - path: ${path}\n        linters:\n          - gocognit\n      - path: ${path}\n        linters:\n          - gosec\n`,
    )
    expect(split).not.toBe(canonYml)
    expect(keysFor(split)).toEqual([])
  })

  test("a rule with a source filter is not canon's rule for the same path", () => {
    const sourced = canonYml.replace(
      '          - gocognit\n          - gosec\n',
      '          - gocognit\n          - gosec\n        source: foo\n',
    )
    expect(sourced).not.toBe(canonYml)
    expect(keysFor(sourced)).toContain('linters.exclusions')
  })

  test('replace-allow-list is optional, replace-local is not, and an extra is its own deviation', () => {
    const noList = canonYml.replace(/ {6}replace-allow-list:\n(?: {8}- .*\n)+/u, '')
    expect(noList).not.toBe(canonYml)
    expect(keysFor(noList)).toEqual([])
    const local = noList.replace('replace-local: true', 'replace-local: false')
    expect(keysFor(local)).toContain('linters.settings.gomoddirectives')
    const extra = canonYml.replace(
      'replace-allow-list:\n',
      'replace-allow-list:\n        - example.com/foo\n',
    )
    expect(keysFor(extra)).toContain('linters.settings.gomoddirectives')
    const masked = local.replace(
      'replace-local: false',
      'replace-local: false\n      replace-allow-list: [example.com/foo]',
    )
    expect(keysFor(masked)).toContain('linters.settings.gomoddirectives')
  })

  test('linters.disable naming a standard or enabled linter', () => {
    const yml = canonYml.replace('  disable: []\n', '  disable: [errcheck, gosec]\n')
    expect(yml).not.toBe(canonYml)
    expect(keysFor(yml)).toContain('linters.disable')
  })

  test('gocritic disabled-checks', () => {
    const yml = canonYml.replace('disabled-checks: []', 'disabled-checks: [exitAfterDefer]')
    expect(keysFor(yml)).toContain('linters.settings.gocritic.disabled-checks')
  })

  test('run.tests: false', () => {
    expect(keysFor(canonYml.replace('tests: true', 'tests: false'))).toContain('run.tests')
  })

  test('the keys unset are the tool defaults, so a file without them is clean', () => {
    const yml = canonYml
      .replace('  disable: []\n', '')
      .replace('      disabled-checks: []\n', '')
      .replace('run:\n  tests: true\n\n', '')
    expect(yml).not.toContain('disable: []')
    expect(keysFor(yml)).toEqual([])
  })
})

describe('the golangci config a module uses', () => {
  const keys = (tree: Record<string, string>): string[] =>
    verifyAll(trackedRepo(tree))
      .filter((d) => d.id.startsWith('go-golangci-lint-'))
      .map((d) => d.key)

  test('one in a directory between the module and the checkout is read', () => {
    const found = keys({
      'services/.golangci.yml': 'version: "2"\nrun:\n  tests: false\n',
      'services/a/go.mod': GO_MOD,
    })
    expect(found).toContain('run.tests')
  })

  test.each(['.golangci.toml', '.golangci.json'])('a %s is read', (name) => {
    const body = name.endsWith('toml')
      ? 'version = "2"\n[run]\ntests = false\n'
      : '{"version":"2","run":{"tests":false}}'
    expect(keys({ 'go.mod': GO_MOD, [name]: body })).toContain('run.tests')
  })
})

describe('a config canon cannot read', () => {
  const nextRepo = (config: string): Deviation[] =>
    verifyAll(
      trackedRepo({
        'package.json': JSON.stringify({ name: 'x', dependencies: { next: '16' } }),
        'next.config.ts': config,
      }),
    ).filter((d) => d.id.startsWith('ts-next-'))

  test('each required entry keeps its severity instead of passing', () => {
    const unreadable = nextRepo(
      'import wrap from "@next/bundle-analyzer"\nexport default wrap()({})\n',
    ).filter((d) => d.detail.startsWith('unreadable'))
    expect(unreadable.length).toBeGreaterThan(0)
    expect(unreadable.some((d) => d.severity === 'required')).toBe(true)
  })

  test('a readable config reports no unreadable finding', () => {
    expect(nextRepo('export default {}\n').some((d) => d.detail.startsWith('unreadable'))).toBe(
      false,
    )
  })

  test('the exit status is 1 for an undeclared required one', () => {
    const repo = trackedRepo({
      'package.json': JSON.stringify({ name: 'x', dependencies: { next: '16' } }),
      'next.config.ts': 'import wrap from "@next/bundle-analyzer"\nexport default wrap()({})\n',
    })
    expect(runCanon(['verify', repo]).status).toBe(1)
  })
})

describe('verify exit status and JSON errors', () => {
  test.each(['/nonexistent/canon-fp', 'file'])(
    'a missing or non-directory path %s exits 2',
    (p) => {
      const repo = trackedRepo({ file: 'x' })
      const arg = p === 'file' ? join(repo, 'file') : p
      const run = runCanon(['verify', arg])
      expect(run.status).toBe(2)
      expect(run.stdout).toContain('not a directory')
    },
  )

  test('with --json a thrown error is JSON', () => {
    const repo = trackedRepo({ 'go.mod': GO_MOD, 'canon.toml': 'overlays = ["missing-tree"]\n' })
    const run = runCanon(['verify', repo, '--json'])
    expect(run.status).toBe(1)
    expect(JSON.parse(run.stdout)).toEqual({ error: expect.stringContaining('missing-tree') })
  })

  test('an unknown flag is an error, a known one is not', () => {
    const repo = trackedRepo({ 'go.mod': GO_MOD })
    const bad = runCanon(['verify', repo, '--jsno'])
    expect(bad.status).toBe(2)
    expect(bad.stdout).toContain('unknown flag --jsno')
    expect(runCanon(['verify', repo, '--json']).stdout.startsWith('[')).toBe(true)
  })
})

describe('stale keys in the checkout canon.toml of a nested layout', () => {
  const staleWarnings = (rootToml: string): string[] => {
    const repo = trackedRepo({
      'canon.toml': rootToml,
      'a/go.mod': GO_MOD,
      'a/.golangci.yml': 'version: "2"\nrun:\n  tests: false\n',
      'b/go.mod': GO_MOD,
    })
    const out = verifyInProcess([repo, '--json'], emptyXdg)
    return (JSON.parse(out) as { warnings: string[] }[]).flatMap((r) => r.warnings)
  }

  test('a root deviation no project uses warns', () => {
    expect(staleWarnings('[deviations]\n"go-golangci-lint-00099" = "x"\n')).toEqual([
      'declared deviation go-golangci-lint-00099 matches nothing',
    ])
  })

  test('a root deviation a sibling project uses does not', () => {
    const toml = '[deviations]\n"go-golangci-lint-00002" = "x"\n'
    expect(staleWarnings(toml)).toEqual([])
  })

  test('human verify prints stale root deviations when the nested project is ungoverned', () => {
    const repo = trackedRepo({
      'canon.toml': '[deviations]\n"ts-biomejs-biome-00001" = "x"\n',
      'frontend/package.json': '{}',
      // A config that pulls in another is not judged by the hook checks.
      'lefthook.yml': 'extends: [shared.yml]\n',
    })
    const { stdout } = runCanon(['verify', repo])
    expect(stdout).toContain('no config canon governs')
    expect(stdout).toContain('declared deviation ts-biomejs-biome-00001 matches nothing')
  })
})

describe('a declared exclusion covers only what it names', () => {
  const canonYml = readFileSync(
    join(import.meta.dir, '..', 'go', 'golangci-lint', '.golangci.yml'),
    'utf8',
  )
  const exclusions = (paths: string, rules = ''): string =>
    canonYml.replace('    rules:\n', `${paths}    rules:\n${rules}`)
  const vendored = '    paths:\n      - internal/rardecode\n'
  const broadPaths = `${vendored.replace('internal/rardecode', 'internal')}      - cmd\n`
  const broadRules = '      - linters: [gosec, errcheck]\n'
  const run = (yml: string, toml: string) => {
    const repo = trackedRepo({ 'go.mod': GO_MOD, '.golangci.yml': yml, 'canon.toml': toml })
    const reports = JSON.parse(verifyInProcess([repo, '--json'], emptyXdg)) as {
      deviations: Deviation[]
      warnings: string[]
    }[]
    return {
      open: reports
        .flatMap((r) => r.deviations)
        .filter((d) => !d.declared && d.id.endsWith('00014')),
      warnings: reports.flatMap((r) => r.warnings),
    }
  }
  const decl = (...q: string[]) =>
    `[deviations]\n${q.map((k) => `"go-golangci-lint-00014${k}" = "r"\n`).join('')}`

  test('a precise declaration passes', () => {
    const got = run(exclusions(vendored), decl(' paths:internal/rardecode'))
    expect(got.open).toEqual([])
    expect(got.warnings).toEqual([])
  })

  test('extra paths and a rule-less exclusion stay undeclared, with the qualifier to add', () => {
    const got = run(exclusions(broadPaths, broadRules), decl(' paths:internal/rardecode'))
    expect(got.open.map((d) => d.detail)).toEqual([
      expect.stringContaining('declare "go-golangci-lint-00014 paths:internal"'),
      expect.stringContaining('declare "go-golangci-lint-00014 paths:cmd"'),
      expect.stringContaining('declare "go-golangci-lint-00014 rules:*:gosec"'),
      expect.stringContaining('declare "go-golangci-lint-00014 rules:*:errcheck"'),
    ])
  })

  test('a bare ID declares nothing', () => {
    expect(run(exclusions(vendored), decl('')).open).toHaveLength(1)
  })

  test('a qualifier that matches nothing is stale', () => {
    const got = run(exclusions(vendored), decl(' paths:internal/rardecode', ' paths:gone'))
    expect(got.warnings).toEqual([
      'declared deviation go-golangci-lint-00014 paths:gone matches nothing',
    ])
  })
})

describe('a declared list member or allowlist covers only what it names', () => {
  const canonYml = readFileSync(
    join(import.meta.dir, '..', 'go', 'golangci-lint', '.golangci.yml'),
    'utf8',
  )
  const canonLeaks = readFileSync(
    join(import.meta.dir, '..', '__patterns', 'gitleaks', '.gitleaks.toml'),
    'utf8',
  )
  const run = (tree: Record<string, string>, id: string, keys: string[]) => {
    const toml = `[deviations]\n${keys.map((k) => `"${id}${k}" = "r"\n`).join('')}`
    const repo = trackedRepo({ 'go.mod': GO_MOD, ...tree, 'canon.toml': toml })
    const reports = JSON.parse(verifyInProcess([repo, '--json'], emptyXdg)) as {
      deviations: Deviation[]
      warnings: string[]
    }[]
    return {
      open: reports.flatMap((r) => r.deviations).filter((d) => !d.declared && d.id === id),
      warnings: reports.flatMap((r) => r.warnings),
    }
  }
  const ireturn = canonYml.replace(/(ireturn:\n\s+allow:\n(?:\s+- .*\n)+)/u, '$1        - Engine\n')
  const leaks = `${canonLeaks}\n[[allowlists]]\npaths = ['''testdata/keys''']\nregexes = ['''fake-[a-z]+''']\n`

  test('an ireturn.allow member is declared by name, never by bare ID', () => {
    const id = 'go-golangci-lint-00013'
    expect(ireturn).not.toBe(canonYml)
    const tree = { '.golangci.yml': ireturn }
    expect(run(tree, id, [' ireturn.allow:Engine']).open).toEqual([])
    expect(run(tree, id, ['']).open.map((d) => d.detail)).toEqual([
      expect.stringContaining('declare "go-golangci-lint-00013 ireturn.allow:Engine"'),
    ])
    expect(run(tree, id, [' ireturn.allow:Engine', ' ireturn.allow:Gone']).warnings).toEqual([
      `declared deviation ${id} ireturn.allow:Gone matches nothing`,
    ])
  })

  test('each gitleaks allowlist path and regex is declared on its own', () => {
    const id = 'patterns-gitleaks-00001'
    const tree = { '.gitleaks.toml': leaks }
    expect(run(tree, id, [' paths:testdata/keys', ' regexes:fake-[a-z]+']).open).toEqual([])
    expect(run(tree, id, [' paths:testdata/keys']).open.map((d) => d.detail)).toEqual([
      expect.stringContaining('declare "patterns-gitleaks-00001 regexes:fake-[a-z]+"'),
    ])
    expect(run(tree, id, ['']).open).toHaveLength(2)
    // commits: and regexes: may match only history, so they are never stale; paths: still is
    const used = [' paths:testdata/keys', ' regexes:fake-[a-z]+']
    expect(run(tree, id, [...used, ' commits:6127b12f', ' regexes:gone']).warnings).toEqual([])
    expect(run(tree, id, [...used, ' paths:gone']).warnings).toEqual([
      `declared deviation ${id} paths:gone matches nothing`,
    ])
  }, 60_000) // five verify runs; the default 5s trips under a loaded box

  test('an allowlist the repository describes needs no deviation', () => {
    const described = `${canonLeaks}\n[[allowlists]]\ndescription = "fixture keys"\npaths = ['''testdata/keys''']\n`
    expect(run({ '.gitleaks.toml': described }, 'patterns-gitleaks-00001', ['']).open).toEqual([])
  })
})

describe('verify declare hints', () => {
  const globs = ['p1.ts', 'p2.ts', 'p3.ts', 'p4.ts', 'p5.ts', 'p6.ts', 'p7.ts']
  const keys = globs.map((g) => `ts-biomejs-biome-00006 performance/noBarrelFile ${g}`)

  function biomeWithSeven(): string {
    const src = readFileSync(join(import.meta.dir, '..', 'ts', '@biomejs', 'biome.jsonc'), 'utf8')
    const cfg = parseConfig('biome.jsonc', src) as { overrides?: unknown[] }
    cfg.overrides = [
      ...(cfg.overrides ?? []),
      {
        includes: globs,
        linter: { rules: { performance: { noBarrelFile: 'off' } } },
      },
    ]
    return JSON.stringify(cfg, null, 2)
  }

  function fixture(toml: string): string {
    const tree: Record<string, string> = {
      'package.json': JSON.stringify({ name: 'x', devDependencies: { '@biomejs/biome': '2' } }),
      'biome.jsonc': biomeWithSeven(),
    }
    for (const g of globs) {
      tree[g] = ''
    }
    if (toml !== '') {
      tree['canon.toml'] = toml
    }
    return trackedRepo(tree)
  }

  test('plain verify prints all 7 keys', () => {
    const toml = [
      '[deviations]',
      '# generated barrels',
      '"ts-biomejs-biome-00006 performance/noBarrelFile" = "generated barrels"',
      '',
    ].join('\n')
    const repo = fixture(toml)
    const text = runCanon(['verify', repo])
    for (const key of keys) {
      expect(text.stdout).toContain(`"${key}"`)
    }
    const json = JSON.parse(verifyInProcess([repo, '--json'], emptyXdg)) as {
      deviations: { detail: string; declareKeys?: string[] }[]
    }[]
    expect(json.flatMap((r) => r.deviations).some((d) => d.detail.includes('and 4 more'))).toBe(
      true,
    )
    expect(json.flatMap((r) => r.deviations).some((d) => d.declareKeys !== undefined)).toBe(false)
  })

  test('a glob with a quote or backslash is emitted as a valid TOML key', () => {
    const odd = 'we"ird\\.ts'
    const src = readFileSync(join(import.meta.dir, '..', 'ts', '@biomejs', 'biome.jsonc'), 'utf8')
    const cfg = parseConfig('biome.jsonc', src) as { overrides?: unknown[] }
    cfg.overrides = [
      ...(cfg.overrides ?? []),
      { includes: [odd], linter: { rules: { performance: { noBarrelFile: 'off' } } } },
    ]
    const repo = trackedRepo({
      'package.json': JSON.stringify({ name: 'x', devDependencies: { '@biomejs/biome': '2' } }),
      'biome.jsonc': JSON.stringify(cfg, null, 2),
      [odd]: '',
    })
    const text = runCanon(['verify', repo]).stdout
    const key = JSON.stringify(`ts-biomejs-biome-00006 performance/noBarrelFile ${odd}`)
    expect(text).toContain(key)
    expect(() => Bun.TOML.parse(`[deviations]\n${key} = "x"`)).not.toThrow()
  })

  test.each([
    ['**/src/index.ts', { style: { noDefaultExport: 'off' } }, 'style/noDefaultExport'],
    ['packages/*/build/**', { suspicious: { noConsole: 'off' } }, 'suspicious/noConsole'],
  ])(
    'a relaxation on %s is not covered by a canon glob that shares a segment',
    (glob, rules, rule) => {
      const src = readFileSync(join(import.meta.dir, '..', 'ts', '@biomejs', 'biome.jsonc'), 'utf8')
      const cfg = parseConfig('biome.jsonc', src) as { overrides?: unknown[] }
      cfg.overrides = [...(cfg.overrides ?? []), { includes: [glob], linter: { rules } }]
      const repo = trackedRepo({
        'package.json': JSON.stringify({ name: 'x', devDependencies: { '@biomejs/biome': '2' } }),
        'biome.jsonc': JSON.stringify(cfg, null, 2),
      })
      expect(runCanon(['verify', repo]).stdout).toContain(`ts-biomejs-biome-00006 ${rule} ${glob}`)
    },
  )
})
