import { afterAll, expect, test } from 'bun:test'
import { mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('CANON_HOME relocates the entry tree', () => {
  const home = join(tmpdir(), `canon-home-${process.pid}`)
  mkdirSync(home, { recursive: true })
  afterAll(() => rmSync(home, { recursive: true, force: true }))
  const proc = Bun.spawnSync(['bun', join(import.meta.dir, 'cli.ts'), 'lint'], {
    env: { ...process.env, CANON_HOME: home },
    stdout: 'pipe',
    stderr: 'pipe',
  })
  expect(proc.exitCode).not.toBe(0)
})
