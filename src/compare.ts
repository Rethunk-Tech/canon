import { isAbsolute } from 'node:path'
import { atPath, containsSubset, deepEqual, isPlainObject } from './jsonc.ts'
import {
  compareGoModDirectives,
  compareListed,
  GOMODDIRECTIVES,
  UNORDERED_KEYS,
} from './memberextras.ts'
import { reqNames } from './pyreq.ts'

/**
 * Exclusions, with the `**` root dropped if present. The root is *not* optional to
 * Biome — a list of pure negations matches nothing — but a repository may spell the
 * same set with or without it, and that is not a difference worth reporting.
 */
function exclusionsOf(v: unknown): string[] | null {
  if (!Array.isArray(v) || v.length === 0) {
    return null
  }
  const items = v.filter((x) => x !== '**')
  if (!items.every((x) => typeof x === 'string' && x.startsWith('!'))) {
    return null
  }
  return items as string[]
}

/**
 * A list of pure negations is a set: Biome applies each exclusion regardless of where it
 * sits, so order carries no meaning and only membership can differ. Reporting the two
 * lists whole would say "different" without saying how. An exclusion canon does not list
 * takes files out of every tool's reach, so each is declared by name.
 */
function compareNegationSets(canon: string[], repo: unknown): Mismatch | null {
  const theirs = exclusionsOf(repo)
  if (theirs === null) {
    return { detail: 'not a list of exclusions', actual: repo }
  }
  const have = new Set(theirs)
  const missing = canon.filter((x) => !have.has(x))
  const extra = theirs.filter((x) => !canon.includes(x))
  if (missing.length > 0) {
    const also = extra.length === 0 ? '' : `; excludes ${extra.join(', ')}, which canon does not`
    return { detail: `missing ${missing.join(', ')}${also}`, actual: repo }
  }
  if (extra.length === 0) {
    return null
  }
  return {
    detail: `excludes ${extra.join(', ')}, which canon does not`,
    actual: repo,
    extras: extra.map((x) => ({ qualifier: x, detail: `excludes ${x}, which canon does not` })),
  }
}

/**
 * The path segments of a glob other than `**`. Two globs that differ only in how much of
 * the prefix they spell govern the same files: a `**` prefix reaching `app` and a literal
 * `src` reaching the same `app` select the same pages. A segment with a wildcard in it
 * still names something (`*-extension` is not `src`), so it is kept and compared.
 */
function namedSegments(glob: string): string[] {
  return glob.split('/').filter((seg) => seg !== '' && seg !== '**')
}

function segmentsAgree(a: string, b: string): boolean {
  return a === b || new Bun.Glob(a).match(b) || new Bun.Glob(b).match(a)
}

/** Segments before the first `**`: a glob that does not open with `**` is anchored at the root. */
function anchoredRun(glob: string): string[] {
  const segs = glob.split('/').filter((seg) => seg !== '')
  const end = segs.indexOf('**')
  return end === -1 ? segs : segs.slice(0, end)
}

function leadingAligns(a: string, b: string): boolean {
  if (a.startsWith('**') || b.startsWith('**')) {
    return true
  }
  const [x, y] = [anchoredRun(a), anchoredRun(b)]
  const [short, long] = x.length <= y.length ? [x, y] : [y, x]
  return short.every((seg, i) => segmentsAgree(seg, long[i] ?? ''))
}

export function globsOverlap(a: string, b: string): boolean {
  if (a === b) {
    return true
  }
  if (!leadingAligns(a, b)) {
    return false
  }
  const [x, y] = [namedSegments(a), namedSegments(b)]
  if (x.length === 0 || y.length === 0) {
    return false
  }
  const [small, large] = x.length <= y.length ? [x, y] : [y, x]
  return small.every((seg) => large.some((other) => segmentsAgree(seg, other)))
}

