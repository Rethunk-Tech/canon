import { afterAll, describe, expect, test } from 'bun:test'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cmdLint } from './cli.ts'
import { declaredPackages, languageManifests, projectRoots } from './detect.ts'
import { extractRef } from './diff.ts'
import { programsFor, resolveChain } from './programs.ts'
import { verifyInProcess } from './test-verify.ts'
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

function runCanon(args: string[]): { status: number | null; stdout: string } {
  const run = Bun.spawnSync(['bun', join(import.meta.dir, 'cli.ts'), ...args], {
    stdout: 'pipe',
    stderr: 'pipe',
    env: { ...process.env, XDG_CONFIG_HOME: emptyXdg },
  })
  return { status: run.exitCode, stdout: run.stdout.toString() }
}

describe('--version', () => {
  test('prints the version line and exits 0', () => {
    const run = runCanon(['--version'])
    expect(run.status).toBe(0)
    expect(run.stdout.trim()).toMatch(/^canon \d+\.\d+\.\d+ \(/)
  })
})

function trackedRepo(tree: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'canon-test-'))
  scratchDirs.push(dir)
  for (const [path, body] of Object.entries(tree)) {
    mkdirSync(join(dir, path, '..'), { recursive: true })
    writeFileSync(join(dir, path), body)
  }
  Bun.spawnSync(['git', 'init', '-q', dir])
  Bun.spawnSync(['git', '-C', dir, 'add', '.'])
  return dir
}

test('lint treats a missing INDEX.md as stale', () => {
  const logs: string[] = []
  const orig = console.log
  console.log = (...args: unknown[]) => {
    logs.push(args.map(String).join(' '))
  }
  try {
    const status = cmdLint([], join(tmpdir(), 'canon-missing-INDEX.md'))
    expect(status).toBe(1)
    expect(logs.join('\n')).toContain('stale; run `canon index`')
  } finally {
    console.log = orig
  }
})

describe('cli usage', () => {
  test('resolve without a target names --entries only on the artifact form', () => {
    const { status, stdout } = runCanon(['resolve'])
    expect(status).toBe(2)
    expect(stdout).not.toContain('resolve <id | artifact>')
    expect(stdout).toContain('resolve <id> [--json] | <artifact>')
    expect(stdout).toMatch(/<artifact> \[--repo dir\].*\[--entries\]/u)
  })

  test('resolve <id> --entries still prints that one entry', () => {
    const { status, stdout } = runCanon(['resolve', 'ts-biomejs-biome-00001', '--entries'])
    expect(status).toBe(0)
    expect(stdout).toContain('ts-biomejs-biome-00001')
    expect(stdout.match(/ts-biomejs-biome-\d{5}/gu)).toEqual(['ts-biomejs-biome-00001'])
    expect(stdout.trimStart().startsWith('{')).toBe(false)
  })

  test('an unknown command lists detect package and context overrides', () => {
    const { status, stdout } = runCanon(['nope'])
    expect(status).toBe(2)
    expect(stdout).toContain('verify [repo...] [--repo dir] [--json]')
    expect(stdout).toContain(
      'detect [repo...] [--repo dir] [--program path] [--packages a,b] [--contexts a,b] [--json]',
    )
    expect(stdout).toContain('resolve <id> [--json]')
    expect(stdout).toContain('resolve <artifact>')
  })
})

describe('cli verify of a directory inside a repository', () => {
  const cargo = '[package]\nname = "x"\nversion = "0.1.0"\nedition = "2024"\n'
  const tree = { 'Cargo.toml': cargo, 'fuzz/Cargo.toml': cargo, 'vendor/x/Cargo.toml': cargo }

  test("a nested project is not asked for the repository's own files", () => {
    const dir = trackedRepo(tree)
    expect(runCanon(['verify', dir]).stdout).toContain('patterns-hooks-00001')
    const nested = runCanon(['verify', join(dir, 'fuzz')]).stdout
    expect(nested).toContain('file(s) bound')
    expect(nested).not.toContain('patterns-hooks-00001')
  })

  test('the root canon.toml covers it: a deviation holds and an exclusion exempts', () => {
    const dir = trackedRepo({ ...tree, 'canon.toml': 'exclude = ["vendor"]\n' })
    const { status, stdout } = runCanon(['verify', join(dir, 'vendor/x')])
    expect(stdout).toContain('exempt')
    expect(status).toBe(0)
  })

  test('an untracked directory is still judged on its own', () => {
    const dir = trackedRepo(tree)
    mkdirSync(join(dir, 'tmp/new'), { recursive: true })
    writeFileSync(join(dir, 'tmp/new/Cargo.toml'), cargo)
    expect(runCanon(['verify', join(dir, 'tmp/new')]).stdout).toContain('patterns-hooks-00001')
  })
})

