import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveChain } from './programs.ts'

test('a crate with [lints] workspace = true reads the workspace root lints', () => {
  const dir = mkdtempSync(join(tmpdir(), 'canon-cargo-'))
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
