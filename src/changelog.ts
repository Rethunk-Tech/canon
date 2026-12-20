import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const UNRELEASED_HEADING = /^##\s+\[unreleased\]/iu
const ANY_HEADING = /^##\s/u
const RELEASABLE = /^(?:fix|feat)(?:\([^)]*\))?!?:/u
const RELEASE_HEADING = /^##\s+\[v?(\d+\.\d+(?:\.\d+)?[^\]]*)\]/u

function git(dir: string, args: string[]): string | null {
  const run = Bun.spawnSync(['git', '-C', dir, ...args], { stdout: 'pipe', stderr: 'ignore' })
  return run.exitCode === 0 ? run.stdout.toString().trim() : null
}

/** True when `## [Unreleased]` is missing or holds nothing but blank lines and headings. */
function unreleasedEmpty(changelog: string): boolean {
  const lines = changelog.split('\n')
  const start = lines.findIndex((l) => UNRELEASED_HEADING.test(l))
  if (start === -1) {
    return true
  }
  const body = lines.slice(start + 1)
  const end = body.findIndex((l) => ANY_HEADING.test(l))
  return !(end === -1 ? body : body.slice(0, end)).some(
    (l) => l.trim() !== '' && !l.startsWith('#'),
  )
}

/** True when the newest release section names a version no tag carries yet: a release commit awaiting its tag. */
function releaseSectionAhead(dir: string, changelog: string): boolean {
  const version = changelog
    .split('\n')
    .map((l) => RELEASE_HEADING.exec(l)?.[1])
    .find((v) => v !== undefined)
  if (version === undefined) {
    return false
  }
  return git(dir, ['tag', '--list', version, `v${version}`]) === ''
}

/**
 * Fails when commits after the latest tag include a `fix:` or `feat:` subject while the
 * changelog's Unreleased section is empty or absent. Passes when there is no changelog, no
 * tag, or nothing releasable since the tag.
 */
export function changelogUnreleased(dir: string): string | null {
  const file = join(dir, 'CHANGELOG.md')
  const tag = existsSync(file) ? git(dir, ['describe', '--tags', '--abbrev=0']) : null
  if (tag === null || tag === '') {
    return null
  }
  const subjects = git(dir, ['log', `${tag}..HEAD`, '--format=%s'])?.split('\n') ?? []
  const pending = subjects.filter((s) => RELEASABLE.test(s))
  const changelog = readFileSync(file, 'utf8')
  if (pending.length === 0 || !unreleasedEmpty(changelog) || releaseSectionAhead(dir, changelog)) {
    return null
  }
  return `${pending.length} fix/feat commit(s) since ${tag} and CHANGELOG.md [Unreleased] is empty or missing`
}
