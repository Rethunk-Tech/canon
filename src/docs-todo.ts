import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tracked } from './docs-tracked.ts'

const FENCE = /^\s*(`{3,}|~{3,})/u
const NEWLINE = /\r?\n/u
const SECTIONS = ['Read', 'Traps', 'Acceptance']

type Line = { n: number; text: string }
type Section = { title: string; n: number; body: Line[] }

/** The `##` sections of a Markdown text; a heading inside a fenced block is not one. */
function sections(text: string): Section[] {
  const found: Section[] = []
  let fence: string | undefined
  for (const [i, line] of text.split(NEWLINE).entries()) {
    const mark = FENCE.exec(line)?.[1]
    if (mark !== undefined) {
      if (fence === undefined) {
        fence = mark
      } else if (mark.startsWith(fence)) {
        fence = undefined
      }
    }
    if (fence === undefined && line.startsWith('## ')) {
      found.push({ title: line.slice(3).trim(), n: i + 1, body: [] })
    } else {
      // Fenced lines stay in the body without their `#`, so none reads as a heading.
      found.at(-1)?.body.push({ n: i + 1, text: fence === undefined ? line : '' })
    }
  }
  return found
}

function todo(dir: string): Section[] | null {
  const path = join(dir, 'TODO.md')
  return tracked(dir).some((f) => f.path === 'TODO.md') && existsSync(path)
    ? sections(readFileSync(path, 'utf8'))
    : null
}

/** Fails when TODO.md holds neither an entry nor a Later item. */
export function todoHasWork(dir: string): string | null {
  const found = todo(dir)
  if (found === null) {
    return null
  }
  const open = found.some((s) => s.title !== 'Later' || s.body.some((l) => l.text.startsWith('- ')))
  return open ? null : 'TODO.md:1 holds no entry and no Later item; delete the file'
}

/** Fails for a malformed `## Later` section and for an entry missing a required section. */
export function todoEntryShape(dir: string): string | null {
  const found = todo(dir) ?? []
  const problems: string[] = []
  for (const [i, section] of found.entries()) {
    const at = `TODO.md:${section.n}`
    if (section.title === 'Later') {
      if (i !== found.length - 1) {
        problems.push(`${at} "## Later" is not last; move it to the end, and keep only one`)
      }
      for (const line of section.body) {
        if (line.text.trim() !== '' && !line.text.startsWith('- ')) {
          problems.push(`TODO.md:${line.n} is not a one-line "- " idea under "## Later"`)
        }
      }
      continue
    }
    const headings = new Set(section.body.map((l) => l.text.trimEnd()))
    const missing = SECTIONS.filter((name) => !headings.has(`### ${name}`))
    if (missing.length > 0) {
      problems.push(
        `${at} entry lacks ${missing.map((name) => `"### ${name}"`).join(', ')}; add it`,
      )
    }
  }
  return problems.length === 0 ? null : problems.join('; ')
}

export const TODO_CHECKS: Record<string, (dir: string) => string | null> = {
  'todo-has-work': todoHasWork,
  'todo-entry-shape': todoEntryShape,
}
