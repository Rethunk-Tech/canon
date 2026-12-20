import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { trackedFiles } from './detect.ts'
import { isPlainObject, parseConfig } from './jsonc.ts'

const WORKFLOW = /^\.github\/workflows\/[^/]+\.ya?ml$/u
const PR_EVENTS = new Set(['push', 'pull_request'])

type Workflow = Record<string, unknown>

/** Working-tree text of a tracked path, or null when git lists it but the worktree does not hold it. */
function readTracked(dir: string, path: string): string | null {
  try {
    return readFileSync(join(dir, path), 'utf8')
  } catch {
    return null
  }
}

/** The tracked workflow files that parse to a mapping, keyed by path, plus those that do not. */
function workflows(dir: string): { docs: Map<string, Workflow>; broken: string[] } {
  const docs = new Map<string, Workflow>()
  const broken: string[] = []
  for (const path of trackedFiles(dir) ?? []) {
    if (!WORKFLOW.test(path)) {
      continue
    }
    const src = readTracked(dir, path)
    if (src === null) {
      continue
    }
    try {
      const doc = parseConfig(path, src)
      if (isPlainObject(doc)) {
        docs.set(path, doc)
      } else {
        broken.push(path)
      }
    } catch {
      broken.push(path)
    }
  }
  return { docs, broken }
}

/** YAML 1.1 reads a bare `on` as a boolean key; a parser may hand either spelling back. */
function triggers(doc: Workflow): string[] {
  const on = doc.on ?? doc[String(true)]
  if (typeof on === 'string') {
    return [on]
  }
  if (Array.isArray(on)) {
    return on.filter((e): e is string => typeof e === 'string')
  }
  return isPlainObject(on) ? Object.keys(on) : []
}

function jobs(doc: Workflow): [string, Workflow][] {
  return isPlainObject(doc.jobs)
    ? Object.entries(doc.jobs).filter((e): e is [string, Workflow] => isPlainObject(e[1]))
    : []
}

function failures(
  dir: string,
  offends: (doc: Workflow) => string[],
  reason: string,
): string | null {
  const { docs, broken } = workflows(dir)
  const bad = [
    ...broken.map((path) => `${path} (unparseable)`),
    ...[...docs].flatMap(([path, doc]) => offends(doc).map((w) => `${path}${w}`)),
  ]
  return bad.length === 0 ? null : `${reason}: ${bad.join(', ')}`
}

/** `cancel-in-progress` may be a boolean or an expression that evaluates to one. */
function isExpression(value: unknown): boolean {
  return typeof value === 'string' && value.includes('${{')
}

function cancels(value: unknown): boolean {
  return value === true || isExpression(value)
}

/** A cancelled tag release can leave a GitHub Release half-published. */
function tagOnlyPush(doc: Workflow): boolean {
  const on = doc.on ?? doc[String(true)]
  if (!isPlainObject(on)) {
    return false
  }
  const events = Object.keys(on)
  if (events.length !== 1 || events[0] !== 'push') {
    return false
  }
  const push = on.push
  return isPlainObject(push) && 'tags' in push && !('branches' in push)
}

export function workflowConcurrency(dir: string): string | null {
  return failures(
    dir,
    (doc) => {
      const tagRelease = tagOnlyPush(doc)
      if (!(tagRelease || triggers(doc).some((t) => PR_EVENTS.has(t)))) {
        return []
      }
      const group = doc.concurrency
      const cancel = isPlainObject(group) ? group['cancel-in-progress'] : undefined
      return (tagRelease ? cancel === false || isExpression(cancel) : cancels(cancel)) ? [] : ['']
    },
    'workflow lacks a concurrency group with cancel-in-progress',
  )
}

export function workflowTimeouts(dir: string): string | null {
  return failures(
    dir,
    (doc) =>
      jobs(doc)
        .filter(([, job]) => job.uses === undefined && job['timeout-minutes'] === undefined)
        .map(([name]) => `#${name}`),
    'job sets no timeout-minutes',
  )
}

export function workflowPermissions(dir: string): string | null {
  return failures(
    dir,
    (doc) => {
      const perms = doc.permissions
      // An empty mapping grants nothing, which is stricter than `contents: read`.
      const keys = isPlainObject(perms) ? Object.keys(perms) : []
      const readOnly =
        isPlainObject(perms) &&
        (keys.length === 0 || (keys.length === 1 && perms.contents === 'read'))
      const missing = readOnly ? [] : [' (top-level permissions must grant only contents: read)']
      // A job that needs a write scope widens only its own token; a workflow-level one is
      // held by every step of every job.
      const writes = isPlainObject(perms)
        ? Object.entries(perms)
            .filter(([, level]) => level === 'write')
            .map(([scope]) => ` (${scope}: write; move it to the job that needs it)`)
        : []
      return [...missing, ...writes]
    },
    'workflow top-level permissions are not read-only',
  )
}

const FULL_SHA = /^[0-9a-f]{40}$/u

