import { compareValue, type Mismatch } from './compare.ts'
import { atPath, containsSubset, isPlainObject } from './jsonc.ts'

type Obj = Record<string, unknown>

/** A workflow template states GitHub Actions properties, not the literal file a repo holds. */
export function isWorkflowTemplate(value: unknown): boolean {
  return isPlainObject(value) && value.on !== undefined && isPlainObject(value.jobs)
}

const REF_EXPRESSION = /github\.ref/u
const JOB_PERMISSIONS = /^jobs\.[^.]+\.permissions$/u
const RELEASE_ACTION = /(?:gh-release|softprops\/action-gh-release)/u
const RELEASE_COMMAND = /gh release create/u
const CODEQL_INIT = 'github/codeql-action/init'
const CHECKOUT = 'actions/checkout'
/** Scopes that let a job mint an OIDC token or write an attestation. */
const SIGNING_SCOPES = ['id-token', 'attestations']
/** The token that can publish stays out of scope while the signing code runs. */
const PUBLISHING_SCOPE = 'contents'

const plain = (v: unknown): Obj => (isPlainObject(v) ? v : {})
/** An action name without its version pin, which every repository bumps on its own schedule. */
const actionOf = (uses: string): string => uses.split('@')[0] ?? uses

function stepsOf(job: Obj): Obj[] {
  return Array.isArray(job.steps) ? job.steps.filter(isPlainObject) : []
}

function jobsOf(workflow: Obj): [string, Obj][] {
  return Object.entries(plain(workflow.jobs)).filter((e): e is [string, Obj] => isPlainObject(e[1]))
}

function stepUsing(job: Obj, action: string): Obj | undefined {
  return stepsOf(job).find((s) => typeof s.uses === 'string' && actionOf(s.uses) === action)
}

function triggerKinds(on: unknown): Set<string> {
  if (typeof on === 'string') {
    return new Set([on])
  }
  if (Array.isArray(on)) {
    return new Set(on.map(String))
  }
  return new Set(Object.keys(plain(on)))
}

function hasCron(schedule: unknown): boolean {
  return (
    Array.isArray(schedule) &&
    schedule.some((entry) => isPlainObject(entry) && typeof entry.cron === 'string')
  )
}

/** The template's trigger kinds present, no push the template omits, a cron on any time, and a tag-filtered push where the template has one. */
function onDiff(canon: Obj, repo: Obj): Mismatch | null {
  const want = triggerKinds(canon.on)
  const have = triggerKinds(repo.on)
  const missing = [...want].filter((kind) => !have.has(kind))
  if (missing.length > 0) {
    return { detail: `no ${missing.join(', ')} trigger`, actual: repo.on }
  }
  if (!want.has('push') && have.has('push')) {
    return { detail: 'push trigger the template leaves out', actual: repo.on }
  }
  const wantCron = atPath(canon, 'on.schedule')
  if (hasCron(wantCron) && !hasCron(atPath(repo, 'on.schedule'))) {
    return { detail: 'schedule has no cron', actual: repo.on }
  }
  if (atPath(canon, 'on.push.tags') !== undefined && atPath(repo, 'on.push.tags') === undefined) {
    return { detail: 'push does not filter on tags', actual: atPath(repo, 'on.push') }
  }
  return null
}

/** The group's spelling is the repository's; that there is one, scoped to the ref, is not. */
function concurrencyDiff(canon: Obj, repo: Obj): Mismatch | null {
  const want = atPath(canon, 'concurrency.group')
  if (typeof want !== 'string') {
    return null
  }
  const have = atPath(repo, 'concurrency.group')
  if (typeof have !== 'string' || have.trim() === '') {
    return { detail: 'no concurrency group', actual: repo.concurrency }
  }
  if (REF_EXPRESSION.test(want) && !REF_EXPRESSION.test(have)) {
    return {
      detail: `concurrency group ${have} is not scoped to the ref`,
      actual: repo.concurrency,
    }
  }
  return null
}

