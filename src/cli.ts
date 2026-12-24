#!/usr/bin/env bun
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import process from 'node:process'
import pkg from '../package.json' with { type: 'json' }
import { staleRootWarnings } from './declared.ts'
import {
  applyOverlays,
  enclosingCheckout,
  exemption,
  languageManifests,
  projectRoots,
  projectsUnder,
} from './detect.ts'
import { runDiff } from './diff.ts'
import { formatJson } from './jsonc.ts'
import { lintTree } from './lint.ts'
import { renderIndex } from './render.ts'
import {
  boundFiles,
  detectTarget,
  findEntry,
  resolveRepo,
  type Target,
  uncoveredPackages,
} from './resolve.ts'
import { activeTreeRoot, loadTree, TREE_ROOTS as ROOTS } from './tree.ts'
import { type Deviation, type RepoReport, verifyRepo } from './verify.ts'

declare const BAKED_CANON_VERSION: string | undefined
declare const BAKED_CANON_COMMIT: string | undefined

export function versionLine(): string {
  const version = typeof BAKED_CANON_VERSION === 'string' ? BAKED_CANON_VERSION : pkg.version
  const commit = typeof BAKED_CANON_COMMIT === 'string' ? BAKED_CANON_COMMIT : 'unknown'
  return `canon ${version} (${commit})`
}

const TREE = activeTreeRoot()

function treeFor(repo: string): { files: ReturnType<typeof loadTree>; reconciled: string[] } {
  return applyOverlays(loadTree(TREE, ROOTS), ROOTS, repo)
}

const LEVEL_LABEL = { required: 'ERROR', recommended: 'warn ' } as const
const ELIDED_KEYS = /, and \d+ more$/u
const DECLARE_LIST = /; declare .+?(?:, and \d+ more)?$/u

export function cmdLint(args: string[], indexPath = INDEX): number {
  const { bools } = parseArgs(args)
  const files = loadTree(TREE, ROOTS)
  const findings = lintTree(files)
  // The index is the one generated file in the tree, so a stale one is a lint failure
  // rather than something a reader has to know to distrust.
  if (!existsSync(indexPath) || readFileSync(indexPath, 'utf8') !== renderIndex(files, TREE)) {
    findings.push({ where: 'INDEX.md', message: 'stale; run `canon index`' })
  }
  const entries = files.reduce((n, f) => n + f.entries.length, 0)
  if (bools.has('--json')) {
    console.log(JSON.stringify({ files: files.length, entries, findings }, null, 2))
  } else {
    for (const f of findings) {
      console.log(`ERROR  ${f.where}: ${f.message}`)
    }
    console.log(`\n${files.length} file(s), ${entries} entries, ${findings.length} finding(s).`)
  }
  return findings.length > 0 ? 1 : 0
}

const INDEX = join(TREE, 'INDEX.md')

function cmdIndex(): number {
  const text = renderIndex(loadTree(TREE, ROOTS), TREE)
  writeFileSync(INDEX, text)
  console.log(`wrote ${INDEX}`)
  return 0
}

/** A failure the command could not recover from, as JSON when the caller asked for it. */
function fail(message: string, json: boolean, code = 1): number {
  console.log(json ? JSON.stringify({ error: message }) : message)
  return code
}

