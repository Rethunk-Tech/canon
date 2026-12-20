import { describe, expect, test } from 'bun:test'
import { relaxations } from './relax.ts'

describe('relaxations against a delta bound to some programs', () => {
  const base = { linter: { rules: { correctness: { noRawText: 'off' } } } }
  const delta = { linter: { rules: { correctness: { noRawText: 'error' } } } }
  const scopes = new Map<unknown, string[]>([[delta, ['apps/mobile']]])
  const restore = (includes: string) => ({
    linter: { rules: { correctness: { noRawText: 'off' } } },
    overrides: [
      { includes: [includes], linter: { rules: { correctness: { noRawText: 'error' } } } },
    ],
  })

  test('a root off restored for the delta program is not a relaxation', () => {
    expect(relaxations(restore('apps/mobile/**'), [base, delta], () => false, scopes)).toEqual([])
  })

  test('without the restoring override it is one', () => {
    const cfg = { linter: { rules: { correctness: { noRawText: 'off' } } } }
    expect(relaxations(cfg, [base, delta], () => false, scopes)).toHaveLength(1)
  })

  test('a restore for another directory does not cover the program', () => {
    expect(relaxations(restore('apps/web/**'), [base, delta], () => false, scopes)).toHaveLength(1)
  })

  test('a delta that does not state the rule does not need restoring', () => {
    const other = { linter: { rules: { style: { noX: 'error' } } } }
    const both = new Map<unknown, string[]>([...scopes, [other, ['apps/web']]])
    expect(relaxations(restore('apps/mobile/**'), [base, delta, other], () => false, both)).toEqual(
      [],
    )
  })
})

describe('relaxations against a canon override on a wildcard glob', () => {
  const off = { correctness: { noNodejsModules: 'off' } }
  const canon = (glob: string) => ({
    linter: { rules: {} },
    overrides: [{ includes: [glob], linter: { rules: off } }],
  })
  const repo = (glob: string) => ({ overrides: [{ includes: [glob], linter: { rules: off } }] })

  test('a repo glob broader than the canon one is not covered', () => {
    expect(relaxations(repo('**/src/**'), [canon('**/src/server/**')])).toEqual([
      { group: 'correctness', rule: 'noNodejsModules', globs: ['**/src/**'] },
    ])
  })

  test('a repo glob narrower than the canon one is covered', () => {
    expect(relaxations(repo('**/src/server/api/**'), [canon('**/src/server/**')])).toEqual([])
  })
})

describe('relaxations that switch off more than one rule', () => {
  const canon = { linter: { rules: { preset: 'all', correctness: { noX: 'error' } } } }
  const override = (linter: unknown) => ({ overrides: [{ includes: ['src/**'], linter }] })
  const found = (repo: unknown) =>
    relaxations(repo, [canon]).map((r) => `${r.group}/${r.rule}:${r.globs.join(',')}`)

  test.each(['off', 'info'])('a group set to the bare severity %s', (level) => {
    expect(found(override({ rules: { security: level } }))).toEqual(['security/*:src/**'])
  })

  test('a group set to a bare error is not a relaxation', () => {
    expect(found(override({ rules: { security: 'error' } }))).toEqual([])
  })

  test("an override preset other than canon's", () => {
    expect(found(override({ rules: { preset: 'none' } }))).toEqual(['preset/*:src/**'])
    expect(found(override({ rules: { preset: 'all' } }))).toEqual([])
  })

  test('the linter disabled in an override', () => {
    expect(found(override({ enabled: false }))).toEqual(['linter/enabled:src/**'])
  })

  test('a linter.includes that narrows the scope, by a negation or by naming less than **', () => {
    expect(found({ linter: { includes: ['**', '!src/**'] } })).toEqual(['linter/includes:!src/**'])
    expect(found({ linter: { includes: ['src/**'] } })).toEqual(['linter/includes:src/**'])
    expect(found({ linter: { includes: ['**'] } })).toEqual([])
  })

  test('the JavaScript linter disabled, at the root or in an override', () => {
    expect(found({ javascript: { linter: { enabled: false } } })).toEqual(['linter/enabled:**'])
    const block = { includes: ['src/**'], javascript: { linter: { enabled: false } } }
    expect(found({ overrides: [block] })).toEqual(['linter/enabled:src/**'])
  })

  test('a domain switched off in an override', () => {
    expect(found(override({ domains: { react: 'none', next: 'all' } }))).toEqual([
      'domains/react:src/**',
    ])
  })

  test.each(['info', { level: 'info' }])(
    'a rule lowered to info, at the root and in an override: %j',
    (info) => {
      const rules = { correctness: { noX: info } }
      expect(found({ linter: { rules } })).toEqual(['correctness/noX:**'])
      expect(found(override({ rules }))).toEqual(['correctness/noX:src/**'])
      expect(found(override({ rules: { correctness: { noX: 'warn' } } }))).toEqual([])
    },
  )
})
