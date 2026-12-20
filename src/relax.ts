import { dirname } from 'node:path'
import { isPlainObject } from './jsonc.ts'
import type { Program } from './programs.ts'
import type { EntryFile } from './tree.ts'

/** A rule a repository relaxes for paths no canon override relaxes it for. */
export type Relaxation = {
  group: string
  rule: string
  globs: string[]
}

type Rules = Record<string, Record<string, unknown>>

function rulesOf(block: unknown): Rules {
  const rules = (block as { linter?: { rules?: unknown } } | undefined)?.linter?.rules
  return isPlainObject(rules) ? (rules as Rules) : {}
}

function globsOf(block: unknown): string[] {
  const { includes } = (block ?? {}) as { includes?: unknown }
  return Array.isArray(includes) ? includes.map(String) : []
}

/** How much a setting lets through: `off` reports nothing, and `info` never fails a run. */
function laxity(setting: unknown): number {
  const level =
    typeof setting === 'string' ? setting : (setting as { level?: unknown } | null)?.level
  if (level === 'off') {
    return 2
  }
  return level === 'info' ? 1 : 0
}

const OFF = 2

function numericOptions(setting: unknown): Record<string, number> {
  const options = (setting as { options?: unknown } | undefined)?.options
  if (!isPlainObject(options)) {
    return {}
  }
  return Object.fromEntries(
    Object.entries(options as Record<string, unknown>).filter(
      (e): e is [string, number] => typeof e[1] === 'number',
    ),
  )
}

/**
 * Whether `setting` allows more than `limit`: off or info where the limit is stricter, or a
 * numeric option (a ceiling) above the limit's. A ceiling canon never states has no baseline
 * to exceed, so only the level counts against it.
 */
function exceeds(setting: unknown, limit: unknown): boolean {
  if (laxity(setting) > laxity(limit)) {
    return true
  }
  if (laxity(limit) === OFF) {
    return false
  }
  const ceiling = numericOptions(limit)
  return Object.entries(numericOptions(setting)).some(
    ([k, v]) => ceiling[k] !== undefined && v > ceiling[k],
  )
}

/**
 * Whether every path `repo` can name from segment `j` on is one `canon` names from segment
 * `i` on. Only canon's `**` spans segments, so a canon glob that does not open with one is
 * anchored at the root and `build/**` does not cover `packages/*\/build/**`.
 */
function segmentsCover(canon: string[], repo: string[], i = 0, j = 0): boolean {
  const c = canon[i]
  if (c === undefined) {
    return j === repo.length
  }
  const r = repo[j]
  if (c === '**') {
    return (
      segmentsCover(canon, repo, i + 1, j) ||
      (r !== undefined && segmentsCover(canon, repo, i, j + 1))
    )
  }
  if (r === undefined || r === '**') {
    return false
  }
  return (c === r || new Bun.Glob(c).match(r)) && segmentsCover(canon, repo, i + 1, j + 1)
}

/**
 * Whether a canon glob covers the paths a repository glob names. Every segment counts,
 * wildcarded ones too: `**\/*-extension/index.ts` does not cover `**\/src/index.ts`, and
 * `**\/src/index.ts` does not cover `src/stream/index.ts`.
 */
function covers(canonGlob: string, repoGlob: string): boolean {
  const segments = (glob: string): string[] => glob.split('/').filter((seg) => seg !== '')
  return (
    canonGlob === repoGlob ||
    new Bun.Glob(canonGlob).match(repoGlob) ||
    segmentsCover(segments(canonGlob), segments(repoGlob))
  )
}

/** Rules that only guard code a browser runs. */
const BROWSER_ONLY = new Set(['noNodejsModules', 'noProcessGlobal'])

function mergedBase(canonConfigs: unknown[]): Rules {
  const base: Rules = {}
  for (const config of canonConfigs) {
    for (const [group, rules] of Object.entries(rulesOf(config))) {
      if (isPlainObject(rules)) {
        base[group] = { ...base[group], ...rules }
      }
    }
  }
  return base
}