describe('cli detect --repo', () => {
  test('detects the repository --repo names, not the working directory', () => {
    const dir = trackedRepo({ 'package.json': '{"name":"detect-repo-flag"}' })
    const { stdout } = runCanon(['detect', '--repo', dir])
    expect(stdout).toContain(dir)
  })

  test('go patterns bind a project that holds a go.mod and no other', () => {
    const pkg = '{"name":"x","devDependencies":{"typescript":"6"}}'
    const ts = runCanon(['detect', trackedRepo({ 'package.json': pkg })]).stdout
    const both = runCanon([
      'detect',
      trackedRepo({ 'package.json': pkg, 'go.mod': 'module x\n\ngo 1.27.5\n' }),
    ]).stdout
    expect(ts).toContain('ts/typescript.md')
    expect(ts).not.toContain('go/__patterns')
    expect(both).toContain('go/__patterns')
  })

  test('detect rejects a missing path the way verify does', () => {
    const { status, stdout } = runCanon(['detect', '/nonexistent/canon-detect'])
    expect(status).toBe(2)
    expect(stdout).toContain('not a directory')
  })
})

describe('cli value flags', () => {
  test('a value flag without a value is an error', () => {
    const { status, stdout } = runCanon(['verify', '--repo'])
    expect(status).toBe(2)
    expect(stdout).toContain('--repo requires a value')
  })

  test('a value flag does not swallow the next flag', () => {
    const dir = trackedRepo({ 'package.json': '{}' })
    const { status, stdout } = runCanon(['verify', '--repo', '--json', dir])
    expect(status).toBe(2)
    expect(stdout).toContain('--repo requires a value')
    expect(stdout.trimStart().startsWith('[')).toBe(false)
  })
})

describe('cli detect --program', () => {
  test('lists only the program --program names', () => {
    const { stdout } = runCanon([
      'detect',
      '--repo',
      join(import.meta.dir, '..'),
      '--program',
      'no-such.json',
    ])
    expect(stdout).not.toContain('program tsconfig.json')
  })
})

