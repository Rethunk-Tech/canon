import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadTree } from './tree.ts'
import { verifyRepo } from './verify.ts'

const dirs: string[] = []
afterAll(() => {
  for (const d of dirs) {
    rmSync(d, { recursive: true, force: true })
  }
})

function trackedRepo(tree: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'canon-next-'))
  dirs.push(dir)
  for (const [path, body] of Object.entries(tree)) {
    writeFileSync(join(dir, path), body)
  }
  Bun.spawnSync(['git', 'init', '-q', dir])
  Bun.spawnSync(['git', '-C', dir, 'add', '.'])
  return dir
}

describe('next.config verification', () => {
  const tree = join(import.meta.dir, '..')
  const verify = (config: Record<string, string>) => {
    const repo = trackedRepo({
      'package.json': JSON.stringify({ dependencies: { next: '16.3.0' } }),
      '.gitignore': 'next-env.d.ts\n',
      ...config,
    })
    return verifyRepo(repo, loadTree(tree, ['ts']))
  }
  const ids = (r: ReturnType<typeof verify>) => r.deviations.map((d) => d.id)

  test('an unreadable next.config.ts warns and reports each entry as unreadable', () => {
    const report = verify({ 'next.config.ts': 'export default buildConfig()' })
    expect(report.deviations.length).toBeGreaterThan(0)
    expect(report.deviations.every((d) => d.detail.startsWith('unreadable'))).toBe(true)
    expect(report.warnings.some((w) => w.includes('next.config.ts is unreadable'))).toBe(true)
  })

  test('typedRoutes: false deviates from ts-next-00008', () => {
    expect(ids(verify({ 'next.config.ts': 'export default { typedRoutes: false }' }))).toContain(
      'ts-next-00008',
    )
  })

  test('an unset cacheComponents counts as off', () => {
    expect(ids(verify({ 'next.config.ts': 'export default {}' }))).not.toContain('ts-next-00001')
    expect(ids(verify({ 'next.config.ts': 'export default { cacheComponents: true }' }))).toContain(
      'ts-next-00001',
    )
  })

  test('turbopack.root is read from the source, whatever expression it holds', () => {
    const root = (body: string) => ids(verify({ 'next.config.ts': `export default { ${body} }` }))
    expect(root("turbopack: { root: join(import.meta.dirname, '..') }")).not.toContain(
      'ts-next-00003',
    )
    expect(root('turbopack: { rules: { root: 1 } }')).toContain('ts-next-00003')
    expect(root('typedRoutes: true')).toContain('ts-next-00003')
    const shorthand = (literal: string) =>
      ids(
        verify({ 'next.config.ts': `const turbopack = ${literal}\nexport default { turbopack }` }),
      )
    expect(shorthand('{ root: __dirname }')).not.toContain('ts-next-00003')
    expect(shorthand('{ rules: {} }')).toContain('ts-next-00003')
  })

  test('a turbopack given a call or a conditional is not judged', () => {
    const root = (value: string) =>
      ids(verify({ 'next.config.ts': `export default { turbopack: ${value} }` }))
    expect(root('makeTurbopack()')).not.toContain('ts-next-00003')
    expect(root('ci ? { root: a } : { root: b }')).not.toContain('ts-next-00003')
  })

  test('a next.config.mjs is read', () => {
    expect(ids(verify({ 'next.config.mjs': 'export default { typedRoutes: false }' }))).toContain(
      'ts-next-00008',
    )
  })

  test('a next.config.mts is read', () => {
    expect(ids(verify({ 'next.config.mts': 'export default { typedRoutes: false }' }))).toContain(
      'ts-next-00008',
    )
  })
})