function overridesOf(config: unknown): unknown[] {
  const { overrides } = (config ?? {}) as { overrides?: unknown }
  return Array.isArray(overrides) ? overrides : []
}

/**
 * Whether a repository setting exceeds only the deltas bound to some programs (`scopes`
 * maps each such config to its program directories), and every one of those directories
 * sits under another repository override that sets the rule as strictly as the delta.
 */
function scopedAndRestored(
  blocks: unknown[],
  own: unknown,
  scopes: Map<unknown, string[]>,
  { group, rule, setting }: { group: string; rule: string; setting: unknown },
): boolean {
  const deltas = [...scopes].filter(([c]) => {
    const stated = rulesOf(c)[group]?.[rule]
    return stated !== undefined && exceeds(setting, stated)
  })
  return (
    deltas.length > 0 &&
    deltas.every(
      ([c, dirs]) =>
        dirs.length > 0 &&
        dirs.every((dir) =>
          blocks.some(
            (b) =>
              b !== own &&
              rulesOf(b)[group]?.[rule] !== undefined &&
              !exceeds(rulesOf(b)[group]?.[rule], rulesOf(c)[group]?.[rule]) &&
              globsOf(b).some((g) => covers(g, dir === '.' ? '**' : `${dir}/**`)),
          ),
        ),
    )
  )
}

/**
 * A domain set to "none" switches off every rule in it, including ones no framework owns.
 * Biome reads `linter.domains` in an override too, where it does so for the block's files.
 */
function switchedOffDomains(blocks: unknown[]): Relaxation[] {
  const found = new Map<string, Relaxation>()
  for (const block of blocks) {
    const domains = (block as { linter?: { domains?: unknown } } | undefined)?.linter?.domains
    for (const [name, value] of Object.entries(isPlainObject(domains) ? domains : {})) {
      if (value === 'none') {
        const globs = [...(found.get(name)?.globs ?? []), ...globsOf(block)]
        found.set(name, { group: 'domains', rule: name, globs })
      }
    }
  }
  return [...found.values()]
}

const WHOLE_GROUP = '*'

/**
 * A group set to a bare severity applies it to every rule in the group, and a `preset`
 * other than canon's changes which rules are on by default.
 */
function relaxesWholeGroup(group: string, setting: unknown, canonPreset: unknown): boolean {
  if (group === 'preset') {
    return typeof setting === 'string' && setting !== canonPreset
  }
  return setting === 'off' || setting === 'info'
}

/** Groups a block sets to a bare severity, and a `preset` canon does not state. */
function wholeGroupRelaxations(blocks: unknown[], canonConfigs: unknown[]): Relaxation[] {
  const canonPreset = canonConfigs
    .map((c) => (rulesOf(c) as Record<string, unknown>).preset)
    .find((p) => p !== undefined)
  const found = new Map<string, Relaxation>()
  blocks.forEach((block, i) => {
    for (const [group, setting] of Object.entries(rulesOf(block) as Record<string, unknown>)) {
      // The root block's own `preset` is a key canon compares directly.
      if (!(i === 0 && group === 'preset') && relaxesWholeGroup(group, setting, canonPreset)) {
        const prior = found.get(group)
        found.set(group, {
          group,
          rule: WHOLE_GROUP,
          globs: [...(prior?.globs ?? []), ...globsOf(block)],
        })
      }
    }
  })
  return [...found.values()]
}

type LinterSwitch = {
  linter?: { enabled?: unknown }
  javascript?: { linter?: { enabled?: unknown } }
}

/**
 * The linter itself switched off for some files: `enabled: false` in an override or under
 * `javascript` (the root block's own `linter.enabled` is a key canon compares directly), or
 * a `linter.includes` that narrows its scope, by a negation or by naming less than `**`.
 */
