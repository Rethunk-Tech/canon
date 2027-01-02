import { readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { tracked } from './tracked.ts'

const SCRIPT = /\.[cm]?[jt]sx?$/u
const SNAPSHOT = /\.(?:toMatch(?:Inline|File)?Snapshot|toThrowErrorMatching(?:Inline)?Snapshot)\(/u
const SETTINGS = /(?:^|\/)settings(?:\.local)?\.json$/u
const LEADING_WILDCARD = /^(?:\*|(?:Bash|PowerShell)\(\s*\*)/u
const HOLDER_LINE = /copyright|©|^licensor|^licensed work:/iu
const LEGAL_NAME = 'Rethunk.Tech, LLC'
const OUR_NAME = /rethunk[ .-]?tech/iu

/** One problem per tracked file that `keep` selects and `judge` faults; symlinks are skipped. */
function judgeFiles(
  dir: string,
  keep: (path: string) => boolean,
  judge: (text: string) => string | undefined,
): string | null {
  const found = tracked(dir).flatMap(({ mode, path }) => {
    if (!(mode.startsWith('100') && keep(path))) {
      return []
    }
    let text: string
    try {
      text = readFileSync(join(dir, path), 'utf8')
    } catch {
      return []
    }
    const problem = judge(text)
    return problem === undefined ? [] : [`${path} ${problem}`]
  })
  return found.length === 0 ? null : found.join('; ')
}

function noSnapshotTests(dir: string): string | null {
  const stored = tracked(dir)
    .filter((f) => f.path.split('/').includes('__snapshots__'))
    .map((f) => `${f.path} is a stored snapshot`)
  const calls = judgeFiles(
    dir,
    (path) => SCRIPT.test(path),
    (text) => (SNAPSHOT.test(text) ? 'takes a snapshot; assert the values instead' : undefined),
  )
  const all = calls === null ? stored : [...stored, calls]
  return all.length === 0 ? null : all.join('; ')
}

/** Judges only lines that name Rethunk Tech: an upstream or personal holder is not its business. */
function licenseHolder(dir: string): string | null {
  return judgeFiles(
    dir,
    (path) => posix.basename(path).startsWith('LICENSE'),
    (text) =>
      text
        .split('\n')
        .some(
          (line) =>
            HOLDER_LINE.test(line.trim()) &&
            OUR_NAME.test(line) &&
            !line.includes(LEGAL_NAME),
        )
        ? `does not name the holder "${LEGAL_NAME}"`
        : undefined,
  )
}

function allowRules(text: string): string[] {
  try {
    const allow: unknown = JSON.parse(text)?.permissions?.allow
    return Array.isArray(allow) ? allow.filter((r) => typeof r === 'string') : []
  } catch {
    return []
  }
}

function allowLeadingWildcard(dir: string): string | null {
  return judgeFiles(
    dir,
    (path) => SETTINGS.test(path),
    (text) => {
      const bad = allowRules(text).filter((rule) => LEADING_WILDCARD.test(rule))
      return bad.length === 0 ? undefined : `allow rule starts with a wildcard: ${bad.join(', ')}`
    },
  )
}

export const REPO_TEXT_CHECKS: Record<string, (dir: string) => string | null> = {
  'no-snapshot-tests': noSnapshotTests,
  'license-holder': licenseHolder,
  'allow-leading-wildcard': allowLeadingWildcard,
}
