import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CHECKS } from './gate.ts'

test('no-dependabot-config fires on .github/dependabot.yml or .yaml only', () => {
  const check = CHECKS['no-dependabot-config'] ?? ((): string => 'missing')
  const dir = mkdtempSync(join(tmpdir(), 'canon-dependabot-'))
  try {
    mkdirSync(join(dir, '.github'))
    expect(check(dir)).toBeNull()
    writeFileSync(join(dir, '.github', 'dependabot.yaml'), 'version: 2\n')
    expect(check(dir)).toContain('dependabot.yaml')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
