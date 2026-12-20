import { afterAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CHECKS } from './gate.ts'
import { loadTree } from './tree.ts'
import { verifyRepo } from './verify.ts'

const tree = join(import.meta.dir, '..')
const files = loadTree(tree, ['ts'])
const dirs: string[] = []
afterAll(() => {
  for (const d of dirs) {
    rmSync(d, { recursive: true, force: true })
  }
})

function repo(tracked: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'canon-turbo-'))
  dirs.push(dir)
  for (const [path, body] of Object.entries(tracked)) {
    mkdirSync(join(dir, path, '..'), { recursive: true })
    writeFileSync(join(dir, path), body)
  }
  Bun.spawnSync(['git', 'init', '-q', dir])
  Bun.spawnSync(['git', '-C', dir, 'add', '.'])
  return dir
}

const turbo = (tasks: object): string => JSON.stringify({ tasks })
const manifest = (...deps: string[]): string =>
  JSON.stringify({
    private: true,
    devDependencies: Object.fromEntries(deps.map((d) => [d, '1.0.0'])),
  })

const found = (dir: string): string[] =>
  verifyRepo(dir, files)
    .deviations.filter((d) => !d.declared)
    .map((d) => `${d.id} ${d.detail ?? ''}`)

describe('turbo', () => {
  const ignored = CHECKS['turbo-cache-ignored'] ?? ((): string => 'missing')

  test('.turbo must be gitignored where turbo.json exists', () => {
    expect(ignored(repo({ 'turbo.json': '{}', '.gitignore': '.turbo\n' }))).toBeNull()
    expect(ignored(repo({ 'turbo.json': '{}' }))).toContain('.turbo')
    expect(ignored(repo({ 'package.json': '{}' }))).toBeNull()
  })

  test('turbo-cache-ignored skips a directory that is not a git checkout', () => {
    const dir = mkdtempSync(join(tmpdir(), 'canon-turbo-'))
    dirs.push(dir)
    writeFileSync(join(dir, 'turbo.json'), '{}')
    expect(ignored(dir)).toBeNull()
  })

  test('a workspace root needs turbo.json and a root script that runs turbo', () => {
    const check = CHECKS['workspace-turbo'] ?? ((): string => 'missing')
    const ws = (scripts: object): string =>
      JSON.stringify({ private: true, workspaces: ['packages/*'], scripts })
    const via = { test: 'turbo run test' }
    expect(check(repo({ 'package.json': ws(via), 'turbo.json': '{}' }))).toBeNull()
    expect(check(repo({ 'package.json': ws(via) }))).toContain('turbo.json')
    expect(check(repo({ 'package.json': ws({ test: 'bun test' }), 'turbo.json': '{}' }))).toContain(
      'turbo run',
    )
    expect(check(repo({ 'package.json': '{"private":true}' }))).toBeNull()
  })

  test('typecheck outputs must carry the tsbuildinfo glob, beside others', () => {
    const at = (outputs: string[]): string[] =>
      found(
        repo({
          'package.json': manifest('turbo'),
          'turbo.json': turbo({ typecheck: { outputs } }),
        }),
      ).filter((m) => m.startsWith('ts-turbo-00002'))
    expect(at(['*.tsbuildinfo'])).toEqual([])
    expect(at(['dist/**', '*.tsbuildinfo'])).toEqual([])
    expect(at([])).toHaveLength(1)
  })

  describe('a workspace package turbo.json', () => {
    const workspace = (rootOutputs: string[], pkg: object, script: string): string[] =>
      found(
        repo({
          'package.json': JSON.stringify({
            private: true,
            workspaces: ['apps/*'],
            devDependencies: { turbo: '1.0.0' },
          }),
          'turbo.json': turbo({ typecheck: { outputs: rootOutputs } }),
          'apps/gui/package.json': JSON.stringify({ name: 'gui', scripts: { typecheck: script } }),
          'apps/gui/turbo.json': JSON.stringify({ extends: ['//'], tasks: pkg }),
        }),
      ).filter((m) => m.startsWith('ts-turbo-00002'))

    test('inherits the root task outputs when it states none', () => {
      const pkg = { typecheck: { dependsOn: ['^build'] } }
      expect(workspace(['*.tsbuildinfo'], pkg, 'tsc --noEmit')).toEqual([])
      expect(workspace([], pkg, 'tsc --noEmit').length).toBeGreaterThan(0)
    })

    test('its own outputs replace the root ones', () => {
      expect(workspace(['*.tsbuildinfo'], { typecheck: { outputs: [] } }, 'tsc -b')).toHaveLength(1)
    })

    test('a typecheck script that runs no tsc is not asked for tsbuildinfo', () => {
      const go = 'go build -o /dev/null ./... && go vet ./...'
      expect(workspace(['*.tsbuildinfo'], { typecheck: { outputs: [] } }, go)).toEqual([])
      expect(workspace(['*.tsbuildinfo'], { typecheck: { outputs: [] } }, 'tsgo -b')).toHaveLength(
        1,
      )
    })
  })

  describe('the root turbo.json when the root script only delegates to turbo', () => {
    const rootFor = (packages: Record<string, { script: string; turbo?: object }>): string[] =>
      found(
        repo({
          'package.json': JSON.stringify({
            private: true,
            workspaces: ['apps/*'],
            devDependencies: { turbo: '1.0.0' },
            scripts: { typecheck: 'turbo run typecheck' },
          }),
          'turbo.json': turbo({ typecheck: { outputs: [] } }),
          ...Object.fromEntries(
            Object.entries(packages).flatMap(([name, { script, turbo: own }]) => [
              [
                `apps/${name}/package.json`,
                JSON.stringify({ name, scripts: { typecheck: script } }),
              ],
              ...(own === undefined ? [] : [[`apps/${name}/turbo.json`, JSON.stringify(own)]]),
            ]),
          ),
        }),
      ).filter((m) => m.startsWith('ts-turbo-00002'))
    const inherits = { extends: ['//'], tasks: { typecheck: { dependsOn: ['^build'] } } }
    const goOverride = { extends: ['//'], tasks: { typecheck: { outputs: [] } } }

    test('is owed when a package that inherits the task runs tsc', () => {
      expect(rootFor({ web: { script: 'tsc --noEmit' } })).toHaveLength(1)
      expect(rootFor({ web: { script: 'tsc -p tsconfig.json', turbo: inherits } })).toHaveLength(1)
    })

    test('is not owed when only Go packages inherit it or tsc packages state their own outputs', () => {
      const go = 'go build -o /dev/null ./... && go vet ./...'
      expect(rootFor({ gui: { script: go, turbo: goOverride } })).toEqual([])
      expect(rootFor({ gui: { script: go } })).toEqual([])
      expect(rootFor({ web: { script: 'tsc -b', turbo: goOverride } })).toHaveLength(1)
    })
  })

  test('a Next build excludes dev and cache output but never the .next root', () => {
    const at = (outputs: string[]): string[] =>
      found(
        repo({
          'package.json': manifest('turbo', 'next'),
          'turbo.json': turbo({ build: { outputs } }),
        }),
      ).filter((m) => m.startsWith('ts-next-turbo-00001'))
    expect(at(['.next/**', '!.next/cache/**', '!.next/dev/**', 'dist/**'])).toEqual([])
    expect(at(['.next/**', '!.next/cache/**'])).toHaveLength(1)
    expect(at(['.next/**', '!.next/cache/**', '!.next/dev/**', '!.next/**'])).toHaveLength(1)
  })
})
