import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { deepEqual, leafPaths } from './jsonc.ts'
import { artifactPath, type Entry, type EntryFile, loadTree, TREE_ROOTS } from './tree.ts'

/** The fields a consumer acts on. Prose edits to Why and Instead of change nothing to fix. */
const MD_SUFFIX = /\.md$/u

const ACTIONABLE = [
  'rule',
  'severity',
  'keys',
  'forbids',
  'supersedes',
  'check',
  'implements',
] as const

function entriesById(files: EntryFile[]): Map<string, Entry> {
  return new Map(files.flatMap((f) => f.entries.map((e) => [e.id, e] as const)))
}

function artifactLeaves(files: EntryFile[], root: string): Map<string, Map<string, unknown>> {
  const out = new Map<string, Map<string, unknown>>()
  for (const file of files) {
    const dir = relative(root, file.path).replace(MD_SUFFIX, '')
    for (const [name, value] of file.artifacts) {
      out.set(`${dir}/${name}`, leafPaths(value))
    }
  }
  return out
}

const SCRIPT_ARTIFACT = /\.[cm]?[jt]s$/u

/**
 * A script artifact's text, by the same name `artifactLeaves` gives it. The static reader
 * keeps literals only, so a changed expression (`turbopack.root`) shows in no leaf.
 */
function scriptSources(files: EntryFile[], root: string): Map<string, string> {
  return new Map(
    files.flatMap((file) =>
      [...file.artifacts.keys()]
        .filter((name) => SCRIPT_ARTIFACT.test(name))
        .map((name) => [
          `${relative(root, file.path).replace(MD_SUFFIX, '')}/${name}`,
          readFileSync(artifactPath(file.path, name), 'utf8'),
        ]),
    ),
  )
}

type EntryChange = {
  id: string
  kind: 'added' | 'removed' | 'changed'
  fields: string[]
}

type ValueChange = {
  artifact: string
  key: string
  from: unknown
  to: unknown
}

export type TreeDiff = {
  entries: EntryChange[]
  values: ValueChange[]
}

const SHARED = 'shared'

/** Files under `shared/` added, removed or changed between two trees: a consumer's copy of each is now stale. */
export function sharedChanges(beforeRoot: string, afterRoot: string): string[] {
  const read = (root: string): Map<string, string> => {
    const dir = join(root, SHARED)
    return new Map(
      existsSync(dir)
        ? readdirSync(dir).map((name) => [name, readFileSync(join(dir, name), 'utf8')])
        : [],
    )
  }
  const [was, now] = [read(beforeRoot), read(afterRoot)]
  return [...new Set([...was.keys(), ...now.keys()])]
    .filter((name) => was.get(name) !== now.get(name))
    .sort(byCodeUnit)
    .map((name) => `${SHARED}/${name}`)
}

/** Code-unit order, which is what a bare `sort()` gives. */
export function byCodeUnit(a: string, b: string): number {
  if (a === b) {
    return 0
  }
  return a < b ? -1 : 1
}

/** What changed between two canon trees that a consumer reconciled against the first must look at. */
export function diffTrees(
  before: EntryFile[],
  beforeRoot: string,
  after: EntryFile[],
  afterRoot: string,
): TreeDiff {
  const was = entriesById(before)
  const now = entriesById(after)
  const entries: EntryChange[] = []
  for (const [id, entry] of now) {
    const old = was.get(id)
    if (old === undefined) {
      entries.push({ id, kind: 'added', fields: [] })
    } else {
      const fields = ACTIONABLE.filter((f) => !deepEqual(old[f], entry[f]))
      if (fields.length > 0) {
        entries.push({ id, kind: 'changed', fields })
      }
    }
  }
  for (const id of was.keys()) {
    if (!now.has(id)) {
      entries.push({ id, kind: 'removed', fields: [] })
    }
  }
  entries.sort((a, b) => a.id.localeCompare(b.id))

  const oldLeaves = artifactLeaves(before, beforeRoot)
  const newLeaves = artifactLeaves(after, afterRoot)
  const oldSources = scriptSources(before, beforeRoot)
  const newSources = scriptSources(after, afterRoot)
  const values: ValueChange[] = []
  for (const artifact of [...new Set([...oldLeaves.keys(), ...newLeaves.keys()])].sort(
    byCodeUnit,
  )) {
    const from = oldLeaves.get(artifact) ?? new Map<string, unknown>()
    const to = newLeaves.get(artifact) ?? new Map<string, unknown>()
    const changed = [...new Set([...from.keys(), ...to.keys()])]
      .sort(byCodeUnit)
      .filter((key) => !deepEqual(from.get(key), to.get(key)))
    values.push(...changed.map((key) => ({ artifact, key, from: from.get(key), to: to.get(key) })))
    const [src, dst] = [oldSources.get(artifact), newSources.get(artifact)]
    if (changed.length === 0 && src !== dst) {
      const digest = (text: string | undefined): string | undefined =>
        text === undefined ? undefined : Bun.hash(text).toString(16)
      values.push({ artifact, key: '(source)', from: digest(src), to: digest(dst) })
    }
  }
  return { entries, values }
}

