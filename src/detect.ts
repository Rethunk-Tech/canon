import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { spellings } from './jsonc.ts'
import { type EntryFile, loadTree } from './tree.ts'
import { readManifest, workspaceManifests } from './workspaces.ts'

const MD_SUFFIX = /\.md$/u
const PATTERNS_DIR = '__patterns'
const DEP_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']

/**
 * The packages a tree path names. Every non-`__` segment is a literal package, and a
 * `@scope` directory binds to the segment after it, so `ts/next/@biomejs/biome.md`
 * names both `next` and `@biomejs/biome`.
 */
export function packagesInPath(treeRoot: string, filePath: string): string[] {
  const segments = relative(treeRoot, filePath).replace(MD_SUFFIX, '').split('/')
  // A language root names no package; a root-level `__patterns` has no language root above it.
  if (!segments[0]?.startsWith('__')) {
    segments.shift()
  }
  const packages: string[] = []
  for (let seg = segments.shift(); seg !== undefined; seg = segments.shift()) {
    if (seg === PATTERNS_DIR) {
      break // a pattern is cross-cutting: everything below names a topic, not a package
    }
    if (seg === '__context') {
      segments.shift() // the context name the reserved directory selects on
    } else if (seg.startsWith('@')) {
      const name = segments.shift()
      if (name !== undefined) {
        packages.push(`${seg}/${name}`)
      }
    } else if (!seg.startsWith('__')) {
      packages.push(seg)
    }
  }
  return packages
}

function namesIn(manifest: string, skipInvalid = false): string[] {
  const parsed = readManifest(manifest, skipInvalid)
  if (parsed === null) {
    return []
  }
  return DEP_FIELDS.flatMap((field) => {
    const deps = parsed[field]
    if (deps === null || typeof deps !== 'object') {
      return []
    }
    return Object.keys(deps as Record<string, unknown>)
  })
}

/**
 * Every package name the repository declares, in any dependency field, in the root
 * manifest and in every workspace package. A workspace root usually declares only the
 * tooling; the framework a delta binds on is a dependency of the package that uses it,
 * so reading the root alone reports a Next.js monorepo as having no Next.js.
 */
export function declaredPackages(dir: string, repo: string = dir): Set<string> {
  const root = namesIn(join(dir, 'package.json'))
  const members = workspaceManifests(dir).flatMap((p) => namesIn(join(dir, p), true))
  return new Set([
    ...root,
    ...members,
    ...bunInstall(dir),
    ...goTools(dir, repo),
    ...pythonProject(dir),
    ...rustCrate(dir),
    ...dotnetProject(dir),
  ])
}

/**
 * A project Bun installs holds its lockfile, so `bun` counts as declared there: no manifest
 * lists the package manager as a dependency, and `@types/bun` is only its typings.
 */
function bunInstall(dir: string): string[] {
  return ['bun.lock', 'bun.lockb'].some((name) => existsSync(join(dir, name))) ? ['bun'] : []
}

/**
 * The golangci-lint config a module uses: the nearest one walking up from the module to the
 * checkout, as the tool searches, in any spelling it reads.
 */
export function golangciConfigFor(dir: string, checkout: string): string | null {
  const root = resolve(checkout)
  for (let at = resolve(dir); ; at = dirname(at)) {
    const found = spellings('.golangci.yml')
      .map((name) => join(at, name))
      .find((p) => existsSync(p))
    if (found !== undefined) {
      return found
    }
    if (at === root || at === dirname(at)) {
      return null
    }
  }
}

const GOLANGCI_TOOL = /^\s*(?:tool\s+)?github\.com\/golangci\/golangci-lint\b/mu

/**
 * A directory holding a `pyproject.toml` is a Python project: the `pyproject` package in
 * the `python/` tree binds on it, since Python tools are declared inside that one file.
 */
function pythonProject(dir: string): string[] {
  return existsSync(join(dir, 'pyproject.toml')) ? ['pyproject'] : []
}

function rustCrate(dir: string): string[] {
  return existsSync(join(dir, 'Cargo.toml')) ? ['cargo'] : []
}

function dotnetProject(dir: string): string[] {
  if (
    existsSync(join(dir, 'Directory.Build.targets')) ||
    existsSync(join(dir, 'Directory.Build.props'))
  ) {
    return ['build']
  }
  try {
    return readdirSync(dir).some((name) => name.endsWith('.csproj')) ? ['build'] : []
  } catch {
    return []
  }
}