function globSet(block: unknown): Set<string> {
  const { includes } = (block ?? {}) as { includes?: unknown }
  if (!Array.isArray(includes)) {
    return new Set()
  }
  // A negation excludes files; Bun.Glob matches any other path against one, so it must not count as coverage.
  return new Set(includes.map(String).filter((g) => !g.startsWith('!')))
}

/**
 * Two globs govern some of the same files. A glob with no literal segment, such as
 * `**\/*.test.ts`, has nothing for the segment comparison to find, so the globs are also
 * matched against each other as paths.
 */
export function globsIntersect(x: string, y: string): boolean {
  return globsOverlap(x, y) || new Bun.Glob(x).match(y) || new Bun.Glob(y).match(x)
}

function overlap(a: Set<string>, b: Set<string>): number {
  return [...a].filter((x) => [...b].some((y) => globsIntersect(x, y))).length
}

/** Deep union, later wins. Models Biome applying every matching override in turn. */
function union(into: Record<string, unknown>, from: unknown): Record<string, unknown> {
  if (!isPlainObject(from)) {
    return into
  }
  const out: Record<string, unknown> = { ...into }
  for (const [k, v] of Object.entries(from)) {
    const prev = out[k]
    if (isPlainObject(prev) && isPlainObject(v)) {
      out[k] = union(prev, v)
    } else {
      out[k] = v
    }
  }
  return out
}

function isOffSetting(setting: unknown): boolean {
  const level = isPlainObject(setting) ? setting.level : setting
  return level === 'off'
}

/**
 * Whether a repository's rule setting relaxes at least as much as canon's: `off` satisfies
 * any canon setting, and a numeric ceiling satisfies canon's when it is no lower. The
 * relaxation check reports anything that goes further than canon, so this one only has to
 * catch a repository that relaxes less.
 */
function ruleRelaxesAtLeast(repo: unknown, canon: unknown): boolean {
  if (isOffSetting(repo)) {
    return true
  }
  if (isOffSetting(canon) || !isPlainObject(canon) || !isPlainObject(repo)) {
    return containsSubset(repo, canon)
  }
  const canonOptions = isPlainObject(canon.options) ? canon.options : {}
  const repoOptions = isPlainObject(repo.options) ? repo.options : {}
  return Object.entries(canonOptions).every(([k, v]) =>
    typeof v === 'number' && typeof repoOptions[k] === 'number'
      ? (repoOptions[k] as number) >= v
      : containsSubset(repoOptions[k], v),
  )
}

/** Canon's override rules, each satisfied by a repository setting that relaxes at least as much. */
function relaxesAtLeast(effective: Record<string, unknown>, canonLinter: unknown): boolean {
  if (!isPlainObject(canonLinter)) {
    return containsSubset(effective, canonLinter)
  }
  const { rules: canonRules, ...rest } = canonLinter
  if (!containsSubset(effective, rest)) {
    return false
  }
  const repoRules = isPlainObject(effective.rules) ? effective.rules : {}
  return Object.entries(isPlainObject(canonRules) ? canonRules : {}).every(([group, rules]) =>
    Object.entries(isPlainObject(rules) ? rules : {}).every(([rule, setting]) => {
      const repoGroup = repoRules[group]
      return ruleRelaxesAtLeast(isPlainObject(repoGroup) ? repoGroup[rule] : undefined, setting)
    }),
  )
}

const PER_FILE_IGNORES = 'tool.ruff.lint.per-file-ignores'

/** Each glob canon states is held with at least canon's rules; a repository's further globs and rules are its own. */
function comparePerFileIgnores(canon: Record<string, unknown>, repo: unknown): Mismatch | null {
  const held = isPlainObject(repo) ? repo : {}
  for (const [glob, rules] of Object.entries(canon)) {
    const found = compareMemberSet(
      PER_FILE_IGNORES,
      Array.isArray(rules) ? rules.map(String) : [],
      held[glob],
    )
    if (found !== null) {
      return { detail: `${JSON.stringify(glob)}: ${found.detail}`, actual: repo }
    }
  }
  return null
}

