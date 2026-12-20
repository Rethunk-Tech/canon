import { afterAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { projectRoots } from './detect.ts'
import { atPath } from './jsonc.ts'
import { lintTree } from './lint.ts'
import { resolveRepo } from './resolve.ts'
import { type EntryFile, loadTree, TREE_ROOTS } from './tree.ts'
import { verifyRepo } from './verify.ts'

const scratch: string[] = []
afterAll(() => {
  for (const dir of scratch) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function write(tree: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'canon-rt-'))
  scratch.push(dir)
  for (const [path, body] of Object.entries(tree)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), body)
  }
  return dir
}

const root = join(import.meta.dir, '..')
const files = loadTree(root, TREE_ROOTS)
const TOOLS = { typescript: '7', '@biomejs/biome': '2.6.11' }
const manifest = (deps: Record<string, string>, more: object = {}): string =>
  JSON.stringify({ dependencies: deps, devDependencies: TOOLS, ...more })

/** Writes what `canon resolve` hands out for every program, then what verify still reports. */
function adoptAndVerify(
  tree: Record<string, string>,
  from: EntryFile[] = files,
  drop: (key: string) => boolean = () => false,
): string[] {
  const repo = write(tree)
  for (const artifact of ['tsconfig.json', 'biome.jsonc']) {
    for (const r of resolveRepo({ files: from, root }, repo, artifact)) {
      const config = JSON.stringify(r.resolved?.config, (key, value) =>
        drop(key) ? undefined : value,
      )
      writeFileSync(join(repo, r.project, r.program), config)
    }
  }
  Bun.spawnSync(['git', 'init', '-q', repo])
  Bun.spawnSync(['git', '-C', repo, 'add', '.'])
  return projectRoots(repo)
    .flatMap((project) => verifyRepo(project, from, repo).deviations)
    .filter((d) => !d.declared && d.key !== 'gate' && d.key !== 'extends')
    .map((d) => `${d.id} ${d.key}: ${d.detail}`)
}

const EXPO = { 'package.json': manifest({ expo: '55', react: '19' }) }

describe('what resolve hands out verifies clean', () => {
  test.each([
    ['expo', EXPO],
    ['i18n', { 'package.json': manifest({ '@lingui/core': '6', react: '19' }) }],
    ['next', { 'package.json': manifest({ next: '16', react: '19' }) }],
  ])('%s', (_name, tree) => {
    expect(adoptAndVerify(tree)).toEqual([])
  })

  test('an Expo member beside a root that declares @types/bun gets types without bun', () => {
    const tree = {
      'package.json': manifest(
        { '@types/bun': '1' },
        { private: true, workspaces: ['apps/*'], name: 'root' },
      ),
      'apps/mobile/package.json': JSON.stringify({
        dependencies: { expo: '55', '@types/bun': '1' },
      }),
      'apps/mobile/tsconfig.json': '{"compilerOptions": {}}',
    }
    const repo = write(tree)
    const mobile = resolveRepo({ files, root }, repo, 'tsconfig.json').find(
      (r) => r.program === 'apps/mobile/tsconfig.json',
    )
    expect(atPath(mobile?.resolved?.config, 'compilerOptions.types')).toEqual(['react'])
    expect(adoptAndVerify(tree)).toEqual([])
  })

  test('a Next.js repository without the og-image override or the AnchorSection exclusion is told', () => {
    const tree = {
      'package.json': manifest({ next: '16', react: '19' }),
      'src/og-image.tsx': '',
    }
    expect(adoptAndVerify(tree)).toEqual([])
    const ids = adoptAndVerify(
      tree,
      files,
      (key) => key === 'overrides' || key === 'useUniqueElementIds',
    ).map((line) => line.split(':')[0])
    expect(ids).toEqual([
      'ts-biomejs-biome-00056 linter.rules.correctness.useUniqueElementIds',
      'ts-next-biomejs-biome-00002 overrides.1',
    ])
  })

  test('the result does not depend on the order the tree was read in', () => {
    expect(adoptAndVerify(EXPO, [...files].reverse())).toEqual([])
  })
})

