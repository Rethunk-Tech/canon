import { afterAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { projectRoots } from './detect.ts'
import { programsFor, resolveChain } from './programs.ts'
import { type EntryFile, loadTree, TREE_ROOTS } from './tree.ts'
import { verifyRepo } from './verify.ts'
import { workspaceManifests } from './workspaces.ts'

const scratchDirs: string[] = []

afterAll(() => {
  for (const dir of scratchDirs) {
    rmSync(dir, { recursive: true, force: true })
  }
})

const emptyXdg = (() => {
  const dir = mkdtempSync(join(tmpdir(), 'canon-xdg-'))
  scratchDirs.push(dir)
  mkdirSync(join(dir, 'canon'), { recursive: true })
  return dir
})()

function runCanon(args: string[], cwd?: string): { status: number | null; stdout: string } {
  const run = Bun.spawnSync(['bun', join(import.meta.dir, 'cli.ts'), ...args], {
    stdout: 'pipe',
    stderr: 'pipe',
    cwd,
    env: { ...process.env, XDG_CONFIG_HOME: emptyXdg },
  })
  return { status: run.exitCode, stdout: run.stdout.toString() }
}

function trackedRepo(tree: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'canon-test-'))
  scratchDirs.push(dir)
  for (const [path, body] of Object.entries(tree)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), body)
  }
  Bun.spawnSync(['git', 'init', '-q', dir])
  Bun.spawnSync(['git', '-C', dir, 'add', '.'])
  return dir
}

const TOOLS = { typescript: '5', '@biomejs/biome': '2' }
const WORKSPACE = JSON.stringify({
  name: 'root',
  private: true,
  workspaces: ['apps/*'],
  devDependencies: TOOLS,
})
const SLOPPY = JSON.stringify({ compilerOptions: { strict: false } })

describe('verify governs workspace-package configs', () => {
  test('a tsconfig only under a package is judged', () => {
    const repo = trackedRepo({
      'package.json': WORKSPACE,
      'apps/web/package.json': '{"name":"web"}',
      'apps/web/tsconfig.json': SLOPPY,
    })
    const { status, stdout } = runCanon(['verify', repo])
    expect(stdout).not.toContain('no config canon governs')
    expect(status).toBe(1)
  })

  test('a biome.json with a comment under a package is reported as not strict JSON', () => {
    const repo = trackedRepo({
      'package.json': WORKSPACE,
      'apps/web/package.json': '{"name":"web"}',
      'apps/web/biome.json': '{\n // why\n "linter": {}\n}',
    })
    const { stdout } = runCanon(['verify', repo])
    expect(stdout).toContain('not strict JSON')
  })

  test('exclude skips a workspace package the repository does not own', () => {
    const repo = trackedRepo({
      'package.json': WORKSPACE,
      'canon.toml': 'exclude = ["apps/vendor-app"]',
      'apps/web/package.json': '{"name":"web"}',
      'apps/web/tsconfig.json': SLOPPY,
      'apps/vendor-app/package.json': '{"name":"vendor-app"}',
      'apps/vendor-app/tsconfig.json': SLOPPY,
    })
    expect(programsFor(repo, 'tsconfig.json').map((p) => p.label)).toEqual([
      'apps/web/tsconfig.json',
    ])
    const { stdout } = runCanon(['verify', repo])
    expect(stdout).not.toContain('apps/vendor-app/tsconfig.json')
    expect(stdout).toContain('apps/web/tsconfig.json')
  })

  test('exclude skips every project at or under an excluded directory', () => {
    const repo = trackedRepo({
      'package.json': WORKSPACE,
      'canon.toml': 'exclude = ["seeds"]',
      'seeds/spec/pyproject.toml': '[project]\nname = "spec"\nversion = "0"\n',
      'seeds/spec/main.py': 'def main():\n    print("hi")\n',
    })
    expect(projectRoots(repo).map((r) => r.slice(repo.length + 1))).toEqual([''])
    const { stdout } = runCanon(['verify', repo])
    expect(stdout).not.toContain('seeds/spec')
  })

  test('projects are found without tracked files: not a checkout, or nothing added yet', () => {
    const plain = mkdtempSync(join(tmpdir(), 'canon-test-'))
    const fresh = mkdtempSync(join(tmpdir(), 'canon-test-'))
    scratchDirs.push(plain, fresh)
    for (const dir of [plain, fresh]) {
      mkdirSync(join(dir, 'frontend'), { recursive: true })
      writeFileSync(join(dir, 'frontend/package.json'), WORKSPACE)
    }
    Bun.spawnSync(['git', 'init', '-q', fresh])
    for (const dir of [plain, fresh]) {
      expect(projectRoots(dir).map((r) => r.slice(dir.length + 1))).toEqual(['frontend'])
    }
  })

  test('exempt skips a workspace package the repository does not own', () => {
    const repo = trackedRepo({
      'package.json': WORKSPACE,
      'apps/web/package.json': '{"name":"web"}',
      'apps/web/tsconfig.json': SLOPPY,
      'apps/vendor-app/package.json': '{"name":"vendor-app"}',
      'apps/vendor-app/canon.toml': 'exempt = "upstream fork"',
      'apps/vendor-app/tsconfig.json': SLOPPY,
    })
    expect(programsFor(repo, 'tsconfig.json').map((p) => p.label)).toEqual([
      'apps/web/tsconfig.json',
    ])
    const { stdout } = runCanon(['verify', repo])
    expect(stdout).not.toContain('apps/vendor-app/tsconfig.json')
    expect(stdout).toContain('apps/web/tsconfig.json')
  })
})

