import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'
import { SHARED_SCRIPTS } from './sharedscripts.ts'

const ROOT = join(import.meta.dirname, '..')
const RELATIVE_IMPORT = /from '(\.{1,2}\/[^']+)'/gu

test('the package carries every file its sources import and every shared script', () => {
  const run = Bun.spawnSync(['npm', 'pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: ROOT,
    stdout: 'pipe',
    stderr: 'pipe',
  })
  expect(run.exitCode, run.stderr.toString()).toBe(0)
  const [pack] = JSON.parse(run.stdout.toString()) as [{ files: { path: string }[] }]
  const packed = new Set(pack.files.map((f) => f.path))
  const imported = [...packed]
    .filter((path) => path.startsWith('src/') && path.endsWith('.ts'))
    .flatMap((path) =>
      [...readFileSync(join(ROOT, path), 'utf8').matchAll(RELATIVE_IMPORT)].map((m) =>
        normalize(join(dirname(path), m[1] ?? '')),
      ),
    )
  expect(imported.length).toBeGreaterThan(0)
  const wanted = [...imported, ...SHARED_SCRIPTS.map((name) => `shared/${name}`)]
  expect(wanted.filter((path) => !packed.has(path))).toEqual([])
  expect([...packed].filter((path) => path.endsWith('Cargo.lock'))).toEqual([])
  // npm's own start-up outlasts bun's default guard on a loaded machine.
}, 120_000)