/**
 * The build mode a language is analysed with: the template's own where it names that
 * language, else the rule the entry states — Go is autobuilt, every other language is
 * extracted without a build. C# may instead be built by the job's own run steps: without the
 * NuGet and referenced assemblies a build restores, extraction resolves none of them.
 * Which languages run at all is the repository's own list.
 */
function matrixProblems(name: string, wantJob: Obj, job: Obj): string[] {
  const wantInclude = atPath(wantJob, 'strategy.matrix.include')
  if (!Array.isArray(wantInclude)) {
    return []
  }
  const include = atPath(job, 'strategy.matrix.include')
  if (!Array.isArray(include)) {
    return [`${name} has no language matrix`]
  }
  return include.filter(isPlainObject).flatMap((entry) => {
    const language = entry.language
    if (typeof language !== 'string') {
      return []
    }
    const stated = wantInclude
      .filter(isPlainObject)
      .find((e) => e.language === language && typeof e['build-mode'] === 'string')
    let expected = 'none'
    if (stated !== undefined) {
      expected = String(stated['build-mode'])
    } else if (language === 'go') {
      expected = 'autobuild'
    }
    const builtByJob =
      language === 'csharp' &&
      entry['build-mode'] === 'manual' &&
      stepsOf(job).some((s) => typeof s.run === 'string')
    return entry['build-mode'] === expected || builtByJob
      ? []
      : [`${name} builds ${language} with ${String(entry['build-mode'])}, not ${expected}`]
  })
}

const REUSABLE_RELEASE_WORKFLOW =
  /^[^/\s]+\/[^/\s]+\/\.github\/workflows\/release[^/@\s]*\.ya?ml@/iu

/** A job that only calls someone's reusable release workflow: the workflow it calls does the releasing. */
function callsReleaseWorkflow(job: Obj): boolean {
  return typeof job.uses === 'string' && REUSABLE_RELEASE_WORKFLOW.test(job.uses)
}

/** Reads the repository's own reusable workflow a `uses: ./...` names, or null when it cannot. */
export type LocalWorkflow = (uses: string) => unknown

/**
 * The workflow with each job that calls a local reusable workflow replaced by that
 * workflow's jobs, so a release split across files is judged as the whole it is.
 */
function withLocalCallees(workflow: Obj, local: LocalWorkflow | undefined): Obj {
  const jobs = Object.fromEntries(
    jobsOf(workflow).flatMap(([name, job]): [string, Obj][] => {
      const callee =
        typeof job.uses === 'string' && job.uses.startsWith('./') ? plain(local?.(job.uses)) : {}
      const inner = jobsOf(callee)
      return inner.length === 0 ? [[name, job]] : inner.map(([n, j]) => [`${name}/${n}`, j])
    }),
  )
  return { ...workflow, jobs }
}

/** Every job that runs the shared release command, whatever the repository names it. */
function releaseJobs(workflow: Obj): [string, Obj][] {
  const creates = (job: Obj): boolean =>
    stepsOf(job).some(
      (s) =>
        (typeof s.uses === 'string' && RELEASE_ACTION.test(s.uses)) ||
        (typeof s.run === 'string' && RELEASE_COMMAND.test(s.run)),
    )
  return jobsOf(workflow).filter(([, job]) => creates(job))
}

/**
 * The release body is the tag's annotation, so the workflow that publishes reads the tag
 * object: a shallow checkout has the commit but not the annotation. Which job reads it is
 * the repository's own split — a build job may record it for the job that publishes.
 */
function annotationProblems(workflow: Obj): string[] {
  const checkouts = jobsOf(workflow)
    .map(([, job]) => stepUsing(job, CHECKOUT))
    .filter((s) => s !== undefined)
  if (checkouts.length === 0) {
    return [`no job has a ${CHECKOUT} step, so the tag annotation is absent`]
  }
  return checkouts.some((c) => String(atPath(c, 'with.fetch-depth')) === '0')
    ? []
    : ['no checkout has fetch-depth: 0, so the tag annotation is absent']
}

