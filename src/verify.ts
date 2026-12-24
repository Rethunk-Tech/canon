import { readFileSync } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'
import { compareValue, globsIntersect, type Mismatch, valueFor } from './compare.ts'
import { declaredFor, staleWarnings, undeclaredKeys } from './declared.ts'
import {
  consumerCanon,
  declaredDeviations,
  declaredPackages,
  detectContexts,
  languageManifests,
  packagesForProgram,
  packagesInPath,
  pathApplies,
  patternsApply,
  projectRoots,
  sourceFiles,
  trackedFiles,
} from './detect.ts'
import { CHECKOUT_CHECKS, CHECKS, WORKFLOW_CHECKS } from './gate.ts'
import { atPath, isPlainObject, parseConfig } from './jsonc.ts'
import {
  findConfig,
  inside,
  type Program,
  type ProgramTarget,
  programsFor,
  programTarget,
  serverOnlyIn,
  workspaceDirs,
} from './programs.ts'
import { biomeScopes } from './relax.ts'
import { BIOME, relaxationDeviations } from './relaxdeviations.ts'
import { bySpecificity } from './resolve.ts'
import { strictJsonViolations } from './strictjson.ts'
import { type Entry, type EntryFile, resolveKey, splitKey } from './tree.ts'
import { ownsTurboKey } from './turbo.ts'
import { compareWorkflow, isWorkflowTemplate, type LocalWorkflow } from './workflow.ts'

const LINTER_RULE_PATH = /^linter\.rules\.(?<tool>[^.]+)\.(?<rule>[^.]+)$/u

/**
 * An override block is addressed by the files it governs, so the comparison needs the
 * whole array to search rather than the block sitting at canon's own index.
 */
const RULE_PATH = /^linter\.rules\.[^.]+\.[^.]+$/u

/**
 * A workflow template is compared by the properties it states, never as a file: the cron
 * time, the language matrix and jobs canon does not name belong to the repository.
 */
function mismatchAt(
  at: { template: unknown; path: string; canonValue: unknown },
  config: Record<string, unknown>,
  local: LocalWorkflow,
): Mismatch | null {
  const { template, path, canonValue } = at
  if (isWorkflowTemplate(template)) {
    return compareWorkflow(template, config, path, local)
  }
  return compareValue(path, canonValue, valueFor(path, config))
}

/** A reusable workflow in this checkout that `uses: ./...` names, parsed; null when unreadable or outside it. */
function localWorkflow(checkout: string, uses: string): unknown {
  const file = join(checkout, uses)
  try {
    return inside(checkout, file) ? parseConfig(file, readFileSync(file, 'utf8')) : null
  } catch {
    return null
  }
}

export type KeyCheck = {
  entry: Entry
  file: EntryFile
  configOf: (artifactName: string) => Program[]
  declared: Set<string>
  /** Keys from `[deviations]` that a finding this run actually used. */
  used: Set<string>
  repo: string
  /** Narrows the programs an entry governs to those its path actually binds. */
  bindsProgram: (file: EntryFile, program: Program) => boolean
  /** The files that bind the repository, most general first. */
  bound: EntryFile[]
  /** Entry IDs another bound entry displaces for this program. */
  supersededFor: (program: Program) => Set<string>
  /** Files the repository tracks, or null when it is not a git checkout. */
  tracked: string[] | null
  checkout: string
  /** Whether this project reports the checkout-wide checks. */
  leads: boolean
  /** Unreadable configs already reported, as entry and program, so each is said once. */
  unreadable: Set<string>
}

/** `"ts-biomejs-biome-00006 style/noJsxLiterals"` names one rule inside a multi-rule entry. */
function qualifierOf(path: string): string | undefined {
  const { tool, rule } = LINTER_RULE_PATH.exec(path)?.groups ?? {}
  return tool === undefined || rule === undefined ? undefined : `${tool}/${rule}`
}

