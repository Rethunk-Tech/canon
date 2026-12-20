import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { compareValue } from './compare.ts'
import { contextInPath, packagesInPath } from './detect.ts'
import { CHECKS } from './gate.ts'
import { atPath, isPlainObject, leafPaths, parseConfig } from './jsonc.ts'
import { parentPathOf, tsFileAt } from './programs.ts'
import { type Entry, type EntryFile, resolveKey, TREE_ROOTS } from './tree.ts'
import { parseXml } from './xml.ts'

/** Editor metadata, not a configured value: excluded from coverage. */
const META_KEYS = new Set(['$schema'])

/** Fields that only make an artifact a valid standalone config; the project states its own. */
const PLACEHOLDERS: Record<string, string[]> = {
  'pyproject.toml': ['project.name', 'project.version'],
  'Cargo.toml': ['package.name', 'package.version', 'package.edition'],
}

function checkId(
  entry: Entry,
  index: number,
  file: EntryFile,
  seen: Map<string, string>,
): Finding[] {
  const out: Finding[] = []
  const dup = seen.get(entry.id)
  if (dup) {
    out.push({ where: entry.id, message: `duplicate ID, also in ${dup}` })
  }
  seen.set(entry.id, file.path)

  if (new RegExp(`^${file.idPrefix}-\\d{5}$`, 'u').test(entry.id)) {
    const expected = `${file.idPrefix}-${String(index + 1).padStart(5, '0')}`
    if (entry.id !== expected) {
      out.push({ where: entry.id, message: `ID is out of sequence; expected ${expected}` })
    }
  } else {
    out.push({
      where: entry.id,
      message: `ID does not match its path; expected ${file.idPrefix}-NNNNN`,
    })
  }
  for (const [field, value] of [
    ['**Rule.**', entry.rule],
    ['**Why.**', entry.why],
    // The admission bar requires a named alternative rejected. An entry without one
    // states a value, which the artifact already does.
    ['**Instead of.**', entry.instead],
  ] as const) {
    if (!value) {
      out.push({ where: entry.id, message: `no ${field} line` })
    }
  }
  // Nothing mechanical can check an entry that governs no setting and names no check, so
  // it cannot be the thing that fails a consumer's gate.
  if (entry.keys.length === 0 && entry.check === undefined && entry.severity === 'required') {
    out.push({
      where: entry.id,
      message: 'an entry with no key or check cannot be required',
    })
  }
  if (entry.forbidsErrors.length > 0) {
    out.push({
      where: entry.id,
      message: 'forbids line names no member',
    })
  }
  if (entry.severityError !== undefined) {
    out.push({
      where: entry.id,
      message: `severity "${entry.severityError}" is not required or recommended`,
    })
  }
  if (entry.check !== undefined && !Object.hasOwn(CHECKS, entry.check)) {
    out.push({
      where: entry.id,
      message: `check "${entry.check}" is not one verify runs`,
    })
  }
  return out
}

const SCHEMA_VERSION = /schemas\/(?<ver>[0-9.]+)\//u
const BANNED_ATTRIBUTION = /maintainers'? fleet/iu

/**
 * A file claims adoption once, for every entry under it. The claim has to name
 * something a reader can open.
 */
function checkFrontmatter(file: EntryFile): Finding[] {
  const out: Finding[] = []
  const usedBy = file.frontmatter['used-by']
  if (!usedBy) {
    out.push({ where: file.path, message: 'no used-by in frontmatter' })
  } else if (BANNED_ATTRIBUTION.test(usedBy)) {
    out.push({
      where: file.path,
      message: 'used-by must name a repository a reader can open',
    })
  }

  const { floor } = file.frontmatter
  for (const [name, artifact] of file.artifacts) {
    const schema = (artifact as { $schema?: unknown }).$schema
    let found: string | undefined
    if (typeof schema === 'string') {
      found = SCHEMA_VERSION.exec(schema)?.groups?.ver
    }
    if (floor && found && floor !== found) {
      out.push({
        where: `${file.path}#floor`,
        message: `floor is ${floor} but ${name} pins schema ${found}`,
      })
    }
  }
  return out
}

