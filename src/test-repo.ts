import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

/** A temp checkout with `files` added to the index; the caller removes it. */
export function fixtureRepo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'canon-fixture-'))
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), text)
  }
  for (const args of [
    ['init', '-q'],
    ['add', '-f', '.'],
  ]) {
    const run = Bun.spawnSync(['git', '-C', dir, ...args], { stderr: 'pipe' })
    if (run.exitCode !== 0) {
      throw new Error(run.stderr.toString())
    }
  }
  return dir
}
