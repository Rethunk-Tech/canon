import { afterAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CHECKS } from './gate.ts'

const dirs: string[] = []
afterAll(() => {
  for (const d of dirs) {
    rmSync(d, { recursive: true, force: true })
  }
})

/** A repo with a changelog, optionally tagged, then one commit per subject: built by one `git fast-import`, not a spawn per step. */
function repo(changelog: string, tag: boolean, ...subjects: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'canon-changelog-'))
  dirs.push(dir)
  const init = Bun.spawnSync(['git', '-C', dir, 'init', '-q', '-b', 'main'], { stderr: 'pipe' })
  expect(init.exitCode, init.stderr.toString()).toBe(0)
  writeFileSync(join(dir, 'CHANGELOG.md'), changelog)
  const who = 't <t@t> 0 +0000'
  const blob = (text: string): string => `data ${Buffer.byteLength(text)}\n${text}\n`
  const commit = (n: number, message: string, file: string, text: string): string =>
    `commit refs/heads/main\nmark :${n}\ncommitter ${who}\n${blob(message)}${
      n > 1 ? `from :${n - 1}\n` : ''
    }M 100644 inline ${file}\n${blob(text)}`
  let stream = commit(1, 'chore: init', 'CHANGELOG.md', changelog)
  if (tag) {
    stream += `tag v1.0.0\nfrom :1\ntagger ${who}\n${blob('r')}`
  }
  for (const [i, s] of subjects.entries()) {
    stream += commit(i + 2, s, `f${i}`, 'x')
  }
  const run = Bun.spawnSync(['git', '-C', dir, 'fast-import', '--quiet'], {
    stdin: Buffer.from(stream),
    stderr: 'pipe',
  })
  expect(run.exitCode, run.stderr.toString()).toBe(0)
  return dir
}

const check = CHECKS['changelog-unreleased'] ?? ((): string => 'missing')
const EMPTY = '# Changelog\n\n## [Unreleased]\n\n## [1.0.0]\n- first\n'

test('changelog-unreleased fires only on fix/feat since a tag with an empty Unreleased', () => {
  expect(check(repo(EMPTY, true, 'docs: x', 'fix(api)!: y'))).toContain('v1.0.0')
  expect(check(repo('# Changelog\n', true, 'feat: y'))).toContain('missing')
  expect(check(repo('## [Unreleased]\n### Fixed\n- y\n', true, 'fix: y'))).toBeNull()
  expect(check(repo(EMPTY, true, 'docs: x', 'chore: z'))).toBeNull()
  expect(check(repo(EMPTY, false, 'fix: y'))).toBeNull()
  // A release commit moved the entries into a section whose tag is not cut yet.
  expect(
    check(repo('## [Unreleased]\n\n## [1.1.0]\n- y\n\n## [1.0.0]\n- first\n', true, 'fix: y')),
  ).toBeNull()
  // A vN.M release (two-part versions, as gh-actions cuts) is a release section too.
  expect(
    check(
      repo(
        '## [Unreleased]\n\n## [1.1] - 2026-01-01\n- y\n\n## [1.0.0]\n- first\n',
        true,
        'fix: y',
      ),
    ),
  ).toBeNull()
}, 60_000) // several git spawns; the default 5s trips under a loaded box
