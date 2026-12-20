import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import {
  consumerCanon,
  contextInPath,
  declaredPackages,
  detectContexts,
  packagesInPath,
  pathApplies,
  patternsApply,
  projectRoots,
} from './detect.ts'
import { isPlainObject, spellings } from './jsonc.ts'
import { mergeShallow, type Program, programsFor, programTarget } from './programs.ts'
import { artifactPath, type Entry, type EntryFile, resolveKey } from './tree.ts'

export type Target = {
  packages: Set<string>
  contexts: Set<string>
  /** Declared `__context/<name>/` merge order; later names win on a shared key. */
  contextOrder?: string[]
  /** The project directory, when the target was detected from one. */
  dir?: string
}

/** What a repository declares and which contexts it is in, as verify sees it at the root. */
export function detectTarget(dir: string, repo: string = dir): Target {
  const contexts = detectContexts(dir)
  const consumer = consumerCanon(repo)
  if (consumer.hasContexts) {
    for (const name of consumer.contexts) {
      contexts.add(name)
    }
  }
  return {
    packages: declaredPackages(dir, repo),
    contexts,
    contextOrder: consumer.contexts,
    dir,
  }
}

function fileRel(file: EntryFile): string {
  return relative(file.root, file.path)
}

/**
 * Entry files most general first, later overlay last: the order deltas merge in, so the
 * last file stating a key is the one that holds. A file that displaces another's entry
 * (`supersedes-in-context`) is the more specific of the two whatever their paths.
 */
export function bySpecificity(files: EntryFile[], order: string[] = []): EntryFile[] {
  const depth = (f: EntryFile): number => relative(f.root, f.path).split('/').length
  const ctx = (f: EntryFile): number => {
    if (order.length === 0) {
      return 0
    }
    const name = contextInPath(f.root, f.path)
    if (name === null) {
      return -1
    }
    const at = order.indexOf(name)
    return at === -1 ? order.length : at
  }
  const sorted = [...files].sort(
    (a, b) =>
      a.source - b.source ||
      ctx(a) - ctx(b) ||
      depth(a) - depth(b) ||
      fileRel(a).localeCompare(fileRel(b)),
  )
  // Bounded so a supersession cycle cannot spin.
  for (let pass = 0; pass < sorted.length * sorted.length; pass += 1) {
    const at = sorted.findIndex((f, i) => lastDisplacedBy(sorted, f) > i)
    const [file] = at === -1 ? [] : sorted.splice(at, 1)
    if (file === undefined) {
      break
    }
    sorted.splice(lastDisplacedBy(sorted, file) + 1, 0, file)
  }
  return sorted
}

/** Index of the last file holding an entry `file` displaces; -1 when it displaces none here. */
function lastDisplacedBy(files: EntryFile[], file: EntryFile): number {
  const displaced = new Set(file.entries.flatMap((e) => e.supersedes))
  return files.findLastIndex((f) => f !== file && f.entries.some((e) => displaced.has(e.id)))
}

/** The entry files that bind a target, in `bySpecificity` order. */
export function boundFiles(files: EntryFile[], target: Target): EntryFile[] {
  const { dir } = target
  return bySpecificity(
    files.filter(
      (f) =>
        pathApplies(f.root, f.path, target.packages, target.contexts) &&
        (dir === undefined || patternsApply(f.root, f.path, dir)),
    ),
    target.contextOrder,
  )
}

/**
 * Declared packages no entry file names. These are what canon has nothing to say about
 * for this repository, which is the list an adopter reads to see coverage.
 */
export function uncoveredPackages(files: EntryFile[], target: Target): string[] {
  const named = new Set(files.flatMap((f) => packagesInPath(f.root, f.path)))
  return [...target.packages].filter((p) => !named.has(p)).sort((a, b) => a.localeCompare(b))
}

const JSON_ARTIFACT = /\.jsonc?$/u

export type Resolved = {
  artifact: string
  config: Record<string, unknown>
  /**
   * The artifact file's own text, for a format canon cannot write back (TOML, YAML, XML,
   * `go.mod`). Such an artifact is complete in its one file, so nothing is merged.
   */
  raw: string | null
  entries: Entry[]
}

/**
 * One standalone config for a target: the base artifact with every binding delta merged
 * over it the way the tool merges `extends`. Each delta's own `extends` names the base it
 * sits on, so only its own values are merged; merging its whole chain again would repeat
 * the base's overrides.
 */