describe('extends by package name', () => {
  test('a parent hoisted to the workspace root node_modules is read', () => {
    const repo = trackedRepo({
      'package.json': WORKSPACE,
      'apps/web/package.json': '{"name":"web"}',
      'apps/web/tsconfig.json': '{"extends":"@repo/base/tsconfig.json"}',
    })
    mkdirSync(join(repo, 'node_modules/@repo/base'), { recursive: true })
    writeFileSync(
      join(repo, 'node_modules/@repo/base/tsconfig.json'),
      '{"compilerOptions":{"strict":true}}',
    )
    const web = programsFor(repo, 'tsconfig.json').find((p) => p.label === 'apps/web/tsconfig.json')
    expect(web?.config.compilerOptions).toEqual({ strict: true })
  })

  test('a parent beside the config still wins over a hoisted one', () => {
    const repo = trackedRepo({
      'package.json': WORKSPACE,
      'apps/web/package.json': '{"name":"web"}',
      'apps/web/tsconfig.json': '{"extends":"@repo/base/tsconfig.json"}',
      'apps/web/node_modules/@repo/base/tsconfig.json': '{"compilerOptions":{"strict":false}}',
      'node_modules/@repo/base/tsconfig.json': '{"compilerOptions":{"strict":true}}',
    })
    const web = programsFor(repo, 'tsconfig.json').find((p) => p.label === 'apps/web/tsconfig.json')
    expect(web?.config.compilerOptions).toEqual({ strict: false })
  })
})

