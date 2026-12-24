import { afterAll, expect, test } from 'bun:test'
import { rmSync } from 'node:fs'
import { CHECKS } from './gate.ts'
import { fixtureRepo } from './test-repo.ts'

const dirs: string[] = []
afterAll(() => {
  for (const d of dirs) {
    rmSync(d, { recursive: true, force: true })
  }
})
const repo = (files: Record<string, string>): string => {
  const dir = fixtureRepo(files)
  dirs.push(dir)
  return dir
}
const check = (name: string, dir: string): string | null =>
  (CHECKS[name] ?? ((): string => 'no such check'))(dir)
const json = JSON.stringify
const scripts = (s: Record<string, string>): string => json({ scripts: s }, null, 2)

test('tsc without -b fails only against a solution-style tsconfig', () => {
  const solution = json({ files: [], references: [{ path: 'a' }] })
  expect(
    check(
      'tsc-solution-build',
      repo({ 'tsconfig.json': solution, 'package.json': scripts({ t: 'x && bunx tsc --noEmit' }) }),
    ),
  ).toStartWith('package.json:3 ')
  expect(
    check(
      'tsc-solution-build',
      repo({
        'tsconfig.json': solution,
        'a/tsconfig.json': '{}',
        'package.json': scripts({
          t: 'tsc -b --noEmit',
          u: 'tsc -p a',
          v: 'cd a && tsc --noEmit',
          w: 'echo tsc',
        }),
      }),
    ),
  ).toBeNull()
})

test('biome check needs --error-on-warnings unless it writes', () => {
  expect(
    check('biome-error-on-warnings', repo({ 'package.json': scripts({ lint: 'biome check .' }) })),
  ).not.toBeNull()
  expect(
    check(
      'biome-error-on-warnings',
      repo({
        'package.json': scripts({
          lint: 'bunx @biomejs/biome ci --error-on-warnings',
          fix: 'biome check --write .',
        }),
      }),
    ),
  ).toBeNull()
})
