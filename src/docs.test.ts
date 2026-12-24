import { afterAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CHECKS } from './gate.ts'

const dirs: string[] = []
afterAll(() => {
  for (const d of dirs) {
    rmSync(d, { recursive: true, force: true })
  }
})

function repo(files: Record<string, string>, links: string[] = []): string {
  const dir = mkdtempSync(join(tmpdir(), 'canon-docs-'))
  dirs.push(dir)
  for (const [path, text] of Object.entries(files)) {
    writeFileSync(join(dir, path), text)
  }
  for (const path of links) {
    symlinkSync('AGENTS.md', join(dir, path))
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

test('agent-docs wants CLAUDE.md linked and no other agent file', () => {
  expect(run('agent-docs', repo({ 'AGENTS.md': 'a' }, ['CLAUDE.md']))).toBeNull()
  expect(run('agent-docs', repo({ 'CLAUDE.md': 'a' }))).toBeNull()
  const bad = run('agent-docs', repo({ 'AGENTS.md': 'a', 'CLAUDE.md': 'a', 'GEMINI.md': 'a' }))
  expect(bad).toContain('CLAUDE.md:1 is not a symlink')
  expect(bad).toContain('GEMINI.md:1')
})

const ENTRY =
  '## A problem\n\n````md\n## not a heading\n````\n\n### Read\n### Traps\n### Acceptance\n'

test('todo checks judge entries, the Later section and an empty file', () => {
  const good = repo({ 'TODO.md': `# T\n\n${ENTRY}\n## Later\n\n- an idea\n  wrapped\n` })
  expect(run('todo-entry-shape', good)).toBeNull()
  expect(run('todo-has-work', good)).toBeNull()
  expect(run('todo-has-work', repo({ 'TODO.md': '# T\n\n## Later\n' }))).toContain('delete')
  const bad = run(
    'todo-entry-shape',
    repo({ 'TODO.md': '# T\n\n## Later\n\n  - sub\n\n## A problem\n\n### Read\n' }),
  )
  expect(bad).toContain('TODO.md:3 "## Later" is not last')
  expect(bad).toContain('TODO.md:5 gives')
  expect(bad).toContain('"### Traps", "### Acceptance"')
})