describe('tsconfig effective config', () => {
  const opts = (repo: string, label = 'tsconfig.json') =>
    programsFor(repo, 'tsconfig.json').find((p) => p.label === label)

  test('a package extends resolves through exports without a .json suffix', () => {
    const repo = trackedRepo({
      'package.json': '{}',
      'tsconfig.json': '{"extends":"pkg/tsconfigs/strictest","compilerOptions":{"noEmit":true}}',
      'node_modules/pkg/package.json': '{"exports":{"./tsconfigs/*.json":"./tsconfigs/*"}}',
      'node_modules/pkg/tsconfigs/strictest.json':
        '// c\n{"extends":"./strict.json","compilerOptions":{"noUnusedLocals":true}}',
      'node_modules/pkg/tsconfigs/strict.json': '{"compilerOptions":{"strict":true}}',
    })
    const found = opts(repo)
    expect(found?.config.compilerOptions).toEqual({
      strict: true,
      noUnusedLocals: true,
      noEmit: true,
    })
    expect(found?.note).toBeUndefined()
  })

  test('a bare package uses its tsconfig field, then tsconfig.json', () => {
    const repo = trackedRepo({
      'package.json': '{}',
      'tsconfig.json': '{"extends":["a","b"]}',
      'node_modules/a/package.json': '{"tsconfig":"base.json"}',
      'node_modules/a/base.json': '{"compilerOptions":{"strict":true,"skipLibCheck":false}}',
      'node_modules/b/tsconfig.json': '{"compilerOptions":{"skipLibCheck":true}}',
    })
    expect(opts(repo)?.config.compilerOptions).toEqual({ strict: true, skipLibCheck: true })
  })

  test('relative chains merge parent first, an array extends lets the later entry win', () => {
    const repo = trackedRepo({
      'package.json': '{}',
      'tsconfig.json':
        '{"extends":["./one","./two.json"],"compilerOptions":{"noEmit":true},"include":["src"]}',
      'one.json': '{"compilerOptions":{"strict":false,"skipLibCheck":true},"include":["a"]}',
      'two.json': '{"compilerOptions":{"strict":true},"exclude":["x"],"references":[{"path":"r"}]}',
    })
    const found = opts(repo)
    expect(found?.config.compilerOptions).toEqual({
      strict: true,
      skipLibCheck: true,
      noEmit: true,
    })
    expect(found?.config.include).toEqual(['src'])
    expect(found?.config.exclude).toEqual(['x'])
    expect(found?.config.references).toBeUndefined()
  })

  test('an unresolvable package extends is judged literally with a note', () => {
    const repo = trackedRepo({
      'package.json': JSON.stringify({ devDependencies: TOOLS }),
      'tsconfig.json': '{"extends":"missing/tsconfig","compilerOptions":{"noEmit":true}}',
    })
    const found = opts(repo)
    expect(found?.config.compilerOptions).toEqual({ noEmit: true })
    expect(found?.note).toContain('"missing/tsconfig"')
    const { stdout } = runCanon(['verify', repo])
    expect(stdout).toContain('not resolved (node_modules not installed?)')
  })
})

describe('project references', () => {
  test('a cycle is walked once instead of overflowing the stack', () => {
    const repo = trackedRepo({
      'package.json': '{"name":"x"}',
      'tsconfig.json': '{"files":[],"references":[{"path":"a"}]}',
      'a/tsconfig.json': '{"compilerOptions":{"composite":true},"references":[{"path":"../b"}]}',
      'b/tsconfig.json': '{"compilerOptions":{"composite":true},"references":[{"path":"../a"}]}',
    })
    const labels = programsFor(repo, 'tsconfig.json').map((p) => p.label)
    expect(labels.sort((a, b) => a.localeCompare(b))).toEqual([
      'a/tsconfig.json',
      'b/tsconfig.json',
    ])
  })
})

describe('workspace and manifest reading', () => {
  test('a negated workspace pattern excludes the directory', () => {
    const repo = trackedRepo({
      'package.json': JSON.stringify({ workspaces: ['packages/*', '!packages/legacy'] }),
      'packages/keep/package.json': '{}',
      'packages/legacy/package.json': '{}',
    })
    expect(workspaceManifests(repo)).toEqual(['packages/keep/package.json'])
  })

  test('a package.json that is not valid JSON is a named warning, not silence', () => {
    const repo = trackedRepo({
      'package.json': '{ "name": "x", /* comment */ }',
      'tsconfig.json': '{"compilerOptions":{"strict":true}}',
    })
    const { stdout } = runCanon(['verify', repo])
    expect(stdout).toContain('package.json: not valid JSON')
  })
})