/** Every `uses:` in the workflow, as `#job` or `#job/step` suffixed to its ref. */
function usesRefs(doc: Workflow): { where: string; ref: string }[] {
  return jobs(doc).flatMap(([name, job]) => {
    const steps = Array.isArray(job.steps) ? job.steps : []
    const refs = steps.flatMap((step, i) =>
      isPlainObject(step) && typeof step.uses === 'string'
        ? [{ where: `#${name}/${i + 1}`, ref: step.uses }]
        : [],
    )
    return typeof job.uses === 'string' ? [{ where: `#${name}`, ref: job.uses }, ...refs] : refs
  })
}

export function workflowActionPins(dir: string): string | null {
  return failures(
    dir,
    (doc) =>
      usesRefs(doc)
        .filter(({ ref }) => !(ref.startsWith('./') || ref.startsWith('docker://')))
        .filter(
          ({ ref }) => !(FULL_SHA.test(ref.slice(ref.lastIndexOf('@') + 1)) && ref.includes('@')),
        )
        .map(({ where, ref }) => `${where} (${ref})`),
    'action not pinned to a 40-character commit SHA',
  )
}

const CACHE_ACTION = /^actions\/cache(?:\/(?:restore|save))?@/u
const MACOS = /^macos(?:-|$)/iu
const NEXT_CACHE_ACTION = /^Rethunk-Tech\/gh-actions\/setup-nextjs-bun@/u

function strings(value: unknown): string[] {
  if (typeof value === 'string') {
    return [value]
  }
  if (Array.isArray(value)) {
    return value.flatMap(strings)
  }
  return isPlainObject(value) ? Object.values(value).flatMap(strings) : []
}

const CHECKOUT_ACTION = /^actions\/checkout@/u

/** Checkout plants GITHUB_TOKEN in `.git/config` unless persist-credentials is false. */
export function workflowPersistCredentials(dir: string): string | null {
  return failures(
    dir,
    (doc) =>
      jobs(doc).flatMap(([name, job]) => {
        const steps = Array.isArray(job.steps) ? job.steps : []
        return steps.flatMap((step, i) => {
          if (
            !(
              isPlainObject(step) &&
              typeof step.uses === 'string' &&
              CHECKOUT_ACTION.test(step.uses)
            )
          ) {
            return []
          }
          const persist = isPlainObject(step.with) ? step.with['persist-credentials'] : undefined
          return persist === false ? [] : [`#${name}/${i + 1}`]
        })
      }),
    'checkout does not set persist-credentials: false',
  )
}

const LIGHTHOUSE = /lighthouse|\blhci\b/iu

/** Whether any step or reusable-workflow call in the job runs Lighthouse. */
function runsLighthouse(job: Workflow): boolean {
  const steps = Array.isArray(job.steps) ? job.steps : []
  return [job.uses, ...steps.flatMap((s) => (isPlainObject(s) ? [s.uses, s.run] : []))].some(
    (v) => typeof v === 'string' && LIGHTHOUSE.test(v),
  )
}

/** Runner cost: no macOS runner, and Lighthouse only from a `workflow_dispatch`-only workflow. */
export function workflowNoMacos(dir: string): string | null {
  const macos = failures(
    dir,
    (doc) =>
      jobs(doc).flatMap(([name, job]) => {
        const labels = strings(job['runs-on'])
        // A `${{ matrix.os }}` runner takes its values from the matrix.
        const candidates = labels.some((l) => l.includes('${{'))
          ? [...labels, ...strings(isPlainObject(job.strategy) ? job.strategy.matrix : undefined)]
          : labels
        const bad = candidates.filter((l) => MACOS.test(l))
        return bad.length === 0 ? [] : [`#${name} (${[...new Set(bad)].join(', ')})`]
      }),
    'job runs on a macOS runner',
  )
  const lighthouse = failures(
    dir,
    (doc) => {
      const on = triggers(doc)
      const onlyDispatch = on.length > 0 && on.every((t) => t === 'workflow_dispatch')
      return onlyDispatch
        ? []
        : jobs(doc)
            .filter(([, job]) => runsLighthouse(job))
            .map(([name]) => `#${name} (${on.join(', ')})`)
    },
    'Lighthouse runs from a workflow with a trigger other than workflow_dispatch',
  )
  const found = [macos, lighthouse].filter((m): m is string => m !== null)
  return found.length === 0 ? null : found.join('; ')
}

/** A Next program persists `.next/cache` when a cache step names it or the setup-nextjs-bun action runs; no workflow, nothing to govern. */
export function nextCachePersisted(dir: string): string | null {
  const docs = [...workflows(dir).docs.values()]
  if (docs.length === 0) {
    return null
  }
  const persisted = docs.some((doc) =>
    jobs(doc).some(([, job]) =>
      (Array.isArray(job.steps) ? job.steps : []).some(
        (step) =>
          isPlainObject(step) &&
          typeof step.uses === 'string' &&
          (NEXT_CACHE_ACTION.test(step.uses) ||
            (CACHE_ACTION.test(step.uses) &&
              isPlainObject(step.with) &&
              strings(step.with.path).some((p) => p.includes('.next/cache')))),
      ),
    ),
  )
  return persisted ? null : 'no workflow step caches .next/cache'
}