describe('resolve hands a config only to a project that would hold it', () => {
  const GoMod = 'module example.com/x\n\ngo 1.27.5\n'
  const resolved = (tree: Record<string, string>, artifact: string) =>
    resolveRepo({ files, root }, write(tree), artifact).filter((r) => r.resolved !== null)
  const canon = (args: string[]) => {
    const run = Bun.spawnSync(['bun', join(import.meta.dir, 'cli.ts'), ...args], {
      stdout: 'pipe',
      stderr: 'pipe',
    })
    return { status: run.exitCode, stdout: run.stdout.toString(), stderr: run.stderr.toString() }
  }

  test('the Expo bunfig binds on expo and a Bun lockfile, not on asking for it', () => {
    expect(resolved({ 'package.json': manifest({}), 'bun.lock': '' }, 'bunfig.toml')).toEqual([])
    const expo = { ...EXPO, 'bun.lock': '' }
    expect(resolved(expo, 'bunfig.toml')).toHaveLength(1)
    const repo = write({ ...expo, 'bunfig.toml': '[install]\nlinker = "isolated"\n' })
    expect(verifyRepo(repo, files).deviations.map((d) => d.id)).toContain('ts-expo-bun-00001')
  })

  test('a Go module is not handed a tsconfig, and the refusal goes to stderr', () => {
    const repo = write({ 'go.mod': GoMod })
    expect(resolveRepo({ files, root }, repo, 'tsconfig.json')).toEqual([])
    const run = canon(['resolve', 'tsconfig.json', '--repo', repo])
    expect([run.status, run.stdout]).toEqual([1, ''])
    expect(run.stderr).toContain('no artifact of that name binds a program here')
  })

  test('an empty file left by a shell redirect is a config the project does not hold yet', () => {
    const [only] = resolved({ 'package.json': manifest({}), 'tsconfig.json': '' }, 'tsconfig.json')
    expect(only?.present).toBe(false)
  })

  test('a config every project shares prints once, with no header', () => {
    const repo = write({ 'a/go.mod': GoMod, 'b/go.mod': GoMod })
    const { stdout } = canon(['resolve', '.gitleaks.toml', '--repo', repo])
    const [first = ''] = stdout.split('\n')
    expect(first.startsWith('//')).toBe(false)
    expect(stdout.split(first)).toHaveLength(2)
  })
})

describe('two files stating one key differently', () => {
  const entry = (id: string, more = ''): string =>
    `---\nused-by: Rethunk-Tech/canon\n---\n\n### canon ${id}\n**Rule.** r\n**Why.** w\n**Instead of.** i\nkey: biome.jsonc#a\n${more}severity: required\n`
  const conflicts = (bMore = ''): string[] => {
    const dir = write({
      'ts/a/biome.md': entry('ts-a-biome-00001'),
      'ts/a/biome.jsonc': '{"a": 1}',
      'ts/b/biome.md': entry('ts-b-biome-00001', bMore),
      'ts/b/biome.jsonc': '{"a": 2}',
      'ts/a/b/biome.md': entry('ts-a-b-biome-00001'),
      'ts/a/b/biome.jsonc': '{"a": 3}',
    })
    return lintTree(loadTree(dir, ['ts']))
      .map((f) => `${f.where}: ${f.message}`)
      .filter((m) => m.includes('differently'))
  }

  test('is a lint error only between paths neither of which contains the other', () => {
    expect(conflicts()).toEqual([
      'ts-a-biome-00001: states biome.jsonc#a differently from ts-b-biome-00001, and neither has supersedes-in-context for the other',
    ])
  })

  test('supersedes-in-context settles it', () => {
    expect(conflicts('supersedes-in-context: ts-a-biome-00001\n')).toEqual([])
  })
})