/**
 * Compare a canon override against the effective rules for the files it governs.
 *
 * Biome applies every override whose globs match a file, so the relaxations a file
 * actually receives are the union of all of them. Comparing against a single block
 * reports a repository that splits canon's set across two blocks as deviating when its
 * effective configuration is identical. Matching by array index is worse still: two
 * repositories with the same relaxations in a different order would both deviate.
 */
function compareOverride(canonBlock: unknown, repoOverrides: unknown): Mismatch | null {
  if (!Array.isArray(repoOverrides)) {
    return { detail: 'no overrides', actual: repoOverrides }
  }
  const wanted = globSet(canonBlock)
  // Any shared glob, not canon's whole set: a repository with no Playwright suite
  // legitimately lists fewer paths than canon's e2e block names.
  const matching = repoOverrides.filter(
    (block) =>
      overlap(wanted, globSet(block)) > 0 &&
      // A top-level config stands in for a block only where canon's governs everything.
      !((block as Record<string, unknown>)[TOP_LEVEL] === true && !wanted.has('**')),
  )
  if (matching.length === 0) {
    return { detail: `no override covers ${[...wanted].join(', ')}`, actual: undefined }
  }
  let effective: Record<string, unknown> = {}
  for (const block of matching) {
    effective = union(effective, (block as { linter?: unknown }).linter)
  }
  const canonRules = (canonBlock as { linter?: unknown }).linter
  if (relaxesAtLeast(effective, canonRules)) {
    return null
  }
  return {
    detail: `the ${matching.length} matching override(s) relax less than canon states`,
    actual: effective,
  }
}

/**
 * A list of plain strings that names members rather than an ordering — `javascript.globals`
 * is the case in the tree. Canon states a floor, so a repository that declares its own
 * globals beside canon's has not deviated; comparing the arrays whole says otherwise.
 */
function compareMemberSet(path: string, canon: string[], repo: unknown): Mismatch | null {
  if (repo === undefined) {
    return { detail: 'not set', actual: undefined }
  }
  if (!Array.isArray(repo)) {
    return { detail: 'not a list', actual: repo }
  }
  // A requirement is named by its distribution; the version specifier is the project's own.
  const byRequirement = path === 'dependency-groups.dev'
  const have = new Set(byRequirement ? reqNames(repo) : repo.map(String))
  const wanted = byRequirement ? reqNames(canon) : canon
  const missing = wanted.filter((x) => !have.has(x))
  if (missing.length === 0) {
    return null
  }
  return { detail: `missing ${missing.join(', ')}`, actual: repo }
}

const byName = (list: unknown[]): string[] => list.map(String).sort((a, b) => a.localeCompare(b))

function sameMembers(canon: unknown[], repo: unknown): boolean {
  return (
    Array.isArray(repo) && canon.length === repo.length && deepEqual(byName(canon), byName(repo))
  )
}

/** Keys whose array value is a set of members, not an ordered list. */
const MEMBER_SET_KEYS = new Set([
  'javascript.globals',
  'compilerOptions.types',
  'linters.enable',
  'formatters.enable',
  'linters.settings.errcheck.exclude-functions',
  'tool.ruff.lint.select',
  'tool.ruff.lint.ignore',
  'dependency-groups.dev',
  'tasks.build.outputs',
  'tasks.typecheck.outputs',
])

/**
 * Two spellings of the same enum value. A tool that cares about the case of its own
 * enum rejects the configuration itself, so canon reporting it a second time adds
 * nothing; a tool that does not care — `tsc` reads `bundler` and `Bundler` alike — has
 * no difference to report. Repositories spell `esnext`, `dom` and `preserve` both ways.
 */
function sameIgnoringCase(canonValue: unknown, repoValue: unknown): boolean {
  return (
    typeof canonValue === 'string' &&
    typeof repoValue === 'string' &&
    canonValue.toLowerCase() === repoValue.toLowerCase()
  )
}

