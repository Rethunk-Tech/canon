/** The shell commands a repository's manifests, gate file and hooks run, split into simple commands. */

import { dirname, join, normalize } from 'node:path'
import { isPlainObject } from './jsonc.ts'
import { ownFiles, read } from './tracked.ts'

const GATE_FILE = /(?:^|\/)\.gate\.toml$/u
const YAML = /\.ya?ml$/u
const SEPARATOR = /&&|\|\||[;|\n]/u
const SPACES = /\s+/u
const MANIFEST = /(?:^|\/)package\.json$/u

export type Command = {
  /** `file:line` of the command's first line. */
  at: string
  /** Directory it runs in, relative to the checkout. */
  cwd: string
  words: string[]
}

export const LEFTHOOK = /^\.?lefthook\.(?:ya?ml|toml|json)$/u

export function parseData(file: string, text: string): unknown {
  try {
    if (file.endsWith('.toml')) {
      return Bun.TOML.parse(text)
    }
    return YAML.test(file) ? Bun.YAML.parse(text) : JSON.parse(text)
  } catch {
    return null
  }
}

/** Every mapping in `value` that holds a string under `key`. */
export function holding(value: unknown, key: string): Record<string, unknown>[] {
  if (Array.isArray(value)) {
    return value.flatMap((v) => holding(v, key))
  }
  if (!isPlainObject(value)) {
    return []
  }
  const own = typeof value[key] === 'string' ? [value] : []
  return [...own, ...Object.values(value).flatMap((v) => holding(v, key))]
}

function lineOf(text: string, needle: string): number {
  const at = text.indexOf(needle)
  return at < 0 ? 1 : text.slice(0, at).split('\n').length
}

function split(file: string, text: string, cwd: string, run: string): Command[] {
  const first = run.trim().split('\n')[0] ?? ''
  const at = `${file}:${lineOf(text, JSON.stringify(first).slice(1, -1) || first)}`
  let here = cwd
  return run
    .replace(/\\\n/gu, ' ')
    .replace(/^\s*#.*$/gmu, '')
    .split(SEPARATOR)
    .flatMap((part) => {
      const words = part.replace(/^[\s(]+|[\s)]+$/gu, '').split(SPACES)
      if (words[0] === 'cd' && words[1] !== undefined) {
        here = normalize(join(here, words[1]))
        return []
      }
      return words[0] ? [{ at, cwd: here, words }] : []
    })
}

/** `value` when it is a mapping, else an empty one. */
export const mapping = (value: unknown): Record<string, unknown> =>
  isPlainObject(value) ? value : {}

export function scriptsOf(dir: string, manifest: string): Record<string, string> {
  const parsed = parseData(manifest, read(dir, manifest))
  const scripts = isPlainObject(parsed) && isPlainObject(parsed.scripts) ? parsed.scripts : {}
  return Object.fromEntries(
    Object.entries(scripts).filter((e): e is [string, string] => typeof e[1] === 'string'),
  )
}

export function packageCommands(dir: string): Command[] {
  return ownFiles(dir)
    .filter((f) => MANIFEST.test(f))
    .flatMap((f) =>
      Object.values(scriptsOf(dir, f)).flatMap((run) => split(f, read(dir, f), dirname(f), run)),
    )
}

/** The commands `.gate.toml` and the lefthook config run. */
export function hookCommands(dir: string): Command[] {
  return ownFiles(dir)
    .filter((f) => GATE_FILE.test(f) || LEFTHOOK.test(f))
    .flatMap((f) => {
      const text = read(dir, f)
      return holding(parseData(f, text), 'run').flatMap((job) => {
        const root = typeof job.root === 'string' ? job.root : ''
        return split(f, text, normalize(join(dirname(f), root)), String(job.run))
      })
    })
}
