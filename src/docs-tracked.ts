import { excludedProjects, NOT_SOURCE } from './detect.ts'

export type Tracked = { mode: string; path: string }

const lists = new Map<string, Tracked[]>()

/** The git-tracked files under `dir` outside vendored, fixture and excluded paths, read once per run. */
export function tracked(dir: string): Tracked[] {
  const cached = lists.get(dir)
  if (cached !== undefined) {
    return cached
  }
  const run = Bun.spawnSync(['git', '-C', dir, 'ls-files', '-s', '-z'], {
    stdout: 'pipe',
    stderr: 'ignore',
  })
  const excluded = [...excludedProjects(dir)]
  const files = (run.exitCode === 0 ? run.stdout.toString().split('\0') : [])
    .filter((line) => line !== '')
    .map((line) => ({
      mode: line.slice(0, 6),
      path: line.slice(line.indexOf('\t') + 1),
    }))
    .filter(
      ({ path }) =>
        !(NOT_SOURCE.test(path) || excluded.some((e) => path === e || path.startsWith(`${e}/`))),
    )
  lists.set(dir, files)
  return files
}
