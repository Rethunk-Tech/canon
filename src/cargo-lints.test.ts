import { afterAll, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveChain } from './programs.ts'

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

test('a crate with [lints] workspace = true reads the workspace root lints', () => {
  const dir = scratch('canon-cargo-')
  mkdirSync(join(dir, 'crates/a'), { recursive: true })
  writeFileSync(
    join(dir, 'Cargo.toml'),
    '[workspace]\nmembers = ["crates/a"]\n[workspace.lints.clippy]\nuse_self = "deny"\n',
  )
  writeFileSync(
    join(dir, 'crates/a/Cargo.toml'),
    '[package]\nname = "a"\n[lints]\nworkspace = true\n',
  )
  expect(resolveChain(join(dir, 'crates/a/Cargo.toml'), dir).lints).toEqual({
    clippy: { use_self: 'deny' },
  })
})
