import { afterAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { trackedFiles } from './detect.ts'
import { loadTree, TREE_ROOTS } from './tree.ts'

const scratchDirs: string[] = []

afterAll(() => {
  for (const dir of scratchDirs) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function scratch(): string {
  const dir = mkdtempSync(join(tmpdir(), 'canon-test-'))
  scratchDirs.push(dir)
  return dir
}

const ENTRY = '### canon x-00001\n\n**Rule.** keep\n'

test('every TREE_ROOTS entry is a directory in the repository', () => {
  for (const root of TREE_ROOTS) {
    expect(statSync(join(import.meta.dir, '..', root)).isDirectory()).toBe(true)
  }
})

test('walk skips symlink dirs and files and does not follow them', () => {
  const tree = scratch()
  const outside = scratch()
  mkdirSync(join(tree, 'ts'))
  writeFileSync(join(outside, 'leaked.md'), ENTRY)
  symlinkSync(outside, join(tree, 'ts', 'evil'))
  symlinkSync(join(outside, 'leaked.md'), join(tree, 'ts', 'link.md'))
  writeFileSync(join(tree, 'ts', 'ok.md'), ENTRY)
  expect(loadTree(tree, ['ts']).map((f) => f.idPrefix)).toEqual(['ts-ok'])
})

test('walk does not descend past the depth cap', () => {
  const tree = scratch()
  let dir = join(tree, 'ts')
  mkdirSync(dir)
  for (let i = 0; i < 34; i++) {
    dir = join(dir, 'n')
    mkdirSync(dir)
  }
  writeFileSync(join(dir, 'deep.md'), ENTRY)
  expect(loadTree(tree, ['ts'])).toEqual([])
})

test('an editor backup beside an entry file is not an artifact and does not abort the load', () => {
  const tree = scratch()
  mkdirSync(join(tree, 'ts'))
  writeFileSync(join(tree, 'ts', 'pkg.md'), ENTRY)
  writeFileSync(join(tree, 'ts', 'pkg.jsonc'), '{"a":1}')
  for (const stray of ['pkg.jsonc.orig', 'pkg.jsonc.bak', 'pkg.jsonc.swp', 'pkg.DS_Store']) {
    writeFileSync(join(tree, 'ts', stray), '')
  }
  const [file] = loadTree(tree, ['ts'])
  expect([...(file?.artifacts.keys() ?? [])]).toEqual(['pkg.jsonc'])
})

describe('trackedFiles', () => {
  test('lists a non-ASCII path as written, not git-quoted', () => {
    const dir = mkdtempSync(join(tmpdir(), 'canon-tracked-'))
    try {
      Bun.spawnSync(['git', '-C', dir, 'init', '-q'])
      writeFileSync(join(dir, 'café.tsx'), '')
      Bun.spawnSync(['git', '-C', dir, 'add', '.'])
      expect(trackedFiles(dir)).toEqual(['café.tsx'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