/**
 * Canon values that equal the tool's own default. Leaving one unset already yields canon's
 * value, and a repository that restates a default carries a line that means nothing.
 */
const TOOL_DEFAULTS: ReadonlyMap<string, unknown> = new Map<string, unknown>([
  ['compilerOptions.allowJs', false],
  ['linters.default', 'standard'],
  ['linter.enabled', true],
  ['linters.disable', []],
  ['linters.settings.gocritic.disabled-checks', []],
  ['run.tests', true],
  ['cacheComponents', false],
  ['formatter.lineEnding', 'lf'],
])

const PYREFLY_UNANNOTATED = 'tool.pyrefly.check-unannotated-defs'

/** golangci-lint's exclusion rules, which canon addresses by index as it does Biome overrides. */
export const EXCLUSION_RULES = 'linters.exclusions.rules.'

const TOP_LEVEL = '$topLevel'
const ALLOWLIST_BLOCK = /^allowlists\.\d+$/u
const LINTER_RULE = /^linter\.rules\.[^.]+\.[^.]+$/u

/**
 * The repository value a key names. An override block is addressed by the files it
 * governs and a golangci-lint exclusion rule by its path, so both read the whole array
 * rather than the entry sitting at canon's own index. `preset: "all"` turns on every rule
 * the config leaves unset, so an unset rule beside it is on.
 */
export function valueFor(path: string, config: Record<string, unknown>): unknown {
  if (path.startsWith('overrides.')) {
    // The top-level linter governs every file, so it counts as an override over `**`,
    // applied first: Biome lets an override change what the top level set.
    const top = atPath(config, 'linter')
    const overrides = atPath(config, 'overrides')
    return top === undefined
      ? overrides
      : [
          { includes: ['**'], linter: top, [TOP_LEVEL]: true },
          ...(Array.isArray(overrides) ? overrides : []),
        ]
  }
  if (path.startsWith(EXCLUSION_RULES)) {
    return atPath(config, 'linters.exclusions.rules')
  }
  if (ALLOWLIST_BLOCK.test(path)) {
    return atPath(config, 'allowlists')
  }
  const value = atPath(config, path)
  // Pyrefly's default is `true` only once its table exists and names no preset: a project
  // with no configuration gets the `basic` preset, which turns the check off.
  const pyrefly = atPath(config, 'tool.pyrefly')
  if (value === undefined && path === PYREFLY_UNANNOTATED && isPlainObject(pyrefly)) {
    return pyrefly.preset === undefined ? true : undefined
  }
  if (
    value === undefined &&
    LINTER_RULE.test(path) &&
    atPath(config, 'linter.rules.preset') === 'all'
  ) {
    return 'on'
  }
  return value
}

/** Two exclusion rules govern the same findings: same path, `text`, `source` and `path-except`. */
function sameExclusionTarget(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  return (
    a.path === b.path &&
    a.text === b.text &&
    a.source === b.source &&
    a['path-except'] === b['path-except']
  )
}

const lintersOf = (rule: Record<string, unknown>): unknown[] =>
  Array.isArray(rule.linters) ? rule.linters : []

/**
 * A golangci-lint exclusion rule is found by the files and findings it governs, not its
 * index. The repository rules for that target together silence at least canon's linters
 * when they relax as much as canon states, however it splits them across rules.
 */
function coversExclusionRule(
  repoRules: Record<string, unknown>[],
  canonRule: Record<string, unknown>,
): boolean {
  const silenced = repoRules
    .filter((r) => sameExclusionTarget(r, canonRule))
    .flatMap((r) => lintersOf(r))
  return lintersOf(canonRule).every((l) => silenced.includes(l))
}

/** A repository rule that is canon's own: same target, and silencing no linter canon's does not. */
function isCanonExclusionRule(
  repoRule: Record<string, unknown>,
  canonRule: Record<string, unknown>,
): boolean {
  const allowed = lintersOf(canonRule)
  return (
    sameExclusionTarget(repoRule, canonRule) &&
    lintersOf(repoRule).every((l) => allowed.includes(l))
  )
}