describe('deviations across nested projects', () => {
  const files = (): ReturnType<typeof loadTree> => loadTree(join(import.meta.dir, '..'), TREE_ROOTS)

  /** A root canon.toml deviation, and a nested frontend project that inherits or restates it. */
  function tree(rootToml: string, nestedToml?: string): { repo: string; frontend: string } {
    const repo = trackedRepo({
      'go.mod': 'module x\n',
      'canon.toml': rootToml,
      'frontend/package.json': JSON.stringify({ devDependencies: TOOLS }),
      'frontend/biome.json': JSON.stringify({ vcs: { useIgnoreFile: false } }),
      ...(nestedToml === undefined ? {} : { 'frontend/canon.toml': nestedToml }),
    })
    return { repo, frontend: join(repo, 'frontend') }
  }

  const deviation = '"ts-biomejs-biome-00001" = "the ignore file is generated per build"\n'

  test('a root deviation declares the same rule for a nested project', () => {
    const { repo, frontend } = tree(`[deviations]\n${deviation}`)
    const nested = verifyRepo(frontend, files(), repo)
    const vcs = nested.deviations.filter((d) => d.id === 'ts-biomejs-biome-00001')
    expect(vcs.map((d) => d.declared)).toEqual([true])
    expect(nested.warnings).toEqual([])
  })

  test("the root's deviation is not stale when only the nested project matches it", () => {
    const { repo } = tree(`[deviations]\n${deviation}`)
    expect(verifyRepo(repo, files(), repo).warnings).toEqual([])
  })

  test("a nested canon.toml's own declaration answers for the rule", () => {
    const { repo, frontend } = tree(
      `[deviations]\n${deviation}`,
      `[deviations]\n${deviation.replace('generated per build', 'vendored copy')}\n`,
    )
    const vcs = verifyRepo(frontend, files(), repo).deviations.filter(
      (d) => d.id === 'ts-biomejs-biome-00001',
    )
    expect(vcs.map((d) => d.declared)).toEqual([true])
    expect(verifyRepo(repo, files(), repo).warnings).toEqual([])
  })

  test('a root deviation no project matches still warns', () => {
    const { repo } = tree('[deviations]\n"ts-biomejs-biome-00099" = "unrelated"\n')
    expect(verifyRepo(repo, files(), repo).warnings).toEqual([
      'declared deviation ts-biomejs-biome-00099 matches nothing',
    ])
  })
})

describe('verify --repo', () => {
  test('verifies the repository the flag names, not the working directory', () => {
    const repo = trackedRepo({
      'package.json': JSON.stringify({ name: 'x', devDependencies: TOOLS }),
      'tsconfig.json': SLOPPY,
    })
    const { status, stdout } = runCanon(['verify', '--repo', repo], tmpdir())
    expect(stdout).toContain(repo)
    expect(status).toBe(1)
  })
})

describe('entry checks', () => {
  const entryFile = (check: string) => {
    const [base] = loadTree(join(import.meta.dir, '..'), TREE_ROOTS)
    if (base === undefined) {
      throw new Error('canon tree is empty')
    }
    const [entry] = base.entries
    if (entry === undefined) {
      throw new Error('canon tree has no entries')
    }
    return {
      ...base,
      path: join(base.root, '__patterns', 'x.md'),
      entries: [{ ...entry, keys: [], forbids: [], supersedes: [], check }],
    }
  }

  test.each(['constructor', '__proto__', 'workflow-timeout'])(
    'an unknown check name %s is a finding, never a throw or a silent pass',
    (name) => {
      const repo = trackedRepo({ 'package.json': '{"name":"x"}', 'tsconfig.json': '{}' })
      const report = verifyRepo(repo, [entryFile(name)])
      expect(
        report.deviations.some((d) => d.key === 'gate' && d.detail.includes('unknown check')),
      ).toBe(true)
    },
  )
})

const settings = (): EntryFile => {
  const files = loadTree(join(import.meta.dir, '..'), TREE_ROOTS)
  const file = files.find((f) => f.path.endsWith('__patterns/repo-settings.md'))
  if (file === undefined) {
    throw new Error('canon tree has no repo-settings entry')
  }
  return file
}

describe('a shared CI workflow artifact', () => {
  test.each([
    ['dependency-review.yml', '00004'],
    ['scorecard.yml', '00005'],
  ])('%s binds only a repository that holds it, whatever its action pins', (file, id) => {
    const text = readFileSync(
      join(import.meta.dir, '..', '__patterns', 'repo-settings', file),
      'utf8',
    )
    const found = (files: Record<string, string>) =>
      verifyRepo(trackedRepo(files), [settings()]).deviations.filter(
        (d) => d.id === `patterns-repo-settings-${id}`,
      )
    const path = `.github/workflows/${file}`
    expect(found({ 'package.json': '{}' })).toEqual([])
    expect(found({ [path]: text.replace(/@[0-9a-f]{40}/gu, '@0000') })).toEqual([])
    expect(
      found({ [path]: text.replace('permissions: {}', 'permissions: write-all') }),
    ).not.toEqual([])
  })
})

