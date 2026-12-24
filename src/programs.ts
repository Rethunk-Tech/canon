import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import {
  consumerCanon,
  exemption,
  golangciConfigFor,
  packagesForProgram,
  programPublishes,
} from './detect.ts'
import { atPath, isPlainObject, parseConfig, spellings } from './jsonc.ts'
import { UnreadableConfig } from './tstokens.ts'
import { inheritRootTasks } from './turbo.ts'
import { workspaceManifests } from './workspaces.ts'

/** Resolve one `extends` target the way Biome does: relative path, or a package name. */
export function parentPathOf(parent: string, from: string, checkout?: string): string {
  // `//` is Biome's name for the root config a nested one inherits: the nearest one above it.
  if (parent === '//' && checkout !== undefined) {
    const top = resolve(checkout)
    for (let dir = dirname(dirname(resolve(from))); inside(top, dir); dir = dirname(dir)) {
      const found = findConfig(dir, 'biome.jsonc')
      if (found !== null || dir === top) {
        return found ?? parent
      }
    }
  }
  if (isAbsolute(parent)) {
    return parent
  }
  if (parent.startsWith('.')) {
    return join(dirname(from), parent)
  }
  // A workspace installs its tooling once at the root, so the package a nested config
  // extends is found by walking up through every enclosing node_modules.
  const stop = checkout === undefined ? dirname(from) : resolve(checkout)
  let dir = dirname(from)
  while (dir !== stop && dir !== dirname(dir)) {
    const candidate = join(dir, 'node_modules', parent)
    if (existsSync(candidate)) {
      return candidate
    }
    dir = dirname(dir)
  }
  const candidate = join(dir, 'node_modules', parent)
  return existsSync(candidate) ? candidate : join(dirname(from), 'node_modules', parent)
}

/**
 * Biome merges object-valued keys and replaces arrays, except `overrides`, which it
 * concatenates parent-first. Measured against the tool: a file matched only by a
 * parent's override still picks that override up through an `extends`.
 */
export function mergeShallow(
  base: Record<string, unknown>,
  over: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base }
  for (const [k, v] of Object.entries(over)) {
    const prev = out[k]
    if (k === 'overrides' && Array.isArray(prev) && Array.isArray(v)) {
      out[k] = [...prev, ...v]
    } else if (isPlainObject(prev) && isPlainObject(v)) {
      out[k] = mergeShallow(prev, v)
    } else {
      out[k] = v
    }
  }
  return out
}

/**
 * The repository file an artifact governs. An artifact is named for the file it is —
 * canon's `tsconfig.json` governs the repository's `tsconfig.json` — because a tool's
 * config filename is a fact about the tool, not a choice canon gets to restate. The
 * second spelling is allowed because JSON and JSONC name the same file to every tool
 * that reads comments.
 *
 * A workflow artifact is the exception: GitHub reads a workflow only from the checkout's
 * `.github/workflows/`, never from a workspace directory, so that is the only path it
 * governs.
 */
export function findConfig(dir: string, artifactName: string, repo: string = dir): string | null {
  const lookup = (base: string): string | undefined =>
    spellings(artifactName)
      .map((name) => join(base, name))
      .find((p) => existsSync(p))
  const local = lookup(dir)
  if (local !== undefined) {
    return local
  }
  const workflow = spellings(artifactName)
    .map((name) => join(repo, '.github', 'workflows', name))
    .find((p) => existsSync(p))
  if (workflow !== undefined) {
    return workflow
  }
  return dir !== repo && basename(artifactName).startsWith('.golangci.')
    ? golangciConfigFor(dir, repo)
    : null
}

function isFile(path: string): boolean {
  return existsSync(path) && statSync(path).isFile()
}

/** The file tsc opens for a path: as written, with `.json`, or a directory's tsconfig.json. */
export function tsFileAt(path: string): string | null {
  return [path, `${path}.json`, join(path, 'tsconfig.json')].find(isFile) ?? null
}