function cmdError(err: unknown, json = false): number {
  return fail(err instanceof Error ? err.message : String(err), json)
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

function ungoverned(report: RepoReport): boolean {
  return report.configPaths.length === 0 && report.deviations.length === 0
}

/** Returns 1 when the report holds an undeclared required deviation. */
function absorb(report: RepoReport): number {
  if (ungoverned(report)) {
    return 0
  }
  return report.deviations.some((d) => !d.declared && d.severity === 'required') ? 1 : 0
}

export function cmdVerify(args: string[]): number {
  const { flags, bools, positional } = parseArgs(args)
  const repos = positional.length > 0 ? positional : [flags.get('--repo') ?? process.cwd()]
  let worst = 0
  const printed: { repo: string; report: RepoReport }[] = []
  const exempt: { repo: string; exempt: string }[] = []
  const missing = repos.find((r) => !isDirectory(resolve(r)))
  if (missing !== undefined) {
    return fail(`${missing}: not a directory`, bools.has('--json'), 2)
  }
  try {
    for (const dir of repos.map((r) => resolve(r))) {
      const checkout = enclosingCheckout(dir)
      const reason = exemption(dir) ?? exemption(checkout)
      if (reason !== null) {
        exempt.push({ repo: dir, exempt: reason })
        continue
      }
      const { files } = treeFor(checkout)
      const roots = projectsUnder(dir, checkout)
      if (roots.length === 0 && dir !== checkout) {
        exempt.push({ repo: dir, exempt: `excluded by ${join(checkout, 'canon.toml')}` })
        continue
      }
      const matched = new Set<string>()
      const reports = roots.map((repo) => verifyRepo(repo, files, checkout, matched))
      reports.forEach((report, i) => {
        printed.push({ repo: roots[i] ?? checkout, report })
        worst = Math.max(worst, absorb(report))
      })
      // No project sits at the checkout, so none of them judges the root canon.toml.
      if (dir === checkout && !roots.includes(checkout)) {
        reports[0]?.warnings.push(...staleRootWarnings(files, checkout, matched))
      }
    }
    if (bools.has('--json')) {
      console.log(
        JSON.stringify([...printed.map(({ report }) => report), ...exempt], omitDeclareKeys, 2),
      )
      return worst
    }
    for (const { repo, exempt: reason } of exempt) {
      console.log(`\n${repo}  exempt (0 error): ${reason}`)
    }
    for (const { repo, report } of printed) {
      if (ungoverned(report)) {
        console.log(`\n${repo}\n  no config canon governs`)
        for (const warning of report.warnings) {
          console.log(`  warn ${warning}`)
        }
      } else {
        reportRepo(repo, report)
      }
    }
    return worst
  } catch (err) {
    return cmdError(err, bools.has('--json'))
  }
}

function omitDeclareKeys(key: string, value: unknown): unknown {
  return key === 'declareKeys' ? undefined : value
}

function printUndeclared(d: Deviation): void {
  const elided = ELIDED_KEYS.test(d.detail)
  const detail = elided ? d.detail.replace(DECLARE_LIST, '') : d.detail
  console.log(`  ${LEVEL_LABEL[d.severity]} ${d.id}  ${d.key} — ${detail}`)
  if (elided) {
    for (const key of d.declareKeys ?? []) {
      console.log(`    ${JSON.stringify(key)}`)
    }
  }
}

function reportRepo(repo: string, report: RepoReport): void {
  const undeclared = report.deviations.filter((d) => !d.declared)
  const errors = undeclared.filter((d) => d.severity === 'required')
  const unmatched = report.warnings.length
  console.log(
    `\n${repo}  [${report.bound} file(s) bound]  (${errors.length} error, ${undeclared.length - errors.length + unmatched} warn, ${report.deviations.length - undeclared.length} declared)`,
  )
  for (const d of undeclared) {
    printUndeclared(d)
  }
  for (const warning of report.warnings) {
    console.log(`  warn ${warning}`)
  }
}

/** The value after a flag, and the arguments left once every flag and its value are gone. */
function parseArgs(args: string[]): {
  flags: Map<string, string>
  bools: Set<string>
  positional: string[]
} {
  const flags = new Map<string, string>()
  const bools = new Set<string>()
  const positional: string[] = []
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? ''
    if (VALUE_FLAGS.has(arg)) {
      const value = args[i + 1]
      if (value === undefined || value.startsWith('--')) {
        throw new Error(`${arg} requires a value`)
      }
      flags.set(arg, value)
      i += 1
    } else if (arg.startsWith('--')) {
      bools.add(arg)
    } else {
      positional.push(arg)
    }
  }
  return { flags, bools, positional }
}

const VALUE_FLAGS = new Set(['--repo', '--program', '--packages', '--contexts'])

const listFlag = (value: string | undefined): Set<string> | undefined =>
  value === undefined ? undefined : new Set(value.split(',').filter(Boolean))

function overrideFrom(flags: Map<string, string>): Partial<Target> {
  const override: Partial<Target> = {}
  const packages = listFlag(flags.get('--packages'))
  const contexts = listFlag(flags.get('--contexts'))
  if (packages !== undefined) {
    override.packages = packages
  }
  if (contexts !== undefined) {
    override.contexts = contexts
  }
  return override
}

