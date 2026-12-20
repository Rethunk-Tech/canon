import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { parseConfig } from './jsonc.ts'
import { XmlError } from './xml.ts'

const MD_SUFFIX = /\.md$/u
/** Only these are configs; an editor's `.orig` or `.swp` beside an entry file is not one. */
const CONFIG_FILE = /(?:\.(?:jsonc?|ya?ml|toml|props|targets|[cm]?[jt]s)|(?:^|\/)go\.mod)$/u
const UNDERSCORE_PREFIX = /^__/u
const AT_PREFIX = /^@/u
const QUOTES = /^"|"$/gu
const ID_LINE = /^###\s+canon\s+(?<id>[a-z0-9-]+)\s*$/u
const FIELD =
  /^(?<name>key|check|severity|implements|forbids|supersedes-in-context):\s*(?<value>.+)$/u
const RULE_LINE = /^\*\*Rule\.\*\*\s*(?<text>.+)$/u
const WHY_LINE = /^\*\*Why\.\*\*\s*(?<text>.+)$/u
const INSTEAD_LINE = /^\*\*Instead of\.\*\*\s*(?<text>.+)$/u

const FRONTMATTER_OPEN = '---\n'
const FRONTMATTER_CLOSE = '\n---\n'
const NON_ENTRY_DOCS = new Set(['README.md', 'DESIGN.md'])
const SKIP_DIRS = new Set(['node_modules', '.git'])
const MAX_WALK_DEPTH = 32

function parseFrontmatter(src: string): [Record<string, string>, string] {
  if (!src.startsWith(FRONTMATTER_OPEN)) {
    return [{}, src]
  }
  const end = src.indexOf(FRONTMATTER_CLOSE, FRONTMATTER_OPEN.length)
  if (end === -1) {
    return [{}, src]
  }
  const fm: Record<string, string> = {}
  for (const line of src.slice(FRONTMATTER_OPEN.length, end).split('\n')) {
    const at = line.indexOf(':')
    if (at > 0) {
      fm[line.slice(0, at).trim()] = line
        .slice(at + 1)
        .trim()
        .replace(QUOTES, '')
    }
  }
  return [fm, src.slice(end + FRONTMATTER_CLOSE.length)]
}

function applyField(entry: Entry, name: string, value: string): void {
  if (name === 'key') {
    entry.keys.push(value)
    return
  }
  if (name === 'check') {
    entry.check = value
    return
  }
  if (name === 'implements') {
    entry.implements.push(value)
    return
  }
  if (name === 'supersedes-in-context') {
    entry.supersedes.push(value)
    return
  }
  if (name === 'forbids') {
    const at = value.lastIndexOf(' ')
    if (at > 0) {
      entry.forbids.push({ key: value.slice(0, at).trim(), member: value.slice(at + 1).trim() })
    } else {
      entry.forbidsErrors.push(value)
    }
    return
  }
  if (name === 'severity') {
    if (value === 'required' || value === 'recommended') {
      entry.severity = value
      return
    }
    entry.severity = 'recommended'
    entry.severityError = value
  }
}

/**
 * An entry's three prose lines wrap in the source. A continuation is any non-empty line
 * directly after one of them that starts no field of its own, so a blank line ends it —
 * which is what separates the rule from the paragraphs that may follow the entry.
 */
function applyLine(entry: Entry, line: string, last: Prose | null): Prose | null {
  if (last !== null && line.trim() !== '' && !FIELD.test(line) && !line.startsWith('**')) {
    entry[last] = `${entry[last]} ${line.trim()}`
    return last
  }
  const rule = RULE_LINE.exec(line)?.groups?.text
  if (rule !== undefined) {
    entry.rule = rule
    return 'rule'
  }
  const why = WHY_LINE.exec(line)?.groups?.text
  if (why !== undefined) {
    entry.why = why
    return 'why'
  }
  const instead = INSTEAD_LINE.exec(line)?.groups?.text
  if (instead !== undefined) {
    entry.instead = instead
    return 'instead'
  }
  const field = FIELD.exec(line)
  const { name, value } = field?.groups ?? {}
  if (name !== undefined && value !== undefined) {
    applyField(entry, name, value.trim())
  }
  return null
}