function declarationKeys(declared: Set<string>, id: string, qualifier?: string): string[] {
  const qualified = qualifier === undefined ? [] : [`${id} ${qualifier}`]
  return [id, ...qualified].filter((k) => declared.has(k))
}

function withDeclaration(
  check: KeyCheck,
  deviation: Omit<Deviation, 'declared'>,
  qualifier?: string,
): Deviation {
  const keys = declarationKeys(check.declared, deviation.id, qualifier)
  for (const k of keys) {
    check.used.add(k)
  }
  return { ...deviation, declared: keys.length > 0 }
}

/**
 * Directories of workspace programs that caused a path-scoped delta to bind: a Next
 * entry binds because a package depends on `next`, and that package's directory is
 * what a scoped override has to cover.
 */
function boundWorkspaceDirs(check: KeyCheck, file: EntryFile): string[] {
  const needed = packagesInPath(file.root, file.path)
  if (needed.length === 0) {
    return []
  }
  const fromBound = check
    .configOf('tsconfig.json')
    .filter((p) => check.bindsProgram(file, p))
    .map((p) => dirname(p.label))
    .filter((d) => d !== '.')
  if (fromBound.length > 0) {
    return [...new Set(fromBound)]
  }
  return workspaceDirs(check.repo)
    .map((abs) => relative(check.repo, abs))
    .filter((rel) => rel !== '' && rel !== '.')
    .filter((rel) => {
      const pkgs = packagesForProgram(join(check.repo, rel), 'package.json')
      return needed.some((pkg) => pkgs.has(pkg))
    })
}

/** An override whose includes name the program directory, not the whole tree. */
function coversProgramDir(block: unknown, dir: string): boolean {
  if (!isPlainObject(block) || dir === '.' || dir === '') {
    return false
  }
  const { includes } = block
  if (!Array.isArray(includes)) {
    return false
  }
  const wanted = `${dir}/**`
  return includes
    .map(String)
    .filter((g) => !g.startsWith('!'))
    .some((g) => globsIntersect(g, wanted) || new Bun.Glob(g).match(dir))
}

function overrideSetsCanon(block: unknown, path: string, canonValue: unknown): boolean {
  return compareValue(path, canonValue, atPath(isPlainObject(block) ? block : {}, path)) === null
}

/**
 * An override governs a repository only when one of its globs names a file there: a
 * repository with no `scroll-region.tsx` has nothing for that relaxation to cover.
 */
function overrideApplies(block: unknown, tracked: string[] | null): boolean {
  const { includes } = (block ?? {}) as { includes?: unknown }
  if (tracked === null || !Array.isArray(includes)) {
    return true
  }
  const globs = includes.map(String).filter((g) => !g.startsWith('!'))
  return globs.some((g) => tracked.some((f) => new Bun.Glob(g).match(f)))
}

function governingPrograms(check: KeyCheck, artifactName: string, path: string): Program[] {
  const { entry, file, configOf } = check
  // A more specific file that states the same key answers it for the programs it binds;
  // an override is addressed by its globs, so two files' blocks never share a path.
  const key = `${artifactName}#${path}`
  const restating = path.startsWith('overrides.')
    ? []
    : check.bound
        .slice(check.bound.indexOf(file) + 1)
        .filter((f) => f.entries.some((e) => e.keys.includes(key)))
  return configOf(artifactName)
    .filter((p) => check.bindsProgram(file, p))
    .filter((p) => !check.supersededFor(p).has(entry.id))
    .filter((p) => !restating.some((f) => check.bindsProgram(f, p)))
    .filter((p) => artifactName !== 'turbo.json' || ownsTurboKey(check.repo, p.label, path))
}

/**
 * A config canon cannot read has met none of the entry's keys, so the entry is reported at
 * its own severity rather than passing for want of a value. One finding per entry and
 * config, however many keys, or files holding them, name it.
 */
