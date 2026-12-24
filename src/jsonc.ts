import { isAbsolute } from 'node:path'
import { readExportedObject } from './tsobject.ts'
import { parseXml } from './xml.ts'

function joinPath(prefix: string, segment: string): string {
  if (prefix === '') {
    return segment
  }
  return `${prefix}.${segment}`
}

/** The string literal starting at `i`, and the index just past it. */
function scanString(src: string, i: number): [string, number] {
  let out = '"'
  let j = i + 1
  while (j < src.length) {
    const c = src.charAt(j)
    if (c === '\\') {
      out += c + (src[j + 1] ?? '')
      j += 2
    } else {
      out += c
      j += 1
      if (c === '"') {
        break
      }
    }
  }
  return [out, j]
}

/** Index just past the comment starting at `i`, which must be `//` or a block open. */
function skipComment(src: string, i: number): number {
  if (src[i + 1] === '/') {
    let j = i
    while (j < src.length && src[j] !== '\n') {
      j += 1
    }
    return j
  }
  let j = i + 2
  while (j < src.length && !(src[j] === '*' && src[j + 1] === '/')) {
    j += 1
  }
  return j + 2
}

/** Whether only whitespace and comments lie between `i` and a closing bracket. */
function closesContainer(src: string, from: number): boolean {
  let i = from
  while (i < src.length) {
    const c = src[i]
    if (c === '/' && (src[i + 1] === '/' || src[i + 1] === '*')) {
      i = skipComment(src, i)
    } else if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
      i += 1
    } else {
      return c === '}' || c === ']'
    }
  }
  return false
}

/**
 * Strip comments and trailing commas without touching string contents, so a `//` inside
 * a `$schema` URL survives. A regex-based stripper cannot see that difference.
 */
export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
}

export function stripJsonc(src: string): string {
  let out = ''
  let i = 0
  while (i < src.length) {
    const c = src[i]
    if (c === '"') {
      const [literal, next] = scanString(src, i)
      out += literal
      i = next
    } else if (c === '/' && (src[i + 1] === '/' || src[i + 1] === '*')) {
      i = skipComment(src, i)
    } else if (c === ',' && closesContainer(src, i + 1)) {
      i += 1
    } else {
      out += c
      i += 1
    }
  }
  return out
}

export function parseJsonc(src: string): unknown {
  return JSON.parse(stripJsonc(src))
}

const YAML_FILE = /\.ya?ml$/u
const TOML_FILE = /\.toml$/u
const GO_MOD_FILE = /(?:^|\/)go\.mod$/u
const XML_FILE = /\.(?:props|targets)$/u
const SCRIPT_FILE = /\.[cm]?[jt]s$/u
const GO_DIRECTIVE = /^go\s+(?<ver>\S+)\s*$/mu

/**
 * A config file parsed by the format its name says: YAML, TOML, or JSON with comments. A
 * go.mod is read for its `go` directive, the one value canon states about it. A
 * JavaScript or TypeScript config is a program: its default-exported object is read
 * statically, never executed, and a shape that cannot be read throws `UnreadableConfig`.
 */
export function parseConfig(name: string, src: string): unknown {
  if (GO_MOD_FILE.test(name)) {
    const go = GO_DIRECTIVE.exec(src)?.groups?.ver
    return go === undefined ? {} : { go }
  }
  if (SCRIPT_FILE.test(name)) {
    return readExportedObject(src, isAbsolute(name) ? name : undefined)
  }
  if (XML_FILE.test(name)) {
    return parseXml(src)
  }
  if (YAML_FILE.test(name)) {
    return Bun.YAML.parse(src)
  }
  if (TOML_FILE.test(name)) {
    return Bun.TOML.parse(src)
  }
  return parseJsonc(src)
}

const GOLANGCI_CONFIG = /^\.golangci\.(?:ya?ml|toml|json)$/u
/** Every extension golangci-lint reads its config from. */
const GOLANGCI_SPELLINGS = ['.golangci.yml', '.golangci.yaml', '.golangci.toml', '.golangci.json']
const NEXT_CONFIG = /(?:^|\/)next\.config\.ts$/u
const TS_SUFFIX = /ts$/u

const SPELLING_PAIRS: [RegExp, string, RegExp, string][] = [
  [/\.jsonc$/u, '.json', /\.json$/u, '.jsonc'],
  [/\.yaml$/u, '.yml', /\.yml$/u, '.yaml'],
]

/**
 * The names a tool reads for one config, the given name first. JSON and JSONC, and YAML's
 * two extensions, name the same file to every tool that accepts either.
 */