function linterSwitchedOff(repoConfig: unknown, blocks: unknown[]): Relaxation[] {
  const linter = (repoConfig as { linter?: unknown } | undefined)?.linter
  const includes =
    isPlainObject(linter) && Array.isArray(linter.includes) ? linter.includes.map(String) : []
  const narrowing = includes.filter((g) => g.startsWith('!') || !includes.includes('**'))
  const disabled = blocks.filter((b, i) => {
    const { linter: own, javascript } = (b ?? {}) as LinterSwitch
    return (i > 0 && own?.enabled === false) || javascript?.linter?.enabled === false
  })
  return [
    ...(narrowing.length > 0 ? [{ group: 'linter', rule: 'includes', globs: narrowing }] : []),
    ...(disabled.length > 0
      ? [{ group: 'linter', rule: 'enabled', globs: disabled.flatMap(globsOf) }]
      : []),
  ]
}

/**
 * Every rule a repository's overrides relax beyond what canon's own overrides allow for the
 * same paths. Verify otherwise checks only the keys canon states, so a per-file `off` is an
 * escape hatch no report counts.
 */
export function relaxations(
  repoConfig: unknown,
  canonConfigs: unknown[],
  serverOnly: (glob: string) => boolean = () => false,
  scopes: Map<unknown, string[]> = new Map(),
): Relaxation[] {
  const base = mergedBase(canonConfigs)
  const unscopedBase = mergedBase(canonConfigs.filter((c) => !scopes.has(c)))
  const canonBlocks = canonConfigs.flatMap(overridesOf)
  // The top-level rules are an override that covers every file.
  const { linter, javascript } = (repoConfig ?? {}) as { linter?: unknown; javascript?: unknown }
  const blocks = [{ includes: ['**'], linter, javascript }, ...overridesOf(repoConfig)]
  const found = new Map<string, Relaxation>()
  for (const block of blocks) {
    for (const [group, rules] of Object.entries(rulesOf(block))) {
      if (!isPlainObject(rules)) {
        continue
      }
      for (const [rule, setting] of Object.entries(rules)) {
        if (!exceeds(setting, base[group]?.[rule])) {
          continue
        }
        if (
          !exceeds(setting, unscopedBase[group]?.[rule]) &&
          scopedAndRestored(blocks, block, scopes, { group, rule, setting })
        ) {
          continue
        }
        const allowedBy = canonBlocks.filter(
          (c) => !exceeds(setting, rulesOf(c)[group]?.[rule] ?? base[group]?.[rule]),
        )
        const uncovered = globsOf(block).filter(
          (g) =>
            !(
              (BROWSER_ONLY.has(rule) && serverOnly(g)) ||
              allowedBy.some((c) => globsOf(c).some((cg) => covers(cg, g)))
            ),
        )
        if (uncovered.length === 0) {
          continue
        }
        const key = `${group}/${rule}`
        const prior = found.get(key)
        found.set(key, { group, rule, globs: [...(prior?.globs ?? []), ...uncovered] })
      }
    }
  }
  const extra = [
    ...wholeGroupRelaxations(blocks, canonConfigs),
    ...switchedOffDomains(blocks),
    ...linterSwitchedOff(repoConfig, blocks),
  ]
  for (const d of extra) {
    found.set(`${d.group}/${d.rule}`, d)
  }
  return [...found.values()]
}

export type RelaxContext = {
  serverOnly: (glob: string) => boolean
  /** Configs bound to some programs only, with those programs' directories. */
  scopes: Map<unknown, string[]>
  /** The project directory the programs' labels are relative to. */
  repo: string
}

/**
 * Biome configs bound to only some of the repository's programs (a framework delta), with
 * the directories of the programs they bind. A project's one biome.json carries them all.
 */
export function biomeScopes(
  bound: EntryFile[],
  programs: Program[],
  binds: (file: EntryFile, program: Program) => boolean,
): Map<unknown, string[]> {
  const scopes = new Map<unknown, string[]>()
  for (const file of bound) {
    const config = file.artifacts.get('biome.jsonc')
    const hit = programs.filter((p) => binds(file, p))
    if (config !== undefined && hit.length > 0 && hit.length < programs.length) {
      scopes.set(
        config,
        hit.map((p) => dirname(p.label)),
      )
    }
  }
  return scopes
}
