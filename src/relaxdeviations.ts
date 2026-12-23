import { dirname, join } from 'node:path'
import { undeclaredKeys } from './declared.ts'
import type { Program } from './programs.ts'
import { type Relaxation, type RelaxContext, relaxations } from './relax.ts'
import type { EntryFile } from './tree.ts'
import type { Deviation, KeyCheck } from './verify.ts'

export const BIOME = 'biome.jsonc'

const SHOWN_GLOBS = 3 // declarations a message names before eliding the rest

// A ceiling's exempt files are already listed in the Biome config, so `"<id> <group>/<rule> *"` declares them all.
const CEILING = /^noExcessive/u
const ONE_FILE = /^(\*\*\/)?[^*?[\]{}!]+\.\w+$/u

/**
 * A rule a repository's override relaxes for paths canon's overrides do not cover. It is
 * charged to the entry that states the rule, or to the one that turns every rule on. It is
 * declared either with that entry's ID or with the ID and the rule, `"ts-biomejs-biome-00006
 * performance/noBarrelFile"`, so one exception does not excuse every other rule under the preset.
 */
export function relaxationDeviations(
  bound: EntryFile[],
  check: Pick<KeyCheck, 'declared' | 'used'>,
  programs: Program[],
  { serverOnly, scopes, repo }: RelaxContext,
): Deviation[] {
  const canonConfigs = bound.map((f) => f.artifacts.get(BIOME)).filter((a) => a !== undefined)
  const entries = bound.flatMap((f) => f.entries)
  const preset = entries.find((e) => e.keys.includes(`${BIOME}#linter.rules.preset`))
  const root = programs.find((p) => dirname(p.label) === '.')
  const atRoot = (p: Program) => relaxations(p.config, canonConfigs, serverOnly, scopes)
  // A workspace member's config governs its own directory: its globs are relative to it, a
  // delta counts only where it binds a program there, and what it inherits from the root
  // config is the root's finding, not a second one.
  const relaxed = (p: Program): Relaxation[] => {
    const dir = dirname(p.label)
    if (dir === '.') {
      return atRoot(p)
    }
    const here = (d: string): boolean => d === '.' || d === dir || dir.startsWith(`${d}/`)
    const configs = canonConfigs.filter((c) => scopes.get(c)?.some(here) ?? true)
    const chain = Array.isArray(p.config.extends) ? p.config.extends : []
    const inherited = new Set(
      root !== undefined && chain.includes(join(repo, root.label))
        ? atRoot(root).flatMap((r) => r.globs.map((g) => `${r.group}/${r.rule} ${g}`))
        : [],
    )
    const under = (g: string): string =>
      g.startsWith('!') ? `!${join(dir, g.slice(1))}` : join(dir, g)
    return relaxations(p.config, configs, (g) => serverOnly(under(g)))
      .map((r) => ({
        ...r,
        globs: r.globs.filter((g) => !inherited.has(`${r.group}/${r.rule} ${g}`)).map(under),
      }))
      .filter((r) => r.globs.length > 0)
  }
  return programs.flatMap((program) =>
    relaxed(program).flatMap(({ group, rule, globs }) => {
      const at =
        group === 'linter' ? `${BIOME}#linter.${rule}` : `${BIOME}#linter.rules.${group}.${rule}`
      const stating = entries.filter((e) => e.keys.some((k) => k === at || k.startsWith(`${at}.`)))
      // `bound` runs most general first, so the last entry stating the rule is the delta's.
      const displaced = new Set(stating.flatMap((e) => e.supersedes))
      const entry = stating.findLast((e) => !displaced.has(e.id)) ?? preset
      if (entry === undefined) {
        return []
      }
      const everyFile = `${entry.id} ${group}/${rule} *`
      const listed =
        CEILING.test(rule) && check.declared.has(everyFile)
          ? globs.filter((g) => ONE_FILE.test(g))
          : []
      if (listed.length > 0) {
        check.used.add(everyFile)
      }
      const missing = undeclaredKeys(
        check,
        entry.id,
        globs.filter((g) => !listed.includes(g)).map((g) => `${group}/${rule} ${g}`),
      )
      const names = missing.slice(0, SHOWN_GLOBS).map((k) => JSON.stringify(k))
      const more = missing.length > SHOWN_GLOBS ? `, and ${missing.length - SHOWN_GLOBS} more` : ''
      return [
        {
          id: entry.id,
          key: 'overrides',
          severity: entry.severity,
          rule: entry.rule,
          expected: 'no relaxation beyond canon',
          actual: globs,
          detail:
            missing.length === 0
              ? `relaxes ${group}/${rule} for ${globs.length} path(s) canon does not: ${globs.join(', ')}`
              : `relaxes ${group}/${rule} for ${missing.length} path(s) canon does not; declare ${names.join(', ')}${more}`,
          declared: missing.length === 0,
          declareKeys: missing.length === 0 ? undefined : missing,
        },
      ]
    }),
  )
}
