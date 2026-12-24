import { readlinkSync } from 'node:fs'
import { dirname, join, posix } from 'node:path'
import { tracked } from './docs-tracked.ts'

const OTHER_AGENT_FILE = /(?:^|\/)(?:GEMINI\.md|\.cursorrules)$|(?:^|\/)\.cursor\/rules\//u
const SYMLINK = '120000'

/** In a repository with a root AGENTS.md, fails for any other file written for a coding agent. */
export function agentDocs(dir: string): string | null {
  const files = tracked(dir)
  const paths = new Set(files.map((f) => f.path))
  if (!paths.has('AGENTS.md')) {
    return null
  }
  const problems = files
    .filter((f) => OTHER_AGENT_FILE.test(f.path))
    .map((f) => `${f.path}:1 is tracked; move what it says into AGENTS.md and untrack it`)
  if (!paths.has('CLAUDE.md')) {
    problems.push('CLAUDE.md:1 is missing; add it as a symlink to AGENTS.md')
  }
  for (const { mode, path } of files) {
    if (posix.basename(path) !== 'CLAUDE.md') {
      continue
    }
    const sibling = posix.join(dirname(path), 'AGENTS.md')
    const linked =
      mode === SYMLINK && paths.has(sibling) && readlinkSync(join(dir, path)) === 'AGENTS.md'
    if (!linked) {
      problems.push(`${path}:1 is not a symlink to AGENTS.md; merge it into ${sibling} and link it`)
    }
  }
  return problems.length === 0 ? null : problems.join('; ')
}

export const AGENT_DOC_CHECKS: Record<string, (dir: string) => string | null> = {
  'agent-docs': agentDocs,
}