describe('a workflow artifact binds the file GitHub reads', () => {
  /** Canon's CodeQL template, as a repository would hold it. */
  const template = (): string =>
    readFileSync(join(import.meta.dir, '..', '__patterns', 'repo-settings', 'codeql.yml'), 'utf8')

  const codeqlDeviations = (workflow: string) => {
    const repo = trackedRepo({ '.github/workflows/codeql.yml': workflow })
    return verifyRepo(repo, [settings()]).deviations.filter(
      (d) => d.id === 'patterns-repo-settings-00001',
    )
  }

  test('a workflow under .github/workflows is the file its keys judge', () => {
    const workflow = '.github/workflows/codeql.yml'
    const repo = trackedRepo({ [workflow]: 'name: Something-else\n' })
    const report = verifyRepo(repo, [settings()])
    expect(report.configPaths).toContain(join(repo, workflow))
    expect(report.deviations.some((d) => d.key === 'name')).toBe(true)
  })

  test('a workflow name the artifact states is no deviation', () => {
    const repo = trackedRepo({ '.github/workflows/codeql.yml': 'name: CodeQL\n' })
    const report = verifyRepo(repo, [settings()])
    expect(report.deviations.some((d) => d.key === 'name')).toBe(false)
  })

  test('a staggered cron, the repository languages and an extra job are its own', () => {
    const variant = template()
      .replace('cron: "42 20 * * 0"', 'cron: "17 12 * * 2"')
      .replace(
        '          - language: go\n            build-mode: autobuild\n',
        '          - language: javascript-typescript\n            build-mode: none\n',
      )
      .concat(
        '\n  all-checks:\n    if: always()\n    needs: [analyze]\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo ok\n',
      )
    expect(codeqlDeviations(variant)).toEqual([])
  })

  test('a template with no concurrency group is a deviation', () => {
    const variant = template().replace(
      /concurrency:\n {2}group: .*\n {2}cancel-in-progress: true\n/u,
      '',
    )
    expect(variant).not.toContain('concurrency:')
    expect(codeqlDeviations(variant).map((d) => d.key)).toEqual(['concurrency'])
  })

  test('a language built when the entry extracts it without a build is a deviation', () => {
    const variant = template().replace(
      '          - language: go\n            build-mode: autobuild\n',
      '          - language: csharp\n            build-mode: manual\n',
    )
    const [deviation] = codeqlDeviations(variant)
    expect(deviation?.key).toBe('jobs')
    expect(deviation?.detail).toContain('csharp with manual, not none')
  })

  test("C# built manually by the job's own run step is accepted", () => {
    const variant = template()
      .replace(
        '          - language: go\n            build-mode: autobuild\n',
        '          - language: csharp\n            build-mode: manual\n',
      )
      .replace(/( {6}- name: Analyze)/u, '      - run: dotnet build\n$1')
    expect(variant).toContain('run: dotnet build')
    expect(codeqlDeviations(variant)).toEqual([])
  })

  test('a schedule with no cron at all is a deviation', () => {
    const variant = template().replace('  schedule:\n    - cron: "42 20 * * 0"\n', '')
    expect(codeqlDeviations(variant).map((d) => d.key)).toContain('on')
  })

  test('a CodeQL push trigger is a deviation', () => {
    const variant = template().replace('on:\n', 'on:\n  push:\n    branches: [main]\n')
    expect(codeqlDeviations(variant).map((d) => d.key)).toEqual(['on'])
  })

  describe('the release entry', () => {
    const release = (): EntryFile => {
      const files = loadTree(join(import.meta.dir, '..'), TREE_ROOTS)
      const file = files.find((f) => f.path.endsWith('__patterns/release.md'))
      if (file === undefined) {
        throw new Error('canon tree has no release entry')
      }
      return file
    }

    const releaseDeviations = (workflow: string) => {
      const repo = trackedRepo({ '.github/workflows/release.yml': workflow })
      return verifyRepo(repo, [release()]).deviations.filter(
        (d) => d.id === 'patterns-release-00003',
      )
    }

    /** The template's jobs renamed and restructured, as a repository publishing npm holds it. */
    const split = `name: Release
on:
  push:
    tags: ["v*"]
concurrency:
  group: release-\${{ github.ref }}
  cancel-in-progress: false
permissions: {}
jobs:
  gate:
    uses: ./.github/workflows/ci.yml
  publish:
    needs: gate
    runs-on: ubuntu-latest
    permissions:
      contents: read
      id-token: write
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
`

    test('a renamed build job that signs without contents: write is its own shape', () => {
      expect(releaseDeviations(split)).toEqual([])
    })

    test("a job that only calls the org's reusable release workflow conforms", () => {
      const caller = `name: Release
on:
  push:
    tags: ["v*"]
permissions: {}
jobs:
  release:
    permissions:
      contents: write
      id-token: write
      attestations: write
    uses: Rethunk-Tech/gh-actions/.github/workflows/release.yml@v1
`
      const repo = trackedRepo({ '.github/workflows/release.yml': caller })
      const ids = verifyRepo(repo, [release()]).deviations.filter((d) =>
        d.id.startsWith('patterns-release-0000'),
      )
      expect(ids.filter((d) => d.key === 'jobs' || d.key.startsWith('jobs.'))).toEqual([])
    })

    test('a caller of another operator org release workflow conforms', () => {
      const caller = `name: Release
on:
  push:
    tags: ["v*"]
permissions: {}
jobs:
  release:
    permissions:
      contents: write
      id-token: write
      attestations: write
    uses: Totative/.github/.github/workflows/release-source.yml@v1
`
      const repo = trackedRepo({ '.github/workflows/release.yml': caller })
      const ids = verifyRepo(repo, [release()]).deviations.filter((d) =>
        d.id.startsWith('patterns-release-0000'),
      )
      expect(ids.filter((d) => d.key === 'jobs' || d.key.startsWith('jobs.'))).toEqual([])
    })

    test('a caller of any owner, case, or release-*-*.yml name defers; a local callee is judged', () => {
      const caller = (uses: string): string => `name: Release
on:
  push:
    tags: ["v*"]
permissions: {}
jobs:
  release:
    permissions:
      contents: write
      id-token: write
      attestations: write
    uses: ${uses}
`
      const jobFindings = (files: Record<string, string>) =>
        verifyRepo(trackedRepo(files), [release()]).deviations.filter(
          (d) =>
            d.id.startsWith('patterns-release-0000') &&
            (d.key === 'jobs' || d.key.startsWith('jobs.')),
        )
      for (const uses of [
        'Acme-Corp/ci/.github/workflows/release.yml@v1',
        'rethunk-tech/gh-actions/.github/workflows/RELEASE.yml@v1',
        'Rethunk-Tech/gh-actions/.github/workflows/release-go-lib.yml@v1',
      ]) {
        expect(jobFindings({ '.github/workflows/release.yml': caller(uses) })).toEqual([])
      }
      const callee = (steps: string): string => `on: workflow_call
jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
${steps}`
      const local = caller('./.github/workflows/_release.yml').replace(
        'contents: write',
        'contents: read',
      )
      const good = callee(
        '      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1\n        with:\n          fetch-depth: 0\n      - run: gh release create "$TAG"\n',
      )
      expect(
        jobFindings({
          '.github/workflows/release.yml': local,
          '.github/workflows/_release.yml': good,
        }),
      ).toEqual([])
      expect(
        jobFindings({
          '.github/workflows/release.yml': local,
          '.github/workflows/_release.yml': callee('      - run: echo hi\n'),
        }).length,
      ).toBeGreaterThan(0)
    })

    test('a job that signs and also holds contents: write is a deviation', () => {
      const variant = split.replace(
        '      id-token: write\n',
        '      id-token: write\n      contents: write\n',
      )
      const [deviation] = releaseDeviations(variant)
      expect(deviation?.key).toBe('jobs.build.permissions')
      expect(deviation?.detail).toContain('signs and holds contents: write')
    })
  })
})