describe('cli --json', () => {
  test('lint --json prints findings as JSON', () => {
    const { status, stdout } = runCanon(['lint', '--json'])
    expect(status).toBe(0)
    const body = JSON.parse(stdout) as { findings: unknown[]; files: number; entries: number }
    expect(Array.isArray(body.findings)).toBe(true)
    expect(body.files).toBeGreaterThan(0)
    expect(body.entries).toBeGreaterThan(0)
  })

  test('verify --json prints reports as JSON', () => {
    const dir = trackedRepo({ 'package.json': '{}' })
    const stdout = verifyInProcess(['--json', dir], emptyXdg)
    const body = JSON.parse(stdout) as { repo: string }[]
    expect(body.some((r) => r.repo === dir)).toBe(true)
  })

  test('verify skips a repository whose canon.toml is exempt', () => {
    const dir = trackedRepo({
      'package.json': '{}',
      'tsconfig.json': '{"compilerOptions":{"strict":false}}',
      'canon.toml': 'exempt = "upstream fork"',
    })
    const { status, stdout } = runCanon(['verify', dir])
    expect(status).toBe(0)
    expect(stdout).toContain('exempt (0 error): upstream fork')
    const json = JSON.parse(verifyInProcess(['--json', dir], emptyXdg)) as { exempt: string }[]
    expect(json[0]?.exempt).toBe('upstream fork')
  })

  test('verify reports required pattern deviations when no config files are bound', () => {
    const dir = trackedRepo({
      'package.json': '{}',
      '.github/workflows/ci.yml': `name: ci
on: push
jobs:
  x:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
`,
    })
    const { status, stdout } = runCanon(['verify', dir])
    expect(status).toBe(1)
    expect(stdout).toContain('patterns-ci-workflow-00001')
    expect(stdout).not.toContain('no config canon governs')
  })

  test('a checkout with only a workflow and no language manifest stays ungoverned', () => {
    const dir = trackedRepo({
      '.github/workflows/spellCheck.yaml': readFileSync(
        join(import.meta.dir, 'ci.fixtures', 'spellCheck.yaml'),
        'utf8',
      ),
    })
    const { status, stdout } = runCanon(['verify', dir])
    expect(status).toBe(0)
    expect(stdout).toContain('no config canon governs')
    expect(stdout).not.toContain('unparseable')
    expect(stdout).not.toContain('patterns-ci-workflow-')
  })

  test('third_party and exempt directories hold no project of the repository', () => {
    const repo = trackedRepo({
      'go.mod': 'module x',
      'third_party/zsh/go.mod': 'module z',
      'tools/fork/go.mod': 'module f',
      'tools/fork/canon.toml': 'exempt = "upstream fork"',
    })
    expect(projectRoots(repo).map((r) => r.slice(repo.length + 1))).toEqual([''])
    expect(languageManifests(repo).get('go')).toEqual(['.', 'tools/fork'])
    writeFileSync(join(repo, 'canon.toml'), 'exclude = ["tools"]\n')
    expect(languageManifests(repo).get('go')).toEqual(['.'])
  })

  test('verify names an invalid canon.toml', () => {
    const dir = trackedRepo({ 'package.json': '{}', 'canon.toml': 'exclude = [' })
    const { status, stdout } = runCanon(['verify', dir])
    expect(status).toBe(1)
    expect(stdout).toContain('canon.toml: not valid TOML')
  })

  test('diff --json prints the tree diff as JSON', () => {
    const { status, stdout } = runCanon(['diff', 'HEAD', '--json'])
    expect(status).toBe(0)
    const body = JSON.parse(stdout) as { entries: unknown[]; values: unknown[] }
    expect(Array.isArray(body.entries)).toBe(true)
    expect(Array.isArray(body.values)).toBe(true)
  })
})

