import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { compareValue, globsIntersect, valueFor } from './compare.ts'
import { atPath, containsSubset, leafPaths, parseConfig, parseJsonc, stripJsonc } from './jsonc.ts'

describe('jsonc', () => {
  test('a // inside a string is not a comment', () => {
    const src = '{ "$schema": "https://example.com/s.json", "a": 1 } // trailing'
    expect(parseJsonc(src)).toEqual({ $schema: 'https://example.com/s.json', a: 1 })
  })

  test('block comments and trailing commas go', () => {
    expect(stripJsonc('{ /* x */ "a": [1, 2,], }').replace(/\s+/gu, '')).toBe('{"a":[1,2]}')
  })

  test('a trailing comma inside a string literal is kept', () => {
    expect(parseJsonc('{"glob":"src/{a,}/**","pattern":"^x{1,}$","l":[1,],}')).toEqual({
      glob: 'src/{a,}/**',
      pattern: '^x{1,}$',
      l: [1],
    })
  })

  test('an array of objects is addressed by index, an array of scalars is one leaf', () => {
    const paths = [...leafPaths({ overrides: [{ a: 1 }], includes: ['x', 'y'] }).keys()]
    expect(paths).toContain('overrides.0.a')
    expect(paths).toContain('includes')
  })

  test('canon states a floor, so extra keys are allowed and missing ones are not', () => {
    expect(containsSubset({ a: 1, b: 2 }, { a: 1 })).toBe(true)
    expect(containsSubset({ a: 1 }, { a: 1, b: 2 })).toBe(false)
  })
})

