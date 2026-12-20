import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { readManifest, workspaceManifests } from './workspaces.ts'

const EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs', '.jsx']
const JS_TO_TS: Record<string, string> = {
  '.js': '.ts',
  '.mjs': '.mts',
  '.cjs': '.cts',
  '.jsx': '.tsx',
}
const NODE_MODULES = `${sep}node_modules${sep}`
const CONDITIONS = ['import', 'default', 'require']

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

/**
 * The source file a module path names, probed the way a bundler does. A file that resolves
 * into `node_modules` after symlinks is a third-party package, which is never read: only
 * the repository's own code is a config's business.
 */
function probe(base: string): string | null {
  const swapped = Object.entries(JS_TO_TS).flatMap(([from, to]) =>
    base.endsWith(from) ? [`${base.slice(0, -from.length)}${to}`] : [],
  )
  const candidates = [
    base,
    ...swapped,
    ...EXTENSIONS.map((ext) => `${base}${ext}`),
    ...EXTENSIONS.map((ext) => join(base, `index${ext}`)),
  ]
  const found = candidates.find((c) => EXTENSIONS.some((ext) => c.endsWith(ext)) && isFile(c))
  if (found === undefined) {
    return null
  }
  const real = realpathSync(found)
  return real.includes(NODE_MODULES) ? null : real
}

/** The directory of the workspace package called `name`, found from the importing file. */
function workspacePackage(name: string, from: string): string | null {
  for (let dir = dirname(from); ; dir = dirname(dir)) {
    const manifest = join(dir, 'package.json')
    if (existsSync(manifest)) {
      try {
        if (readManifest(manifest)?.workspaces !== undefined) {
          const rel = workspaceManifests(dir).find((p) => readManifest(join(dir, p))?.name === name)
          return rel === undefined ? null : dirname(join(dir, rel))
        }
      } catch {
        return null
      }
    }
    if (dir === dirname(dir)) {
      return null
    }
  }
}

function conditional(target: unknown): string | null {
  if (typeof target === 'string') {
    return target
  }
  if (target === null || typeof target !== 'object' || Array.isArray(target)) {
    return null
  }
  const record = target as Record<string, unknown>
  for (const condition of CONDITIONS) {
    const found = conditional(record[condition])
    if (found !== null) {
      return found
    }
  }
  return null
}

/** The file inside a package that `subpath` (`''` for the package itself) names. */
function entryOf(
  pkgDir: string,
  manifest: Record<string, unknown>,
  subpath: string,
): string | null {
  const { exports, main } = manifest
  if (exports === undefined) {
    if (subpath === '') {
      return typeof main === 'string' ? join(pkgDir, main) : join(pkgDir, 'index')
    }
    return join(pkgDir, subpath)
  }
  const keyed =
    exports !== null &&
    typeof exports === 'object' &&
    Object.keys(exports).some((k) => k.startsWith('.'))
  let target: string | null = null
  if (keyed) {
    target = conditional(
      (exports as Record<string, unknown>)[subpath === '' ? '.' : `./${subpath}`],
    )
  } else if (subpath === '') {
    target = conditional(exports)
  }
  return target === null ? null : resolve(pkgDir, target)
}

/**
 * The repository source file an import specifier names, or null. Resolves a relative path
 * or a workspace package through its `exports`/`main`; nothing is installed, executed or
 * fetched, so a dependency from a registry is simply not resolvable.
 */
export function resolveModule(spec: string, from: string): string | null {
  if (spec.startsWith('.')) {
    return probe(resolve(dirname(from), spec))
  }
  if (isAbsolute(spec) || spec.startsWith('node:')) {
    return null
  }
  const parts = spec.split('/')
  const nameLength = spec.startsWith('@') ? 2 : 1
  const name = parts.slice(0, nameLength).join('/')
  const pkgDir = workspacePackage(name, from)
  if (pkgDir === null) {
    return null
  }
  const manifest = readManifest(join(pkgDir, 'package.json'))
  const entry =
    manifest === null ? null : entryOf(pkgDir, manifest, parts.slice(nameLength).join('/'))
  if (entry === null || !(entry === pkgDir || entry.startsWith(`${pkgDir}${sep}`))) {
    return null
  }
  return probe(entry)
}

export function readSource(path: string): string | null {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return null
  }
}