function compareExclusionRule(canonRule: unknown, repoRules: unknown): Mismatch | null {
  if (!isPlainObject(canonRule)) {
    return null
  }
  const wanted = (canonRule.linters as unknown[] | undefined) ?? []
  const rules = Array.isArray(repoRules) ? repoRules.filter(isPlainObject) : []
  if (coversExclusionRule(rules, canonRule)) {
    return null
  }
  return {
    detail: `no exclusion rule for ${String(canonRule.path)} silences ${wanted.join(', ')}`,
    actual: repoRules,
  }
}

const EXCLUSIONS = 'linters.exclusions'

/**
 * Canon excludes generated files plus the paths and rules its own artifact lists, so a
 * repository path canon does not list, or a rule that covers none of canon's rules, is a
 * deviation. The detail names how many, so the declaration in canon.toml can say why.
 */
function compareExclusions(canonValue: unknown, held: unknown): Mismatch | null {
  const repoValue = isPlainObject(held) ? held : {}
  const canonObj = isPlainObject(canonValue) ? canonValue : {}
  const generated = canonObj.generated ?? 'lax'
  // Unset is golangci-lint's own default, `strict`, which is not canon's value.
  if ((repoValue.generated ?? 'strict') !== generated) {
    return {
      detail: `generated is ${repoValue.generated === undefined ? 'unset (strict)' : String(repoValue.generated)}, not ${String(generated)}`,
      actual: held,
    }
  }
  const canonPaths = Array.isArray(canonObj.paths) ? canonObj.paths : []
  const canonRules = Array.isArray(canonObj.rules) ? canonObj.rules.filter(isPlainObject) : []
  const extras: Extra[] = [
    ...(Array.isArray(repoValue.paths) ? repoValue.paths : [])
      .filter((p) => !canonPaths.includes(p))
      .map((p) => ({ qualifier: `paths:${String(p)}`, detail: `excludes path ${String(p)}` })),
    ...(Array.isArray(repoValue.rules) ? repoValue.rules : [])
      .filter((r) => !(isPlainObject(r) && canonRules.some((c) => isCanonExclusionRule(r, c))))
      .flatMap((r) => ruleExtras(r, canonRules)),
    ...(Array.isArray(repoValue.presets) ? repoValue.presets : []).map((p) => ({
      qualifier: `presets:${String(p)}`,
      detail: `excludes preset ${String(p)}`,
    })),
  ]
  if (extras.length === 0) {
    return null
  }
  return {
    detail: `excludes ${extras.map((e) => e.detail.replace('excludes ', '')).join('; ')}, which canon does not`,
    actual: repoValue,
    extras,
  }
}

/** One extra per linter a rule silences, named by the path it covers: `rules:_test\.go:gosec`. */
function ruleExtras(rule: unknown, canonRules: Record<string, unknown>[]): Extra[] {
  const r = isPlainObject(rule) ? rule : {}
  const except = typeof r['path-except'] === 'string' ? `!${r['path-except']}` : '*'
  const where = typeof r.path === 'string' ? r.path : except
  const linters = Array.isArray(r.linters) && r.linters.length > 0 ? r.linters.map(String) : ['*']
  const allowed = canonRules
    .filter((c) => sameExclusionTarget(c, r))
    .flatMap((c) => lintersOf(c).map(String))
  return linters
    .filter((l) => !allowed.includes(l))
    .map((l) => ({
      qualifier: `rules:${where}:${l}`,
      detail: `excludes ${l} for ${where}`,
    }))
}

/** Keys whose value is a release, which canon states as a floor: a newer one satisfies it. */
const RELEASE_KEYS = new Set(['go'])

function releaseParts(v: string): number[] {
  return v.split('.').map((n) => Number.parseInt(n, 10) || 0)
}