const sorted = (values: Iterable<string>): string[] =>
  [...values].sort((a, b) => a.localeCompare(b))

function cmdDetect(args: string[]): number {
  const { flags, bools, positional } = parseArgs(args)
  const override = overrideFrom(flags)
  const only = flags.get('--program')
  const repos = positional.length > 0 ? positional : [flags.get('--repo') ?? process.cwd()]
  const missing = repos.find((r) => !isDirectory(resolve(r)))
  if (missing !== undefined) {
    return fail(`${missing}: not a directory`, bools.has('--json'), 2)
  }
  try {
    const reports = repos.map((repo) => {
      const abs = resolve(repo)
      const { files, reconciled } = treeFor(abs)
      const languages = [...languageManifests(abs)]
        .filter(([language]) => ROOTS.includes(language) && existsSync(join(TREE, language)))
        .map(([language, dirs]) => ({
          language,
          dirs,
        }))
      const projects = projectRoots(abs).map((root) => {
        const detected = detectTarget(root, abs)
        const target = { ...detected, ...override }
        const project = relative(abs, root) || '.'
        return {
          project,
          contexts: sorted(target.contexts),
          // A Go module or other non-JavaScript project has no TypeScript program to report.
          programs: (existsSync(join(root, 'package.json'))
            ? resolveRepo({ files, root: TREE }, root, 'tsconfig.json', override)
            : []
          )
            .map((r) => ({
              program: r.program,
              present: r.present,
              contexts: sorted(r.target.contexts),
            }))
            .filter(
              (p) => only === undefined || p.program === only || `${project}/${p.program}` === only,
            ),
          bound: boundFiles(files, target).map((f) => relative(f.root, f.path)),
          uncovered: uncoveredPackages(files, target),
        }
      })
      return { repo, languages, projects, reconciled }
    })
    if (bools.has('--json')) {
      console.log(JSON.stringify(reports, null, 2))
      return 0
    }
    for (const r of reports) {
      console.log(`\n${r.repo}`)
      for (const l of r.languages) {
        console.log(`  ${l.language}: ${l.dirs.join(', ')}  (canon has entries)`)
      }
      for (const p of r.projects) {
        console.log(`  project ${p.project}  contexts: ${p.contexts.join(', ') || 'none'}`)
        for (const prog of p.programs) {
          console.log(
            `    program ${prog.program}${prog.present ? '' : ' (missing)'}  contexts: ${prog.contexts.join(', ') || 'none'}`,
          )
        }
        console.log(`    bound (${p.bound.length}): ${p.bound.join(', ')}`)
        console.log(`    uncovered packages (${p.uncovered.length}): ${p.uncovered.join(', ')}`)
      }
    }
    return 0
  } catch (err) {
    return cmdError(err, bools.has('--json'))
  }
}

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*-\d{5}$/u
const JSON_ARTIFACT = /\.jsonc?$/u