const EXTRACT_MS = 30_000
const EXTRACT_BYTES = 33_554_432

function spawnFailed(res: ReturnType<typeof spawnSync>, fallback: string): string | null {
  if (res.status === 0) {
    return null
  }
  const err = res.stderr?.toString().trim() || res.error?.message || fallback
  return err
}

/** A git ref of the canon repository, extracted to a scratch directory. */
export function extractRef(repo: string, ref: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'canon-diff-'))
  const fail = (detail: string): never => {
    rmSync(dir, { recursive: true, force: true })
    throw new Error(`cannot read ${ref}: ${detail}`)
  }
  if (ref.startsWith('-')) {
    fail('a ref cannot start with a dash')
  }
  // An installed package sits inside its consumer's repository, whose refs are not canon's.
  const prefix = spawnSync('git', ['-C', repo, 'rev-parse', '--show-prefix'], {
    encoding: 'utf8',
    timeout: EXTRACT_MS,
  })
  if (prefix.status !== 0 || prefix.stdout.trim() !== '') {
    fail('canon diff needs a git checkout of canon, not an installed package')
  }
  // Only the tree roots and shared/ are ever read, so archiving the whole repository would make its
  // unrelated tracked bulk the limit on what can be diffed. A root absent at the ref is not an error.
  const present = spawnSync(
    'git',
    ['-C', repo, 'ls-tree', '--name-only', ref, '--', ...TREE_ROOTS, SHARED],
    {
      encoding: 'utf8',
      timeout: EXTRACT_MS,
    },
  )
  const presentErr = spawnFailed(present, 'git ls-tree failed')
  if (presentErr !== null) {
    fail(presentErr)
  }
  const roots = present.stdout.split('\n').filter(Boolean)
  if (roots.length === 0) {
    return dir
  }
  const archive = spawnSync('git', ['-C', repo, 'archive', ref, '--', ...roots], {
    encoding: 'buffer',
    timeout: EXTRACT_MS,
    maxBuffer: EXTRACT_BYTES,
  })
  const archiveErr = spawnFailed(archive, 'git archive failed')
  if (archiveErr !== null) {
    fail(archiveErr)
  }
  const tar = spawnSync('tar', ['-x', '-C', dir], {
    input: archive.stdout,
    timeout: EXTRACT_MS,
  })
  const tarErr = spawnFailed(tar, 'tar extract failed')
  if (tarErr !== null) {
    fail(tarErr)
  }
  return dir
}

/** Wide enough for the longest change kind, so IDs line up. */
const KIND_WIDTH = 7

/** `canon diff`: the entry and value changes between two refs of the tree at `tree` (`to` unset is the working tree), as the lines to print. */
export function runDiff(
  tree: string,
  from: string,
  to: string | undefined,
  json: boolean,
): { code: number; out: string[] } {
  const out: string[] = []
  const scratch: string[] = []
  const treeAt = (ref: string | undefined): string => {
    if (ref === undefined) {
      return tree
    }
    const dir = extractRef(tree, ref)
    scratch.push(dir)
    return dir
  }
  try {
    let roots: [string, string]
    try {
      roots = [treeAt(from), treeAt(to)]
    } catch (err) {
      out.push(err instanceof Error ? err.message : String(err))
      return { code: 1, out }
    }
    const [beforeRoot, afterRoot] = roots
    const diff = diffTrees(
      loadTree(beforeRoot, TREE_ROOTS),
      beforeRoot,
      loadTree(afterRoot, TREE_ROOTS),
      afterRoot,
    )
    const shared = sharedChanges(beforeRoot, afterRoot)
    if (json) {
      out.push(JSON.stringify({ ...diff, shared }, null, 2))
      return { code: 0, out }
    }
    for (const e of diff.entries) {
      out.push(
        `${e.kind.padEnd(KIND_WIDTH)} ${e.id}${e.fields.length > 0 ? `  (${e.fields.join(', ')})` : ''}`,
      )
    }
    for (const v of diff.values) {
      out.push(
        `value   ${v.artifact}#${v.key}: ${JSON.stringify(v.from)} -> ${JSON.stringify(v.to)}`,
      )
    }
    out.push(...shared.map((path) => `shared  ${path}`))
    out.push(
      `\n${diff.entries.length} entry change(s), ${diff.values.length} value change(s), ${shared.length} shared file change(s).`,
    )
    return { code: 0, out }
  } finally {
    for (const dir of scratch) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
}
