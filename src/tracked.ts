import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { excludedProjects, NOT_SOURCE, trackedFiles } from './detect.ts'

const listed = new Map<string, string[]>()

/** The tracked files a repository owns: none vendored, fixture or `canon.toml` excluded. */
export function ownFiles(dir: string): string[] {
  let files = listed.get(dir)
  if (files === undefined) {
    const excluded = [...excludedProjects(dir)]
    files = (trackedFiles(dir) ?? []).filter(
      (f) => !(NOT_SOURCE.test(f) || excluded.some((path) => f.startsWith(`${path}/`))),
    )
    listed.set(dir, files)
  }
  return files
}

/** A tracked file's text; empty when the checkout does not hold it as a file. */
export function read(dir: string, file: string): string {
  const path = join(dir, file)
  return existsSync(path) && statSync(path).isFile() ? readFileSync(path, 'utf8') : ''
}