/** Match `subpath` against a package.json `exports` map, including one `*` pattern. */
function exportTarget(exports: unknown, subpath: string): string | null {
  const pick = (v: unknown): string | null => {
    if (typeof v === 'string') {
      return v
    }
    if (Array.isArray(v)) {
      return v.map(pick).find((t) => t !== null) ?? null
    }
    if (isPlainObject(v)) {
      return (
        Object.values(v)
          .map(pick)
          .find((t) => t !== null) ?? null
      )
    }
    return null
  }
  if (!isPlainObject(exports)) {
    return subpath === '.' ? pick(exports) : null
  }
  for (const [key, target] of Object.entries(exports)) {
    const star = key.indexOf('*')
    if (star === -1) {
      if (key === subpath) {
        return pick(target)
      }
    } else if (
      subpath.length >= key.length - 1 &&
      subpath.startsWith(key.slice(0, star)) &&
      subpath.endsWith(key.slice(star + 1))
    ) {
      const hit = subpath.slice(star, subpath.length - (key.length - star - 1))
      return pick(target)?.replaceAll('*', hit) ?? null
    }
  }
  return null
}

function tsFileInPackage(root: string, sub: string): string | null {
  let manifest: Record<string, unknown> = {}
  try {
    const parsed = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as unknown
    manifest = isPlainObject(parsed) ? parsed : {}
  } catch {
    // a package without a readable manifest still resolves by literal path
  }
  const target = exportTarget(manifest.exports, sub === '' ? '.' : `./${sub}`)
  const viaExports = target === null ? null : tsFileAt(join(root, target))
  if (viaExports !== null) {
    return viaExports
  }
  if (sub !== '') {
    return tsFileAt(join(root, sub))
  }
  const field = typeof manifest.tsconfig === 'string' ? manifest.tsconfig : 'tsconfig.json'
  return tsFileAt(join(root, field))
}

/**
 * Resolve a tsconfig `extends` the way tsc does: a relative or absolute file, else a
 * package found by walking up node_modules, via its `exports`, a literal subpath, or its
 * `tsconfig` field. Null when nothing resolves (typically node_modules not installed).
 */
function tsParentPath(parent: string, from: string): string | null {
  if (isAbsolute(parent) || parent.startsWith('.')) {
    return tsFileAt(resolve(dirname(from), parent))
  }
  const parts = parent.split('/')
  const nameLen = parent.startsWith('@') ? 2 : 1
  const pkg = parts.slice(0, nameLen).join('/')
  const sub = parts.slice(nameLen).join('/')
  for (let dir = dirname(resolve(from)); ; dir = dirname(dir)) {
    const root = join(dir, 'node_modules', pkg)
    if (existsSync(root)) {
      return tsFileInPackage(root, sub)
    }
    if (dir === dirname(dir)) {
      return null
    }
  }
}

/** tsc inherits every key but `references`; `compilerOptions` merges key by key, the rest replace. */
function mergeTs(
  base: Record<string, unknown>,
  over: Record<string, unknown>,
): Record<string, unknown> {
  const { references: _drop, ...inherited } = base
  const out = { ...inherited, ...over }
  if (isPlainObject(base.compilerOptions) && isPlainObject(over.compilerOptions)) {
    out.compilerOptions = { ...base.compilerOptions, ...over.compilerOptions }
  }
  return out
}

/**
 * Read a repo's config as the tool sees it: its own `extends` chain resolved, parent
 * first. Comparing the file as written would report every repo that legitimately
 * inherits a value it never restates. The merged `extends` lists every parent along the
 * chain, so a repository that extends a shared base which extends canon is not judged on
 * its own file alone.
 */
