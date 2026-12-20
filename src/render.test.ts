import { expect, test } from 'bun:test'
import { renderIndex } from './render.ts'
import type { Entry, EntryFile } from './tree.ts'

function entryFile(path: string, entries: Pick<Entry, 'id' | 'severity' | 'rule'>[]): EntryFile {
  return {
    path,
    root: '',
    source: 0,
    idPrefix: '',
    frontmatter: {},
    entries: entries.map((e) => ({
      ...e,
      why: '',
      instead: '',
      keys: [],
      implements: [],
      forbids: [],
      forbidsErrors: [],
      supersedes: [],
    })),
    artifacts: new Map(),
  }
}

test('an empty tree emits the head and no rows', () => {
  const text = renderIndex([], '/tree')
  expect(text.startsWith('# INDEX\n')).toBe(true)
  expect(text.endsWith('\n')).toBe(true)
  expect(text).not.toContain('|')
})

test('index rows sort by ID and link each entry relative to the tree', () => {
  const text = renderIndex(
    [
      entryFile('/tree/ts/z.md', [{ id: 'ts-z-00002', severity: 'required', rule: 'a | b' }]),
      entryFile('/tree/go/a.md', [{ id: 'go-a-00001', severity: 'recommended', rule: 'keep' }]),
    ],
    '/tree',
  )
  const rows = text.split('\n').filter((line) => line.startsWith('- `'))
  expect(rows).toEqual([
    '- `go-a-00001` recommended [go/a.md](go/a.md) — keep',
    '- `ts-z-00002` required [ts/z.md](ts/z.md) — a | b',
  ])
})

test('a row is the length of its text, not padded to the widest rule', () => {
  const text = renderIndex(
    [
      entryFile('/tree/go/a.md', [{ id: 'go-a-00001', severity: 'required', rule: 'keep' }]),
      entryFile('/tree/go/b.md', [
        { id: 'go-b-00001', severity: 'required', rule: 'x'.repeat(4000) },
      ]),
    ],
    '/tree',
  )
  const short = text.split('\n').find((line) => line.startsWith('- `go-a-00001`'))
  expect(short).toBe('- `go-a-00001` required [go/a.md](go/a.md) — keep')
})