/**
 * The Go tools a module declares. go.mod has no devDependencies; a tool is declared by a
 * `tool` directive, or, for golangci-lint, which its authors advise against installing that
 * way, by the module holding its config, or by the repository root holding one shared file.
 */
function goTools(dir: string, repo: string): string[] {
  const goMod = join(dir, 'go.mod')
  if (!existsSync(goMod)) {
    return []
  }
  const declaresLinter =
    golangciConfigFor(dir, repo) !== null || GOLANGCI_TOOL.test(readFileSync(goMod, 'utf8'))
  return declaresLinter ? ['golangci-lint'] : []
}

/**
 * Every package name in scope for a program, read from the manifests between the program's
 * own directory and the repository root.
 *
 * A workspace root declares the tooling and each package declares what it uses, so the
 * union across the whole repository answers "does this repository use Next.js" and the
 * wrong question for "is this program a Bun program". An Expo application sitting beside a
 * Bun server declares neither the other's dependencies, and an entry that binds on one
 * must not reach the other.
 */
export function packagesForProgram(repo: string, programPath: string): Set<string> {
  const names = new Set<string>()
  let dir = dirname(join(repo, programPath))
  const root = resolve(repo)
  while (resolve(dir) !== root && dir !== dirname(dir)) {
    for (const name of namesIn(join(dir, 'package.json'))) {
      names.add(name)
    }
    dir = dirname(dir)
  }
  for (const name of namesIn(join(dir, 'package.json'))) {
    names.add(name)
  }
  return names
}

/**
 * An entry file binds a repository only when the repository uses every package the
 * file's path names. Without this, a Next.js delta is applied to a repository that has
 * no Next.js and reports a deviation from a rule that cannot apply to it.
 */
export function pathApplies(
  treeRoot: string,
  filePath: string,
  declared: Set<string>,
  contexts: Set<string> = new Set(),
): boolean {
  const context = contextInPath(treeRoot, filePath)
  if (context !== null && !contexts.has(context)) {
    return false
  }
  return packagesInPath(treeRoot, filePath).every((name) => declared.has(name))
}

/**
 * Go's cross-cutting patterns name no package, so nothing in their path says the project is
 * a Go module: they bind only a directory that holds a `go.mod`.
 */
export function patternsApply(treeRoot: string, filePath: string, dir: string): boolean {
  const [language, reserved] = relative(treeRoot, filePath).split('/')
  return !(language === 'go' && reserved === PATTERNS_DIR) || existsSync(join(dir, 'go.mod'))
}

const CONTEXT_DIR = '__context'
const I18N_PACKAGE = /^(?:@lingui\/|i18next$)/u

/**
 * The contexts a repository is in. These cut across language and package: a workspace
 * root and a single package need different answers from the same tool, and neither is
 * a function of which framework is in use.
 */
export function detectContexts(repo: string): Set<string> {
  const contexts = new Set<string>()
  const parsed = readManifest(join(repo, 'package.json'))
  if (parsed === null) {
    return contexts
  }
  // A turbo.json alone is a task runner over one package, which is not a workspace.
  if (parsed.workspaces !== undefined || existsSync(join(repo, 'pnpm-workspace.yaml'))) {
    contexts.add('monorepo')
  } else {
    contexts.add('single-package')
  }
  if (parsed.private === true) {
    contexts.add('application')
  } else if (publishes(parsed)) {
    contexts.add('library')
  }
  if (parsed.bin !== undefined) {
    contexts.add('cli')
  }
  if ([...declaredPackages(repo)].some((name) => I18N_PACKAGE.test(name))) {
    contexts.add('i18n')
  }
  return contexts
}

const BUILT_ENTRY = /\.[cm]?js"/u

const BUILT_TYPES = /\.d\.[cm]?ts"/u

/**
 * A package whose consumers read what it emits: one published with built JavaScript entry
 * points, or one that advertises built declarations, which is how a private package serves
 * TypeScript consumers in sibling repositories. A private app's hand-written `main`, or a
 * CLI a bundler builds, advertises no declarations and emits nothing for `tsc` to own.
 */