function jobsDiff(canon: Obj, repo: Obj, local?: LocalWorkflow): Mismatch | null {
  const problems: string[] = []
  const wantJobs = jobsOf(canon)
  const haveJobs = jobsOf(repo)
  const have = new Map(haveJobs)
  // A job the template does not name is the repository's own (`all-checks`, a language's
  // publish), and a job it splits differently is named differently; only a job held under
  // the template's name is compared key by key.
  for (const [name, wantJob] of wantJobs) {
    const job = have.get(name)
    if (job !== undefined) {
      problems.push(...matrixProblems(name, wantJob, job))
    }
  }
  const initQueries = (jobs: [string, Obj][]): unknown => {
    const step = jobs.map(([, j]) => stepUsing(j, CODEQL_INIT)).find((s) => s !== undefined)
    return atPath(step, 'with.queries')
  }
  const wantInit = wantJobs.map(([, j]) => stepUsing(j, CODEQL_INIT)).find((s) => s !== undefined)
  const queries = atPath(wantInit, 'with.queries')
  if (typeof queries === 'string' && initQueries(haveJobs) !== queries) {
    problems.push(`no ${CODEQL_INIT} step states ${queries} queries`)
  }
  if (releaseJobs(canon).length > 0 && !haveJobs.some(([, j]) => callsReleaseWorkflow(j))) {
    const whole = withLocalCallees(repo, local)
    if (releaseJobs(whole).length === 0) {
      problems.push('no job creates a GitHub Release')
    }
    problems.push(...annotationProblems(whole))
  }
  return problems.length > 0 ? { detail: problems.join('; '), actual: repo.jobs } : null
}

function writeScopes(job: Obj): Set<string> {
  return new Set(
    Object.entries(plain(job.permissions))
      .filter(([, v]) => v === 'write')
      .map(([k]) => k),
  )
}

/**
 * A signing job is judged by what it holds, not by the name the template gives it: the
 * property is that the token which signs never also holds the scope that publishes. A
 * repository that signs through a registry's OIDC exchange holds `id-token` alone.
 */
function signingDiff(canon: Obj, repo: Obj, key: string): Mismatch | null {
  const wantJob = plain(plain(canon.jobs)[key.split('.')[1] ?? ''])
  if (!SIGNING_SCOPES.some((s) => writeScopes(wantJob).has(s))) {
    return null
  }
  const both = jobsOf(repo).filter(([, j]) => {
    if (callsReleaseWorkflow(j)) {
      return false
    }
    const held = writeScopes(j)
    return SIGNING_SCOPES.some((s) => held.has(s)) && held.has(PUBLISHING_SCOPE)
  })
  return both.length === 0
    ? null
    : {
        detail: `${both.map(([n]) => n).join(', ')} signs and holds ${PUBLISHING_SCOPE}: write`,
        actual: both.map(([, j]) => j.permissions),
      }
}

/** The template's verdict on one property, `on`, `concurrency`, `permissions` or `jobs.*`. */
export function compareWorkflow(
  template: unknown,
  repoValue: unknown,
  key: string,
  local?: LocalWorkflow,
): Mismatch | null {
  const canon = plain(template)
  const repo = plain(repoValue)
  if (key === 'on') {
    return onDiff(canon, repo)
  }
  if (key === 'concurrency') {
    return concurrencyDiff(canon, repo)
  }
  if (key === 'permissions') {
    return canon.permissions !== undefined && !containsSubset(repo.permissions, canon.permissions)
      ? {
          detail: isPlainObject(repo.permissions) ? 'differs' : 'not set',
          actual: repo.permissions,
        }
      : null
  }
  if (key === 'jobs') {
    return jobsDiff(canon, repo, local)
  }
  if (JOB_PERMISSIONS.test(key)) {
    return signingDiff(canon, repo, key)
  }
  // A property the comparison above does not own — the workflow's `name` — is a plain
  // value, compared by the rules every other artifact uses.
  return compareValue(key, atPath(canon, key), atPath(repo, key))
}