function checkOneKey(entry: Entry, file: EntryFile, key: string, files: EntryFile[]): Finding[] {
  const target = resolveKey(files, file, key)
  const { artifact: artifactName, path } = target
  if (target.cross && target.file === undefined) {
    return [{ where: entry.id, message: `key "${key}" names a file that is not in this tree` }]
  }
  const artifact = target.file?.artifacts.get(artifactName)
  if (artifact === undefined) {
    return [
      {
        where: entry.id,
        message: `key names artifact "${artifactName}", which is not beside ${target.cross ? 'that' : 'this'} file`,
      },
    ]
  }
  if (atPath(artifact, path) === undefined) {
    return [
      {
        where: entry.id,
        message: `key "${path}" resolves to nothing in ${artifactName}`,
      },
    ]
  }
  return []
}

function checkKey(entry: Entry, file: EntryFile, files: EntryFile[]): Finding[] {
  return [
    ...entry.keys.flatMap((key) => checkOneKey(entry, file, key, files)),
    ...entry.forbids.flatMap(({ key }) =>
      resolveKey(files, file, key).cross
        ? [{ where: entry.id, message: `forbids key "${key}" cannot name another file` }]
        : checkOneKey(entry, file, key, files),
    ),
  ]
}

/** Every setting in an artifact is explained by some entry. */
function checkCoverage(file: EntryFile, files: EntryFile[]): Finding[] {
  const out: Finding[] = []
  // Keys in this file's entries and cross-file keys from any entry that name this file.
  const keyed = files.flatMap((f) =>
    f.entries.flatMap((e) =>
      e.keys.map((k) => resolveKey(files, f, k)).filter((t) => t.file === file),
    ),
  )
  for (const [artifactName, artifact] of file.artifacts) {
    const covered = keyed.filter((t) => t.artifact === artifactName).map((t) => t.path)
    const settings = [...leafPaths(artifact).keys()].filter(
      (leaf) =>
        !(META_KEYS.has(leaf.split('.')[0] ?? leaf) || PLACEHOLDERS[artifactName]?.includes(leaf)),
    )
    for (const leaf of settings) {
      if (!covered.some((c) => leaf === c || leaf.startsWith(`${c}.`))) {
        out.push({
          where: `${artifactName}#${leaf}`,
          message: 'setting has no entry explaining it',
        })
      }
    }
  }
  return out
}

/**
 * A pattern states a position; the entry that implements it is where the position becomes
 * checkable. A reference to a pattern that is not in the tree points the reader at
 * nothing, so it fails here rather than in a rendered index.
 */
function checkImplements(entry: Entry, keyless: Set<string>): Finding[] {
  return entry.implements
    .filter((id) => !keyless.has(id))
    .map((id) => ({
      where: entry.id,
      message: `implements "${id}", which is not a pattern in this tree`,
    }))
}

function artifactPath(file: EntryFile, name: string): string {
  const stem = basename(file.path, '.md')
  const dir = dirname(file.path)
  return name.startsWith(`${stem}.`) ? join(dir, name) : join(dir, stem, name)
}

