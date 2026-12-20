import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import type { EntryFile } from './tree.ts'
import type { Deviation } from './verify.ts'

/**
 * A `biome.json` that is not strict JSON. Biome does not report it: it ignores the whole file and lints with its defaults, exiting 0 on code the file
 * forbids. Comments belong in `biome.jsonc`, which Biome parses as JSONC.
 */
export function strictJsonViolations(
  configPaths: string[],
  bound: EntryFile[],
  biome: string,
): Deviation[] {
  const preset = bound
    .flatMap((f) => f.entries)
    .find((e) => e.keys.includes(`${biome}#linter.rules.preset`))
  if (preset === undefined) {
    return []
  }
  return configPaths
    .filter((p) => basename(p) === 'biome.json')
    .filter((p) => {
      try {
        JSON.parse(readFileSync(p, 'utf8'))
        return false
      } catch {
        return true
      }
    })
    .map((p) => ({
      id: preset.id,
      key: 'biome.json',
      severity: 'required' as const,
      rule: preset.rule,
      expected: 'strict JSON',
      actual: p,
      detail: 'biome.json is not strict JSON, so Biome silently ignores it; rename it biome.jsonc',
      declared: false,
    }))
}
