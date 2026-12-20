import { afterAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CHECKS } from './gate.ts'

const dirs: string[] = []
afterAll(() => {
  for (const d of dirs) {
    rmSync(d, { recursive: true, force: true })
  }
})

function repo(tracked: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'canon-py-'))
  dirs.push(dir)
  for (const [path, body] of Object.entries(tracked)) {
    mkdirSync(join(dir, path, '..'), { recursive: true })
    writeFileSync(join(dir, path), body)
  }
  return dir
}

describe('python pyproject verify checks', () => {
  test('an invalid pyproject.toml is a finding, not a skip', () => {
    const broken = repo({ 'pyproject.toml': '[tool.mypy\n' })
    const typecheck = CHECKS['python-type-checker'] ?? ((): string => 'missing')
    expect(typecheck(broken)).toContain('not valid TOML')
  })

  test('type-checker entry fires on [tool.mypy] or [tool.pyright], not pyrefly alone', () => {
    const check = CHECKS['python-type-checker'] ?? ((): string => 'missing')
    expect(check(repo({ 'pyproject.toml': '[tool.mypy]\nstrict = true\n' }))).toContain('mypy')
    expect(check(repo({ 'pyproject.toml': '[tool.pyright]\n' }))).toContain('pyright')
    expect(check(repo({ 'pyproject.toml': '[tool.pyrefly]\n' }))).toBeNull()
    expect(check(repo({ 'README.md': 'x\n' }))).toBeNull()
  })

  test('dependency-groups entry fires when pytest or ruff is an extra', () => {
    const check = CHECKS['python-dependency-groups'] ?? ((): string => 'missing')
    expect(
      check(repo({ 'pyproject.toml': '[project.optional-dependencies]\ndev = ["pytest"]\n' })),
    ).toContain('optional-dependencies')
    expect(
      check(repo({ 'pyproject.toml': '[project.optional-dependencies]\ndev = ["ruff"]\n' })),
    ).toContain('optional-dependencies')
    expect(
      check(repo({ 'pyproject.toml': '[dependency-groups]\ndev = ["pytest", "ruff"]\n' })),
    ).toBeNull()
  })

  test('pre-commit entry fires when .pre-commit-config.yaml is present', () => {
    const check = CHECKS['python-pre-commit'] ?? ((): string => 'missing')
    expect(check(repo({ '.pre-commit-config.yaml': 'repos: []\n' }))).toContain('pre-commit')
    expect(check(repo({ 'lefthook.yml': 'pre-commit:\n' }))).toBeNull()
  })
})
