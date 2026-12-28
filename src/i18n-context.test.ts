import { afterAll, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { detectContexts } from './detect.ts'

const made: string[] = []
const scratch = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  made.push(dir)
  return dir
}
afterAll(() => {
  for (const dir of made) {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a workspace package depending on @lingui/* or i18next puts the repository in the i18n context', () => {
  const repo = scratch('canon-i18n-')
  writeFileSync(join(repo, 'package.json'), '{"private": true, "workspaces": ["apps/*"]}')
  mkdirSync(join(repo, 'apps/web'), { recursive: true })
  writeFileSync(join(repo, 'apps/web/package.json'), '{"dependencies": {"@lingui/core": "6"}}')
  expect(detectContexts(repo).has('i18n')).toBe(true)

  const plain = scratch('canon-i18n-')
  writeFileSync(join(plain, 'package.json'), '{"dependencies": {"i18next-parser": "9"}}')
  expect(detectContexts(plain).has('i18n')).toBe(false)
})

test('a root package.json with a bin puts the repository in the cli context', () => {
  const repo = scratch('canon-cli-')
  writeFileSync(join(repo, 'package.json'), '{"bin": {"x": "./src/cli.ts"}}')
  expect(detectContexts(repo).has('cli')).toBe(true)
})