export function resolveChain(
  configPath: string,
  checkout: string,
  seen = new Set<string>(),
  unresolved: string[] = [],
): Record<string, unknown> {
  const abs = resolve(configPath)
  // The ancestors of this config, not every config visited: a parent two siblings share
  // is read once per branch, and only a cycle back to an ancestor is cut.
  if (seen.has(abs)) {
    return {}
  }
  seen.add(abs)

  let self: Record<string, unknown>
  try {
    const parsed = parseConfig(abs, readFileSync(abs, 'utf8'))
    self = isPlainObject(parsed) ? parsed : {}
    if (basename(abs) === 'Cargo.toml') {
      self = inheritWorkspaceLints(self, abs, checkout)
    }
    if (MSBUILD.includes(basename(abs))) {
      self = msbuildProperties(self, dirname(abs), checkout)
    }
  } catch (error) {
    if (error instanceof UnreadableConfig) {
      throw error
    }
    return {}
  }
  const extendsField = self.extends
  if (extendsField === undefined) {
    return self
  }

  let parents: unknown[] = [extendsField]
  if (Array.isArray(extendsField)) {
    parents = extendsField
  }
  const names = parents.filter((p): p is string => typeof p === 'string')
  if (basename(abs).startsWith('tsconfig')) {
    let tsMerged: Record<string, unknown> = {}
    const chain: string[] = []
    for (const name of names) {
      const path = tsParentPath(name, abs)
      if (path === null) {
        unresolved.push(name)
        chain.push(name)
      } else {
        const parent = resolveChain(path, checkout, new Set(seen), unresolved)
        chain.push(name, path, ...extendsOf(parent))
        tsMerged = mergeTs(tsMerged, parent)
      }
    }
    return { ...mergeTs(tsMerged, self), extends: chain }
  }
  const paths = names
    .map((p) => parentPathOf(p, abs, checkout))
    .filter((p) => existsSync(p) && inside(checkout, p))

  let merged: Record<string, unknown> = {}
  const chain = [...names, ...paths]
  for (const path of paths) {
    const parent = resolveChain(path, checkout, new Set(seen))
    chain.push(...extendsOf(parent))
    merged = mergeShallow(merged, parent)
  }
  return { ...mergeShallow(merged, self), extends: chain }
}

function extendsOf(config: Record<string, unknown>): string[] {
  const field = config.extends
  return (Array.isArray(field) ? field : [field]).filter((p): p is string => typeof p === 'string')
}

// In the order MSBuild imports them.
const MSBUILD = ['Directory.Build.props', 'Directory.Build.targets']

/** A project imports the nearest of each file at or above it, and a later unconditional property group overrides an earlier one. */
function msbuildProperties(
  self: Record<string, unknown>,
  from: string,
  checkout: string,
): Record<string, unknown> {
  const nearest = (name: string, dir: string): string | null => {
    const path = join(dir, name)
    if (existsSync(path)) {
      return path
    }
    return dir === resolve(checkout) || dir === dirname(dir) ? null : nearest(name, dirname(dir))
  }
  const groups = MSBUILD.map((name) => nearest(name, from))
    .filter((path) => path !== null)
    .flatMap((path) => {
      const project = atPath(parseConfig(path, readFileSync(path, 'utf8')), 'Project')
      return isPlainObject(project) ? [project.PropertyGroup].flat() : []
    })
    .filter((group) => isPlainObject(group) && group['@Condition'] === undefined)
  const project = isPlainObject(self.Project) ? self.Project : {}
  return { ...self, Project: { ...project, PropertyGroup: Object.assign({}, ...groups) } }
}