export function spellings(name: string): string[] {
  if (GOLANGCI_CONFIG.test(name)) {
    return [name, ...GOLANGCI_SPELLINGS.filter((n) => n !== name)]
  }
  if (NEXT_CONFIG.test(name)) {
    return [
      name,
      name.replace(TS_SUFFIX, 'mts'),
      name.replace(TS_SUFFIX, 'mjs'),
      name.replace(TS_SUFFIX, 'cts'),
      name.replace(TS_SUFFIX, 'js'),
      name.replace(TS_SUFFIX, 'cjs'),
    ]
  }
  if (name === 'Directory.Build.targets') {
    return [name, 'Directory.Build.props']
  }
  for (const [a, toA, b, toB] of SPELLING_PAIRS) {
    if (a.test(name)) {
      return [name, name.replace(a, toA)]
    }
    if (b.test(name)) {
      return [name, name.replace(b, toB)]
    }
  }
  return [name]
}

/**
 * Every leaf path in a value. An array of scalars is one leaf: its order and membership
 * are a single setting. An array of objects is addressed by index, so a block like
 * `overrides.0` can carry its own entry.
 */
export function leafPaths(value: unknown, prefix = ''): Map<string, unknown> {
  const acc = new Map<string, unknown>()
  const walk = (v: unknown, path: string): void => {
    if (isPlainObject(v)) {
      for (const [k, sub] of Object.entries(v)) {
        walk(sub, joinPath(path, k))
      }
      return
    }
    if (Array.isArray(v) && v.some(isPlainObject)) {
      v.forEach((sub, i) => {
        walk(sub, `${path}.${i}`)
      })
      return
    }
    if (path) {
      acc.set(path, v)
    }
  }
  walk(value, prefix)
  return acc
}

/** `overrides.0.linter` walks arrays by numeric segment. Returns `undefined` for a miss. */
export function atPath(root: unknown, path: string): unknown {
  let cur = root
  for (const seg of path.split('.')) {
    if (cur === null || typeof cur !== 'object') {
      return undefined
    }
    if (Array.isArray(cur)) {
      cur = (cur as unknown[])[Number(seg)]
    } else {
      cur = (cur as Record<string, unknown>)[seg]
    }
  }
  return cur
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((x, i) => deepEqual(x, b[i]))
  }
  if (!(isPlainObject(a) && isPlainObject(b))) {
    return false
  }
  const ka = Object.keys(a).sort((x, y) => x.localeCompare(y))
  const kb = Object.keys(b).sort((x, y) => x.localeCompare(y))
  if (ka.length !== kb.length || ka.some((k, i) => k !== kb[i])) {
    return false
  }
  return ka.every((k) => deepEqual(a[k], b[k]))
}

/**
 * Does `actual` carry everything `expected` states? Canon states a floor: a repo may
 * hold keys canon does not mention, but every key canon does mention must match.
 * Arrays compare whole, because membership and order are one setting.
 */
export function containsSubset(actual: unknown, expected: unknown): boolean {
  if (isPlainObject(expected)) {
    if (!isPlainObject(actual)) {
      return false
    }
    return Object.entries(expected).every(([k, v]) => containsSubset(actual[k], v))
  }
  return deepEqual(actual, expected)
}

/** The line width canon's Biome artifact sets (ts-biomejs-biome-00003). */
const LINE_WIDTH = 100

function flatJson(value: unknown): string | null {
  if (Array.isArray(value)) {
    const items = value.map(flatJson)
    return items.includes(null) ? null : `[${items.join(', ')}]`
  }
  if (isPlainObject(value)) {
    return Object.keys(value).length === 0 ? '{}' : null
  }
  return JSON.stringify(value)
}

function renderJson(value: unknown, depth: number, used: number): string {
  const flat = flatJson(value)
  if (flat !== null && used + flat.length <= LINE_WIDTH) {
    return flat
  }
  const pad = '  '.repeat(depth + 1)
  const close = `\n${'  '.repeat(depth)}`
  // One column is kept for the comma that follows every member but the last.
  const lines = Array.isArray(value)
    ? value.map((item) => pad + renderJson(item, depth + 1, pad.length + 1))
    : Object.entries(isPlainObject(value) ? value : {}).map(([key, item]) => {
        const lead = `${pad}${JSON.stringify(key)}: `
        return lead + renderJson(item, depth + 1, lead.length + 1)
      })
  return `${Array.isArray(value) ? '[' : '{'}\n${lines.join(',\n')}${close}${Array.isArray(value) ? ']' : '}'}`
}

/**
 * JSON as Biome formats it under canon's settings: objects one member per line, and an
 * array on one line when it fits the line width. `canon resolve` output is written straight
 * to a config file, which the repository's own `biome check` then has to accept.
 */
export function formatJson(value: unknown): string {
  return renderJson(value, 0, 0)
}
