import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { prose, tracked } from './tracked.ts'

const QUICK_START = /^(?:quick\s*start|getting\s*started)$/iu
const H2 = /^##\s+(.+?)\s*$/u
const STEP = /^\d+\.\s+/u
const FENCE_MARK = /```/gu
const TEMPLATE_REPOS = /^\.github(?:-private)?$/u
const GIT_SUFFIX = /(?:\.git)?\/*\s*$/u
const URL_PATH = /[/:]/u

/** An organisation's `.github` repositories hold templates, not a project's documentation. */
function holdsTemplates(dir: string): boolean {
  const run = Bun.spawnSync(['git', '-C', dir, 'remote', 'get-url', 'origin'], {
    stdout: 'pipe',
    stderr: 'ignore',
  })
  const url = run.exitCode === 0 ? run.stdout.toString().replace(GIT_SUFFIX, '') : dir
  return TEMPLATE_REPOS.test(url.split(URL_PATH).at(-1) ?? basename(dir))
}

type Doc = { raw: string[]; lines: string[]; h2: { title: string; n: number }[] }

function doc(dir: string, name: string): Doc | undefined {
  const path = join(dir, name)
  if (!(tracked(dir).some((f) => f.path === name) && existsSync(path))) {
    return
  }
  const text = readFileSync(path, 'utf8')
  const lines = prose(text)
  const h2 = lines.flatMap((line, i) => {
    const title = H2.exec(line)?.[1]
    return title === undefined ? [] : [{ title, n: i + 1 }]
  })
  return { raw: text.split('\n'), lines, h2 }
}

type Finding = [category: string, at: string, fix: string]

const report = (found: Finding[]): string | null =>
  found.length === 0 ? null : found.map(([c, at, fix]) => `${at} [${c}] ${fix}`).join('; ')

/** The tiers bind a repository that already has one beside its README and does not hold templates. */
const bound = (dir: string): boolean =>
  tracked(dir).some((f) => f.path === 'HUMANS.md' || f.path === 'AGENTS.md') && !holdsTemplates(dir)

export function docTiers(dir: string): string | null {
  if (!bound(dir)) {
    return null
  }
  const found: Finding[] = []
  for (const name of ['README', 'HUMANS', 'AGENTS']) {
    if (doc(dir, `${name}.md`) === undefined) {
      found.push([`${name.toLowerCase()}-missing`, `${name}.md:1`, 'add the file'])
    }
  }
  const readme = doc(dir, 'README.md')?.raw.join('\n')
  const unlinked = ['HUMANS.md', 'AGENTS.md'].filter(
    (target) => !(readme?.includes(target) ?? true),
  )
  if (unlinked.length > 0) {
    found.push(['readme-no-tier-links', 'README.md:1', `link ${unlinked.join(' and ')}`])
  }
  return report(found)
}

/** The lines of the section whose heading is line `n`. */
function section(d: Doc, n: number): { raw: string[]; lines: string[] } {
  const end = d.h2.find((h) => h.n > n)?.n ?? d.lines.length + 1
  return { raw: d.raw.slice(n, end - 1), lines: d.lines.slice(n, end - 1) }
}

const procedural = (lines: string[]): boolean => lines.filter((l) => STEP.test(l)).length >= 3

/** One command block, a HUMANS.md link and no walkthrough. */
function minimalQuickStart(d: Doc, n: number): boolean {
  const { raw, lines } = section(d, n)
  const text = raw.join('\n')
  return (
    text.includes('HUMANS') &&
    text.match(FENCE_MARK)?.length === 2 &&
    !procedural(lines) &&
    raw.filter((l) => l.trim() !== '' && !l.trim().startsWith('#')).length <= 12
  )
}

const MOVED: [category: string, heading: RegExp][] = [
  ['readme-install', /^(?:install(?:ation)?|setup)$/iu],
  ['readme-uninstall', /^un(?:install|setup)$/iu],
  ['readme-env', /^(?:environment variables?|env vars?|configuration)$/iu],
]
const USAGE = /^(?:usage|how to use|commands|cli usage)$/iu
const ENV_ROW = /^\|\s*`?[A-Z][A-Z0-9]*_[A-Z0-9_]+`?\s*\|/u
const COMMIT_HEADING = /^commit(?: convention|\b)/iu

export function docReadmeContent(dir: string): string | null {
  if (!bound(dir)) {
    return null
  }
  const found: Finding[] = []
  const readme = doc(dir, 'README.md')
  if (readme !== undefined) {
    for (const { title, n } of readme.h2) {
      const at = `README.md:${n}`
      const moved = MOVED.find(([, heading]) => heading.test(title))
      if (moved !== undefined) {
        found.push([moved[0], at, `move "## ${title}" to HUMANS.md`])
      } else if (QUICK_START.test(title) && !minimalQuickStart(readme, n)) {
        found.push([
          'readme-install',
          at,
          `keep "## ${title}" to one command block and a HUMANS.md link`,
        ])
      } else if (USAGE.test(title) && procedural(section(readme, n).lines)) {
        found.push(['readme-usage', at, `move the "## ${title}" steps to HUMANS.md`])
      }
    }
    const row = readme.lines.findIndex((l) => ENV_ROW.test(l))
    if (row !== -1) {
      found.push(['readme-env', `README.md:${row + 1}`, 'move the variable table to HUMANS.md'])
    }
  }
  for (const { title, n } of doc(dir, 'AGENTS.md')?.h2 ?? []) {
    if (COMMIT_HEADING.test(title)) {
      found.push(['agents-commit', `AGENTS.md:${n}`, `move "## ${title}" to CONTRIBUTING.md`])
    }
  }
  return report(found)
}

const CENTERED_TITLE = /<h1\s[^>]*align\s*=\s*["']center/iu
const PLAIN_TITLE = /^#\s+\S/u
const HIGHLIGHTS =
  /^(?:highlights?|features?|highlighted features?|key features?|what.s included|what you get)$/iu
const LICENSE = /^##\s+licen[cs]e\b|©|\bcopyright\b/imu

export function docReadmeShape(dir: string): string | null {
  const readme = bound(dir) ? doc(dir, 'README.md') : undefined
  if (readme === undefined) {
    return null
  }
  const { raw, lines, h2 } = readme
  const found: Finding[] = []
  const add = (category: string, n: number, fix: string): void => {
    found.push([category, `README.md:${n}`, fix])
  }
  const title = lines.findIndex((l) => PLAIN_TITLE.test(l))
  if (title !== -1 && !lines.some((l) => CENTERED_TITLE.test(l))) {
    add('readme-title-not-centered', title + 1, 'write the title as <h1 align="center">')
  }
  if (!lines.slice(0, 30).some((l) => l.trim() === '---')) {
    add('readme-no-separator', 1, 'put "---" after the badges, within the first 30 lines')
  }
  if (!h2.some((h) => QUICK_START.test(h.title))) {
    add('readme-no-quick-start', 1, 'add "## Quick start"')
  }
  if (!h2.some((h) => HIGHLIGHTS.test(h.title))) {
    add('readme-no-highlights', 1, 'add "## Highlights"')
  }
  const docs = h2.find((h) => h.title.toLowerCase() === 'documentation')
  if (docs === undefined || !section(readme, docs.n).lines.some((l) => l.startsWith('|'))) {
    add('readme-no-docs-table', docs?.n ?? 1, 'add a "## Documentation" table')
  }
  if (!LICENSE.test(raw.slice(-30).join('\n'))) {
    add('readme-no-license-footer', raw.length, 'end with the license or copyright notice')
  }
  return report(found)
}

const SHARED_HEADINGS = new Set(['Documentation', 'Further reading', 'Requirements'])

export function docDuplicateHeading(dir: string): string | null {
  if (!bound(dir)) {
    return null
  }
  const readme = new Set(doc(dir, 'README.md')?.h2.map((h) => h.title))
  return report(
    (doc(dir, 'HUMANS.md')?.h2 ?? [])
      .filter((h) => readme.has(h.title))
      .filter((h) => !(SHARED_HEADINGS.has(h.title) || QUICK_START.test(h.title)))
      .map((h) => [
        'dup-heading',
        `HUMANS.md:${h.n}`,
        `"## ${h.title}" is also in README.md; keep one`,
      ]),
  )
}

/** Files that record history keep the paths they named. */
const HISTORY = /(?:^|\/)(?:CHANGELOG|HISTORY|RELEASES|NEWS)\.md$/u
const CODE_SPAN = /`[^`]*`/gu
/** A relative link or image target: no scheme, no anchor-only, no site-absolute path. */
const LINK = /\]\((?![a-z][a-z0-9+.-]*:|[#/<])([^()\s]+)(?:\s+"[^"]*")?\)/giu
/** A target a template or generator fills in. */
const PLACEHOLDER = /[{}$*<>]/u
const AFTER_PATH = /[#?].*$/u
const FRAGMENT = /#([^?#]*)/u
const HEADING = /^#{1,6}\s+(.+?)\s*#*\s*$/u
// A tag drops out of a slug, but `<x>` inside a code span is its text; a link leaves its label.
const TAG_OR_CODE = /(`[^`]*`)|<[^>]+>/gu
const LINK_LABEL = /!?\[([^\]]*)\]\([^)]*\)/gu
const ANCHOR_ATTR = /<[a-z][a-z0-9]*\s(?:[^>]*\s)?(?:id|name)\s*=\s*["']([^"']+)["']/giu
const PUNCT = /[^\p{L}\p{N}\p{M} _-]/gu
const FIXTURE = /(?:^|\/)fixtures\//u
const NO_TESTS = /no automated test(?:s| suite)?/iu

function githubSlug(title: string): string {
  return title
    .replace(LINK_LABEL, '$1')
    .replace(TAG_OR_CODE, '$1')
    .toLowerCase()
    .replace(PUNCT, '')
    .replace(/\s/gu, '-')
}

function anchorsOf(text: string): Set<string> {
  const seen = new Map<string, number>()
  const out = new Set<string>()
  for (const line of prose(text)) {
    const title = HEADING.exec(line)?.[1]
    if (title !== undefined) {
      const slug = githubSlug(title)
      const n = seen.get(slug) ?? 0
      seen.set(slug, n + 1)
      out.add(n === 0 ? slug : `${slug}-${n}`)
    }
    for (const m of line.matchAll(ANCHOR_ATTR)) {
      const id = m[1]
      if (id !== undefined) {
        out.add(id)
      }
    }
  }
  return out
}

/** True when the link from `from` leaves the repository: a forge path or a sibling checkout. */
const escapes = (from: string, target: string): boolean =>
  join(dirname(from), target).startsWith('..')

/** What is wrong with the link `raw` in the Markdown file `path`, if anything. */
function linkFault(dir: string, path: string, raw: string): string | undefined {
  const target = raw.replace(AFTER_PATH, '')
  if (target === '' || PLACEHOLDER.test(target) || escapes(path, target)) {
    return
  }
  const dest = join(dir, dirname(path), decodeURI(target))
  if (!existsSync(dest)) {
    return `links "${target}", which does not exist`
  }
  const hash = FRAGMENT.exec(raw)?.[1]
  if (!(hash && dest.endsWith('.md')) || FIXTURE.test(path)) {
    return
  }
  return anchorsOf(readFileSync(dest, 'utf8')).has(decodeURI(hash))
    ? undefined
    : `links "${raw}", whose #${hash} does not exist`
}

export function docStaleRef(dir: string): string | null {
  const files = tracked(dir)
  const found: Finding[] = []
  for (const { path, mode } of files) {
    if (mode === '120000' || !path.endsWith('.md') || HISTORY.test(path)) {
      continue
    }
    const full = join(dir, path)
    if (!existsSync(full)) {
      continue
    }
    for (const [i, line] of prose(readFileSync(full, 'utf8')).entries()) {
      for (const match of line.replace(CODE_SPAN, '').matchAll(LINK)) {
        const fault = linkFault(dir, path, match[1] ?? '')
        if (fault !== undefined) {
          found.push(['stale-ref', `${path}:${i + 1}`, fault])
        }
      }
    }
  }
  const claim = doc(dir, 'AGENTS.md')?.lines.findIndex((l) => NO_TESTS.test(l)) ?? -1
  if (claim !== -1 && files.some((f) => f.path.startsWith('tests/'))) {
    found.push(['agents-stale-tests', `AGENTS.md:${claim + 1}`, 'tests/ exists; drop the claim'])
  }
  return report(found)
}

export const DOC_TIER_CHECKS: Record<string, (dir: string) => string | null> = {
  'doc-tiers': docTiers,
  'doc-readme-content': docReadmeContent,
  'doc-readme-shape': docReadmeShape,
  'doc-duplicate-heading': docDuplicateHeading,
  'doc-stale-ref': docStaleRef,
}
