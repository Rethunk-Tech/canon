import { existsSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { excludedProjects, NOT_SOURCE } from './detect.ts'
import { activeTreeRoot } from './tree.ts'

/** The scripts canon ships, by file name. A repository opts in by tracking a file of that name. */
export const SHARED_SCRIPTS = [
  'actionlint',
  'check-pack.ts',
  'check-package-coverage.sh',
  'erasable-bindings.ts',
  'pinned.sh',
  'verify-sums.sh',
] as const

/**
 * Fails for each tracked copy of `name` that differs from `shared/<name>` in the canon tree
 * at `root`; null when none does. Copies in a vendored or fixture tree, or under a path the
 * repository's `canon.toml` excludes, are not the repository's own.
 */
export function sharedScriptDrift(
  name: string,
  dir: string,
  root = activeTreeRoot(),
): string | null {
  const run = Bun.spawnSync(['git', '-C', dir, 'ls-files', '-z'], {
    stdout: 'pipe',
    stderr: 'ignore',
  })
  if (run.exitCode !== 0) {
    return null
  }
  const canon = readFileSync(join(root, 'shared', name), 'utf8')
  const excluded = [...excludedProjects(dir)]
  const drifted = run.stdout
    .toString()
    .split('\0')
    .filter((f) => basename(f) === name && existsSync(join(dir, f)))
    .filter((f) => !(NOT_SOURCE.test(f) || excluded.some((path) => f.startsWith(`${path}/`))))
    .filter((f) => readFileSync(join(dir, f), 'utf8') !== canon)
  return drifted.length === 0
    ? null
    : `${drifted.join(', ')} differs from canon's shared/${name}; copy it over`
}
