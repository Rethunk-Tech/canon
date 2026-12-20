import { afterAll, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { readSource, resolveModule } from './tsmodules.ts'

const scratchDirs: string[] = []

afterAll(() => {
  for (const dir of scratchDirs) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function scratch(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'canon-tsmodules-'))
  scratchDirs.push(dir)
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), body)
  }
  return dir
}

const FROM = 'apps/web/next.config.ts'

test('a missing relative path, a node: specifier, and an absolute path are not repository source', () => {
  const dir = scratch({ [FROM]: '' })
  const from = join(dir, FROM)
  expect(resolveModule('./missing.ts', from)).toBeNull()
  expect(resolveModule('node:fs', from)).toBeNull()
  expect(resolveModule('/abs/config.ts', from)).toBeNull()
  expect(readSource(join(dir, 'no-such.ts'))).toBeNull()
})

test('a workspace package follows nested export conditions, a string exports field, and a subpath when exports is omitted', () => {
  const dir = scratch({
    'package.json': JSON.stringify({ workspaces: ['packages/*'] }),
    [FROM]: '',
    'packages/cond/package.json': JSON.stringify({
      name: 'cond',
      exports: { '.': { require: './src/index.ts' } },
    }),
    'packages/cond/src/index.ts': 'export const x = 1\n',
    'packages/str/package.json': JSON.stringify({ name: 'str', exports: './src/index.ts' }),
    'packages/str/src/index.ts': 'export const x = 1\n',
    'packages/lib/package.json': JSON.stringify({ name: 'lib' }),
    'packages/lib/util.ts': 'export const x = 1\n',
  })
  const from = join(dir, FROM)
  expect(resolveModule('cond', from)).toBe(join(dir, 'packages/cond/src/index.ts'))
  expect(resolveModule('str', from)).toBe(join(dir, 'packages/str/src/index.ts'))
  expect(resolveModule('lib/util', from)).toBe(join(dir, 'packages/lib/util.ts'))
})

test('an export that is not import/default/require, one that leaves the package, and an invalid manifest do not resolve', () => {
  const dir = scratch({
    'package.json': JSON.stringify({ workspaces: ['packages/*'] }),
    [FROM]: '',
    'packages/types/package.json': JSON.stringify({
      name: 'types-only',
      exports: { '.': { types: './src/index.ts' } },
    }),
    'packages/types/src/index.ts': 'export const x = 1\n',
    'packages/esc/package.json': JSON.stringify({
      name: 'esc',
      exports: { '.': '../outside.ts' },
    }),
    'outside.ts': 'export const x = 1\n',
    'broken/package.json': '{',
    'broken/next.config.ts': '',
  })
  expect(resolveModule('types-only', join(dir, FROM))).toBeNull()
  expect(resolveModule('esc', join(dir, FROM))).toBeNull()
  expect(resolveModule('lib', join(dir, 'broken/next.config.ts'))).toBeNull()
})