export function resolveArtifact(
  files: EntryFile[],
  target: Target,
  artifact: string,
): Resolved | null {
  const names = spellings(artifact)
  const carrying = boundFiles(files, target).filter((f) => names.some((n) => f.artifacts.has(n)))
  if (carrying.length === 0) {
    return null
  }
  let config: Record<string, unknown> = {}
  for (const file of carrying) {
    const value = names.map((n) => file.artifacts.get(n)).find((v) => v !== undefined)
    if (isPlainObject(value)) {
      const { extends: _parent, ...own } = value
      config = mergeShallow(config, own)
    }
  }
  const keyed = new Set(names)
  // An entry elsewhere in the tree can explain this file's artifact through a cross-file key.
  const entries = files.flatMap((home) =>
    home.entries.filter((e) =>
      e.keys.some((k) => {
        const t = resolveKey(files, home, k)
        return t.file !== undefined && carrying.includes(t.file) && keyed.has(t.artifact)
      }),
    ),
  )
  const [only] = carrying
  const held = names.find((n) => only?.artifacts.has(n))
  const raw =
    JSON_ARTIFACT.test(artifact) ||
    carrying.length !== 1 ||
    only === undefined ||
    held === undefined
      ? null
      : readFileSync(artifactPath(only.path, held), 'utf8')
  return {
    artifact,
    config,
    raw,
    entries,
  }
}

/** Where an ID lives: the entry and the file that holds it. */
export function findEntry(
  files: EntryFile[],
  id: string,
): { entry: Entry; file: EntryFile } | null {
  for (const file of files) {
    const entry = file.entries.find((e) => e.id === id)
    if (entry !== undefined) {
      return { entry, file }
    }
  }
  return null
}

/**
 * The tool an artifact configures: the last package the most general file carrying it
 * names. The packages before it are what the file binds on (`expo` for the Expo bunfig),
 * and asking for the config does not adopt those.
 */
function toolPackages(tree: { files: EntryFile[]; root: string }, artifact: string): string[] {
  const carrying = tree.files
    .filter((f) => f.artifacts.has(artifact))
    .map((f) => packagesInPath(tree.root, f.path))
    .sort((a, b) => a.length - b.length)
  return carrying[0]?.slice(-1) ?? []
}

/** The manifest that makes a directory a project of a language root; a root not listed has none to ask for. */
const LANGUAGE_MANIFEST: Record<string, string> = {
  ts: 'package.json',
  go: 'go.mod',
  python: 'pyproject.toml',
  rust: 'Cargo.toml',
}

/** Whether a project is one the artifact's language root governs: a Go module adopts no tsconfig. */
function speaksLanguageOf(files: EntryFile[], root: string, artifact: string): boolean {
  const manifests = files
    .filter((f) => f.artifacts.has(artifact))
    .map((f) => LANGUAGE_MANIFEST[relative(f.root, f.path).split('/')[0] ?? ''])
  return manifests.some((m) => m === undefined || existsSync(join(root, m)))
}

export type ProgramResolution = {
  /** The project root, relative to the directory resolved; `.` for the directory itself. */
  project: string
  /** The config the program reads, relative to its project root. */
  program: string
  /** Whether the project holds this config yet; if not, the resolution is what it should adopt. */
  present: boolean
  target: Target
  resolved: Resolved | null
}

/**
 * The artifact each program in a directory should hold. Every project root is visited, and
 * within it every program the artifact governs, bound the way verify binds it: a workspace
 * by what it declares, a consumed or published program in the library context. A project
 * that does not hold the config yet gets what it should adopt, resolved for the project as
 * a whole. An override replaces the detected packages or contexts for every program.
 */
export function resolveRepo(
  tree: { files: EntryFile[]; root: string },
  repo: string,
  artifact: string,
  override: Partial<Target> = {},
): ProgramResolution[] {
  return projectRoots(repo).flatMap((root) => {
    const found = detectTarget(root, repo)
    const packages = declaredPackages(root, repo)
    // `canon resolve X > X` leaves the shell's empty X behind before canon runs; an empty
    // file is the project not holding the config yet, which `{}` is not.
    let programs: Program[] = programsFor(root, artifact, repo).filter(
      (p) => statSync(join(root, p.label), { throwIfNoEntry: false })?.size !== 0,
    )
    const present = programs.length > 0
    if (!present) {
      programs = speaksLanguageOf(tree.files, root, artifact)
        ? [{ label: artifact, config: {}, consumed: false }]
        : []
    }
    return programs.map((program) => {
      const detected = programTarget(root, program, packages, found.contexts)
      // Asking for a config the project does not hold yet is adopting its tool, so the
      // tool counts as declared even before the manifest lists it.
      if (!present) {
        detected.packages = new Set([...detected.packages, ...toolPackages(tree, artifact)])
      }
      const target = {
        packages: override.packages ?? detected.packages,
        contexts: override.contexts ?? detected.contexts,
        contextOrder: found.contextOrder,
        dir: root,
      }
      return {
        project: relative(repo, root) || '.',
        program: program.label,
        present,
        target,
        resolved: resolveArtifact(tree.files, target, artifact),
      }
    })
  })
}