describe('compare', () => {
  const canonExcludes = ['!**/generated', '!**/vendor']

  test('an exclusion list compares as a set, and names what is missing', () => {
    expect(
      compareValue('files.includes', canonExcludes, ['!**/vendor', '!**/generated']),
    ).toBeNull()
    const miss = compareValue('files.includes', canonExcludes, ['!**/generated'])
    expect(miss?.detail).toBe('missing !**/vendor')
  })

  test('an exclusion canon does not list is an extra declared by its glob', () => {
    const own = [...canonExcludes, '!**/node_modules']
    expect(compareValue('files.includes', canonExcludes, own)?.extras).toEqual([
      { qualifier: '!**/node_modules', detail: 'excludes !**/node_modules, which canon does not' },
    ])
  })

  test('a biome severity string matches the object form with the same level', () => {
    expect(
      compareValue('linter.rules.style.useImportsFirst', 'error', { level: 'error' }),
    ).toBeNull()
  })

  test('a repo restating a rule at the same level without fix matches canon fix none', () => {
    const rule = 'linter.rules.style.noInferrableTypes'
    const canon = { level: 'on', fix: 'none' }
    expect(compareValue(rule, canon, 'on')).toBeNull()
    expect(compareValue(rule, canon, { level: 'on' })).toBeNull()
    expect(compareValue(rule, canon, { level: 'on', fix: 'none' })).toBeNull()
    expect(compareValue(rule, canon, { level: 'error' })).not.toBeNull()
  })

  test('a bare canon level ignores the repository fix, not its options', () => {
    const rule = 'linter.rules.style.useImportsFirst'
    expect(compareValue(rule, 'error', { level: 'error', fix: 'none' })).toBeNull()
    expect(compareValue(rule, 'error', { level: 'warn', fix: 'none' })).not.toBeNull()
    expect(compareValue(rule, 'error', { level: 'error', options: { x: 1 } })).not.toBeNull()
  })

  test('a key canon states at the tool default is satisfied when unset', () => {
    expect(compareValue('compilerOptions.allowJs', false, undefined)).toBeNull()
    expect(compareValue('compilerOptions.allowJs', false, true)?.detail).toBe('differs')
    expect(compareValue('formatter.lineEnding', 'lf', undefined)).toBeNull()
    expect(compareValue('formatter.lineEnding', 'lf', 'auto')?.detail).toBe('differs')
  })

  test('an unset pyrefly check-unannotated-defs is on only in a table that names no preset', () => {
    const key = 'tool.pyrefly.check-unannotated-defs'
    const unset = (pyrefly?: object) =>
      compareValue(key, true, valueFor(key, { tool: pyrefly === undefined ? {} : { pyrefly } }))
    expect(unset({})).toBeNull()
    expect(unset({ preset: 'legacy' })?.detail).toBe('not set')
    expect(unset()?.detail).toBe('not set')
  })

  test('ruff rule lists are member sets: extra rules are the repository own', () => {
    expect(compareValue('tool.ruff.lint.ignore', ['E501'], ['S603', 'E501', 'S607'])).toBeNull()
    expect(compareValue('tool.ruff.lint.select', ['E', 'S'], ['E'])?.detail).toContain('S')
    const perFile = 'tool.ruff.lint.per-file-ignores'
    const canon = { 'tests/**': ['S101'] }
    expect(
      compareValue(perFile, canon, { 'tests/**': ['S108', 'S101'], 'x.py': ['E402'] }),
    ).toBeNull()
    expect(compareValue(perFile, canon, { 'tests/**': ['S108'] })?.detail).toContain('S101')
    expect(compareValue(perFile, canon, undefined)?.detail).toContain('not set')
  })

  test('the ** root is tolerated on either side of the comparison', () => {
    expect(
      compareValue('files.includes', canonExcludes, ['**', '!**/generated', '!**/vendor']),
    ).toBeNull()
  })

  test('an override is found by the files it governs, whatever its index', () => {
    const canonBlock = {
      includes: ['**/*.test.ts'],
      linter: { rules: { correctness: { noNodejsModules: 'off' } } },
    }
    const repoOverrides = [
      { includes: ['src/**'], linter: { rules: {} } },
      {
        includes: ['**/*.test.ts', '**/*.spec.ts'],
        linter: { rules: { correctness: { noNodejsModules: 'off' } } },
      },
    ]
    expect(compareValue('overrides.0', canonBlock, repoOverrides)).toBeNull()
  })

  test('an override whose files match but whose rules relax less is a deviation', () => {
    const canonBlock = {
      includes: ['**/*.test.ts'],
      linter: { rules: { correctness: { noNodejsModules: 'off' } } },
    }
    const repoOverrides = [{ includes: ['**/*.test.ts'], linter: { rules: {} } }]
    expect(compareValue('overrides.0', canonBlock, repoOverrides)?.detail).toContain('relax less')
  })

  test('relaxations accumulate across every matching override, as Biome applies them', () => {
    const canonBlock = {
      includes: ['**/*.test.ts'],
      linter: {
        rules: {
          correctness: { noNodejsModules: 'off' },
          style: { noMagicNumbers: 'off' },
        },
      },
    }
    // The same set canon states, split across two blocks that both match the file.
    const split = [
      {
        includes: ['**/*.test.ts'],
        linter: { rules: { correctness: { noNodejsModules: 'off' } } },
      },
      { includes: ['**/*.test.ts'], linter: { rules: { style: { noMagicNumbers: 'off' } } } },
    ]
    expect(compareValue('overrides.0', canonBlock, split)).toBeNull()
  })

  test('two spellings of the same enum value are not a difference', () => {
    expect(compareValue('compilerOptions.moduleResolution', 'bundler', 'Bundler')).toBeNull()
    expect(compareValue('compilerOptions.module', 'preserve', 'Preserve')).toBeNull()
    expect(compareValue('compilerOptions.moduleResolution', 'bundler', 'node16')?.detail).toBe(
      'differs',
    )
  })

  test("a globals list is a set, so a repository may declare its own beside canon's", () => {
    expect(compareValue('javascript.globals', ['Bun'], ['Bun', '__DEV__'])).toBeNull()
    expect(compareValue('javascript.globals', ['Bun'], ['__DAEMON_PORT__'])?.detail).toBe(
      'missing Bun',
    )
  })

  test('two globs that spell the same files differently are the same override', () => {
    const block = {
      includes: ['**/app/**/page.tsx'],
      linter: { rules: { style: { noDefaultExport: 'off' } } },
    }
    const repo = [
      {
        includes: ['src/app/**/page.tsx'],
        linter: { rules: { style: { noDefaultExport: 'off' } } },
      },
    ]
    expect(compareValue('overrides.0', block, repo)).toBeNull()
  })

  test('a gitleaks allowlist block is found by description or paths, not position', () => {
    const canon = { description: 'Test files', paths: ['_test\\.go$'] }
    const other = { description: 'Ours', paths: ['^fixtures/'] }
    const config = { allowlists: [other, { ...canon, paths: ['_test\\.go$', 'x'] }] }
    expect(compareValue('allowlists.1', canon, valueFor('allowlists.1', config))).toBeNull()
    const renamed = { allowlists: [other, { description: 'Mine', paths: ['_test\\.go$'] }] }
    expect(compareValue('allowlists.1', canon, valueFor('allowlists.1', renamed))).toBeNull()
    expect(
      compareValue('allowlists.1', canon, valueFor('allowlists.1', { allowlists: [other] })),
    ).not.toBeNull()
  })

  test('an override over ** changes what the top-level linter set', () => {
    const block = {
      includes: ['**'],
      linter: { rules: { correctness: { noNodejsModules: 'off' } } },
    }
    const config = {
      linter: { rules: { correctness: { noNodejsModules: 'error' } } },
      overrides: [block],
    }
    expect(compareValue('overrides.0', block, valueFor('overrides.0', config))).toBeNull()
  })

  test('a member set states a floor and a ban, not an exact list', () => {
    expect(compareValue('compilerOptions.types', ['bun'], ['bun', 'vite/client'])).toBeNull()
    expect(compareValue('compilerOptions.types', ['bun'], ['node'])?.detail).toBe('missing bun')
    expect(compareValue('compilerOptions.types', ['bun'], undefined)?.detail).toBe('not set')
  })

  test('no override covering the files at all is reported as such', () => {
    const canonBlock = { includes: ['**/e2e/**'], linter: { rules: {} } }
    expect(compareValue('overrides.1', canonBlock, [{ includes: ['src/**'] }])?.detail).toContain(
      'no override covers',
    )
  })

  test('a negated glob in a repository block covers nothing', () => {
    const canonBlock = {
      includes: ['**/scroll-region.tsx'],
      linter: { rules: { style: { noBarrelFile: 'off' } } },
    }
    const repo = [
      { includes: ['!vendor/**'], linter: { rules: { style: { noBarrelFile: 'off' } } } },
    ]
    expect(compareValue('overrides.6', canonBlock, repo)?.detail).toContain('no override covers')
  })
})