type Prose = 'rule' | 'why' | 'instead'

function parseEntries(body: string): Entry[] {
  const entries: Entry[] = []
  let cur: Entry | null = null
  let last: Prose | null = null
  for (const line of body.split('\n')) {
    const head = ID_LINE.exec(line)?.groups?.id
    if (head !== undefined) {
      last = null
      cur = {
        id: head,
        rule: '',
        why: '',
        instead: '',
        keys: [],
        implements: [],
        forbids: [],
        forbidsErrors: [],
        supersedes: [],
        severity: 'recommended',
      }
      entries.push(cur)
    } else if (cur !== null) {
      last = applyLine(cur, line, last)
    }
  }
  return entries
}

function walk(dir: string, out: string[], depth = 0): void {
  if (depth > MAX_WALK_DEPTH) {
    return
  }
  // Sorted: the listing order is the filesystem's, and a result that follows it differs per clone.
  const names = readdirSync(dir)
    .filter((name) => !SKIP_DIRS.has(name))
    .sort()
  for (const name of names) {
    const full = join(dir, name)
    let st: ReturnType<typeof lstatSync>
    try {
      st = lstatSync(full)
    } catch {
      continue
    }
    if (st.isSymbolicLink()) {
      continue
    }
    if (st.isDirectory()) {
      walk(full, out, depth + 1)
    } else if (st.isFile() && name.endsWith('.md') && !NON_ENTRY_DOCS.has(name)) {
      out.push(full)
    }
  }
}

/**
 * Artifacts are the non-markdown siblings sharing the entry file's stem, plus everything
 * in a directory of that name beside it.
 *
 * The directory form is not only for a package with several config files: it is the only
 * form available whenever the config's filename is not the package's own. `typescript`
 * configures `tsconfig.json`, so there is no sibling for the stem rule to find.
 */
function loadArtifacts(path: string): Map<string, unknown> {
  const artifacts = new Map<string, unknown>()
  const stem = basename(path, '.md')
  const dir = dirname(path)
  const read = (from: string, name: string): void => {
    try {
      artifacts.set(name, parseConfig(name, readFileSync(join(from, name), 'utf8')))
    } catch (error) {
      // lint reports a malformed XML file by name; the rest of the tree still loads.
      if (!(error instanceof XmlError)) {
        throw error
      }
      artifacts.set(name, {})
    }
  }
  for (const name of readdirSync(dir).sort()) {
    if (name.startsWith(`${stem}.`) && CONFIG_FILE.test(name)) {
      read(dir, name)
    }
  }
  const packageDir = join(dir, stem)
  if (existsDir(packageDir)) {
    for (const entry of readdirSync(packageDir, { withFileTypes: true })) {
      const name = entry.name
      if (entry.isFile() && CONFIG_FILE.test(name)) {
        read(packageDir, name)
      }
    }
  }
  return artifacts
}

/** Where the artifact `name` of the entry file at `path` sits: in the package directory, else beside the entry. */
export function artifactPath(path: string, name: string): string {
  const inPackage = join(dirname(path), basename(path, '.md'), name)
  return existsFile(inPackage) ? inPackage : join(dirname(path), name)
}

function existsFile(path: string): boolean {
  try {
    return lstatSync(path).isFile()
  } catch {
    return false
  }
}

function existsDir(path: string): boolean {
  try {
    return lstatSync(path).isDirectory()
  } catch {
    return false
  }
}

/** `artifact.json#a.b.c` names the artifact beside the entry and the path inside it. */
export function splitKey(key: string): [string, string] {
  const at = key.indexOf('#')
  if (at === -1) {
    return [key, '']
  }
  return [key.slice(0, at), key.slice(at + 1)]
}

export type KeyTarget = {
  /** The entry file whose artifact the key names; undefined when a cross-file path is not in the tree. */
  file: EntryFile | undefined
  artifact: string
  path: string
  cross: boolean
}