function unreadableDeviations(check: KeyCheck, key: string): Deviation[] {
  const { entry, file } = check
  const [artifactName, path] = splitKey(key)
  const canonValue = atPath(file.artifacts.get(artifactName), path)
  if (canonValue === undefined) {
    return []
  }
  return governingPrograms(check, artifactName, path)
    .filter((p) => p.unreadable !== undefined)
    .filter((p) => {
      const once = `${entry.id}|${p.label}`
      const fresh = !check.unreadable.has(once)
      check.unreadable.add(once)
      return fresh
    })
    .map((p) =>
      withDeclaration(check, {
        id: entry.id,
        key: path,
        severity: entry.severity,
        rule: entry.rule,
        expected: canonValue,
        actual: undefined,
        detail: `unreadable, so the entry was not checked: ${p.label}: ${p.unreadable}`,
      }),
    )
}

function deviationsForKey(check: KeyCheck, key: string): Deviation[] {
  const { entry, file } = check
  const [artifactName, path] = splitKey(key)
  const canonValue = atPath(file.artifacts.get(artifactName), path)
  const programs = governingPrograms(check, artifactName, path).filter(
    (p) => p.unreadable === undefined,
  )
  // A repository that does not hold this config at all is not governed by it. Reporting
  // every unset key would bury the repositories that do hold one and disagree.
  if (canonValue === undefined || programs.length === 0) {
    return []
  }
  if (path.startsWith('overrides.') && !overrideApplies(canonValue, check.tracked)) {
    return []
  }
  const template = file.artifacts.get(artifactName)
  let failed = programs
    .map((p) => ({
      p,
      mismatch: mismatchAt({ template, path, canonValue }, p.config, (uses) =>
        localWorkflow(check.checkout, uses),
      ),
    }))
    .filter((r): r is { p: Program; mismatch: Mismatch } => r.mismatch !== null)
  if (failed.length === 0) {
    return []
  }
  // A root linter config that also governs a non-matching program may carry the delta
  // in an override whose includes cover only the program that bound the entry.
  if (RULE_PATH.test(path)) {
    const dirs = boundWorkspaceDirs(check, file)
    if (dirs.length > 0) {
      const uncovered = dirs.filter(
        (dir) =>
          !failed.some(({ p }) => {
            const overrides = atPath(p.config, 'overrides')
            return (
              Array.isArray(overrides) &&
              overrides.some(
                (block) =>
                  coversProgramDir(block, dir) && overrideSetsCanon(block, path, canonValue),
              )
            )
          }),
      )
      if (uncovered.length === 0) {
        return []
      }
      failed = failed.map((r) => ({
        ...r,
        mismatch: { ...r.mismatch, detail: `${r.mismatch.detail} in ${uncovered.join(', ')}` },
      }))
    }
  }
  // One deviation per key, naming the programs that have it: a workspace with four
  // projects missing the same flag is one thing to fix, not four. The name is only
  // useful when the program is not the file canon went looking for.
  const [first] = failed
  if (first === undefined) {
    return []
  }
  const named = failed.map((r) => r.p.label).filter((l) => l !== artifactName)
  const where = named.length === 0 ? '' : ` in ${named.join(', ')}`
  const base = {
    id: entry.id,
    key: path,
    severity: entry.severity,
    rule: entry.rule,
    expected: canonValue,
  }
  const { extras } = first.mismatch
  if (extras !== undefined) {
    // Each extra is declared by name; a bare ID covers none of them.
    return extras.map(({ qualifier, detail }) => {
      const undeclared = undeclaredKeys(check, entry.id, [qualifier])
      const [missing] = undeclared
      return {
        ...base,
        actual: first.mismatch.actual,
        detail: `${detail}${where}${missing === undefined ? '' : `; declare ${JSON.stringify(missing)}`}`,
        declared: missing === undefined,
        declareKeys: missing === undefined ? undefined : undeclared,
      }
    })
  }
  return [
    withDeclaration(
      check,
      { ...base, actual: first.mismatch.actual, detail: `${first.mismatch.detail}${where}` },
      qualifierOf(path),
    ),
  ]
}

