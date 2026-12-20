import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { detectContexts } from './detect.ts'

test('a workspace package depending on @lingui/* or i18next puts the repository in the i18n context', () => {
  const repo = mkdtempSync(join(tmpdir(), 'canon-i18n-'))
  writeFileSync(join(repo, 'package.json'), '{"private": true, "workspaces": ["apps/*"]}')
  mkdirSync(join(repo, 'apps/web'), { recursive: true })
  writeFileSync(join(repo, 'apps/web/package.json'), '{"dependencies": {"@lingui/core": "6"}}')
  expect(detectContexts(repo).has('i18n')).toBe(true)

  const plain = mkdtempSync(join(tmpdir(), 'canon-i18n-'))
  writeFileSync(join(plain, 'package.json'), '{"dependencies": {"i18next-parser": "9"}}')
  expect(detectContexts(plain).has('i18n')).toBe(false)
})

test('a root package.json with a bin puts the repository in the cli context', () => {
  const repo = mkdtempSync(join(tmpdir(), 'canon-cli-'))
  writeFileSync(join(repo, 'package.json'), '{"bin": {"x": "./src/cli.ts"}}')
  expect(detectContexts(repo).has('cli')).toBe(true)
})