describe('gomoddirectives', () => {
  const path = 'linters.settings.gomoddirectives'
  const artifact = parseConfig(
    '.golangci.yml',
    readFileSync(join(import.meta.dir, '..', 'go', 'golangci-lint', '.golangci.yml'), 'utf8'),
  )
  const canon = atPath(artifact, path) as Record<string, unknown>
  const { 'replace-allow-list': canonAllowed, ...rest } = canon

  test("canon's own settings, allow list included, are not a deviation", () => {
    expect(canonAllowed).toBeDefined()
    expect(compareValue(path, canon, canon)).toBeNull()
  })

  test("canon's allow list is an allowance a repository may omit", () => {
    expect(compareValue(path, canon, rest)).toBeNull()
  })

  test('a non-local replace in the allow list deviates', () => {
    const repo = { ...rest, 'replace-allow-list': ['example.com/foo'] }
    expect(compareValue(path, canon, repo)?.detail).toContain('example.com/foo')
  })

  test('an allow-list extra does not mask a changed replace-local', () => {
    const repo = { ...rest, 'replace-local': false, 'replace-allow-list': ['example.com/foo'] }
    expect(compareValue(path, canon, repo)?.detail).toBe('differs')
  })
})

describe('extends', () => {
  const canon = ['../../../@biomejs/biome.jsonc']

  test('the parent link is met by any entry of the resolved chain naming that file', () => {
    expect(
      compareValue('extends', canon, ['./base.jsonc', '@rethunk/canon/ts/@biomejs/biome.jsonc']),
    ).toBeNull()
    expect(compareValue('extends', canon, ['./base.jsonc'])?.detail).toContain('biome.jsonc')
    expect(compareValue('extends', canon, undefined)?.detail).toBe('not set')
  })

  test('a resolved file or canon package counts; another package with the same tail does not', () => {
    expect(compareValue('extends', canon, ['@acme/config/@biomejs/biome.jsonc'])?.detail).toContain(
      'biome.jsonc',
    )
    expect(
      compareValue('extends', canon, ['/r/node_modules/x-@biomejs/biome.jsonc']),
    ).not.toBeNull()
    expect(
      compareValue(
        'extends',
        ['../../typescript/tsconfig.json'],
        ['@rethunk/canon/tsconfig', '/r/node_modules/@rethunk/canon/ts/typescript/tsconfig.json'],
      ),
    ).toBeNull()
  })
})