describe('a cross-file key is judged where it lands', () => {
  test('the entry binds by the file it names, not the file that holds it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'canon-test-'))
    scratchDirs.push(dir)
    mkdirSync(join(dir, 'ts', 'typescript'), { recursive: true })
    mkdirSync(join(dir, '__patterns'), { recursive: true })
    writeFileSync(
      join(dir, 'ts', 'typescript', 'tsconfig.json'),
      '{"compilerOptions":{"strict":true}}',
    )
    writeFileSync(join(dir, 'ts', 'typescript.md'), '---\nused-by: Rethunk-Tech/canon\n---\n')
    writeFileSync(
      join(dir, '__patterns', 'x.md'),
      [
        '---\nused-by: Rethunk-Tech/canon\n---\n',
        '### canon patterns-x-00001',
        '**Rule.** Strict.',
        '**Why.** Yes.',
        '**Instead of.** No.',
        'key: ts/typescript.md:tsconfig.json#compilerOptions.strict',
        'severity: required',
      ].join('\n'),
    )
    const files = loadTree(dir, ['ts', '__patterns'])
    const ids = (repo: string) =>
      verifyRepo(repo, files)
        .deviations.filter((d) => d.id === 'patterns-x-00001')
        .map((d) => d.key)
    const base = { 'package.json': JSON.stringify({ name: 'x', devDependencies: TOOLS }) }
    expect(ids(trackedRepo({ ...base, 'tsconfig.json': SLOPPY }))).toEqual([
      'compilerOptions.strict',
    ])
    expect(
      ids(trackedRepo({ ...base, 'tsconfig.json': '{"compilerOptions":{"strict":true}}' })),
    ).toEqual([])
  })
})

