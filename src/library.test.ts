import { afterAll, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { CHECKS } from './gate.ts'

const dirs: string[] = []
afterAll(() => {
  for (const d of dirs) {
    rmSync(d, { recursive: true, force: true })
  }
})

function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'canon-library-'))
  dirs.push(dir)
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  for (const args of [
    ['init', '-q'],
    ['add', '.'],
  ]) {
    expect(Bun.spawnSync(['git', '-C', dir, ...args]).exitCode).toBe(0)
  }
  return dir
}

const run = (name: string, dir: string): string | null => {
  const check = CHECKS[name]
  return check === undefined ? 'missing' : check(dir)
}

test("a library's generic files are canon's copies", () => {
  const go = { 'go.mod': 'module x/y\n', 'y.go': 'package y\n' }
  const canon = readFileSync(join(import.meta.dir, '../__patterns/library/go/editorconfig'), 'utf8')
  expect(run('library-shared-files', repo({ ...go, '.editorconfig': canon }))).toBeNull()
  expect(run('library-shared-files', repo({ ...go, '.editorconfig': `${canon}#` }))).toContain(
    '.editorconfig:1 differs',
  )
  expect(run('library-shared-files', repo({ '.editorconfig': 'x' }))).toBeNull()
})

test('a Go module is a library unless it has a command of its own', () => {
  const lib = repo({
    'go.mod': 'module x/y/v2\n',
    'y.go': 'package y\n',
    'a.md': '<!-- scaffold: a',
  })
  expect(run('library-files', lib)).toContain('.golangci.yml:1 is missing')
  expect(run('library-scaffold-markers', lib)).toContain('a.md:1')
  expect(run('go-library-tools', lib)).toContain('golangci-lint, govulncheck, actionlint')
  const app = repo({
    'go.mod': 'module x/y\n',
    'doc.go': 'package y\n',
    'cmd/y/main.go': 'package main\n',
  })
  expect(run('library-files', app)).toBeNull()
  const pinned = repo({
    'go.mod': 'module x/y\ntool (\n\ta.io/cmd/golangci-lint\n\tb.io/cmd/govulncheck\n)\n',
    'tools.mod': 'tool c.io/cmd/actionlint\n',
    'y.go': 'package y\n',
  })
  expect(run('go-library-tools', pinned)).toBeNull()
})

test('a publishable package with exports has the library manifest', () => {
  const good = {
    type: 'module',
    sideEffects: false,
    files: ['dist', 'src'],
    exports: {
      '.': { types: './dist/index.d.ts', default: './dist/index.js' },
      './src/*': './src/*',
    },
  }
  const check = (manifest: object): string | null =>
    run('ts-library-manifest', repo({ 'package.json': JSON.stringify(manifest) }))
  expect(check(good)).toBeNull()
  expect(check({ exports: './x.ts', private: true })).toBeNull()
  const bad = check({ exports: { '.': './dist/index.js' }, dependencies: { react: '1' } })
  for (const part of ['"type"', '"sideEffects"', '"files"', 'export "."', 'move react']) {
    expect(bad).toContain(part)
  }
})