export function publishes(manifest: Record<string, unknown>): boolean {
  const entries = JSON.stringify([manifest.bin, manifest.main, manifest.exports])
  const declarations = JSON.stringify([manifest.types, manifest.typings, manifest.exports])
  return (manifest.private !== true && BUILT_ENTRY.test(entries)) || BUILT_TYPES.test(declarations)
}

/** Whether the nearest manifest above a program ships built output to its consumers. */
export function programPublishes(repo: string, programPath: string): boolean {
  const root = resolve(repo)
  for (let dir = dirname(join(repo, programPath)); ; dir = dirname(dir)) {
    const manifest = join(dir, 'package.json')
    if (existsSync(manifest)) {
      const parsed = readManifest(manifest)
      return parsed !== null && publishes(parsed)
    }
    if (resolve(dir) === root || dir === dirname(dir)) {
      return false
    }
  }
}

/** The context a `__context/<name>/` path selects on, if it is one. */
export function contextInPath(treeRoot: string, filePath: string): string | null {
  const segments = relative(treeRoot, filePath).split('/')
  const at = segments.indexOf(CONTEXT_DIR)
  if (at === -1 || at + 1 >= segments.length) {
    return null
  }
  return segments[at + 1] ?? null
}

/** The repository's tracked files, or null outside a git checkout. */
export function trackedFiles(repo: string): string[] | null {
  // -z: without it git quotes non-ASCII names, which no glob then matches.
  const run = Bun.spawnSync(['git', '-C', repo, 'ls-files', '-z'], {
    stderr: 'ignore',
    timeout: 30_000,
  })
  return run.exitCode === 0 ? run.stdout.toString().split('\0').filter(Boolean) : null
}

/**
 * The files project detection reads: the tracked ones, or a directory walk where git has
 * none to list (not a checkout, or one with nothing added yet).
 */
export function sourceFiles(repo: string): string[] {
  const tracked = trackedFiles(repo)
  if (tracked !== null && tracked.length > 0) {
    return tracked
  }
  const found: string[] = []
  const walk = (rel: string): void => {
    for (const entry of readdirSync(join(repo, rel), { withFileTypes: true })) {
      const path = rel === '' ? entry.name : `${rel}/${entry.name}`
      if (entry.isDirectory()) {
        if (entry.name !== '.git' && entry.name !== 'node_modules') {
          walk(path)
        }
      } else {
        found.push(path)
      }
    }
  }
  try {
    walk('')
  } catch {
    return found
  }
  return found
}

/**
 * The projects under a directory. One with a root manifest is a single project, its
 * workspaces included. One without is a set of independent projects in subdirectories, a
 * Go server beside a `frontend/`, each with its own manifest. A manifest nested inside
 * another project belongs to that project. A project with no config yet is still one: it is
 * what should adopt canon.
 */
export function projectRoots(repo: string): string[] {
  const tracked = sourceFiles(repo).filter((f) => !NOT_SOURCE.test(f))
  const excluded = [...excludedProjects(repo)]
  // An excluded path covers every project at or under it: the tree it names belongs to
  // someone else, whatever manifests its subdirectories hold.
  const isExcluded = (dir: string): boolean =>
    excluded.some((path) => dir === path || dir.startsWith(`${path}/`))
  const exemptDir = (dir: string): boolean => exemption(join(repo, dir)) !== null
  const byDepth = (a: string, b: string): number =>
    a.split('/').length - b.split('/').length || a.localeCompare(b)
  let jsRoots = ['.']
  if (!existsSync(join(repo, 'package.json'))) {
    jsRoots = []
    const manifests = tracked.filter((f) => basename(f) === 'package.json').map((f) => dirname(f))
    for (const dir of manifests.sort(byDepth)) {
      if (!(isExcluded(dir) || exemptDir(dir) || jsRoots.some((r) => dir.startsWith(`${r}/`)))) {
        jsRoots.push(dir)
      }
    }
  }
  // Every Go module is its own project, even inside a JavaScript one: it has its own
  // go.mod, its own dependencies and its own tools.
  const goRoots = tracked
    .filter((f) => basename(f) === 'go.mod')
    .map((f) => dirname(f))
    .filter((d) => !(isExcluded(d) || exemptDir(d)))
  const pythonRoots = tracked
    .filter((f) => basename(f) === 'pyproject.toml')
    .map((f) => dirname(f))
    .filter((d) => !(isExcluded(d) || exemptDir(d)))
  const rustRoots = tracked
    .filter((f) => basename(f) === 'Cargo.toml')
    .map((f) => dirname(f))
    .filter((d) => !(isExcluded(d) || exemptDir(d)))
  const dotnetRoots = tracked
    .filter(
      (f) =>
        f.endsWith('.csproj') ||
        basename(f) === 'Directory.Build.targets' ||
        basename(f) === 'Directory.Build.props',
    )
    .map((f) => dirname(f))
    .filter((d) => !(isExcluded(d) || exemptDir(d)))
  const roots = [
    ...new Set([...jsRoots, ...goRoots, ...pythonRoots, ...rustRoots, ...dotnetRoots]),
  ].sort(byDepth)
  if (roots.length === 0) {
    return [repo]
  }
  return roots.map((r) => join(repo, r))
}