function compareRelease(canon: string, repo: unknown): Mismatch | null {
  if (repo === undefined) {
    return { detail: 'not set', actual: undefined }
  }
  const [want, have] = [releaseParts(canon), releaseParts(String(repo))]
  for (let i = 0; i < Math.max(want.length, have.length); i += 1) {
    const diff = (have[i] ?? 0) - (want[i] ?? 0)
    if (diff !== 0) {
      return diff > 0 ? null : { detail: `${String(repo)} is older than ${canon}`, actual: repo }
    }
  }
  return null
}

/**
 * A rule stated as a level string or `{ level, fix }` matches the other spelling at the
 * same level. `fix` only says how a finding is repaired; `options` can change what is
 * reported, so a repository that sets some still differs.
 */
function levelOf(v: unknown): string | undefined {
  if (typeof v === 'string') {
    return v
  }
  return isPlainObject(v) && typeof v.level === 'string' ? v.level : undefined
}

function onlyLevelOrFix(v: unknown): boolean {
  return (
    typeof v === 'string' ||
    (isPlainObject(v) && Object.keys(v).every((k) => k === 'level' || k === 'fix'))
  )
}

function sameLevel(canonValue: unknown, repoValue: unknown): boolean {
  const canonLevel = levelOf(canonValue)
  const repoLevel = levelOf(repoValue)
  return (
    canonLevel !== undefined &&
    repoLevel === canonLevel &&
    onlyLevelOrFix(canonValue) &&
    onlyLevelOrFix(repoValue)
  )
}

/** Keys whose value is a list of blocks or a path-addressed setting, each compared by its own rule; undefined for any other key. */
function compareStructured(
  path: string,
  canonValue: unknown,
  repoValue: unknown,
): Mismatch | null | undefined {
  if (path === 'overrides') {
    return null
  }
  if (path.startsWith('overrides.')) {
    return compareOverride(canonValue, repoValue)
  }
  if (path.startsWith(EXCLUSION_RULES)) {
    return compareExclusionRule(canonValue, repoValue)
  }
  if (ALLOWLIST_BLOCK.test(path)) {
    return compareAllowlistBlock(canonValue, repoValue)
  }
  if (path === EXCLUSIONS) {
    return compareExclusions(canonValue, repoValue)
  }
  if (path === 'extends') {
    return compareExtends(canonValue, repoValue)
  }
  if (path === GOMODDIRECTIVES) {
    return compareGoMod(canonValue, repoValue)
  }
  return undefined
}

/**
 * Compare one canon value against a repository's. Canon states a floor, so extra keys a
 * repository holds are its business; every key canon names must be satisfied.
 */
export function compareValue(
  path: string,
  canonValue: unknown,
  repoValue: unknown,
): Mismatch | null {
  const routed = compareStructured(path, canonValue, repoValue)
  if (routed !== undefined) {
    return routed
  }
  const listed = compareListed(path, canonValue, repoValue)
  if (listed !== undefined) {
    return listed
  }
  if (RELEASE_KEYS.has(path) && typeof canonValue === 'string') {
    return compareRelease(canonValue, repoValue)
  }
  if (sameIgnoringCase(canonValue, repoValue)) {
    return null
  }
  // `on` means the rule's default severity; a repository that states a level is stricter.
  if (canonValue === 'on' && (repoValue === 'warn' || repoValue === 'error')) {
    return null
  }
  if (sameLevel(canonValue, repoValue)) {
    return null
  }
  if (UNORDERED_KEYS.has(path) && Array.isArray(canonValue) && sameMembers(canonValue, repoValue)) {
    return null
  }
  if (MEMBER_SET_KEYS.has(path) && Array.isArray(canonValue)) {
    return compareMemberSet(path, canonValue.map(String), repoValue)
  }
  if (path === PER_FILE_IGNORES && isPlainObject(canonValue)) {
    return comparePerFileIgnores(canonValue, repoValue)
  }
  const exclusions = exclusionsOf(canonValue)
  if (exclusions !== null) {
    return compareNegationSets(exclusions, repoValue)
  }
  if (containsSubset(repoValue, canonValue)) {
    return null
  }
  if (repoValue === undefined) {
    return TOOL_DEFAULTS.has(path) && deepEqual(TOOL_DEFAULTS.get(path), canonValue)
      ? null
      : { detail: 'not set', actual: undefined }
  }
  if (!deepEqual(repoValue, canonValue)) {
    return { detail: 'differs', actual: repoValue }
  }
  return null
}

