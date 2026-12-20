import { relative } from 'node:path'
import type { EntryFile } from './tree.ts'

const HEAD = `# INDEX

Every entry in the tree, by ID. Written by \`canon index\`; edit the entry, not this file.

An ID is the entry's path with the reserved \`__\` prefixes stripped, \`@\` dropped from a
scope, and a five-digit tail, so it can be read back to a location without a lookup. The rule
line is a summary; the entry holds the rest.
`

export function renderIndex(files: EntryFile[], treeRoot: string): string {
  const rows = files
    .flatMap((file) =>
      file.entries.map((entry) => ({
        id: entry.id,
        severity: entry.severity,
        path: relative(treeRoot, file.path),
        rule: entry.rule,
      })),
    )
    .sort((a, b) => a.id.localeCompare(b.id))
  // One line per entry, not a table: a table pads every cell to its column's widest row,
  // which outweighs the text of the index itself, and the index is read whole.
  const lines = rows.map((r) => `- \`${r.id}\` ${r.severity} [${r.path}](${r.path}) — ${r.rule}`)
  return `${HEAD}\n${lines.join('\n')}\n`
}