/** A crate with `[lints] workspace = true` takes the `[workspace.lints]` of the nearest ancestor manifest that has them. */
function inheritWorkspaceLints(
  self: Record<string, unknown>,
  abs: string,
  checkout: string,
): Record<string, unknown> {
  if (!isPlainObject(self.lints) || self.lints.workspace !== true) {
    return self
  }
  // A package that is its own workspace root reads the lints it declares itself.
  const own = isPlainObject(self.workspace) ? self.workspace.lints : undefined
  if (own !== undefined) {
    return { ...self, lints: own }
  }
  const root = resolve(checkout)
  for (let dir = dirname(abs); ; dir = dirname(dir)) {
    const manifest = join(dir, 'Cargo.toml')
    if (manifest !== abs && existsSync(manifest)) {
      const parsed = parseConfig(manifest, readFileSync(manifest, 'utf8'))
      const lints =
        isPlainObject(parsed) && isPlainObject(parsed.workspace)
          ? parsed.workspace.lints
          : undefined
      if (lints !== undefined) {
        return { ...self, lints }
      }
    }
    if (dir === root || dirname(dir) === dir) {
      return self
    }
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

function referencedProjects(
  configPath: string,
  config: Record<string, unknown>,
  checkout: string,
): string[] {
  const { references } = config
  if (!Array.isArray(references)) {
    return []
  }
  return (
    references
      .map((r) => (r as { path?: unknown }).path)
      .filter((p): p is string => typeof p === 'string')
      // A reference may name the project's directory rather than its config file.
      .map((p) => {
        const at = join(dirname(configPath), p)
        return existsSync(at) && statSync(at).isDirectory() ? join(at, 'tsconfig.json') : at
      })
      .filter((p) => existsSync(p) && inside(checkout, p))
  )
}

/**
 * A solution-style root compiles nothing itself: `files: []` beside `references` means the
 * real programs are the referenced projects. Reading only the root reports every setting
 * as unset against a file that was never going to hold one.
 */
function isSolution(config: Record<string, unknown>): boolean {
  return Array.isArray(config.files) && config.files.length === 0 && config.include === undefined
}

/** What a walk through project references is looking for, and where. */
type Scope = {
  repo: string
  artifactName: string
  checkout: string
}

/** Every program an artifact governs under one directory, following project references. */
function programsAt(
  root: string,
  scope: Scope,
  consumed = false,
  ancestors: ReadonlySet<string> = new Set(),
): Program[] {
  const { repo, artifactName, checkout } = scope
  const path = findConfig(root, artifactName, checkout)
  // tsc rejects a reference cycle; stopping at the revisit keeps a mistake from crashing the run.
  if (path === null || ancestors.has(resolve(path))) {
    return []
  }
  let config: Record<string, unknown>
  const unresolved: string[] = []
  try {
    config = resolveChain(path, checkout, new Set(), unresolved)
  } catch (error) {
    if (error instanceof UnreadableConfig) {
      return [{ label: relative(repo, path), config: {}, consumed, unreadable: error.message }]
    }
    throw error
  }
  // A virtual manifest has no package of its own, so a package-level key has nothing to bind.
  if (
    basename(path) === 'Cargo.toml' &&
    isPlainObject(config.workspace) &&
    !isPlainObject(config.package)
  ) {
    return []
  }
  const solution = isSolution(config)
  // A project with sources of its own reads the declarations its references write, so
  // they have to emit (TS6310); a solution's references only have to type-check.
  const referenced = referencedProjects(path, config, checkout).flatMap((p) =>
    programsAt(
      dirname(p),
      { repo, artifactName: basename(p), checkout },
      !solution,
      new Set([...ancestors, resolve(path)]),
    ),
  )
  if (solution) {
    return referenced
  }
  const note =
    unresolved.length === 0
      ? {}
      : {
          note: `extends ${unresolved.map((u) => `"${u}"`).join(', ')} not resolved (node_modules not installed?), judged as written`,
        }
  return [{ label: relative(repo, path), config, consumed, ...note }, ...referenced]
}

/**
 * Every program an artifact governs in this repository. In a workspace the root config is
 * not the program: each package compiles its own sources under its own `tsconfig.json`,
 * and a repository whose root holds nothing but `workspaces` would otherwise verify as
 * having no TypeScript at all.
 */
export function programsFor(
  repo: string,
  artifactName: string,
  checkout: string = repo,
): Program[] {
  // One `bun install` lays out every workspace's node_modules, so the install settings
  // canon states in bunfig.toml are the root's alone; a package's own file holds test settings.
  const excluded = consumerCanon(repo).exclude
  const owned = (dir: string): boolean => {
    const path = relative(repo, dir)
    const under = excluded.some((e) => path === e || path.startsWith(`${e}/`))
    return exemption(dir) === null && !under
  }
  const roots =
    artifactName === 'bunfig.toml' ? [repo] : [repo, ...workspaceDirs(repo).filter(owned)]
  // A package is reached both as a workspace root and through another's references, in
  // directory-listing order; it is consumed if any path to it consumes it.
  const byLabel = new Map<string, Program>()
  for (const p of roots.flatMap((root) => programsAt(root, { repo, artifactName, checkout }))) {
    const seen = byLabel.get(p.label)
    byLabel.set(
      p.label,
      seen === undefined ? p : { ...seen, consumed: seen.consumed || p.consumed },
    )
  }
  const programs = [...byLabel.values()]
  return basename(artifactName).startsWith('turbo.') ? inheritRootTasks(programs) : programs
}

/**
 * Whether a config governs the whole tree beneath it. A root linter config, unlike a root
 * tsconfig, applies to every workspace under it.
 */
export function governsTree(program: Program): boolean {
  const name = basename(program.label)
  if (name.startsWith('tsconfig')) {
    return false
  }
  return dirname(program.label) === '.' || name.startsWith('.golangci.')
}

export type ProgramTarget = {
  packages: Set<string>
  contexts: Set<string>
}

/**
 * What binds one program. An entry binds a program, not just a repository: a workspace
 * declares what it uses, and an Expo application beside a Bun server must not inherit the
 * other's entries. A program whose output other code consumes has to emit, whatever the
 * repository is, so it is in the library context by itself.
 */
export function programTarget(
  repo: string,
  program: Program,
  repoPackages: Set<string>,
  repoContexts: Set<string>,
): ProgramTarget {
  const packages = governsTree(program) ? repoPackages : packagesForProgram(repo, program.label)
  const contexts =
    program.consumed || programPublishes(repo, program.label)
      ? new Set([...repoContexts, 'library'])
      : repoContexts
  return { packages, contexts }
}

export type Program = {
  label: string
  config: Record<string, unknown>
  /** Another program reads this one's output, so it cannot disable emit. */
  consumed: boolean
  /** Why the config could not be read; its keys are not judged. */
  unreadable?: string
  /** A caveat that does not stop the verdict, e.g. an `extends` that could not be resolved. */
  note?: string
}

/** The package directories a workspace root declares. */
export function workspaceDirs(repo: string): string[] {
  return workspaceManifests(repo).map((p) => dirname(join(repo, p)))
}

/** A program whose `lib` is stated and leaves out the DOM never runs in a browser. */
function runsInBrowser(program: Program): boolean {
  const lib = atPath(program.config, 'compilerOptions.lib')
  return !Array.isArray(lib) || lib.some((l) => String(l).toLowerCase().startsWith('dom'))
}

/**
 * Whether every file a glob can reach belongs to a program that never runs in a browser:
 * the nearest program above the glob's literal prefix is one, and no browser program sits
 * beneath it. A glob that opens with a wildcard has no prefix and proves nothing.
 */
export function serverOnlyIn(programs: Program[]): (glob: string) => boolean {
  const dirs = programs.map((p) => ({ dir: dirname(p.label), browser: runsInBrowser(p) }))
  const within = (child: string, parent: string): boolean =>
    parent === '.' || child === parent || child.startsWith(`${parent}/`)
  return (glob) => {
    const literal: string[] = []
    for (const seg of glob.split('/')) {
      if (seg.includes('*')) {
        break
      }
      literal.push(seg)
    }
    if (literal.length === 0) {
      return false
    }
    const prefix = glob.includes('*') ? literal.join('/') : dirname(glob)
    const [nearest] = dirs
      .filter((d) => within(prefix, d.dir))
      .sort((a, b) => b.dir.length - a.dir.length)
    return (
      nearest !== undefined &&
      !nearest.browser &&
      !dirs.some((d) => d.browser && d.dir !== '.' && within(d.dir, prefix))
    )
  }
}
