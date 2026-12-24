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
const check = (files: Record<string, string>): string | null => {
  const dir = fixtureRepo(files)
  dirs.push(dir)
  return (CHECKS['suppression-reasoned'] ?? ((): string => 'no such check'))(dir)
}
// Spelled apart so canon's own verify does not read these fixtures as suppressions.
const ignore = ['biome', 'ignore'].join('-')

test('a bare suppression fails with its line; reasoned ones and literal mentions pass', () => {
  expect(
    check({
      'a.ts': `const a = 1\n// ${ignore} lint/a/b\n`,
      'b.py': 'x = 1  # noqa\ny = 2  # type: ignore\n',
      'c.go': 'package c\n//nolint:gosec\n',
      'd.tsx': `<p>can't</p>\n{/* ${ignore}: why */}\n`,
    }),
  ).toStartWith('a.ts:2, b.py:1, b.py:2, c.go:2, d.tsx:2:')
  expect(
    check({
      'a.ts': `// ${ignore} lint/a/b: why\n/* ${ignore}-all lint/a/b: why */\n// prose naming ${ignore}\n`,
      'b.ts': `const s = '// ${ignore}'\nconst t = \`\n// ${ignore}\n\${1}\`\nconst r = /\\/\\/ ${ignore}/\n`,
      'b.py': 'x = 1  # noqa: E501 long url\ny = 2  # type: ignore[attr]  # stub\ns = "# noqa"\n',
      'c.go': 'package c\nvar s = `\n//nolint`\n//nolint:gosec // fixed path\n',
    }),
  ).toBeNull()
}, 60_000)
