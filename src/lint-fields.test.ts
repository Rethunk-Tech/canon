import { describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { lintTree } from './lint.ts'
import { loadTree } from './tree.ts'

function treeWith(
  entry: string,
  artifacts: Partial<Record<string, string>> = {},
  pkgPath = 'ts/@biomejs',
): string[] {
  const dir = mkdtempSync(join(tmpdir(), 'canon-test-'))
  try {
    const pkg = join(dir, pkgPath)
    mkdirSync(pkg, { recursive: true })
    writeFileSync(
      join(pkg, 'biome.jsonc'),
      artifacts['biome.jsonc'] ?? JSON.stringify({ vcs: { enabled: true } }),
    )
    for (const [name, body] of Object.entries(artifacts)) {
      if (name !== 'biome.jsonc' && body !== undefined) {
        mkdirSync(dirname(join(pkg, name)), { recursive: true })
        writeFileSync(join(pkg, name), body)
      }
    }
    writeFileSync(
      join(pkg, 'biome.md'),
      `---\nused-by: Rethunk-Tech/canon\nfloor: 2.5.14\n---\n\n${entry}\n`,
    )
    return lintTree(loadTree(dir, ['ts'])).map((f) => f.message)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const good = [
  '### canon ts-biomejs-biome-00001',
  '**Rule.** The VCS ignore file is an input.',
  '**Why.** One list, not two.',
  '**Instead of.** Restating it by hand.',
  'key: biome.jsonc#vcs',
  'severity: required',
].join('\n')

describe('malformed entry fields', () => {
  test('a forbids line with no member is a lint error', () => {
    expect(treeWith(`${good}\nforbids: biome.jsonc#vcs`)).toContain('forbids line names no member')
  })

  test('an unknown severity is a lint error', () => {
    expect(treeWith(good.replace('severity: required', 'severity: optional'))).toContain(
      'severity "optional" is not required or recommended',
    )
  })
})

describe('ID sequence', () => {
  const second = (id: string): string =>
    [
      `### canon ${id}`,
      '**Rule.** The VCS ignore file is an input.',
      '**Why.** One list, not two.',
      '**Instead of.** Restating it by hand.',
      'key: biome.jsonc#vcs',
      'severity: required',
    ].join('\n')

  test('a gap in the sequence is a lint error', () => {
    expect(treeWith(`${good}\n${second('ts-biomejs-biome-00005')}`)).toContain(
      'ID is out of sequence; expected ts-biomejs-biome-00002',
    )
  })

  test('a duplicate ID is a lint error', () => {
    expect(
      treeWith(`${good}\n${second('ts-biomejs-biome-00001')}`).some((m) =>
        m.startsWith('duplicate ID, also in'),
      ),
    ).toBe(true)
  })

  test('an ID under a scoped package must carry the scope', () => {
    expect(treeWith(second('ts-biome-00099'), {}, 'ts/@biomejs')).toContain(
      'ID does not match its path; expected ts-biomejs-biome-NNNNN',
    )
  })
})

describe('artifact extends chains', () => {
  test('a relative parent that is not a file is a lint error', () => {
    expect(
      treeWith(good, {
        'biome.jsonc': JSON.stringify({ vcs: { enabled: true }, extends: './nope.jsonc' }),
      }),
    ).toContain('extends "./nope.jsonc" is not a file')
  })

  test('a relative parent that exists is quiet on this check', () => {
    const messages = treeWith(good, {
      'biome.jsonc': JSON.stringify({ vcs: { enabled: true }, extends: './base.jsonc' }),
      'base.jsonc': JSON.stringify({}),
    })
    expect(messages.filter((m) => m.includes('extends'))).toEqual([])
  })

  test('a tsconfig parent is found the way tsc opens it', () => {
    const extending = (parent: string): string[] =>
      treeWith(good, {
        'biome/tsconfig.json': JSON.stringify({ extends: parent }),
        'biome/base.json': '{}',
        'biome/dir/tsconfig.json': '{}',
      }).filter((m) => m.includes('extends'))
    expect(extending('./base')).toEqual([])
    expect(extending('./dir')).toEqual([])
    expect(extending('./nope')).toEqual(['extends "./nope" is not a file'])
  })

  test('placeholder fields that make an artifact a valid manifest need no entry', () => {
    const messages = treeWith(good, {
      'biome/pyproject.toml': '[project]\nname = "x"\nversion = "0"\nother = 1\n',
    })
    const unexplained = messages.filter((m) => m.includes('no entry explaining'))
    expect(unexplained).toEqual(['setting has no entry explaining it'])
  })

  test('a two-file cycle is a lint error', () => {
    const messages = treeWith(good, {
      'biome.jsonc': JSON.stringify({ vcs: { enabled: true }, extends: './loop.jsonc' }),
      'loop.jsonc': JSON.stringify({ extends: './biome.jsonc' }),
    })
    expect(messages.some((m) => m.includes('extends cycle'))).toBe(true)
  })

  test('a package-name extends is not a missing file', () => {
    expect(
      treeWith(good, {
        'biome.jsonc': JSON.stringify({ vcs: { enabled: true }, extends: '@scope/pkg/biome' }),
      }),
    ).not.toContain('extends "@scope/pkg/biome" is not a file')
  })
})

describe('cross-file keys', () => {
  const entry = (key: string): string =>
    [
      '### canon patterns-x-00001',
      '**Rule.** Strict mode is on.',
      '**Why.** One list.',
      '**Instead of.** Nothing.',
      `key: ${key}`,
      'severity: required',
    ].join('\n')

  function crossMessages(key: string, withDest = true): string {
    const dir = mkdtempSync(join(tmpdir(), 'canon-test-'))
    mkdirSync(join(dir, 'ts', 'typescript'), { recursive: true })
    mkdirSync(join(dir, '__patterns'), { recursive: true })
    writeFileSync(
      join(dir, 'ts', 'typescript', 'tsconfig.json'),
      '{"compilerOptions":{"strict":true}}',
    )
    if (withDest) {
      writeFileSync(join(dir, 'ts', 'typescript.md'), '---\nused-by: Rethunk-Tech/canon\n---\n')
    }
    writeFileSync(
      join(dir, '__patterns', 'x.md'),
      `---\nused-by: Rethunk-Tech/canon\n---\n\n${entry(key)}\n`,
    )
    try {
      return JSON.stringify(lintTree(loadTree(dir, ['ts', '__patterns'])).map((f) => f.message))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  test('a key naming another file covers that file artifact', () => {
    expect(crossMessages('ts/typescript.md:tsconfig.json#compilerOptions.strict')).toBe('[]')
  })

  test('a key naming a file or path that is not there is a lint error', () => {
    expect(crossMessages('ts/typescript.md:tsconfig.json#nope')).toContain('resolves to nothing')
    expect(crossMessages('ts/typescript.md:tsconfig.json#compilerOptions.strict', false)).toContain(
      'names a file that is not in this tree',
    )
  })

  test('an uncovered setting is still reported', () => {
    expect(crossMessages('ts/typescript.md:tsconfig.json#compilerOptions.other')).toContain(
      'setting has no entry explaining it',
    )
  })
})