function extendsOf(value: unknown): string[] {
  if (!isPlainObject(value)) {
    return []
  }
  const { extends: field } = value
  if (typeof field === 'string') {
    return [field]
  }
  if (Array.isArray(field)) {
    return field.filter((p): p is string => typeof p === 'string')
  }
  return []
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

/**
 * Relative `extends` in this tree must name a file; a cycle is an error. Package-name
 * parents are a consumer install, not a missing file here. Does not use `resolveChain`:
 * that skips a miss and returns `{}` on a cycle.
 */
function checkExtends(files: EntryFile[]): Finding[] {
  const out: Finding[] = []
  const seen = new Set<string>()
  const walk = (from: string, chain: string[]): void => {
    if (chain.includes(from)) {
      const other = chain[chain.indexOf(from) + 1] ?? chain[0] ?? from
      out.push({
        where: from,
        message: `extends cycle: ${from} and ${other}`,
      })
      return
    }
    if (seen.has(from)) {
      return
    }
    seen.add(from)
    let parsed: unknown
    try {
      parsed = parseConfig(from, readFileSync(from, 'utf8'))
    } catch {
      return
    }
    const next = [...chain, from]
    for (const parent of extendsOf(parsed)) {
      if (!(parent.startsWith('.') || isAbsolute(parent))) {
        continue
      }
      // tsc also opens `parent.json` and `parent/tsconfig.json`.
      const dest = basename(from).startsWith('tsconfig')
        ? tsFileAt(resolve(dirname(from), parent))
        : parentPathOf(parent, from)
      if (dest === null || !isFile(dest)) {
        out.push({
          where: from,
          message: `extends "${parent}" is not a file`,
        })
        continue
      }
      walk(dest, next)
    }
  }
  for (const file of files) {
    for (const name of file.artifacts.keys()) {
      const from = artifactPath(file, name)
      if (isFile(from)) {
        walk(from, [])
      }
    }
  }
  return out
}

const MSBUILD_FILE = /\.(?:props|targets)$/u

/** A shipped MSBuild file that is not well-formed XML restores nothing, and MSBuild says so only as a skipped restore. */
function checkXml(files: EntryFile[]): Finding[] {
  return [...new Set(files.map((f) => f.root))].flatMap((root) =>
    TREE_ROOTS.flatMap((dir) => {
      try {
        return readdirSync(join(root, dir), { recursive: true })
          .map(String)
          .filter((p) => MSBUILD_FILE.test(p) && !p.includes('node_modules'))
          .flatMap((p) => {
            try {
              parseXml(readFileSync(join(root, dir, p), 'utf8'))
              return []
            } catch (error) {
              return [
                {
                  where: join(dir, p),
                  message: `not well-formed XML: ${String(error instanceof Error ? error.message : error)}`,
                },
              ]
            }
          })
      } catch {
        return []
      }
    }),
  )
}

/** What a file's path requires of a program before it binds: its packages and its context. */
function requirementsOf(file: EntryFile): string[] {
  const context = contextInPath(file.root, file.path)
  return [...packagesInPath(file.root, file.path), ...(context === null ? [] : [`__${context}`])]
}

/**
 * Two files that state one key differently both bind a program that meets both paths, and
 * the more specific one answers. Where neither path contains the other's requirements,
 * nothing says which that is, so one of the two entries has to displace the other.
 */
function checkConflicts(files: EntryFile[]): Finding[] {
  const stated = files.flatMap((home) =>
    home.entries.flatMap((entry) =>
      entry.keys.flatMap((key) => {
        const { file, artifact, path } = resolveKey(files, home, key)
        const value = atPath(file?.artifacts.get(artifact), path)
        // An override is addressed by its globs, and `extends` is each file's own parent.
        const perFile = path.startsWith('overrides.') || path === 'extends'
        return file === undefined || value === undefined || perFile
          ? []
          : [{ entry, file, at: `${artifact}#${path}`, path, value }]
      }),
    ),
  )
  const ordered = (a: EntryFile, b: EntryFile): boolean => {
    const [x, y] = [requirementsOf(a), requirementsOf(b)]
    return x.every((r) => y.includes(r)) || y.every((r) => x.includes(r))
  }
  return stated.flatMap((a, i) =>
    stated
      .slice(i + 1)
      .filter(
        (b) =>
          a.at === b.at &&
          a.file !== b.file &&
          a.file.root === b.file.root &&
          !ordered(a.file, b.file) &&
          !(a.entry.supersedes.includes(b.entry.id) || b.entry.supersedes.includes(a.entry.id)) &&
          compareValue(a.path, a.value, b.value) !== null &&
          compareValue(a.path, b.value, a.value) !== null,
      )
      .map((b) => ({
        where: a.entry.id,
        message: `states ${a.at} differently from ${b.entry.id}, and neither has supersedes-in-context for the other`,
      })),
  )
}

export function lintTree(files: EntryFile[]): Finding[] {
  const seen = new Map<string, string>()
  const keyless = new Set(
    files.flatMap((f) => f.entries.filter((e) => e.keys.length === 0).map((e) => e.id)),
  )
  return [
    ...files.flatMap((file) => [
      ...file.entries.flatMap((entry, index) => [
        ...checkId(entry, index, file, seen),
        ...checkKey(entry, file, files),
        ...checkImplements(entry, keyless),
      ]),
      ...checkCoverage(file, files),
      ...checkFrontmatter(file),
    ]),
    ...checkExtends(files),
    ...checkConflicts(files),
    ...checkXml(files),
  ]
}

export type Finding = {
  where: string
  message: string
}
