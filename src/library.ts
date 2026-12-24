import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isPlainObject } from './jsonc.ts'
import { prose, tracked } from './tracked.ts'
import { activeTreeRoot } from './tree.ts'

const read = (dir: string, path: string): string =>
  existsSync(join(dir, path)) ? readFileSync(join(dir, path), 'utf8') : ''

const MODULE = /^module\s+(\S+)/mu
const MAJOR = /\/v\d+$/u
const MAIN = /^package main\b/mu
const NOT_PUBLIC = /(?:^|\/)(?:internal|cmd|examples?)\/|_test\.go$/u
const ROOT_GO = /^[^/]+(?<!_test)\.go$/u

/** A root go.mod module with public Go code and no command of its own. */
function goLibrary(dir: string): boolean {
  const paths = tracked(dir).map((f) => f.path)
  if (!paths.includes('go.mod')) {
    return false
  }
  const name = MODULE.exec(read(dir, 'go.mod'))?.[1]?.replace(MAJOR, '').split('/').at(-1)
  return (
    !(
      paths.some((p) => p.startsWith(`cmd/${name}/`)) ||
      paths.some((p) => ROOT_GO.test(p) && MAIN.test(read(dir, p)))
    ) && paths.some((p) => p.endsWith('.go') && !NOT_PUBLIC.test(p))
  )
}

/** The root package.json of a package that is publishable and has `exports`. */
function tsManifest(dir: string): Record<string, unknown> | undefined {
  if (!tracked(dir).some((f) => f.path === 'package.json')) {
    return
  }
  let manifest: unknown
  try {
    manifest = JSON.parse(read(dir, 'package.json'))
  } catch {
    return
  }
  return isPlainObject(manifest) && manifest.private !== true && manifest.exports !== undefined
    ? manifest
    : undefined
}

const SHARED_FILES = [
  'README.md',
  'HUMANS.md',
  'AGENTS.md',
  'CONTRIBUTING.md',
  'SECURITY.md',
  'CHANGELOG.md',
  'LICENSE',
  '.editorconfig',
  '.gitattributes',
  '.gitignore',
  'lefthook.yml',
  '.gate.toml',
  '.gitleaks.toml',
  '.github/CODEOWNERS',
  '.github/workflows/ci.yml',
  '.github/workflows/codeql.yml',
  '.github/workflows/scorecard.yml',
  '.github/workflows/dependency-review.yml',
  '.github/pull_request_template.md',
  '.github/ISSUE_TEMPLATE/config.yml',
]
const GO_FILES = ['.golangci.yml']
const TS_FILES = [
  '.github/workflows/release.yml',
  'biome.jsonc',
  'tsconfig.json',
  'scripts/actionlint',
]

export function libraryFiles(dir: string): string | null {
  const extra = [
    ...(goLibrary(dir) ? GO_FILES : []),
    ...(tsManifest(dir) === undefined ? [] : TS_FILES),
  ]
  if (extra.length === 0) {
    return null
  }
  const paths = new Set(tracked(dir).map((f) => f.path))
  const missing = [...SHARED_FILES, ...extra].filter((f) => !paths.has(f))
  return missing.length === 0 ? null : missing.map((f) => `${f}:1 is missing; add it`).join('; ')
}

export function libraryMarkers(dir: string): string | null {
  if (!goLibrary(dir) && tsManifest(dir) === undefined) {
    return null
  }
  const found = tracked(dir)
    .filter((f) => f.path.endsWith('.md') && f.mode !== '120000')
    .flatMap(({ path }) =>
      prose(read(dir, path)).flatMap((line, i) =>
        line.includes('<!-- scaffold:')
          ? [`${path}:${i + 1} is an unwritten section; write it and drop the marker`]
          : [],
      ),
    )
  return found.length === 0 ? null : found.join('; ')
}

const GO_TOOLS = ['golangci-lint', 'govulncheck', 'actionlint']

export function goLibraryTools(dir: string): string | null {
  if (!goLibrary(dir)) {
    return null
  }
  const mods = `${read(dir, 'go.mod')}\n${read(dir, 'tools.mod')}`
  const missing = GO_TOOLS.filter(
    (tool) => !new RegExp(`^(?:tool\\s+|\\s+)\\S+/cmd/${tool}\\s*$`, 'mu').test(mods),
  )
  return missing.length === 0
    ? null
    : `go.mod:1 pins no ${missing.join(', ')}; add each with "go get -tool" (tools.mod when it conflicts)`
}

/** Fails for each file a library holds that differs from canon's copy; `library-files` reports a missing one. */
export function librarySharedFiles(dir: string): string | null {
  const isGo = goLibrary(dir)
  if (!isGo && tsManifest(dir) === undefined) {
    return null
  }
  const language = isGo ? 'go' : 'ts'
  // npm drops some dotfiles from a package, so canon's copies carry no dot.
  const drifted = [
    ['.editorconfig', `__patterns/library/${language}/editorconfig`],
    ['.gitattributes', `__patterns/library/${language}/gitattributes`],
    ['.github/pull_request_template.md', '__patterns/library/pull_request_template.txt'],
  ].filter(
    ([own = '', canon = '']) =>
      existsSync(join(dir, own)) && read(dir, own) !== read(activeTreeRoot(), canon),
  )
  return drifted.length === 0
    ? null
    : drifted
        .map(([own, canon]) => `${own}:1 differs from canon's ${canon}; copy it over`)
        .join('; ')
}

const DIST_TYPES = /^\.\/dist\/(.+)\.d\.ts$/u

/** A string may only re-export sources; an object pairs a `dist` script with its declarations. */
function exportOk(value: unknown): boolean {
  if (typeof value === 'string') {
    return value.startsWith('./src/')
  }
  if (!isPlainObject(value)) {
    return false
  }
  const stem = DIST_TYPES.exec(String(value.types))?.[1]
  return stem !== undefined && value.default === `./dist/${stem}.js`
}

export function tsLibraryManifest(dir: string): string | null {
  const manifest = tsManifest(dir)
  if (manifest === undefined) {
    return null
  }
  const lines = read(dir, 'package.json').split('\n')
  const at = (key: string): string => {
    const n = lines.findIndex((l) => l.trimStart().startsWith(`"${key}"`))
    return `package.json:${n + 1 || 1}`
  }
  const { type, sideEffects, files, exports, dependencies } = manifest
  const found: string[] = []
  if (type !== 'module') {
    found.push(`${at('type')} set "type": "module"`)
  }
  if (sideEffects !== false) {
    found.push(`${at('sideEffects')} set "sideEffects": false`)
  }
  if (!(Array.isArray(files) && files.includes('dist') && files.includes('src'))) {
    found.push(`${at('files')} list "dist" and "src" in "files"`)
  }
  const bad = isPlainObject(exports)
    ? Object.entries(exports).filter(([, value]) => !exportOk(value))
    : [['.', exports] as const]
  for (const [key] of bad) {
    found.push(
      `${at('exports')} export "${key}" as { "types": "./dist/x.d.ts", "default": "./dist/x.js" }`,
    )
  }
  for (const name of ['react', 'react-dom']) {
    if (isPlainObject(dependencies) && name in dependencies) {
      found.push(`${at(name)} move ${name} to "peerDependencies"`)
    }
  }
  return found.length === 0 ? null : found.join('; ')
}

export const LIBRARY_CHECKS: Record<string, (dir: string) => string | null> = {
  'library-files': libraryFiles,
  'library-scaffold-markers': libraryMarkers,
  'library-shared-files': librarySharedFiles,
  'go-library-tools': goLibraryTools,
  'ts-library-manifest': tsLibraryManifest,
}