/**
 * `ts/react/typescript.md:tsconfig.json#extends` names an artifact beside another entry
 * file (path relative to the tree root); a plain key names one beside `from`.
 */
export function resolveKey(files: EntryFile[], from: EntryFile, key: string): KeyTarget {
  const [head, path] = splitKey(key)
  const colon = head.lastIndexOf(':')
  if (colon === -1) {
    return { file: from, artifact: head, path, cross: false }
  }
  const rel = head.slice(0, colon)
  const file = files.find((f) => f.root === from.root && relative(f.root, f.path) === rel)
  return { file, artifact: head.slice(colon + 1), path, cross: true }
}

/**
 * IDs are the path: segments verbatim, `__` stripped, `.md` dropped, and a scope's `@`
 * dropped while the scope stays (`ts/@biomejs/biome.md` -> `ts-biomejs-biome`). Dropping
 * the scope instead collides: `@playwright/test` and a hypothetical `playwright` package
 * both become `ts-playwright`, and `@axe-core/playwright` loses the package it names.
 */
export function idPrefixForPath(treeRoot: string, filePath: string): string {
  return relative(treeRoot, filePath)
    .replace(MD_SUFFIX, '')
    .split('/')
    .map((s) => s.replace(UNDERSCORE_PREFIX, '').replace(AT_PREFIX, ''))
    .join('-')
}

/** Language and reserved roots `loadTree` walks when the directory exists. */
export const TREE_ROOTS = ['__patterns', 'ts', 'go', 'python', 'rust', 'dotnet']

export function loadTree(treeRoot: string, roots: string[]): EntryFile[] {
  const files: string[] = []
  const present = roots.map((root) => join(treeRoot, root)).filter(existsDir)
  for (const full of present) {
    walk(full, files)
  }
  return files.map((path) => {
    const [frontmatter, body] = parseFrontmatter(readFileSync(path, 'utf8'))
    return {
      path,
      root: treeRoot,
      source: 0,
      idPrefix: idPrefixForPath(treeRoot, path),
      frontmatter,
      entries: parseEntries(body),
      artifacts: loadArtifacts(path),
    }
  })
}

export type Entry = {
  id: string
  rule: string
  why: string
  instead: string
  keys: string[]
  /** Pattern IDs this entry is one enforceable instance of. */
  implements: string[]
  /**
   * Members a listed key must not contain. Canon otherwise states only floors, which
   * cannot express a value that is wrong to add rather than missing.
   */
  forbids: { key: string; member: string }[]
  /** `forbids:` lines that named a key and no member. */
  forbidsErrors: string[]
  /** A `severity:` value that is neither required nor recommended. */
  severityError?: string
  /**
   * Entries that do not apply wherever this one binds. A more specific runtime answers a
   * question the general one also answers, and the specific answer is the right one.
   */
  supersedes: string[]
  /**
   * A named verify check for a rule no config value carries, such as what a module's gate
   * runs. Like a key, it makes the entry mechanically checkable.
   */
  check?: string
  severity: 'required' | 'recommended'
}

export type EntryFile = {
  path: string
  /** Tree this file was loaded from: the canon tree or an overlay source. */
  root: string
  /** 0 for the canon tree; overlay sources are 1, 2, … in configured order. */
  source: number
  idPrefix: string
  frontmatter: Record<string, string>
  entries: Entry[]
  artifacts: Map<string, unknown>
}

declare const BAKED_CANON_HOME: string | undefined

/** The canon tree in use: `CANON_HOME`, else the path `make install` baked in, else this checkout. */
export function activeTreeRoot(): string {
  const env = Bun.env.CANON_HOME
  if (env !== undefined && env !== '') {
    return resolve(env)
  }
  if (typeof BAKED_CANON_HOME === 'string' && BAKED_CANON_HOME.length > 0) {
    return resolve(BAKED_CANON_HOME)
  }
  return resolve(dirname(new URL(import.meta.url).pathname), '..')
}
