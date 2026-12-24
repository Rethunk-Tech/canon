import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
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

const FENCE = /^\s*(`{3,}|~{3,})/u
const NEWLINE = /\r?\n/u

/** A Markdown text's lines, with fenced blocks blanked so nothing inside one reads as markup. */
export function prose(text: string): string[] {
  let fence: string | undefined
  return text.split(NEWLINE).map((line) => {
    const mark = FENCE.exec(line)?.[1]
    const inside = fence !== undefined
    if (mark !== undefined) {
      if (fence === undefined) {
        fence = mark
      } else if (mark.startsWith(fence)) {
        fence = undefined
      }
    }
    return inside || mark !== undefined ? '' : line
  })
}

/** The paths of `tracked`. */
export function ownFiles(dir: string): string[] {
  return tracked(dir).map((f) => f.path)
}

/** A tracked file's text; empty when the checkout does not hold it as a file. */
export function read(dir: string, file: string): string {
  const path = join(dir, file)
  return existsSync(path) && statSync(path).isFile() ? readFileSync(path, 'utf8') : ''
}