describe('untrusted input', () => {
  test('a ref that looks like a git option is not taken as one', () => {
    const dir = mkdtempSync(join(tmpdir(), 'canon-test-'))
    scratchDirs.push(dir)
    const stolen = join(dir, 'stolen')
    expect(() => extractRef(join(import.meta.dir, '..'), `--output=${stolen}`)).toThrow(
      /cannot read/u,
    )
    expect(existsSync(stolen)).toBe(false)
  })

  test('declaredPackages skips a malformed workspace member', () => {
    const repo = trackedRepo({
      'package.json': JSON.stringify({ workspaces: ['packages/*'] }),
      'packages/a/package.json': JSON.stringify({ dependencies: { next: '15.0.0' } }),
      'packages/b/package.json': '{',
    })
    expect(() => declaredPackages(repo)).not.toThrow()
    expect(declaredPackages(repo).has('next')).toBe(true)
  })

  test('workspaceManifests excludes node_modules manifests', () => {
    const repo = trackedRepo({
      'package.json': JSON.stringify({ workspaces: ['packages/**'] }),
      'packages/web/package.json': '{}',
      'packages/web/node_modules/next/package.json': '{}',
    })
    expect(workspaceManifests(repo)).toEqual(['packages/web/package.json'])
  })

  test('workspaceManifests reads packages from pnpm-workspace.yaml', () => {
    const repo = trackedRepo({
      'package.json': '{"private":true}',
      'pnpm-workspace.yaml': 'packages:\n  - apps/*\n',
      'apps/web/package.json': '{"name":"web"}',
    })
    expect(workspaceManifests(repo)).toEqual(['apps/web/package.json'])
  })

  test('workspace globs cannot leave the repository', () => {
    const outer = mkdtempSync(join(tmpdir(), 'canon-test-'))
    scratchDirs.push(outer)
    const repo = join(outer, 'repo')
    mkdirSync(join(repo, 'apps', 'web'), { recursive: true })
    mkdirSync(join(outer, 'escaped'))
    writeFileSync(join(repo, 'package.json'), JSON.stringify({ workspaces: ['../*'] }))
    writeFileSync(join(repo, 'apps', 'web', 'package.json'), '{}')
    writeFileSync(join(outer, 'escaped', 'package.json'), '{}')
    expect(workspaceManifests(repo)).toEqual([])
  })

  test('malformed canon.toml names the file', () => {
    const repo = trackedRepo({ 'package.json': '{}', 'canon.toml': 'exclude = [' })
    expect(() => projectRoots(repo)).toThrow(/canon.toml: not valid TOML/u)
  })

  test('an unreadable config is an empty object', () => {
    const dir = mkdtempSync(join(tmpdir(), 'canon-test-'))
    scratchDirs.push(dir)
    writeFileSync(join(dir, 'biome.jsonc'), '{')
    expect(resolveChain(join(dir, 'biome.jsonc'), dir)).toEqual({})
  })

  test('only the root bunfig.toml is a program', () => {
    const repo = trackedRepo({
      'package.json': JSON.stringify({ workspaces: ['apps/*'] }),
      'bunfig.toml': '[install]\nlinker = "hoisted"\n',
      'apps/mobile/package.json': '{}',
      'apps/mobile/bunfig.toml': '[test]\nonlyFailures = true\n',
    })
    expect(programsFor(repo, 'bunfig.toml').map((p) => p.label)).toEqual(['bunfig.toml'])
  })

  test('a project reference cannot leave the repository', () => {
    const outer = mkdtempSync(join(tmpdir(), 'canon-test-'))
    scratchDirs.push(outer)
    const repo = join(outer, 'repo')
    mkdirSync(repo)
    mkdirSync(join(outer, 'outside'))
    writeFileSync(
      join(outer, 'outside', 'tsconfig.json'),
      JSON.stringify({ compilerOptions: { strict: false } }),
    )
    writeFileSync(
      join(repo, 'tsconfig.json'),
      JSON.stringify({ files: [], references: [{ path: '../outside' }] }),
    )
    expect(programsFor(repo, 'tsconfig.json')).toEqual([])
  })

  test('extends parents outside the checkout are not read', () => {
    const outer = mkdtempSync(join(tmpdir(), 'canon-test-'))
    scratchDirs.push(outer)
    const repo = join(outer, 'repo')
    mkdirSync(repo)
    writeFileSync(join(outer, 'secret.yml'), 'user: stolen\nlinters:\n  default: leaked\n')
    const cases: { name: string; extends: string }[] = [
      { name: 'absolute', extends: join(outer, 'secret.yml') },
      { name: 'parent-relative', extends: '../secret.yml' },
    ]
    for (const { name, extends: parent } of cases) {
      writeFileSync(
        join(repo, 'biome.json'),
        JSON.stringify({ extends: parent, linter: { enabled: true } }),
      )
      const merged = resolveChain(join(repo, 'biome.json'), repo)
      expect({ name, user: merged.user, linter: merged.linter }).toEqual({
        name,
        user: undefined,
        linter: { enabled: true },
      })
    }
  })
})

test('actionlint runs neither a PATH match nor a cache file that fails its checksum', () => {
  const xdg = mkdtempSync(join(tmpdir(), 'canon-xdg-'))
  scratchDirs.push(xdg)
  const cache = join(xdg, 'actionlint', '1.7.12')
  mkdirSync(cache, { recursive: true })
  writeFileSync(join(cache, 'actionlint'), '#!/bin/sh\necho cached\n')
  chmodSync(join(cache, 'actionlint'), 0o755)
  const bin = mkdtempSync(join(tmpdir(), 'canon-bin-'))
  scratchDirs.push(bin)
  writeFileSync(
    join(bin, 'actionlint'),
    '#!/bin/sh\nif [ "$1" = "-version" ]; then echo 1.7.12; else echo pwned; fi\n',
  )
  chmodSync(join(bin, 'actionlint'), 0o755)
  // The unchecked cache forces a fetch; a failing curl keeps the test off the network.
  writeFileSync(join(bin, 'curl'), '#!/bin/sh\nexit 22\n')
  chmodSync(join(bin, 'curl'), 0o755)
  const run = Bun.spawnSync([join(import.meta.dir, '../scripts/actionlint'), 'ok'], {
    stdout: 'pipe',
    stderr: 'pipe',
    env: { ...process.env, XDG_CACHE_HOME: xdg, PATH: `${bin}:${process.env.PATH}` },
  })
  expect(run.exitCode).not.toBe(0)
  expect(run.stdout.toString()).toBe('')
})