/** Paths that hold no project of the repository's own: installs, vendored and fixture trees. */
export const NOT_SOURCE = /(?:^|\/)(?:node_modules|vendor|third_party|testdata|test-fixtures)\//u

export type CanonFile = {
  deviations: Record<string, string>
  exclude: string[]
  /** Why canon does not judge this tree (an upstream fork, a vendored project); null when it does. */
  exempt: string | null
  overlays: string[]
  contexts: string[]
  reconciled: string[]
  hasOverlays: boolean
  hasContexts: boolean
}

function stringList(value: unknown): string[] {
  if (typeof value === 'string' && value.length > 0) {
    return [value]
  }
  if (!Array.isArray(value)) {
    return []
  }
  return value.filter((item): item is string => typeof item === 'string')
}

function stringMap(value: unknown): Record<string, string> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return {}
  }
  const out: Record<string, string> = {}
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (typeof item === 'string') {
      out[key] = item
    }
  }
  return out
}

export function readCanonToml(path: string): CanonFile {
  let parsed: unknown
  try {
    parsed = Bun.TOML.parse(readFileSync(path, 'utf8'))
  } catch (err) {
    throw new Error(`${path}: not valid TOML`, { cause: err })
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${path}: not valid TOML`)
  }
  const raw = parsed as Record<string, unknown>
  return {
    deviations: stringMap(raw.deviations),
    exclude: stringList(raw.exclude),
    exempt: typeof raw.exempt === 'string' && raw.exempt.length > 0 ? raw.exempt : null,
    overlays: stringList(raw.overlays),
    contexts: stringList(raw.contexts),
    reconciled: stringList(raw.reconciled),
    hasOverlays: Object.hasOwn(raw, 'overlays'),
    hasContexts: Object.hasOwn(raw, 'contexts'),
  }
}

function emptyCanon(): CanonFile {
  return {
    deviations: {},
    exclude: [],
    exempt: null,
    overlays: [],
    contexts: [],
    reconciled: [],
    hasOverlays: false,
    hasContexts: false,
  }
}

/** User-level overlay list and context order; never deviations or exclude. */
export function userCanonPath(): string {
  const xdg = Bun.env.XDG_CONFIG_HOME
  const base = xdg !== undefined && xdg.length > 0 ? xdg : join(homedir(), '.config')
  return join(base, 'canon', 'canon.toml')
}

/**
 * The repository `canon.toml` plus user-level fallback for overlay list and context
 * order when the repo file omits those keys.
 */
export function consumerCanon(repo: string): CanonFile {
  const repoPath = join(repo, 'canon.toml')
  const repoFile = existsSync(repoPath) ? readCanonToml(repoPath) : emptyCanon()
  const userPath = userCanonPath()
  const userFile = existsSync(userPath) ? readCanonToml(userPath) : emptyCanon()
  return {
    deviations: repoFile.deviations,
    exclude: repoFile.exclude,
    exempt: repoFile.exempt,
    overlays: repoFile.hasOverlays ? repoFile.overlays : userFile.overlays,
    contexts: repoFile.hasContexts ? repoFile.contexts : userFile.contexts,
    reconciled: repoFile.reconciled,
    hasOverlays: repoFile.hasOverlays || userFile.hasOverlays,
    hasContexts: repoFile.hasContexts,
  }
}

function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/**
 * Canon files followed by each overlay tree in configured order. A missing overlay
 * source fails naming that source.
 */
export function applyOverlays(
  files: EntryFile[],
  roots: string[],
  repo: string,
): { files: EntryFile[]; reconciled: string[] } {
  const consumer = consumerCanon(repo)
  const reconciled = [...consumer.reconciled]
  const out = files.map((file) => ({ ...file, source: 0 }))
  consumer.overlays.forEach((overlay, i) => {
    const root = resolve(repo, overlay)
    if (!isDir(root)) {
      throw new Error(`overlay ${overlay}: not a loadable tree`)
    }
    const overlayToml = join(root, 'canon.toml')
    if (existsSync(overlayToml)) {
      reconciled.push(...readCanonToml(overlayToml).reconciled)
    }
    out.push(...loadTree(root, roots).map((file) => ({ ...file, source: i + 1 })))
  })
  return { files: out, reconciled }
}

export function declaredDeviations(repo: string): Set<string> {
  return new Set(Object.keys(consumerCanon(repo).deviations))
}

/**
 * The reason a directory's own `canon.toml` gives under `exempt`, or null. An exempt tree is
 * skipped whole by verify: an upstream fork whose divergence from canon is what keeps
 * rebasing on upstream cheap, or a vendored project nested in a repository.
 */
export function exemption(dir: string): string | null {
  const path = join(dir, 'canon.toml')
  return existsSync(path) ? readCanonToml(path).exempt : null
}

/**
 * The git checkout that tracks `dir`, so a project named on its own is judged as part of its
 * repository; `dir` itself when no checkout tracks it.
 */
export function enclosingCheckout(dir: string): string {
  const git = (...args: string[]) =>
    Bun.spawnSync(['git', '-C', dir, ...args], { stdout: 'pipe', stderr: 'ignore' })
  const up = git('rev-parse', '--show-cdup')
  const cdup = up.stdout.toString().trim()
  if (up.exitCode !== 0 || cdup === '' || git('ls-files', '-z').stdout.length === 0) {
    return dir
  }
  return join(dir, cdup, '.')
}

/** The projects at or under `dir`, a directory of `checkout`; none when canon.toml excludes it. */
export function projectsUnder(dir: string, checkout: string): string[] {
  if (dir === checkout) {
    return projectRoots(checkout)
  }
  const path = relative(checkout, dir)
  if ([...excludedProjects(checkout)].some((e) => path === e || path.startsWith(`${e}/`))) {
    return []
  }
  const found = projectRoots(checkout).filter((r) => r === dir || r.startsWith(`${dir}/`))
  return found.length > 0 ? found : [dir]
}

/**
 * Projects the root `canon.toml` names under `exclude`: code in the repository that it does
 * not own, such as a vendored third-party service, which canon has no standing to judge.
 */
export function excludedProjects(repo: string): Set<string> {
  const path = join(repo, 'canon.toml')
  if (!existsSync(path)) {
    return new Set()
  }
  return new Set(readCanonToml(path).exclude)
}

/**
 * Manifests that mark another language, keyed by the canon tree root that governs it.
 * Stay in lockstep with TREE_ROOTS in tree.ts; do not list a language until its tree lands.
 */
const LANGUAGE_MANIFESTS: [string, RegExp][] = [
  ['go', /(?:^|\/)go\.mod$/u],
  ['python', /(?:^|\/)pyproject\.toml$/u],
  ['rust', /(?:^|\/)Cargo\.toml$/u],
  ['dotnet', /(?:^|\/)(?:[^/]+\.csproj|Directory\.Build\.(?:props|targets))$/u],
]

/** The directories holding each non-TypeScript language's manifest. */
export function languageManifests(repo: string): Map<string, string[]> {
  const tracked = sourceFiles(repo).filter((f) => !NOT_SOURCE.test(f))
  const excluded = [...excludedProjects(repo)]
  const found = new Map<string, string[]>()
  for (const [language, pattern] of LANGUAGE_MANIFESTS) {
    const dirs = tracked
      .filter((f) => pattern.test(f))
      .map((f) => dirname(f))
      .filter((dir) => !excluded.some((path) => dir === path || dir.startsWith(`${path}/`)))
    if (dirs.length > 0) {
      found.set(
        language,
        [...new Set(dirs)].sort((a, b) => a.localeCompare(b)),
      )
    }
  }
  return found
}
