import { afterAll, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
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
    mkdirSync(dirname(join(dir, path)), { recursive: true })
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

const README =
  '<h1 align="center">x</h1>\n\n---\n\n## Quick start\n\n```sh\nx\n```\n\n[HUMANS.md](HUMANS.md) AGENTS.md\n\n## Features\n\n## Documentation\n\n| a |\n\n© x\n'

test('the README tier checks pass a split layout and name each category', () => {
  const good = repo({ 'README.md': README, 'HUMANS.md': '## Install\n', 'AGENTS.md': 'a' })
  const bad = repo({
    'README.md': '# x\n\n## Install\n\n```md\n## Usage\n[y](gone.md)\n```\n\n[z](./no.md#a)\n',
    'HUMANS.md': '## Install\n',
  })
  const expected = {
    'doc-tiers': '[agents-missing]',
    'doc-readme-content': '[readme-install]',
    'doc-readme-shape': '[readme-title-not-centered]',
    'doc-duplicate-heading': '[dup-heading]',
    'doc-stale-ref': 'README.md:10 [stale-ref] links "./no.md"',
  }
  for (const [name, part] of Object.entries(expected)) {
    expect(run(name, good)).toBeNull()
    expect(`${run(name, bad)}`, name).toContain(part)
  }
  expect(run('doc-stale-ref', bad)).not.toContain('gone.md')
  const linked = repo({
    'README.md':
      '[ok](a.md#hello-world) [amp](a.md#theming--brand) [dup](a.md#hello-world-1) [id](a.md#explicit)\n[miss](a.md#nope)\n[tag](a.md#sized) [label](a.md#see-the-guide) [code](a.md#get-id) [line](src/a.ts#L3)\n',
    'src/a.ts': 'export {}\n',
    'a.md':
      '# Hello, World\n# Theming & Brand\n# Hello, World\n<a id="explicit"></a>\n<h2 align="left" id="sized">Sized</h2>\n# See [the guide](b.md)\n# `get <id>`\n',
    'tests/x.md': '[n](../missing.md#gone)\n',
    'tests/fixtures/y.md': '[n](../a.md#gone)\n[n](../../a.md#gone)\n',
  })
  const refs = run('doc-stale-ref', linked)
  expect(refs).toContain('README.md:2')
  expect(refs).toContain('#nope')
  expect(refs).not.toContain('README.md:3')
  // A dead file is reported in any Markdown; only a fixture's fragments are left alone.
  expect(refs).toContain('tests/x.md:1')
  expect(refs).not.toContain('tests/fixtures/y.md:2')
  expect(refs).not.toContain('hello-world)')
  // A README alone is a repository that never took the tiers.
  expect(run('doc-tiers', repo({ 'README.md': 'x' }))).toBeNull()
  const templates = join(repo({}), '.github')
  mkdirSync(templates)
  writeFileSync(join(templates, 'README.md'), 'x')
  Bun.spawnSync(['git', '-C', templates, 'init', '-q'])
  Bun.spawnSync(['git', '-C', templates, 'add', '.'])
  expect(run('doc-tiers', templates)).toBeNull()
})

test('repo text checks judge snapshots, the legal name and allow rules', () => {
  const allow = (rule: string): string => JSON.stringify({ permissions: { allow: [rule] } })
  const good = repo({
    'a.test.ts': 'expect(x).toEqual(1)',
    LICENSE: 'Copyright (c) 2026 Rethunk.Tech, LLC\nCopyright (c) 2016 Andy Grunwald',
    '.claude/settings.json': allow('Bash(git log *)'),
  })
  const bad = repo({
    // Spelled apart so this file does not trip the check it tests.
    'a.test.ts': `expect(x).${['toMatch', 'Snapshot'].join('')}()`,
    LICENSE: 'Copyright (c) 2026 Rethunk Tech, LLC',
    '.claude/settings.json': allow('Bash(* --version)'),
  })
  for (const name of ['no-snapshot-tests', 'license-holder', 'allow-leading-wildcard']) {
    expect(run(name, good)).toBeNull()
    expect(run(name, bad)).not.toBeNull()
  }
})