function forbiddenDeviations(check: KeyCheck): Deviation[] {
  const { entry, file, configOf } = check
  return entry.forbids.flatMap(({ key, member }) => {
    const [artifactName, path] = splitKey(key)
    return configOf(artifactName)
      .filter((program) => check.bindsProgram(file, program))
      .filter((program) => !check.supersededFor(program).has(entry.id))
      .flatMap((program) => {
        const value = atPath(program.config, path)
        if (!(Array.isArray(value) && value.map(String).includes(member))) {
          return []
        }
        return [
          withDeclaration(check, {
            id: entry.id,
            key: path,
            severity: entry.severity,
            rule: entry.rule,
            expected: `without ${member}`,
            actual: value,
            detail: `lists ${member}, which this entry forbids, in ${program.label}`,
          }),
        ]
      })
  })
}

/**
 * A cross-file key is judged as if its entry sat in the file it names, and only where that
 * file binds, whatever the entry's own file binds.
 */
function crossKeyDeviations(
  files: EntryFile[],
  bound: EntryFile[],
  shared: Omit<KeyCheck, 'entry' | 'file'>,
): Deviation[] {
  return files.flatMap((home) =>
    home.entries.flatMap((entry) =>
      entry.keys.flatMap((key) => {
        const target = resolveKey(files, home, key)
        if (!target.cross || target.file === undefined || !bound.includes(target.file)) {
          return []
        }
        const local = `${target.artifact}#${target.path}`
        const check: KeyCheck = {
          ...shared,
          entry: { ...entry, keys: [local] },
          file: target.file,
        }
        return [...deviationsForKey(check, local), ...unreadableDeviations(check, local)]
      }),
    ),
  )
}

