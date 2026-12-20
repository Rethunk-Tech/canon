import { afterAll, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { diffTrees, extractRef, runDiff } from './diff.ts'
import { loadTree } from './tree.ts'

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

const entry = (extra: string) =>
  `### canon x-00001\n\n**Rule.** keep\n**Why.** w\n**Instead of.** i\nseverity: required\n${extra}\n`

function treeWith(extra: string): string {
  const dir = scratch()
  mkdirSync(join(dir, '__patterns'))
  writeFileSync(join(dir, '__patterns', 'x.md'), entry(extra))
  return dir
}

test('adding a check or implements line to an entry is an actionable change', () => {
  const before = treeWith('key: a.json#a')
  const after = treeWith('key: a.json#a\ncheck: workflow-timeouts\nimplements: x-00002')
  const diff = diffTrees(
    loadTree(before, ['__patterns']),
    before,
    loadTree(after, ['__patterns']),
    after,
  )
  expect(diff.entries).toEqual([
    { id: 'x-00001', kind: 'changed', fields: ['check', 'implements'] },
  ])
})

test('a changed expression in a script artifact is a value change', () => {
  const tree = (root: string): string => {
    const dir = scratch()
    mkdirSync(join(dir, 'ts'))
    writeFileSync(join(dir, 'ts', 'next.md'), entry(''))
    writeFileSync(
      join(dir, 'ts', 'next.config.ts'),
      `export default { typedRoutes: true, turbopack: { root: ${root} } }`,
    )
    return dir
  }
  const [before, after] = [tree('a()'), tree('b()')]
  const diff = diffTrees(loadTree(before, ['ts']), before, loadTree(after, ['ts']), after)
  expect(diff.values.map((v) => `${v.artifact}#${v.key}`)).toEqual([
    'ts/next/next.config.ts#(source)',
  ])
})

test("a canon tree inside another repository does not read that repository's refs", () => {
  const consumer = scratch()
  const installed = join(consumer, 'node_modules', '@rethunk', 'canon')
  mkdirSync(installed, { recursive: true })
  writeFileSync(join(consumer, 'README.md'), 'x')
  const git = (...args: string[]) =>
    Bun.spawnSync(['git', '-C', consumer, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args])
  git('init', '-q')
  git('add', 'README.md')
  git('commit', '-q', '-m', 'x')
  expect(() => extractRef(installed, 'HEAD')).toThrow('needs a git checkout of canon')
})

test('extracting a ref with none of the tree roots yields an empty tree', () => {
  const repo = scratch()
  writeFileSync(join(repo, 'README.md'), 'x')
  writeFileSync(join(repo, 'blob.bin'), Buffer.alloc(40 * 1024 * 1024))
  const git = (...args: string[]) =>
    Bun.spawnSync(['git', '-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args])
  git('init', '-q')
  git('add', '.')
  git('commit', '-q', '-m', 'x')
  const out = extractRef(repo, 'HEAD')
  scratchDirs.push(out)
  expect(loadTree(out, ['ts']).length).toBe(0)
})

test('extracting a ref reads only the tree roots, so tracked bulk elsewhere cannot overflow', () => {
  const repo = scratch()
  mkdirSync(join(repo, 'ts'))
  writeFileSync(join(repo, 'ts', 'x.md'), entry('key: a.json#a'))
  writeFileSync(join(repo, 'blob.bin'), Buffer.alloc(40 * 1024 * 1024))
  const git = (...args: string[]) =>
    Bun.spawnSync(['git', '-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args])
  git('init', '-q')
  git('add', '.')
  git('commit', '-q', '-m', 'x')
  const out = extractRef(repo, 'HEAD')
  scratchDirs.push(out)
  expect(loadTree(out, ['ts']).length).toBe(1)
})

test('a changed shared script is listed between two refs', () => {
  const repo = scratch()
  const git = (...args: string[]) =>
    Bun.spawnSync(['git', '-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args])
  mkdirSync(join(repo, 'shared'))
  writeFileSync(join(repo, 'shared', 'pinned.sh'), 'one\n')
  writeFileSync(join(repo, 'shared', 'same.sh'), 'same\n')
  git('init', '-q')
  git('add', '.')
  git('commit', '-qm', 'one')
  writeFileSync(join(repo, 'shared', 'pinned.sh'), 'two\n')
  const { code, out } = runDiff(repo, 'HEAD', undefined, false)
  expect(code).toBe(0)
  expect(out.filter((line) => line.startsWith('shared'))).toEqual(['shared  shared/pinned.sh'])
})