describe('resolveChain', () => {
  test('a parent two siblings share is read for both branches', () => {
    const dir = mkdtempSync(join(tmpdir(), 'canon-test-'))
    scratchDirs.push(dir)
    const write = (name: string, body: object): void =>
      writeFileSync(join(dir, name), JSON.stringify(body))
    write('d.json', { compilerOptions: { strict: true } })
    write('b.json', { extends: './d.json', compilerOptions: { strict: false } })
    write('c.json', { extends: './d.json', compilerOptions: { noEmit: true } })
    write('tsconfig.json', { extends: ['./b.json', './c.json'] })
    expect(resolveChain(join(dir, 'tsconfig.json'), dir).compilerOptions).toEqual({
      strict: true,
      noEmit: true,
    })
  })
})

describe('an unreadable config is reported once per entry', () => {
  test('whether the keys name it directly or through other files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'canon-test-'))
    scratchDirs.push(dir)
    const own = 'used-by: x/y'
    for (const [name, body] of [
      ['zed', 'a'],
      ['zed2', 'b'],
      ['zed3', 'c'],
    ] as const) {
      mkdirSync(join(dir, 'ts', name), { recursive: true })
      writeFileSync(join(dir, 'ts', name, 'zed.config.ts'), `export default { ${body}: 1 }`)
      writeFileSync(join(dir, 'ts', `${name}.md`), `---\n${own}\n---\n`)
    }
    writeFileSync(
      join(dir, 'ts', 'zed.md'),
      [
        `---\n${own}\n---\n\n# zed\n`,
        '### canon ov-zed-00001\n',
        '**Rule.** One.',
        '**Why.** Why.',
        '**Instead of.** Nope.',
        'key: zed.config.ts#a',
        'key: ts/zed2.md:zed.config.ts#b',
        'key: ts/zed3.md:zed.config.ts#c',
        'severity: required',
      ].join('\n'),
    )
    const repo = trackedRepo({
      'package.json': JSON.stringify({
        name: 'x',
        devDependencies: { ...TOOLS, zed: '1', zed2: '1', zed3: '1' },
      }),
      'zed.config.ts': 'import x from "./x"; export default x()',
    })
    const found = verifyRepo(repo, loadTree(dir, ['ts'])).deviations.filter(
      (d) => d.id === 'ov-zed-00001',
    )
    expect(found.map((d) => d.detail.startsWith('unreadable'))).toEqual([true])
  })
})