describe('golangci exclusions', () => {
  const canon = { generated: 'lax' }

  test('path and rule exclusions deviate', () => {
    const repo = {
      generated: 'lax',
      paths: ['a'],
      rules: [{ path: 'b', linters: ['gosec'] }, { path: 'c' }],
    }
    expect(compareValue('linters.exclusions', canon, repo)?.detail).toBe(
      'excludes path a; gosec for b; * for c, which canon does not',
    )
  })

  test('generated lax satisfies it; unset is the tool default, strict, and does not', () => {
    expect(compareValue('linters.exclusions', canon, { generated: 'lax' })).toBeNull()
    expect(compareValue('linters.exclusions', canon, undefined)?.detail).toBe(
      'generated is unset (strict), not lax',
    )
  })

  test('a rule canon states is no deviation; an extra rule counts', () => {
    const withRule = {
      generated: 'lax',
      rules: [{ path: '_test\\.go', linters: ['gocognit'] }],
    }
    const same = { generated: 'lax', rules: [{ path: '_test\\.go', linters: ['gocognit'] }] }
    expect(compareValue('linters.exclusions', withRule, same)).toBeNull()
    const extra = {
      ...same,
      rules: [...same.rules, { path: 'x', linters: ['gosec'] }],
      paths: ['v'],
    }
    expect(compareValue('linters.exclusions', withRule, extra)?.detail).toBe(
      'excludes path v; gosec for x, which canon does not',
    )
  })

  test("a rule key checks only its own rule, not the repo's other exclusions", () => {
    const canonRule = { path: '_test\\.go', linters: ['gocognit'] }
    const repoRules = [canonRule, { path: 'x', linters: ['gosec'] }]
    expect(compareValue('linters.exclusions.rules.0', canonRule, repoRules)).toBeNull()
  })

  test('a different generated mode deviates', () => {
    expect(compareValue('linters.exclusions', canon, { generated: 'strict' })?.detail).toContain(
      'strict',
    )
  })
})

describe('globsIntersect', () => {
  test.each([
    ['src/**', 'src/**', true],
    ['**/*.test.ts', 'src/a.test.ts', true],
    ['src/a.ts', '**/*.test.ts', false],
    ['app/**', '**/app/**', true],
    ['apps/web/**', 'apps/web', true],
    ['lib/**', 'src/**', false],
    ['tools/**', 'src/tools/**', false],
  ])('%s and %s -> %p', (a, b, expected) => {
    expect(globsIntersect(a, b)).toBe(expected)
    expect(globsIntersect(b, a)).toBe(expected)
  })
})

describe('golangci checks that only look like extra members', () => {
  const checks = 'linters.settings.staticcheck.checks'

  test('a subtracted staticcheck check is a deviation', () => {
    expect(compareValue(checks, ['all'], ['all'])).toBeNull()
    expect(compareValue(checks, ['all'], ['all', '-ST1000'])).not.toBeNull()
  })

  test('an exclusion rule silencing a linter canon does not is an extra rule', () => {
    const canon = { rules: [{ path: '_test\\.go', linters: ['gocognit'] }] }
    const repo = {
      generated: 'lax',
      rules: [{ path: '_test\\.go', linters: ['gocognit', 'gosec'] }],
    }
    expect(compareValue('linters.exclusions', canon, repo)?.detail).toBe(
      'excludes gosec for _test\\.go, which canon does not',
    )
  })

  test('an exclusion preset is an exclusion', () => {
    const detail = compareValue(
      'linters.exclusions',
      { generated: 'lax' },
      { generated: 'lax', presets: ['comments'] },
    )?.detail
    expect(detail).toBe('excludes preset comments, which canon does not')
  })
})

describe('golangci lists that carry no order', () => {
  test.each([
    ['linters.settings.govet.disable', ['fieldalignment', 'shadow']],
    ['linters.settings.gocritic.disabled-tags', ['experimental', 'style']],
    ['linters.settings.exhaustive.check', ['mapliteral', 'switch']],
    ['linters.settings.ireturn.allow', ['anon', 'error', 'generic']],
  ])('%s matches in any order, and still names a missing or extra member', (key, canon) => {
    expect(compareValue(key, canon, [...canon].reverse())).toBeNull()
    expect(compareValue(key, canon, canon.slice(1))).not.toBeNull()
    expect(compareValue(key, canon, [...canon, 'extra'])).not.toBeNull()
  })
})

describe('dependency-group requirements', () => {
  test('a version specifier or an extra does not hide the requirement', () => {
    const key = 'dependency-groups.dev'
    expect(compareValue(key, ['deptry'], ['pytest>=8', 'deptry>=0.23'])).toBeNull()
    expect(compareValue(key, ['deptry'], ['deptry[x] ; python_version>"3"'])).toBeNull()
    expect(compareValue(key, ['deptry'], ['pytest>=8'])?.detail).toBe('missing deptry')
  })
})
