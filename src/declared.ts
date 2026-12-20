import { dirname } from 'node:path'
import { declaredDeviations } from './detect.ts'
import type { Program } from './programs.ts'
import type { EntryFile } from './tree.ts'

/** `"ts-biomejs-biome-00006 style/noTernary"` names rule `ts-biomejs-biome-00006`. */
const ruleIdOf = (key: string): string => key.split(' ')[0] ?? key

/**
 * A project's `[deviations]` plus the ones canon.toml files above it declare, down to the
 * checkout: a root deviation covers every project below it, and the nearest spelling of a
 * rule id wins.
 */
export function declaredFor(repo: string, checkout: string): Set<string> {
  const keys = declaredDeviations(repo)
  const known = () => [...keys].map(ruleIdOf)
  for (let up = dirname(repo); up !== repo && up.startsWith(checkout); up = dirname(up)) {
    for (const key of declaredDeviations(up)) {
      if (!known().includes(ruleIdOf(key))) {
        keys.add(key)
      }
    }
  }
  return keys
}

/** Unreadable configs, and `[deviations]` keys that named nothing this run found. */
export function staleWarnings(
  files: EntryFile[],
  configs: Map<string, Program[]>,
  declared: Set<string>,
  matched: (key: string) => boolean,
): string[] {
  // A prose entry (no key, check or forbids) cannot be matched by any run, so declaring a
  // deviation from it is documentation rather than a stale key.
  const prose = new Set(
    files
      .flatMap((file) => file.entries)
      .filter((e) => e.keys.length === 0 && e.check === undefined && e.forbids.length === 0)
      .map((e) => e.id),
  )
  const programs = [...configs.values()].flat()
  const unreadable = programs
    .filter((p) => p.unreadable !== undefined)
    .map((p) => `${p.label} is unreadable, so its entries were not checked: ${p.unreadable}`)
  const notes = programs.filter((p) => p.note !== undefined).map((p) => `${p.label}: ${p.note}`)
  return [
    ...unreadable,
    ...notes,
    ...[...declared]
      .filter((key) => !(matched(key) || prose.has(ruleIdOf(key)) || historyScoped(key)))
      .map((key) => `declared deviation ${key} matches nothing`),
  ]
}

// A gitleaks commits: or regexes: allowlist entry may match only git history or text outside the
// HEAD tree verify reads, and scanning history is too costly, so it is never called stale.
const HISTORY_SCOPED = /^\S+ (commits|regexes):/u
const historyScoped = (key: string): boolean => HISTORY_SCOPED.test(key)

/** `[deviations]` keys in the checkout's own canon.toml that no project's findings used. */
export function staleRootWarnings(
  files: EntryFile[],
  checkout: string,
  matched: Set<string>,
): string[] {
  return staleWarnings(files, new Map(), declaredDeviations(checkout), (key) => matched.has(key))
}

/**
 * Marks each `"<id> <qualifier>"` key the repository declares as used and returns the keys it
 * does not declare. A bare ID declares none of them.
 */
export function undeclaredKeys(
  check: { declared: Set<string>; used: Set<string> },
  id: string,
  qualifiers: string[],
): string[] {
  const keys = qualifiers.map((q) => `${id} ${q}`)
  for (const k of keys.filter((key) => check.declared.has(key))) {
    check.used.add(k)
  }
  return keys.filter((k) => !check.declared.has(k))
}