describe('verify against the real tree: cli context, workspace roots and unreadable configs', () => {
  const real = () => loadTree(join(import.meta.dir, '..'), TREE_ROOTS)
  const idsOf = (repo: string, id: string) =>
    verifyRepo(repo, real())
      .deviations.filter((d) => d.id === id)
      .map((d) => d.key)

  test('a cli program that turns noNodejsModules off at the top level meets the cli context', () => {
    const pkg = JSON.stringify({
      name: 'x',
      private: true,
      bin: { x: './src/cli.ts' },
      devDependencies: { '@biomejs/biome': '2.6.11' },
    })
    const off = (rules: object) => JSON.stringify({ linter: { rules } })
    const id = 'ts-context-cli-biomejs-biome-00001'
    const withOff = trackedRepo({
      'package.json': pkg,
      'biome.jsonc': off({ correctness: { noNodejsModules: 'off' } }),
    })
    expect(idsOf(withOff, id)).toEqual([])
    const without = trackedRepo({ 'package.json': pkg, 'biome.jsonc': off({}) })
    expect(idsOf(without, id)).not.toEqual([])
  })

  const Clippy = [
    'needless_pass_by_ref_mut',
    'assigning_clones',
    'redundant_clone',
    'format_push_string',
    'cast_precision_loss',
    'cast_possible_truncation',
    'cast_possible_wrap',
    'cast_sign_loss',
    'doc_markdown',
    'map_unwrap_or',
    'missing_const_for_fn',
    'use_self',
  ]
  const workspaceLints = `[workspace.lints.clippy]\n${Clippy.map((l) => `${l} = "deny"\n`).join('')}`

  test('a root package that is its own workspace reads its own workspace lints', () => {
    const repo = trackedRepo({
      'Cargo.toml': `[package]\nname = "r"\n[lints]\nworkspace = true\n[workspace]\nmembers = []\n${workspaceLints}`,
    })
    expect(idsOf(repo, 'rust-cargo-00001')).toEqual([])
  })

  test('a virtual workspace root has no package-level finding', () => {
    const repo = trackedRepo({
      'Cargo.toml': `[workspace]\nmembers = ["crates/*"]\n${workspaceLints}`,
      'crates/a/Cargo.toml': '[package]\nname = "a"\n[lints]\nworkspace = true\n',
    })
    expect(idsOf(repo, 'rust-cargo-00001')).toEqual([])
  })

  test('an unreadable config reached by several keys of one entry is reported once', () => {
    const dir = mkdtempSync(join(tmpdir(), 'canon-test-'))
    scratchDirs.push(dir)
    const tsDir = join(import.meta.dir, '..', 'ts')
    mkdirSync(join(dir, 'ts'), { recursive: true })
    mkdirSync(join(dir, '__patterns'), { recursive: true })
    for (const f of ['next.md', 'next.config.ts']) {
      writeFileSync(join(dir, 'ts', f), readFileSync(join(tsDir, f), 'utf8'))
    }
    writeFileSync(
      join(dir, '__patterns', 'x.md'),
      [
        '---\nused-by: Rethunk-Tech/canon\n---\n',
        '### canon patterns-x-00001',
        '**Rule.** Both.',
        '**Why.** Yes.',
        '**Instead of.** No.',
        'key: ts/next.md:next.config.ts#poweredByHeader',
        'key: ts/next.md:next.config.ts#reactCompiler',
        'severity: required',
      ].join('\n'),
    )
    const repo = trackedRepo({
      'package.json': JSON.stringify({ name: 'x', dependencies: { next: '16.3.0' } }),
      'next.config.ts': 'export const nothing = 1\n',
    })
    const found = verifyRepo(repo, loadTree(dir, ['ts', '__patterns'])).deviations.filter(
      (d) => d.id === 'patterns-x-00001',
    )
    expect(found.map((d) => d.detail)).toEqual([expect.stringContaining('unreadable')])
  })
})

describe('the extends chain a consumer resolves', () => {
  test('a repository that extends a shared base is judged on the whole chain', () => {
    const repo = trackedRepo({
      'package.json': JSON.stringify({ name: 'x', devDependencies: TOOLS }),
      'biome.jsonc': '{"extends":["./base.jsonc"]}',
      'base.jsonc': '{"extends":["@rethunk/canon/ts/@biomejs/biome.jsonc"]}',
    })
    const [program] = programsFor(repo, 'biome.jsonc')
    expect(program?.config.extends).toEqual([
      './base.jsonc',
      join(repo, 'base.jsonc'),
      '@rethunk/canon/ts/@biomejs/biome.jsonc',
    ])
  })
})