export function verifyRepo(
  repo: string,
  files: EntryFile[],
  checkout: string = repo,
  matchedUp: Set<string> = new Set(),
): RepoReport {
  const own = declaredDeviations(repo)
  const declared = declaredFor(repo, checkout)
  const used = new Set<string>()
  const packages = declaredPackages(repo, checkout)
  const consumer = consumerCanon(checkout)
  const contexts = new Set([
    ...detectContexts(repo),
    ...(consumer.hasContexts ? consumer.contexts : []),
  ])

  const configs = new Map<string, Program[]>()
  const nested = projectRoots(checkout)
  const leads = nested[0] === repo
  const configOf = (artifactName: string): Program[] => {
    const found =
      configs.get(artifactName) ??
      // The checkout's workflows are judged once, not again for each project nested in it.
      programsFor(repo, artifactName, checkout).filter(
        (p) => leads || !p.label.startsWith('../') || !p.label.includes('.github/workflows/'),
      )
    configs.set(artifactName, found)
    return found
  }

  const library = configOf('tsconfig.json').some((p) =>
    programTarget(repo, p, packages, contexts).contexts.has('library'),
  )
  const bound = bySpecificity(
    files.filter(
      (file) =>
        pathApplies(
          file.root,
          file.path,
          packages,
          library ? new Set([...contexts, 'library']) : contexts,
        ) && patternsApply(file.root, file.path, repo),
    ),
    consumer.contexts,
  )

  const targets = new Map<string, ProgramTarget>()
  const bindsProgram = (file: EntryFile, program: Program): boolean => {
    const target = targets.get(program.label) ?? programTarget(repo, program, packages, contexts)
    targets.set(program.label, target)
    return pathApplies(file.root, file.path, target.packages, target.contexts)
  }

  // An entry that binds a program can displace another for that program only.
  const supersededFor = (program: Program): Set<string> =>
    new Set(
      bound
        .filter((f) => bindsProgram(f, program))
        .flatMap((f) => f.entries.flatMap((e) => e.supersedes)),
    )

  const tracked = trackedFiles(repo)
  const shared = {
    bound,
    configOf,
    declared,
    used,
    repo,
    bindsProgram,
    supersededFor,
    tracked,
    checkout,
    leads,
    unreadable: new Set<string>(),
  }
  const deviations = bound.flatMap((file) =>
    file.entries.flatMap((entry) => {
      const check: KeyCheck = { ...shared, entry, file }
      return [
        ...entry.keys
          .filter((key) => !resolveKey(files, file, key).cross)
          .flatMap((key) => [...deviationsForKey(check, key), ...unreadableDeviations(check, key)]),
        ...checkDeviations(entry, repo, check),
        ...forbiddenDeviations(check),
      ]
    }),
  )
  const crossDeviations = crossKeyDeviations(files, bound, shared)
  const names = bound.flatMap((file) => [...file.artifacts.keys()])
  const held = names.flatMap((name) => [
    findConfig(repo, name, checkout),
    // A workspace package's config is governed too, so its path counts as held.
    ...configOf(name).map((p) => join(repo, p.label)),
  ])
  const configPaths = [...new Set(held.filter((p): p is string => p !== null))]

  const unread = strictJsonViolations(configPaths, bound, BIOME)
  const relaxed = relaxationDeviations(bound, { declared, used }, configOf('biome.jsonc'), {
    serverOnly: serverOnlyIn(configOf('tsconfig.json')),
    scopes: biomeScopes(bound, configOf('tsconfig.json'), bindsProgram),
    repo,
  })
  // A root deviation also covers the projects below it, so each run below adds what it used.
  nested
    .filter((project) => project.startsWith(`${repo}/`))
    .map((project) => verifyRepo(project, files, checkout, matchedUp))
  const warnings = staleWarnings(files, configs, own, (key) => used.has(key) || matchedUp.has(key))
  for (const key of used) {
    matchedUp.add(key)
  }
  return {
    repo,
    configPaths,
    bound: bound.length,
    deviations: [...deviations, ...crossDeviations, ...relaxed, ...unread],
    warnings,
  }
}

/** A checkout with no language manifest is not a project canon's workflow floor applies to. */
function checkoutHasProject(dir: string): boolean {
  return (
    sourceFiles(dir).some((f) => basename(f) === 'package.json') || languageManifests(dir).size > 0
  )
}

function checkDeviations(entry: Entry, repo: string, check: KeyCheck): Deviation[] {
  if (entry.check === undefined) {
    return []
  }
  const run = Object.hasOwn(CHECKS, entry.check) ? CHECKS[entry.check] : undefined
  if (CHECKOUT_CHECKS.has(entry.check) && !check.leads) {
    return []
  }
  // Workflows and changelog live at the checkout root, whichever directory the project sits in.
  const at =
    WORKFLOW_CHECKS.has(entry.check) || CHECKOUT_CHECKS.has(entry.check) ? check.checkout : repo
  if (WORKFLOW_CHECKS.has(entry.check) && !checkoutHasProject(at)) {
    return []
  }
  const detail = run === undefined ? `unknown check "${entry.check}"` : run(at)
  if (detail === null) {
    return []
  }
  return [
    withDeclaration(check, {
      id: entry.id,
      key: 'gate',
      severity: entry.severity,
      rule: entry.rule,
      expected: entry.check,
      actual: undefined,
      detail,
    }),
  ]
}

export type Deviation = {
  id: string
  key: string
  severity: 'required' | 'recommended'
  rule: string
  expected: unknown
  actual: unknown
  detail: string
  declared: boolean
  /** Keys the text report lists; omitted from `--json`. */
  declareKeys?: string[]
}

export type RepoReport = {
  repo: string
  bound: number
  /** The repository files canon's artifacts were compared against. */
  configPaths: string[]
  deviations: Deviation[]
  /** `[deviations]` keys that named nothing this run found. */
  warnings: string[]
}
