import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'

export function readManifest(
  manifest: string,
  skipInvalid = false,
): Record<string, unknown> | null {
  if (!existsSync(manifest)) {
    return null
  }
  try {
    return JSON.parse(readFileSync(manifest, 'utf8')) as Record<string, unknown>
  } catch (error) {
    if (skipInvalid) {
      return null
    }
    throw new Error(`${manifest}: not valid JSON`, { cause: error })
  }
}

export function inside(root: string, path: string): boolean {
  try {
    const abs = realpathSync(path)
    const base = realpathSync(root)
    return abs === base || abs.startsWith(`${base}/`)
  } catch {
    return false
  }
}

/** The `package.json` paths a workspace root's globs match, relative to the root. */
export function workspaceManifests(repo: string): string[] {
  const parsed = readManifest(join(repo, 'package.json'))
  if (parsed === null) {
    return []
  }
  const { workspaces } = parsed as {
    workspaces?: unknown
  }
  let patterns: unknown[] = []
  if (Array.isArray(workspaces)) {
    patterns = workspaces
  } else if (workspaces !== null && typeof workspaces === 'object') {
    const { packages } = workspaces as { packages?: unknown }
    patterns = Array.isArray(packages) ? packages : []
  } else {
    const pnpm = join(repo, 'pnpm-workspace.yaml')
    if (existsSync(pnpm)) {
      const doc = Bun.YAML.parse(readFileSync(pnpm, 'utf8'))
      if (doc !== null && typeof doc === 'object' && !Array.isArray(doc)) {
        const { packages } = doc as { packages?: unknown }
        patterns = Array.isArray(packages) ? packages : []
      }
    }
  }
  const globs = patterns.filter((g): g is string => typeof g === 'string')
  const excluded = globs
    .filter((g) => g.startsWith('!'))
    .map((g) => new Bun.Glob(`${g.slice(1)}/package.json`))
  return globs
    .filter((g) => !g.startsWith('!'))
    .flatMap((g) => [...new Bun.Glob(`${g}/package.json`).scanSync({ cwd: repo })])
    .filter((rel) => !excluded.some((x) => x.match(rel)))
    .filter(
      (rel) =>
        !rel.split('/').some((s) => s === 'node_modules' || s === 'vendor' || s === 'third_party'),
    )
    .filter((rel) => !rel.split('/').includes('..') && inside(repo, join(repo, rel)))
}