/**
 * A gitleaks `[[allowlists]]` block is the repository's list with the same description, or
 * failing that the one holding every path canon's names; a repository may order or add
 * lists as it likes.
 */
function compareAllowlistBlock(canonBlock: unknown, repoLists: unknown): Mismatch | null {
  if (!Array.isArray(repoLists)) {
    return { detail: 'not set', actual: repoLists }
  }
  const canon = isPlainObject(canonBlock) ? canonBlock : {}
  const holdsMembers = (list: Record<string, unknown>): boolean =>
    Object.entries(canon).every(
      ([k, v]) =>
        k === 'description' ||
        (Array.isArray(v)
          ? Array.isArray(list[k]) && v.every((m) => (list[k] as unknown[]).includes(m))
          : containsSubset(list[k], v)),
    )
  const lists = repoLists.filter(isPlainObject)
  const found =
    lists.find((l) => l.description === canon.description) ?? lists.find((l) => holdsMembers(l))
  if (found === undefined) {
    return { detail: 'not set', actual: undefined }
  }
  return holdsMembers(found) ? null : { detail: 'differs', actual: found }
}

/** The part of a parent path that names the file, without the `./` and `../` that locate it. */
const RELATIVE_PREFIX = /^(?:\.{1,2}\/)+/u
const parentTail = (p: string): string => p.replace(RELATIVE_PREFIX, '')

/** The package a consumer reaches canon's files through. */
const CANON_PACKAGE = '@rethunk/canon/'

/**
 * `extends` names the parent a delta builds on by a path relative to itself, so the link
 * is met when an entry of the repository's resolved chain is that file: a resolved path
 * ending in the same segments, or an unresolved name that goes through canon's package.
 * A relative name is relative to some other file and says nothing here.
 */
function compareExtends(canonValue: unknown, repoValue: unknown): Mismatch | null {
  const list = (v: unknown): string[] =>
    (Array.isArray(v) ? v : [v]).filter((p): p is string => typeof p === 'string')
  const have = list(repoValue)
  if (have.length === 0) {
    return { detail: 'not set', actual: repoValue }
  }
  const reaches = (h: string, tail: string): boolean =>
    (isAbsolute(h) || h.startsWith(CANON_PACKAGE)) && (h === tail || h.endsWith(`/${tail}`))
  const missing = list(canonValue).filter((want) => !have.some((h) => reaches(h, parentTail(want))))
  return missing.length === 0
    ? null
    : { detail: `chain does not reach ${missing.join(', ')}`, actual: repoValue }
}

const ALLOW_LIST = 'replace-allow-list'

/**
 * gomoddirectives: every setting but `replace-allow-list` compares as a plain object, and
 * the allow list is an optional allowance, so canon's own list is not required of a
 * repository and each module it adds is its own deviation.
 */
function compareGoMod(canonValue: unknown, repoValue: unknown): Mismatch | null {
  const without = (v: unknown): unknown =>
    isPlainObject(v) ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== ALLOW_LIST)) : v
  const base = compareValue('gomoddirectives', without(canonValue), without(repoValue))
  return base ?? compareGoModDirectives(canonValue, repoValue)
}

/** One thing a mismatch adds beyond canon; a declaration has to name its qualifier. */
export type Extra = {
  qualifier: string
  detail: string
}

export type Mismatch = {
  /** Human-readable account of the difference, not a dump of both sides. */
  detail: string
  actual: unknown
  /** Set when each extra is declared on its own, as `"<id> <qualifier>"`. */
  extras?: Extra[]
}
