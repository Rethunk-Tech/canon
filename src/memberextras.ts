import type { Extra, Mismatch } from './compare.ts'
import { isPlainObject } from './jsonc.ts'

/** gitleaks' allowlists key. */
const ALLOWLISTS = 'allowlists'

const SETTINGS = 'linters.settings.'

/**
 * A list canon states as a set that a repository extends: every canon member is present and
 * each one beyond them is its own extra, declared as `<setting>:<member>`. Null when the
 * repository lists no member beyond canon's, or drops one of canon's.
 */
function compareAddedMembers(path: string, canon: unknown, repo: unknown): Mismatch | null {
  if (!(Array.isArray(canon) && Array.isArray(repo))) {
    return null
  }
  const have = new Set(repo.map(String))
  const known = new Set(canon.map(String))
  if (![...known].every((m) => have.has(m))) {
    return null
  }
  const name = path.startsWith(SETTINGS) ? path.slice(SETTINGS.length) : path
  const extras: Extra[] = [...have]
    .filter((m) => !known.has(m))
    .map((m) => ({ qualifier: `${name}:${m}`, detail: `lists ${m}` }))
  return extras.length === 0
    ? null
    : {
        detail: `lists ${extras.map((e) => e.qualifier.slice(name.length + 1)).join(', ')}, which canon does not`,
        actual: repo,
        extras,
      }
}

/** Keys whose array is a set of exactly these members, in any order. */
export const UNORDERED_KEYS = new Set([
  'linters.settings.govet.disable',
  'linters.settings.gocritic.disabled-tags',
  'linters.settings.exhaustive.check',
  'linters.settings.ireturn.allow',
])

/** The `[[allowlists]]` fields gitleaks reads; each value is declared as `<field>:<value>`. */
const ALLOWLIST_FIELDS = ['paths', 'regexes', 'commits', 'stopwords', 'targetRules']

function allowlistMembers(
  lists: unknown,
  keep: (list: Record<string, unknown>) => boolean = () => true,
): Map<string, Set<string>> {
  const members = new Map(ALLOWLIST_FIELDS.map((f) => [f, new Set<string>()]))
  for (const list of Array.isArray(lists) ? lists.filter(isPlainObject).filter(keep) : []) {
    for (const f of ALLOWLIST_FIELDS) {
      const values = list[f]
      for (const v of Array.isArray(values) ? values : []) {
        members.get(f)?.add(String(v))
      }
    }
  }
  return members
}

/**
 * Canon's allowlists stay in place and a repository adds its own beneath them, so every
 * path, regex, commit, stopword or target rule canon lists must remain and each one beyond
 * them is a deviation of its own.
 */
function compareAllowlists(canonValue: unknown, repoValue: unknown): Mismatch | null {
  const canon = allowlistMembers(canonValue)
  const repo = allowlistMembers(repoValue)
  // A list the repository describes under a description canon's lists lack is its own
  // allowance beneath canon's, so only undescribed lists and canon's own are charged.
  const canonDescriptions = new Set(
    (Array.isArray(canonValue) ? canonValue.filter(isPlainObject) : []).map((l) => l.description),
  )
  const charged = allowlistMembers(
    repoValue,
    (l) => typeof l.description !== 'string' || canonDescriptions.has(l.description),
  )
  const entries = ALLOWLIST_FIELDS.flatMap((f) => [...(canon.get(f) ?? [])].map((v) => [f, v]))
  const missing = entries.filter(([f, v]) => !repo.get(f as string)?.has(v as string))
  if (missing.length > 0) {
    return {
      detail: `missing ${missing.map(([f, v]) => `${f} ${v}`).join(', ')}`,
      actual: repoValue,
    }
  }
  const extras = ALLOWLIST_FIELDS.flatMap((f) =>
    [...(charged.get(f) ?? [])]
      .filter((v) => !canon.get(f)?.has(v))
      .map((v) => ({ qualifier: `${f}:${v}`, detail: `allowlists ${f} ${v}` })),
  )
  return extras.length === 0
    ? null
    : {
        detail: `allowlists ${extras.map((e) => e.qualifier).join(', ')}, which canon does not`,
        actual: repoValue,
        extras,
      }
}

/** Where golangci-lint's gomoddirectives settings live. */
export const GOMODDIRECTIVES = 'linters.settings.gomoddirectives'

/**
 * `replace-allow-list` lets a non-local `replace` pass the linter. A repository that lists
 * a module canon's own list lacks deviates from it; the deviation is charged to the entry
 * and declared in the repository's canon.toml.
 */
export function compareGoModDirectives(canonValue: unknown, repoValue: unknown): Mismatch | null {
  const own = isPlainObject(canonValue) ? canonValue['replace-allow-list'] : undefined
  const stated = Array.isArray(own) ? own.map(String) : []
  const listed = isPlainObject(repoValue) ? repoValue['replace-allow-list'] : undefined
  const allowed = Array.isArray(listed) ? listed.filter((m) => !stated.includes(String(m))) : []
  if (allowed.length === 0) {
    return null
  }
  return {
    detail: `allows a non-local replace of ${allowed.map(String).join(', ')}`,
    actual: allowed,
    extras: allowed.map((m) => ({
      qualifier: `gomoddirectives.replace-allow-list:${String(m)}`,
      detail: `allows a non-local replace of ${String(m)}`,
    })),
  }
}

/** Settings whose members a repository adds to, each declared on its own. */
export function compareListed(
  path: string,
  canonValue: unknown,
  repoValue: unknown,
): Mismatch | null | undefined {
  if (path === ALLOWLISTS) {
    return compareAllowlists(canonValue, repoValue)
  }
  const added = UNORDERED_KEYS.has(path) ? compareAddedMembers(path, canonValue, repoValue) : null
  return added ?? undefined
}