function cmdResolve(args: string[]): number {
  const { flags, bools, positional } = parseArgs(args)
  const [what] = positional
  if (what === undefined) {
    console.log(
      'usage: canon resolve <id> [--json] | <artifact> [--repo dir] [--program path] [--packages a,b] [--contexts a,b] [--entries] [--json]',
    )
    return 2
  }
  const repo = resolve(flags.get('--repo') ?? process.cwd())
  let files: ReturnType<typeof loadTree>
  try {
    ;({ files } = treeFor(repo))
  } catch (err) {
    return cmdError(err, bools.has('--json'))
  }
  if (ID.test(what)) {
    const found = findEntry(files, what)
    if (found === null) {
      console.log(`${what}: no such entry`)
      return 1
    }
    const { entry, file } = found
    if (bools.has('--json')) {
      console.log(JSON.stringify({ path: relative(file.root, file.path), ...entry }, null, 2))
      return 0
    }
    console.log(`${relative(file.root, file.path)}  ${entry.id}  ${entry.severity}`)
    console.log(`  ${entry.rule}`)
    for (const key of entry.keys) {
      console.log(`  key: ${key}`)
    }
    return 0
  }
  const only = flags.get('--program')
  const resolutions = resolveRepo({ files, root: TREE }, repo, what, overrideFrom(flags)).filter(
    (r) =>
      r.resolved !== null &&
      (only === undefined || r.program === only || `${r.project}/${r.program}` === only),
  )
  if (resolutions.length === 0) {
    // stderr: `canon resolve X > X` must not write the refusal into the config.
    console.error(`${what}: no artifact of that name binds a program here`)
    return 1
  }
  if (bools.has('--json')) {
    const plain = resolutions.map((r) => ({
      ...r,
      target: { packages: sorted(r.target.packages), contexts: sorted(r.target.contexts) },
    }))
    console.log(JSON.stringify(plain, null, 2))
    return 0
  }
  const header = (r: (typeof resolutions)[number]): string =>
    `// ${r.project}/${r.program}  contexts: ${sorted(r.target.contexts).join(', ')}`
  if (bools.has('--entries')) {
    for (const r of resolutions) {
      if (resolutions.length > 1) {
        console.log(header(r))
      }
      for (const e of r.resolved?.entries ?? []) {
        console.log(`${e.id}  ${e.severity}  ${e.rule}`)
      }
    }
    return 0
  }
  // One config prints bare, so the output can be written straight to the config file, and
  // every program sharing a config is one config. `//` opens a comment only in JSON.
  const configs = resolutions.map((r) => r.resolved?.raw ?? `${formatJson(r.resolved?.config)}\n`)
  const distinct = new Set(configs).size
  configs.slice(0, distinct === 1 ? 1 : configs.length).forEach((config, i) => {
    const r = resolutions[i]
    if (distinct > 1 && r !== undefined && JSON_ARTIFACT.test(what)) {
      console.log(header(r))
    }
    process.stdout.write(config)
  })
  return 0
}

function cmdDiff(args: string[]): number {
  const { bools, positional } = parseArgs(args)
  const [from, to] = positional
  if (from === undefined) {
    console.log('usage: canon diff <from-ref> [to-ref]   (to defaults to the working tree)')
    return 2
  }
  const { code, out } = runDiff(TREE, from, to, bools.has('--json'))
  for (const line of out) {
    console.log(line)
  }
  return code
}

const FLAGS: Record<string, string[]> = {
  lint: ['--json'],
  index: [],
  verify: ['--json', '--repo'],
  detect: ['--json', '--repo', '--program', '--packages', '--contexts'],
  resolve: ['--json', '--entries', '--repo', '--program', '--packages', '--contexts'],
  diff: ['--json'],
}

/** The first flag error: unknown, or a value flag with no value. */
function unknownFlag(cmd: string, args: string[]): string | undefined {
  const allowed = FLAGS[cmd] ?? []
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? ''
    if (VALUE_FLAGS.has(arg) && allowed.includes(arg)) {
      const value = args[i + 1]
      if (value === undefined || value.startsWith('--')) {
        return `${arg} requires a value`
      }
      i += 1
    } else if (arg.startsWith('--') && !allowed.includes(arg)) {
      return `unknown flag ${arg}`
    }
  }
  return undefined
}

if (import.meta.main) {
  const [cmd, ...rest] = process.argv.slice(2)
  const bad = cmd === undefined ? undefined : unknownFlag(cmd, rest)
  if (cmd !== undefined && bad !== undefined && cmd in FLAGS) {
    process.exit(fail(`canon ${cmd}: ${bad}`, rest.includes('--json'), 2))
  }
  if (cmd === '--version') {
    console.log(versionLine())
    process.exit(0)
  } else if (cmd === 'lint') {
    process.exit(cmdLint(rest))
  } else if (cmd === 'index') {
    process.exit(cmdIndex())
  } else if (cmd === 'verify') {
    process.exit(cmdVerify(rest))
  } else if (cmd === 'detect') {
    process.exit(cmdDetect(rest))
  } else if (cmd === 'resolve') {
    process.exit(cmdResolve(rest))
  } else if (cmd === 'diff') {
    process.exit(cmdDiff(rest))
  } else {
    console.log(
      'usage: canon lint [--json] | index | verify [repo...] [--repo dir] [--json] | detect [repo...] [--repo dir] [--program path] [--packages a,b] [--contexts a,b] [--json] | resolve <id> [--json] | resolve <artifact> [--repo dir] [--program path] [--packages a,b] [--contexts a,b] [--entries] [--json] | diff <from> [to] [--json]',
    )
    process.exit(2)
  }
}
