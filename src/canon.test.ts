import { afterAll, describe, expect, test } from 'bun:test'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { compareValue } from './compare.ts'
import {
  contextInPath,
  detectContexts as contextsOf,
  declaredPackages,
  detectContexts,
  languageManifests,
  packagesInPath,
  pathApplies,
  programPublishes,
  projectRoots,
} from './detect.ts'
import { diffTrees } from './diff.ts'
import { CHECKS } from './gate.ts'
import { atPath, parseConfig, spellings } from './jsonc.ts'
import { lintTree } from './lint.ts'
import { resolveChain } from './programs.ts'
import { relaxations } from './relax.ts'
import { resolveArtifact, resolveRepo, uncoveredPackages } from './resolve.ts'
import type { EntryFile } from './tree.ts'
import { idPrefixForPath, loadTree } from './tree.ts'
import { verifyRepo } from './verify.ts'
import { workspaceManifests } from './workspaces.ts'

const scratchDirs: string[] = []

function scratch(): string {
  const dir = mkdtempSync(join(tmpdir(), 'canon-test-'))
  scratchDirs.push(dir)
  return dir
}

afterAll(() => {
  for (const dir of scratchDirs) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('resolveChain', () => {
  test('Biome concatenates overrides across extends rather than replacing them', () => {
    const dir = scratch()
    writeFileSync(
      join(dir, 'base.jsonc'),
      JSON.stringify({ overrides: [{ includes: ['**/*.test.ts'] }], linter: { enabled: true } }),
    )
    writeFileSync(
      join(dir, 'biome.jsonc'),
      JSON.stringify({ extends: ['./base.jsonc'], overrides: [{ includes: ['src/**'] }] }),
    )
    const merged = resolveChain(join(dir, 'biome.jsonc'), dir)
    expect(merged.overrides).toHaveLength(2)
    expect(merged.linter).toEqual({ enabled: true })
  })
})

describe('lint gates', () => {
  const artifact = {
    $schema: 'https://biomejs.dev/schemas/2.5.14/schema.json',
    vcs: { enabled: true },
  }

  function treeWith(frontmatter: string, entry: string) {
    const dir = scratch()
    const pkg = join(dir, 'ts/@biomejs')
    mkdirSync(pkg, { recursive: true })
    writeFileSync(join(pkg, 'biome.jsonc'), JSON.stringify(artifact))
    writeFileSync(join(pkg, 'biome.md'), `---\n${frontmatter}\n---\n\n${entry}\n`)
    return lintTree(loadTree(dir, ['ts']))
  }

  const goodEntry = [
    '### canon ts-biomejs-biome-00001',
    '**Rule.** The VCS ignore file is an input.',
    '**Why.** One list, not two.',
    '**Instead of.** Restating it by hand.',
    'key: biome.jsonc#vcs',
    'severity: required',
  ].join('\n')

  test('a well-formed entry passes', () => {
    expect(treeWith('used-by: Rethunk-Tech/canon\nfloor: 2.5.14', goodEntry)).toHaveLength(0)
  })

  test('an entry with no rejected alternative fails the admission bar', () => {
    const findings = treeWith(
      'used-by: Rethunk-Tech/canon\nfloor: 2.5.14',
      goodEntry.replace('**Instead of.** Restating it by hand.\n', ''),
    )
    expect(findings.map((f) => f.message)).toContain('no **Instead of.** line')
  })

  test('an unexplained setting fails coverage', () => {
    const dir = scratch()
    const pkg = join(dir, 'ts')
    mkdirSync(pkg, { recursive: true })
    writeFileSync(
      join(pkg, 'biome.jsonc'),
      JSON.stringify({ ...artifact, formatter: { lineWidth: 100 } }),
    )
    writeFileSync(join(pkg, 'biome.md'), `---\nused-by: Rethunk-Tech/canon\n---\n\n${goodEntry}\n`)
    const findings = lintTree(loadTree(dir, ['ts']))
    expect(findings.map((f) => f.where)).toContain('biome.jsonc#formatter.lineWidth')
  })

  test('an unopenable adoption claim is rejected', () => {
    const findings = treeWith("used-by: Maintainers' fleet\nfloor: 2.5.14", goodEntry)
    expect(findings.map((f) => f.message)).toContain(
      'used-by must name a repository a reader can open',
    )
  })

  test("a floor that disagrees with the artifact's schema is caught", () => {
    const findings = treeWith('used-by: Rethunk-Tech/canon\nfloor: 2.4.0', goodEntry)
    expect(findings.some((f) => f.message.includes('pins schema 2.5.14'))).toBe(true)
  })

  test('a keyless entry cannot be required, because nothing can check it', () => {
    const findings = treeWith(
      'used-by: Rethunk-Tech/canon\nfloor: 2.5.14',
      goodEntry.replace('key: biome.jsonc#vcs\n', ''),
    )
    expect(findings.map((f) => f.message)).toContain(
      'an entry with no key or check cannot be required',
    )
  })

  test('an ID that does not match its path is caught', () => {
    const findings = treeWith(
      'used-by: Rethunk-Tech/canon\nfloor: 2.5.14',
      goodEntry.replace('ts-biomejs-biome-00001', 'ts-nope-00001'),
    )
    expect(findings.some((f) => f.message.includes('does not match its path'))).toBe(true)
  })

  test('a forbids key that names nothing is caught', () => {
    const findings = treeWith(
      'used-by: Rethunk-Tech/canon\nfloor: 2.5.14',
      `${goodEntry}\nforbids: biome.jsonc#vcs.noSuchField bun`,
    )
    expect(findings.some((f) => f.message.includes('resolves to nothing'))).toBe(true)
  })
})

describe('detect', () => {
  test('a scope directory binds to the segment after it', () => {
    expect(packagesInPath('/t', '/t/ts/@biomejs/biome.md')).toEqual(['@biomejs/biome'])
  })

  test('a framework segment is a package in its own right', () => {
    expect(packagesInPath('/t', '/t/ts/next/@biomejs/biome.md')).toEqual(['next', '@biomejs/biome'])
  })

  test('a pattern names no package, so it binds every repository in the language', () => {
    expect(packagesInPath('/t', '/t/ts/__patterns/ci.md')).toEqual([])
    expect(pathApplies('/t', '/t/ts/__patterns/ci.md', new Set())).toBe(true)
  })

  test('a root pattern names no package, so it binds every repository', () => {
    expect(packagesInPath('/t', '/t/__patterns/ci-gate.md')).toEqual([])
    expect(pathApplies('/t', '/t/__patterns/ci-gate.md', new Set())).toBe(true)
    expect(idPrefixForPath('/t', '/t/__patterns/ci-gate.md')).toBe('patterns-ci-gate')
  })

  test('a delta binds only when the repository uses every package its path names', () => {
    const withoutNext = new Set(['@biomejs/biome'])
    const withNext = new Set(['@biomejs/biome', 'next'])
    expect(pathApplies('/t', '/t/ts/next/@biomejs/biome.md', withoutNext)).toBe(false)
    expect(pathApplies('/t', '/t/ts/next/@biomejs/biome.md', withNext)).toBe(true)
    expect(pathApplies('/t', '/t/ts/@biomejs/biome.md', withoutNext)).toBe(true)
  })
})

describe('context', () => {
  test('a reserved context directory names its context, not a package', () => {
    const p = '/t/ts/__context/monorepo/@biomejs/biome.md'
    expect(contextInPath('/t', p)).toBe('monorepo')
    expect(packagesInPath('/t', p)).toEqual(['@biomejs/biome'])
  })

  test('a context delta binds only to a repository in that context', () => {
    const p = '/t/ts/__context/monorepo/@biomejs/biome.md'
    const pkgs = new Set(['@biomejs/biome'])
    expect(pathApplies('/t', p, pkgs, new Set(['monorepo']))).toBe(true)
    expect(pathApplies('/t', p, pkgs, new Set(['single-package']))).toBe(false)
  })

  test('a path outside a context directory is unaffected by contexts', () => {
    const p = '/t/ts/@biomejs/biome.md'
    expect(contextInPath('/t', p)).toBeNull()
    expect(pathApplies('/t', p, new Set(['@biomejs/biome']), new Set())).toBe(true)
  })

  test('a workspace root declares what its packages depend on', () => {
    const dir = scratch()
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ workspaces: ['apps/*'], devDependencies: { turbo: '2' } }),
    )
    mkdirSync(join(dir, 'apps', 'web'), { recursive: true })
    writeFileSync(
      join(dir, 'apps', 'web', 'package.json'),
      JSON.stringify({ dependencies: { next: '15', react: '19' } }),
    )
    expect(declaredPackages(dir)).toEqual(new Set(['turbo', 'next', 'react']))
  })

  test('workspaces in the manifest make a repository a monorepo', () => {
    const dir = scratch()
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ workspaces: ['apps/*'], private: true }),
    )
    expect(detectContexts(dir)).toEqual(new Set(['monorepo', 'application']))
  })

  test('a package with exports and no workspaces is a single-package library', () => {
    const dir = scratch()
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ exports: './index.js' }))
    expect(detectContexts(dir)).toEqual(new Set(['single-package', 'library']))
  })

  test('an unreadable package.json is a named error, not an empty manifest', () => {
    const dir = scratch()
    writeFileSync(join(dir, 'package.json'), '{')
    const named = /package\.json: not valid JSON/u
    expect(() => declaredPackages(dir)).toThrow(named)
    expect(() => detectContexts(dir)).toThrow(named)
    expect(() => workspaceManifests(dir)).toThrow(named)
    expect(() => programPublishes(dir, 'src/cli.ts')).toThrow(named)
  })
})

describe('declared deviations', () => {
  function repoWith(biome: object, toml: string | null): string {
    const dir = scratch()
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ devDependencies: { '@biomejs/biome': '2' } }),
    )
    writeFileSync(join(dir, 'biome.json'), JSON.stringify(biome))
    if (toml !== null) {
      writeFileSync(join(dir, 'canon.toml'), toml)
    }
    return dir
  }

  function treeWithVcs(): [EntryFile[], string] {
    const dir = scratch()
    const pkg = join(dir, 'ts', '@biomejs')
    mkdirSync(pkg, { recursive: true })
    writeFileSync(join(pkg, 'biome.jsonc'), JSON.stringify({ vcs: { useIgnoreFile: true } }))
    writeFileSync(
      join(pkg, 'biome.md'),
      [
        '---',
        'used-by: Rethunk-Tech/canon',
        '---',
        '',
        '### canon ts-biomejs-biome-00001',
        '**Rule.** The VCS ignore file is an input.',
        '**Why.** One list, not two.',
        '**Instead of.** Restating it by hand.',
        'key: biome.jsonc#vcs.useIgnoreFile',
        'severity: required',
      ].join('\n'),
    )
    return [loadTree(dir, ['ts']), dir]
  }

  test('a deviation the repository has not declared is reported undeclared', () => {
    const [files] = treeWithVcs()
    const report = verifyRepo(repoWith({ vcs: { useIgnoreFile: false } }, null), files)
    expect(report.deviations).toHaveLength(1)
    expect(report.deviations[0]?.declared).toBe(false)
  })

  test('naming the entry in canon.toml marks that deviation declared', () => {
    const [files] = treeWithVcs()
    const toml = '[deviations]\n"ts-biomejs-biome-00001" = "generated per build"\n'
    const report = verifyRepo(repoWith({ vcs: { useIgnoreFile: false } }, toml), files)
    expect(report.deviations).toHaveLength(1)
    expect(report.deviations[0]?.declared).toBe(true)
  })

  test('a declaration of a prose entry is not reported as matching nothing', () => {
    const dir = scratch()
    const pkg = join(dir, 'ts', '@biomejs')
    mkdirSync(pkg, { recursive: true })
    writeFileSync(join(pkg, 'biome.jsonc'), JSON.stringify({ vcs: { useIgnoreFile: true } }))
    writeFileSync(
      join(pkg, 'biome.md'),
      [
        '---',
        'used-by: Rethunk-Tech/canon',
        '---',
        '',
        '### canon ts-biomejs-biome-00001',
        '**Rule.** The VCS ignore file is an input.',
        '**Why.** One list, not two.',
        '**Instead of.** Restating it by hand.',
        'key: biome.jsonc#vcs.useIgnoreFile',
        'severity: required',
        '',
        '### canon ts-biomejs-biome-00002',
        '**Rule.** CI runs the gate on every push.',
        '**Why.** A hook can be skipped.',
        '**Instead of.** The local gate alone.',
        'severity: recommended',
      ].join('\n'),
    )
    const toml = '[deviations]\n"ts-biomejs-biome-00002" = "CI on release tags only"\n'
    const report = verifyRepo(
      repoWith({ vcs: { useIgnoreFile: true } }, toml),
      loadTree(dir, ['ts']),
    )
    expect(report.warnings).toEqual([])
  })

  test('a declaration for a different entry does not excuse this one', () => {
    const [files] = treeWithVcs()
    const toml = '[deviations]\n"ts-biomejs-biome-00099" = "unrelated"\n'
    const report = verifyRepo(repoWith({ vcs: { useIgnoreFile: false } }, toml), files)
    expect(report.deviations[0]?.declared).toBe(false)
    expect(report.warnings).toEqual(['declared deviation ts-biomejs-biome-00099 matches nothing'])
  })

  test('a rule qualifier declares only that rule of a multi-rule entry', () => {
    const dir = scratch()
    const pkg = join(dir, 'ts', '@biomejs')
    mkdirSync(pkg, { recursive: true })
    writeFileSync(
      join(pkg, 'biome.jsonc'),
      JSON.stringify({
        linter: { rules: { style: { noJsxLiterals: 'on', useFilenamingConvention: 'on' } } },
      }),
    )
    writeFileSync(
      join(pkg, 'biome.md'),
      [
        '---',
        'used-by: Rethunk-Tech/canon',
        '---',
        '',
        '### canon ts-biomejs-biome-00006',
        '**Rule.** r',
        '**Why.** w',
        '**Instead of.** i',
        'key: biome.jsonc#linter.rules.style.noJsxLiterals',
        'key: biome.jsonc#linter.rules.style.useFilenamingConvention',
        'severity: required',
      ].join('\n'),
    )
    const files = loadTree(dir, ['ts'])
    const toml =
      '[deviations]\n"ts-biomejs-biome-00006 style/noJsxLiterals" = "copy is copy"\n"ts-biomejs-biome-00006 style/noBarrelFile" = "stale"\n'
    const report = verifyRepo(
      repoWith(
        { linter: { rules: { style: { noJsxLiterals: 'off', useFilenamingConvention: 'off' } } } },
        toml,
      ),
      files,
    )
    const byKey = new Map(report.deviations.map((d) => [d.key, d]))
    expect(byKey.get('linter.rules.style.noJsxLiterals')?.declared).toBe(true)
    expect(byKey.get('linter.rules.style.useFilenamingConvention')?.declared).toBe(false)
    expect(report.warnings).toEqual([
      'declared deviation ts-biomejs-biome-00006 style/noBarrelFile matches nothing',
    ])
  })
})

describe('patterns and artifacts', () => {
  function tree(build: (root: string) => void): EntryFile[] {
    const dir = scratch()
    mkdirSync(join(dir, 'ts'), { recursive: true })
    build(dir)
    return loadTree(dir, ['ts'])
  }

  test('a YAML artifact in a package directory loads, dotfile name and all', () => {
    const files = tree((dir) => {
      mkdirSync(join(dir, 'ts', 'golangci-lint'))
      writeFileSync(
        join(dir, 'ts', 'golangci-lint', '.golangci.yml'),
        'linters:\n  default: standard\n',
      )
      writeFileSync(join(dir, 'ts', 'golangci-lint.md'), '---\nused-by: x/y\n---\n')
    })
    expect(atPath(files[0]?.artifacts.get('.golangci.yml'), 'linters.default')).toBe('standard')
  })

  test('a package whose config is not named for it keeps its artifacts in a directory', () => {
    const files = tree((dir) => {
      mkdirSync(join(dir, 'ts', 'typescript'))
      writeFileSync(join(dir, 'ts', 'typescript', 'tsconfig.json'), '{ "compilerOptions": {} }')
      writeFileSync(join(dir, 'ts', 'typescript.md'), '---\nused-by: x/y\n---\n')
    })
    expect([...(files[0]?.artifacts.keys() ?? [])]).toEqual(['tsconfig.json'])
  })

  test('implements must name a keyless entry that exists', () => {
    const findings = lintTree(
      tree((dir) => {
        writeFileSync(join(dir, 'ts', 'biome.jsonc'), '{ "vcs": { "enabled": true } }')
        writeFileSync(
          join(dir, 'ts', 'biome.md'),
          [
            '---',
            'used-by: x/y',
            '---',
            '### canon ts-biomejs-biome-00001',
            '**Rule.** r',
            '**Why.** w',
            '**Instead of.** i',
            'implements: ts-patterns-nope-00001',
            'key: biome.jsonc#vcs',
            'severity: required',
          ].join('\n'),
        )
      }),
    )
    expect(findings.map((f) => f.message)).toContain(
      'implements "ts-patterns-nope-00001", which is not a pattern in this tree',
    )
  })
})

describe('project references', () => {
  function strictTree(): [EntryFile[], string] {
    const tree = scratch()
    const pkg = join(tree, 'ts', 'typescript')
    mkdirSync(pkg, { recursive: true })
    writeFileSync(join(pkg, 'tsconfig.json'), JSON.stringify({ compilerOptions: { strict: true } }))
    writeFileSync(
      join(tree, 'ts', 'typescript.md'),
      [
        '---',
        'used-by: x/y',
        '---',
        '### canon ts-typescript-00001',
        '**Rule.** r',
        '**Why.** w',
        '**Instead of.** i',
        'key: tsconfig.json#compilerOptions.strict',
        'severity: required',
      ].join('\n'),
    )
    return [loadTree(tree, ['ts']), tree]
  }

  test('a workspace is verified per package, not at the root it has no config in', () => {
    const [files] = strictTree()
    const dir = scratch()
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ workspaces: ['apps/*'], devDependencies: { typescript: '5' } }),
    )
    for (const [name, strict] of [
      ['ok', true],
      ['loose', false],
    ] as const) {
      mkdirSync(join(dir, 'apps', name), { recursive: true })
      writeFileSync(join(dir, 'apps', name, 'package.json'), '{}')
      writeFileSync(
        join(dir, 'apps', name, 'tsconfig.json'),
        JSON.stringify({ compilerOptions: { strict } }),
      )
    }
    const { deviations } = verifyRepo(dir, files)
    expect(deviations).toHaveLength(1)
    expect(deviations[0]?.detail).toContain('apps/loose/tsconfig.json')
    expect(deviations[0]?.detail).not.toContain('apps/ok')
  })

  test('a solution-style root is verified through the projects it references', () => {
    const dir = scratch()
    const tree = scratch()
    const pkg = join(tree, 'ts', 'typescript')
    mkdirSync(pkg, { recursive: true })
    writeFileSync(join(pkg, 'tsconfig.json'), JSON.stringify({ compilerOptions: { strict: true } }))
    writeFileSync(
      join(tree, 'ts', 'typescript.md'),
      [
        '---',
        'used-by: x/y',
        '---',
        '### canon ts-typescript-00001',
        '**Rule.** r',
        '**Why.** w',
        '**Instead of.** i',
        'key: tsconfig.json#compilerOptions.strict',
        'severity: required',
      ].join('\n'),
    )
    const files = loadTree(tree, ['ts'])

    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ devDependencies: { typescript: '5' } }),
    )
    writeFileSync(
      join(dir, 'tsconfig.json'),
      JSON.stringify({ files: [], references: [{ path: './tsconfig.app.json' }] }),
    )
    writeFileSync(
      join(dir, 'tsconfig.app.json'),
      JSON.stringify({ compilerOptions: { strict: true } }),
    )
    expect(verifyRepo(dir, files).deviations).toHaveLength(0)

    writeFileSync(join(dir, 'tsconfig.app.json'), JSON.stringify({ compilerOptions: {} }))
    const bad = verifyRepo(dir, files).deviations
    expect(bad).toHaveLength(1)
    expect(bad[0]?.detail).toContain('tsconfig.app.json')
  })

  test('a program whose output others consume is in the library context by itself', () => {
    const tree = scratch()
    for (const [at, body] of [
      ['ts', ['### canon ts-typescript-00001', 'key: tsconfig.json#compilerOptions.noEmit']],
      [
        'ts/__context/library',
        [
          '### canon ts-context-library-typescript-00001',
          'supersedes-in-context: ts-typescript-00001',
          'key: tsconfig.json#compilerOptions.declaration',
        ],
      ],
    ] as const) {
      mkdirSync(join(tree, at, 'typescript'), { recursive: true })
      writeFileSync(
        join(tree, at, 'typescript', 'tsconfig.json'),
        JSON.stringify({ compilerOptions: { noEmit: true, declaration: true } }),
      )
      writeFileSync(
        join(tree, at, 'typescript.md'),
        [
          '---',
          'used-by: x/y',
          '---',
          body[0],
          '**Rule.** r',
          '**Why.** w',
          '**Instead of.** i',
          ...body.slice(1),
          'severity: required',
        ].join('\n'),
      )
    }
    const files = loadTree(tree, ['ts'])

    const dir = scratch()
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({
        private: true,
        workspaces: ['packages/*'],
        devDependencies: { typescript: '5' },
      }),
    )
    const composite = { compilerOptions: { composite: true, declaration: true } }
    for (const [name, manifest, config] of [
      ['app', { private: true }, { references: [{ path: '../types' }] }],
      ['types', { private: true }, composite],
      ['unreferenced', { private: true }, composite],
      ['cli', { bin: 'dist/cli.js' }, { compilerOptions: { declaration: true } }],
      ['sources', { exports: { '.': './src/index.ts' } }, {}],
      [
        'typed',
        { private: true, main: './dist/index.js', types: './dist/index.d.ts' },
        { compilerOptions: { declaration: true } },
      ],
      ['bundledCli', { private: true, bin: { tool: 'dist/index.js' } }, {}],
    ] as const) {
      mkdirSync(join(dir, 'packages', name), { recursive: true })
      writeFileSync(join(dir, 'packages', name, 'package.json'), JSON.stringify(manifest))
      writeFileSync(join(dir, 'packages', name, 'tsconfig.json'), JSON.stringify(config))
    }
    const { deviations } = verifyRepo(dir, files)
    const flagged = deviations.flatMap((d) => d.detail.match(/packages\/\w+/gu) ?? [])
    expect(flagged.sort()).toEqual([
      'packages/app',
      'packages/bundledCli',
      'packages/sources',
      'packages/unreferenced',
    ])
  })
})

describe('program-scoped binding', () => {
  function tree(): [EntryFile[], string] {
    const root = scratch()
    const Types: Record<string, string[]> = { bun: ['bun'], expo: ['react'] }
    for (const [pkg, body] of [
      [
        'bun',
        [
          '### canon ts-types-bun-typescript-00001',
          '**Rule.** types includes bun.',
          '**Why.** One ambient set.',
          '**Instead of.** Leaving it unset.',
          'key: tsconfig.json#compilerOptions.types',
          'severity: required',
        ],
      ],
      [
        'expo',
        [
          '### canon ts-expo-typescript-00001',
          '**Rule.** An Expo program never lists bun.',
          '**Why.** Hermes is not Bun.',
          '**Instead of.** Declaring it per repository.',
          'supersedes-in-context: ts-types-bun-typescript-00001',
          'key: tsconfig.json#compilerOptions.types',
          'severity: required',
        ],
      ],
    ] as const) {
      mkdirSync(join(root, 'ts', pkg, 'typescript'), { recursive: true })
      writeFileSync(
        join(root, 'ts', pkg, 'typescript', 'tsconfig.json'),
        JSON.stringify({ compilerOptions: { types: Types[pkg] } }),
      )
      writeFileSync(
        join(root, 'ts', pkg, 'typescript.md'),
        ['---', 'used-by: x/y', '---', ...body].join('\n'),
      )
    }
    return [loadTree(root, ['ts']), root]
  }

  function workspace(): string {
    const dir = scratch()
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ workspaces: ['apps/*'], devDependencies: { bun: '1' } }),
    )
    writeFileSync(
      join(dir, 'tsconfig.json'),
      JSON.stringify({ compilerOptions: { types: ['bun'] } }),
    )
    for (const [name, deps, types] of [
      ['server', { bun: '1' }, ['bun']],
      ['mobile', { expo: '52' }, ['react']],
    ] as const) {
      mkdirSync(join(dir, 'apps', name), { recursive: true })
      writeFileSync(join(dir, 'apps', name, 'package.json'), JSON.stringify({ dependencies: deps }))
      writeFileSync(
        join(dir, 'apps', name, 'tsconfig.json'),
        JSON.stringify({ compilerOptions: { types } }),
      )
    }
    return dir
  }

  test('a more specific runtime displaces the general entry for that program only', () => {
    const [files] = tree()
    const { deviations } = verifyRepo(workspace(), files)
    // apps/mobile lists react, not bun, and is not reported: the Expo entry supersedes.
    expect(deviations.filter((d) => d.detail.includes('apps/mobile'))).toHaveLength(0)
  })
})

describe('relaxations', () => {
  const canon = {
    linter: { rules: { suspicious: { noConsole: 'on' }, correctness: { noNodejsModules: 'on' } } },
    overrides: [
      { includes: ['**/scripts/**'], linter: { rules: { suspicious: { noConsole: 'off' } } } },
    ],
  }
  const repo = (includes: string[], rules: Record<string, unknown>) => ({
    overrides: [{ includes, linter: { rules } }],
  })

  test('a repository override canon does not make is reported with its paths', () => {
    const found = relaxations(repo(['src/app.ts'], { suspicious: { noConsole: 'off' } }), [canon])
    expect(found).toEqual([{ group: 'suspicious', rule: 'noConsole', globs: ['src/app.ts'] }])
  })

  test('respelling a canon override for the same paths is not a relaxation', () => {
    const found = relaxations(repo(['tools/scripts/**'], { suspicious: { noConsole: 'off' } }), [
      canon,
    ])
    expect(found).toEqual([])
  })

  test('node builtins are allowed where the program provably never runs in a browser', () => {
    const cfg = repo(['daemon/**'], { correctness: { noNodejsModules: 'off' } })
    expect(relaxations(cfg, [canon], (g) => g === 'daemon/**')).toEqual([])
    expect(relaxations(cfg, [canon])).toHaveLength(1)
  })
})

describe('a root linter config', () => {
  test('binds a framework delta that only a workspace declares', () => {
    const tree = scratch()
    mkdirSync(join(tree, 'ts', 'next', '@biomejs', 'biome'), { recursive: true })
    writeFileSync(
      join(tree, 'ts', 'next', '@biomejs', 'biome', 'biome.jsonc'),
      JSON.stringify({ javascript: { globals: ['React'] } }),
    )
    writeFileSync(
      join(tree, 'ts', 'next', '@biomejs', 'biome.md'),
      [
        '---',
        'used-by: x/y',
        '---',
        '### canon ts-next-biome-00001',
        '**Rule.** r',
        '**Why.** w',
        '**Instead of.** i',
        'key: biome.jsonc#javascript.globals',
        'severity: required',
      ].join('\n'),
    )
    const dir = scratch()
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ workspaces: ['apps/*'], devDependencies: { '@biomejs/biome': '2' } }),
    )
    mkdirSync(join(dir, 'apps', 'web'), { recursive: true })
    writeFileSync(
      join(dir, 'apps', 'web', 'package.json'),
      JSON.stringify({ dependencies: { next: '16' } }),
    )
    writeFileSync(join(dir, 'biome.json'), '{}')
    const { deviations } = verifyRepo(dir, loadTree(tree, ['ts']))
    expect(deviations.map((d) => d.id)).toEqual(['ts-next-biome-00001'])
  })

  test('a workspace-scoped override satisfies a program-bound rule delta', () => {
    const tree = scratch()
    mkdirSync(join(tree, 'ts', 'next', '@biomejs', 'biome'), { recursive: true })
    writeFileSync(
      join(tree, 'ts', 'next', '@biomejs', 'biome', 'biome.jsonc'),
      JSON.stringify({ linter: { rules: { correctness: { noProcessGlobal: 'off' } } } }),
    )
    writeFileSync(
      join(tree, 'ts', 'next', '@biomejs', 'biome.md'),
      [
        '---',
        'used-by: x/y',
        '---',
        '### canon ts-next-biomejs-biome-00003',
        '**Rule.** r',
        '**Why.** w',
        '**Instead of.** i',
        'key: biome.jsonc#linter.rules.correctness.noProcessGlobal',
        'severity: required',
      ].join('\n'),
    )
    const files = loadTree(tree, ['ts'])
    const workspace = (biome: object): string => {
      const dir = scratch()
      writeFileSync(
        join(dir, 'package.json'),
        JSON.stringify({ workspaces: ['apps/*'], devDependencies: { '@biomejs/biome': '2' } }),
      )
      mkdirSync(join(dir, 'apps', 'web'), { recursive: true })
      writeFileSync(
        join(dir, 'apps', 'web', 'package.json'),
        JSON.stringify({ dependencies: { next: '16' } }),
      )
      mkdirSync(join(dir, 'apps', 'gui'), { recursive: true })
      writeFileSync(
        join(dir, 'apps', 'gui', 'package.json'),
        JSON.stringify({ dependencies: { vite: '7' } }),
      )
      writeFileSync(join(dir, 'biome.json'), JSON.stringify(biome))
      return dir
    }
    const rootOff = { linter: { rules: { correctness: { noProcessGlobal: 'on' } } } }
    expect(verifyRepo(workspace(rootOff), files).deviations.map((d) => d.id)).toEqual([
      'ts-next-biomejs-biome-00003',
    ])
    const scoped = {
      ...rootOff,
      overrides: [
        {
          includes: ['apps/web/**'],
          linter: { rules: { correctness: { noProcessGlobal: 'off' } } },
        },
      ],
    }
    expect(verifyRepo(workspace(scoped), files).deviations).toEqual([])
    const elsewhere = {
      ...rootOff,
      overrides: [
        {
          includes: ['apps/gui/**'],
          linter: { rules: { correctness: { noProcessGlobal: 'off' } } },
        },
      ],
    }
    const ids = verifyRepo(workspace(elsewhere), files).deviations.map((d) => d.id)
    expect(ids).toEqual(['ts-next-biomejs-biome-00003'])
    const single = scratch()
    writeFileSync(
      join(single, 'package.json'),
      JSON.stringify({ dependencies: { next: '16' }, devDependencies: { '@biomejs/biome': '2' } }),
    )
    writeFileSync(join(single, 'biome.json'), JSON.stringify(scoped))
    const singleIds = verifyRepo(single, files).deviations.map((d) => d.id)
    expect(singleIds).toEqual(['ts-next-biomejs-biome-00003'])
  })
})

describe('relaxations at the root', () => {
  const canon = { linter: { rules: { suspicious: { useAwait: 'on' } } } }

  test('a rule turned off for the whole repository is a relaxation', () => {
    const found = relaxations({ linter: { rules: { suspicious: { useAwait: 'off' } } } }, [canon])
    expect(found).toEqual([{ group: 'suspicious', rule: 'useAwait', globs: ['**'] }])
  })

  test('a rule canon states nothing about is a relaxation when turned off', () => {
    const cfg = { linter: { rules: { style: { useExportsLast: 'off' } } } }
    expect(relaxations(cfg, [canon])).toEqual([
      { group: 'style', rule: 'useExportsLast', globs: ['**'] },
    ])
  })

  test('a rule canon itself turns off is not', () => {
    const cfg = { linter: { rules: { style: { noTernary: 'off' } } } }
    const off = { linter: { rules: { style: { noTernary: 'off' } } } }
    expect(relaxations(cfg, [off])).toEqual([])
  })
})

describe('override comparison', () => {
  const canon = {
    includes: ['**/*.test.ts'],
    linter: {
      rules: {
        complexity: { noExcessiveLinesPerFunction: { level: 'on', options: { maxLines: 150 } } },
        suspicious: { noConsole: 'off' },
      },
    },
  }
  const repo = (lines: unknown) => [
    {
      includes: ['src/**/*.test.ts'],
      linter: {
        rules: {
          complexity: { noExcessiveLinesPerFunction: lines },
          suspicious: { noConsole: 'off' },
        },
      },
    },
  ]

  test('turning a rule off relaxes more than canon raising its ceiling', () => {
    expect(compareValue('overrides.0', canon, repo('off'))).toBeNull()
  })

  test('a higher ceiling relaxes at least as much as canon', () => {
    expect(
      compareValue('overrides.0', canon, repo({ level: 'on', options: { maxLines: 200 } })),
    ).toBeNull()
  })

  test('a lower ceiling relaxes less than canon states', () => {
    expect(
      compareValue('overrides.0', canon, repo({ level: 'on', options: { maxLines: 100 } })),
    ).not.toBeNull()
  })
})

describe('linter domains', () => {
  test('a domain switched off is a relaxation', () => {
    const found = relaxations({ linter: { domains: { next: 'none', react: 'all' } } }, [{}])
    expect(found).toEqual([{ group: 'domains', rule: 'next', globs: ['**'] }])
  })
})

describe('strict biome.json', () => {
  test('a biome.json with a comment is reported, since Biome silently ignores it', () => {
    const tree = scratch()
    mkdirSync(join(tree, 'ts', '@biomejs', 'biome'), { recursive: true })
    writeFileSync(
      join(tree, 'ts', '@biomejs', 'biome', 'biome.jsonc'),
      JSON.stringify({ linter: { rules: { preset: 'all' } } }),
    )
    writeFileSync(
      join(tree, 'ts', '@biomejs', 'biome.md'),
      [
        '---',
        'used-by: x/y',
        '---',
        '### canon ts-biomejs-biome-00001',
        '**Rule.** r',
        '**Why.** w',
        '**Instead of.** i',
        'key: biome.jsonc#linter.rules.preset',
        'severity: required',
      ].join('\n'),
    )
    const dir = scratch()
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ devDependencies: { '@biomejs/biome': '2' } }),
    )
    writeFileSync(
      join(dir, 'biome.json'),
      '{\n  // why\n  "linter": { "rules": { "preset": "all" } }\n}\n',
    )
    const found = verifyRepo(dir, loadTree(tree, ['ts'])).deviations
    expect(found.map((d) => d.detail)).toEqual([expect.stringContaining('not strict JSON')])
    writeFileSync(join(dir, 'biome.json'), '{ "linter": { "rules": { "preset": "all" } } }\n')
    expect(verifyRepo(dir, loadTree(tree, ['ts'])).deviations).toEqual([])
  })
})

describe('preset all', () => {
  test('an unset rule is on under preset all, and options that change it still differ', () => {
    const tree = scratch()
    mkdirSync(join(tree, 'ts', '@biomejs', 'biome'), { recursive: true })
    writeFileSync(
      join(tree, 'ts', '@biomejs', 'biome', 'biome.jsonc'),
      JSON.stringify({ linter: { rules: { correctness: { useImportExtensions: 'on' } } } }),
    )
    writeFileSync(
      join(tree, 'ts', '@biomejs', 'biome.md'),
      [
        '---',
        'used-by: x/y',
        '---',
        '### canon ts-biomejs-biome-00001',
        '**Rule.** r',
        '**Why.** w',
        '**Instead of.** i',
        'key: biome.jsonc#linter.rules.correctness.useImportExtensions',
        'severity: required',
      ].join('\n'),
    )
    const dir = scratch()
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ devDependencies: { '@biomejs/biome': '2' } }),
    )
    const write = (rules: Record<string, unknown>) =>
      writeFileSync(join(dir, 'biome.json'), JSON.stringify({ linter: { rules } }))
    const details = () => verifyRepo(dir, loadTree(tree, ['ts'])).deviations.map((d) => d.detail)
    write({ preset: 'all' })
    expect(details()).toEqual([])
    write({ preset: 'recommended' })
    expect(details()).toEqual([expect.stringContaining('not set')])
    write({ preset: 'recommended', correctness: { useImportExtensions: 'error' } })
    expect(details()).toEqual([])
    write({
      preset: 'all',
      correctness: { useImportExtensions: { level: 'on', options: { forceJsExtensions: true } } },
    })
    expect(details()).toEqual([expect.stringContaining('differs')])
  })
})

describe('rules turned off under preset all', () => {
  function tree(canonConfig: unknown): string {
    const dir = scratch()
    mkdirSync(join(dir, 'ts', '@biomejs', 'biome'), { recursive: true })
    writeFileSync(join(dir, 'ts', '@biomejs', 'biome', 'biome.jsonc'), JSON.stringify(canonConfig))
    writeFileSync(
      join(dir, 'ts', '@biomejs', 'biome.md'),
      [
        '---',
        'used-by: x/y',
        '---',
        '### canon ts-biomejs-biome-00006',
        '**Rule.** r',
        '**Why.** w',
        '**Instead of.** i',
        'key: biome.jsonc#linter.rules.preset',
        'severity: required',
      ].join('\n'),
    )
    return dir
  }
  const preset = { linter: { rules: { preset: 'all' } } }

  function report(canonConfig: unknown, repoConfig: unknown, toml = '') {
    const dir = tree(canonConfig)
    const repo = scratch()
    writeFileSync(
      join(repo, 'package.json'),
      JSON.stringify({ devDependencies: { '@biomejs/biome': '2' } }),
    )
    writeFileSync(join(repo, 'biome.json'), JSON.stringify(repoConfig))
    if (toml !== '') {
      writeFileSync(join(repo, 'canon.toml'), toml)
    }
    return verifyRepo(repo, loadTree(dir, ['ts']))
  }
  const off = { linter: { rules: { preset: 'all', style: { noTernary: 'off' } } } }

  test('an undeclared off is a required deviation from the preset entry', () => {
    const { deviations } = report(preset, off)
    expect(deviations.map((d) => [d.id, d.severity, d.declared, d.detail])).toEqual([
      ['ts-biomejs-biome-00006', 'required', false, expect.stringContaining('style/noTernary')],
    ])
  })

  test('the same off, declared, is suppressed and not stale', () => {
    const { deviations, warnings } = report(
      preset,
      off,
      '[deviations]\n"ts-biomejs-biome-00006 style/noTernary **" = "ternaries read well"\n',
    )
    expect(deviations.map((d) => d.declared)).toEqual([true])
    expect(warnings).toEqual([])
  })

  test('a rule canon itself turns off is not reported', () => {
    const { deviations } = report(off, off)
    expect(deviations).toEqual([])
  })

  test('an off inside an override is reported, and a declaration suppresses it', () => {
    const scoped = {
      ...preset,
      overrides: [{ includes: ['src/**'], linter: { rules: { style: { noTernary: 'off' } } } }],
    }
    expect(report(preset, scoped).deviations.map((d) => [d.declared, d.actual])).toEqual([
      [false, ['src/**']],
    ])
    const { deviations, warnings } = report(
      preset,
      scoped,
      '[deviations]\n"ts-biomejs-biome-00006 style/noTernary src/**" = "ok"\n',
    )
    expect(deviations.map((d) => d.declared)).toEqual([true])
    expect(warnings).toEqual([])
  })
})

describe('override applicability', () => {
  test('an override whose globs match no tracked file does not govern the repository', () => {
    const tree = scratch()
    mkdirSync(join(tree, 'ts', '@biomejs', 'biome'), { recursive: true })
    writeFileSync(
      join(tree, 'ts', '@biomejs', 'biome', 'biome.jsonc'),
      JSON.stringify({
        overrides: [
          {
            includes: ['**/scroll-region.tsx'],
            linter: { rules: { a11y: { noNoninteractiveTabindex: 'off' } } },
          },
        ],
      }),
    )
    writeFileSync(
      join(tree, 'ts', '@biomejs', 'biome.md'),
      [
        '---',
        'used-by: x/y',
        '---',
        '### canon ts-biomejs-biome-00001',
        '**Rule.** r',
        '**Why.** w',
        '**Instead of.** i',
        'key: biome.jsonc#overrides.0',
        'severity: recommended',
      ].join('\n'),
    )
    const dir = scratch()
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ devDependencies: { '@biomejs/biome': '2' } }),
    )
    writeFileSync(join(dir, 'biome.json'), JSON.stringify({ overrides: [] }))
    const git = (...args: string[]) => Bun.spawnSync(['git', '-C', dir, ...args])
    git('init', '-q')
    git('add', 'package.json', 'biome.json')
    const details = () => verifyRepo(dir, loadTree(tree, ['ts'])).deviations.map((d) => d.id)
    expect(details()).toEqual([])
    mkdirSync(join(dir, 'components'))
    writeFileSync(join(dir, 'components', 'scroll-region.tsx'), 'export {}\n')
    git('add', 'components/scroll-region.tsx')
    expect(details()).toEqual(['ts-biomejs-biome-00001'])
  })
})

describe('relaxation coverage', () => {
  test('a literal path is covered only when canon glob matches it', () => {
    const canon = {
      linter: { rules: { performance: { noBarrelFile: 'on' } } },
      overrides: [
        {
          includes: ['**/src/index.ts'],
          linter: { rules: { performance: { noBarrelFile: 'off' } } },
        },
      ],
    }
    const repo = (path: string) => ({
      overrides: [
        { includes: [path], linter: { rules: { performance: { noBarrelFile: 'off' } } } },
      ],
    })
    expect(relaxations(repo('src/index.ts'), [canon])).toEqual([])
    expect(relaxations(repo('src/stream/index.ts'), [canon])).toHaveLength(1)
  })
})

describe('resolve', () => {
  const tree = join(import.meta.dir, '..')
  const files = loadTree(tree, ['ts'])
  const next = { packages: new Set(['@biomejs/biome', 'next']), contexts: new Set(['application']) }

  test('a framework delta merges over the base into one standalone config', () => {
    const resolved = resolveArtifact(files, next, 'biome.jsonc')
    expect(resolved?.config.extends).toBeUndefined()
    expect(atPath(resolved?.config, 'linter.rules.preset')).toBe('all')
    expect(atPath(resolved?.config, 'linter.rules.correctness.noProcessGlobal')).toBe('off')
  })

  test('a delta for a package the repository does not use contributes nothing', () => {
    const plain = { packages: new Set(['@biomejs/biome']), contexts: new Set(['application']) }
    const resolved = resolveArtifact(files, plain, 'biome.jsonc')
    expect(atPath(resolved?.config, 'linter.rules.correctness.noProcessGlobal.level')).toBe('on')
  })

  test('noTernary is off for every TypeScript program', () => {
    const react = { ...next, packages: new Set(['@biomejs/biome', 'react']) }
    const path = 'linter.rules.style.noTernary'
    expect(atPath(resolveArtifact(files, react, 'biome.jsonc')?.config, path)).toBe('off')
    expect(atPath(resolveArtifact(files, next, 'biome.jsonc')?.config, path)).toBe('off')
  })

  test('each override appears once, not once per delta that extends the base', () => {
    const base = resolveArtifact(
      files,
      { ...next, packages: new Set(['@biomejs/biome']) },
      'biome.jsonc',
    )
    const withNext = resolveArtifact(files, next, 'biome.jsonc')
    const count = (r: typeof base): number => (atPath(r?.config, 'overrides') as unknown[]).length
    expect(count(withNext)).toBeGreaterThanOrEqual(count(base))
    expect(count(withNext) - count(base)).toBeLessThan(count(base))
  })

  test('a declared package no entry file names is uncovered', () => {
    const target = {
      packages: new Set(['@biomejs/biome', 'left-pad']),
      contexts: new Set<string>(),
    }
    expect(uncoveredPackages(files, target)).toEqual(['left-pad'])
  })
})

describe('diff', () => {
  const tree = join(import.meta.dir, '..')
  const files = loadTree(tree, ['ts'])

  test('an identical tree has nothing to look at', () => {
    expect(diffTrees(files, tree, files, tree)).toEqual({ entries: [], values: [] })
  })

  test('a severity change is reported, a prose edit is not', () => {
    const [first, ...others] = files
    if (first === undefined) {
      throw new Error('empty tree')
    }
    const [entry, ...rest] = first.entries
    if (entry === undefined) {
      throw new Error('empty entry file')
    }
    const edited = [
      {
        ...first,
        entries: [
          {
            ...entry,
            why: 'reworded',
            severity:
              entry.severity === 'required' ? ('recommended' as const) : ('required' as const),
          },
          ...rest,
        ],
      },
      ...others,
    ]
    expect(diffTrees(files, tree, edited, tree).entries).toEqual([
      { id: entry.id, kind: 'changed', fields: ['severity'] },
    ])
  })
})

/** A scratch git repository holding these files, tracked. */
/**
 * Runs `fn` with PATH holding git, `tools` as stubs, and gate itself (a stub printing
 * `gate.stdout` when given, nothing at all when `null`).
 */
function withTools<T>(tools: string[] | null, fn: () => T, stub: { gate?: string } = {}): T {
  const bin = scratch()
  const link = (name: string, target: string | undefined): void => {
    if (target !== undefined) {
      symlinkSync(target, join(bin, name))
    }
  }
  link('git', Bun.which('git') ?? undefined)
  if (tools !== null) {
    if (stub.gate === undefined) {
      link('gate', Bun.which('gate') ?? undefined)
    } else {
      writeFileSync(join(bin, 'gate'), `#!/bin/sh\necho '${stub.gate}'\n`)
      chmodSync(join(bin, 'gate'), 0o755)
    }
    for (const name of tools) {
      writeFileSync(join(bin, name), '#!/bin/sh\n')
      chmodSync(join(bin, name), 0o755)
    }
  }
  const saved = process.env.PATH
  process.env.PATH = bin
  try {
    return fn()
  } finally {
    process.env.PATH = saved
  }
}

function trackedRepo(tree: Record<string, string>): string {
  const dir = scratch()
  for (const [path, body] of Object.entries(tree)) {
    mkdirSync(join(dir, path, '..'), { recursive: true })
    writeFileSync(join(dir, path), body)
  }
  Bun.spawnSync(['git', 'init', '-q', dir])
  Bun.spawnSync(['git', '-C', dir, 'add', '.'])
  return dir
}

describe('projects', () => {
  test('a repository with no root manifest is its subdirectory projects and Go modules', () => {
    const repo = trackedRepo({
      'go.mod': 'module x',
      'frontend/package.json': '{}',
      'frontend/wailsjs/runtime/package.json': '{}',
      'mobile/package.json': '{}',
    })
    // The root go.mod is a Go project of its own, beside the JavaScript ones.
    expect(projectRoots(repo).map((r) => r.slice(repo.length + 1))).toEqual([
      '',
      'frontend',
      'mobile',
    ])
    writeFileSync(join(repo, 'canon.toml'), 'exclude = ["mobile"]')
    expect(projectRoots(repo).map((r) => r.slice(repo.length + 1))).toEqual(['', 'frontend'])
    expect(languageManifests(repo).get('go')).toEqual(['.'])
  })

  test('a tracked Package.swift is not a detect language until Swift has a tree', () => {
    const repo = trackedRepo({ 'Package.swift': '// swift-tools-version: 6.0' })
    expect(languageManifests(repo).has('swift')).toBe(false)
  })

  test('py is not a detect language; a Cargo.toml and a .csproj bind rust and dotnet', () => {
    const repo = trackedRepo({
      'pyproject.toml': '[project]\nname = "x"',
      'Cargo.toml': '[package]\nname = "x"',
      'App.csproj': '<Project></Project>',
    })
    expect(languageManifests(repo).has('py')).toBe(false)
    expect(languageManifests(repo).get('rust')).toEqual(['.'])
    expect(languageManifests(repo).get('dotnet')).toEqual(['.'])
  })

  test('a turbo.json over one package is not a monorepo', () => {
    const repo = trackedRepo({ 'package.json': '{"private": true}', 'turbo.json': '{}' })
    expect(contextsOf(repo).has('monorepo')).toBe(false)
  })

  test('each program in a workspace resolves against what it declares', () => {
    const tree = join(import.meta.dir, '..')
    const repo = trackedRepo({
      'package.json':
        '{"private": true, "workspaces": ["apps/*", "packages/*"], "devDependencies": {"typescript": "7"}}',
      'apps/web/package.json': '{"dependencies": {"next": "16"}}',
      'apps/web/tsconfig.json': '{}',
      'packages/lib/package.json': '{"dependencies": {"zod": "4"}}',
      'packages/lib/tsconfig.json': '{}',
    })
    const byProgram = new Map(
      resolveRepo({ files: loadTree(tree, ['ts']), root: tree }, repo, 'tsconfig.json').map((r) => [
        r.program,
        r,
      ]),
    )
    const plugins = (label: string): unknown =>
      atPath(byProgram.get(label)?.resolved?.config, 'compilerOptions.plugins')
    expect(plugins('apps/web/tsconfig.json')).toEqual([{ name: 'next' }])
    expect(plugins('packages/lib/tsconfig.json')).toBeUndefined()
    expect(byProgram.get('apps/web/tsconfig.json')?.present).toBe(true)
  })

  test('a project adopting a tool it does not declare yet still gets that tool config', () => {
    const tree = join(import.meta.dir, '..')
    const repo = trackedRepo({ 'package.json': '{"name": "x"}' })
    const [only] = resolveRepo({ files: loadTree(tree, ['ts']), root: tree }, repo, 'tsconfig.json')
    expect(only?.present).toBe(false)
    expect(atPath(only?.resolved?.config, 'compilerOptions.strict')).toBe(true)
  })
})

describe('config formats', () => {
  test('YAML and TOML parse by extension, anything else as JSON with comments', () => {
    expect(parseConfig('.golangci.yml', 'linters:\n  enable: [gosec]\n')).toEqual({
      linters: { enable: ['gosec'] },
    })
    expect(parseConfig('ruff.toml', '[lint]\nselect = ["E"]\n')).toEqual({
      lint: { select: ['E'] },
    })
    expect(parseConfig('biome.jsonc', '{ "a": 1, // c\n }')).toEqual({ a: 1 })
  })

  test('each format has the alternate spellings a tool also reads', () => {
    expect(spellings('.golangci.yml')).toEqual([
      '.golangci.yml',
      '.golangci.yaml',
      '.golangci.toml',
      '.golangci.json',
    ])
    expect(spellings('biome.jsonc')).toEqual(['biome.jsonc', 'biome.json'])
    expect(spellings('config.toml')).toEqual(['config.toml'])
  })

  test("a repository's YAML config is read as the tool reads it", () => {
    const dir = scratch()
    writeFileSync(join(dir, '.golangci.yaml'), 'version: "2"\nlinters:\n  default: none\n')
    expect(atPath(resolveChain(join(dir, '.golangci.yaml'), dir), 'linters.default')).toBe('none')
  })

  test('a Go module declares golangci-lint by holding its config', () => {
    const bare = trackedRepo({ 'go.mod': 'module x\n' })
    expect(declaredPackages(bare).has('golangci-lint')).toBe(false)
    const linted = trackedRepo({ 'go.mod': 'module x\n', '.golangci.yml': 'version: "2"\n' })
    expect(declaredPackages(linted).has('golangci-lint')).toBe(true)
  })

  test('a Go module holding a golangci-lint config is verified against canon Go entries', () => {
    const tree = join(import.meta.dir, '..')
    const repo = trackedRepo({
      'go.mod': 'module x\n',
      '.golangci.yml': 'version: "2"\nlinters:\n  enable: [gosec]\n',
    })
    const report = verifyRepo(repo, loadTree(tree, ['go']))
    const missing = report.deviations.find((d) => d.key === 'linters.enable')
    expect(missing?.detail).toContain('bodyclose')
    expect(missing?.detail).not.toContain('gosec')
    expect(report.deviations.some((d) => d.key === 'linters.default')).toBe(false)
  })

  test('a root golangci config binds a nested module that has none of its own', () => {
    const tree = join(import.meta.dir, '..')
    const repo = trackedRepo({
      'apps/gui/go.mod': 'module x\n',
      '.golangci.yml': 'version: "2"\nlinters:\n  enable: [gosec]\n',
    })
    const mod = join(repo, 'apps/gui')
    expect(declaredPackages(mod, repo).has('golangci-lint')).toBe(true)
    const report = verifyRepo(mod, loadTree(tree, ['go']), repo)
    const missing = report.deviations.find((d) => d.key === 'linters.enable')
    expect(missing?.detail).toContain('bodyclose')
    expect(missing?.detail).not.toContain('gosec')
    expect(missing?.detail).not.toContain('apps/gui')
  })

  test('a Go module with no golangci config at the module or repository root binds none', () => {
    const repo = trackedRepo({ 'apps/gui/go.mod': 'module x\n' })
    const mod = join(repo, 'apps/gui')
    expect(declaredPackages(mod, repo).has('golangci-lint')).toBe(false)
    const tree = join(import.meta.dir, '..')
    expect(
      verifyRepo(mod, loadTree(tree, ['go']), repo).deviations.some(
        (d) => d.key === 'linters.enable',
      ),
    ).toBe(false)
  })

  test('a module-level golangci config still binds when the repository root has none', () => {
    const bare = trackedRepo({ 'apps/gui/go.mod': 'module x\n' })
    expect(declaredPackages(join(bare, 'apps/gui'), bare).has('golangci-lint')).toBe(false)
    const linted = trackedRepo({
      'apps/gui/go.mod': 'module x\n',
      'apps/gui/.golangci.yml': 'version: "2"\n',
    })
    expect(declaredPackages(join(linted, 'apps/gui'), linted).has('golangci-lint')).toBe(true)
  })

  test('an exclusion rule is found by its path, and a text filter narrows it below canon', () => {
    const canonRule = { path: '_test\\.go', linters: ['gosec', 'noctx'] }
    const covering = [
      { path: 'other' },
      { path: '_test\\.go', linters: ['noctx', 'gosec', 'dupl'] },
    ]
    expect(compareValue('linters.exclusions.rules.0', canonRule, covering)).toBeNull()
    const narrowed = [{ path: '_test\\.go', linters: ['gosec', 'noctx'], text: 'G304' }]
    expect(compareValue('linters.exclusions.rules.0', canonRule, narrowed)?.detail).toContain(
      'gosec',
    )
  })
})

describe('go module rules', () => {
  const tree = join(import.meta.dir, '..')
  const goFiles = loadTree(tree, ['go'])
  const idsFor = (repo: string): string[] =>
    verifyRepo(repo, goFiles)
      .deviations.filter((d) => !d.declared)
      .map((d) => d.id)
  const gated = { Makefile: 'test:\n\tgo test -race ./...\n\tgovulncheck ./...\n' }

  test('the go directive is a floor at canon release', () => {
    const at = (go: string): string[] =>
      idsFor(trackedRepo({ 'go.mod': `module x\n\n${go}\n`, ...gated }))
    expect(at('go 1.27.5')).not.toContain('go-patterns-go-mod-00001')
    expect(at('go 1.28')).not.toContain('go-patterns-go-mod-00001')
    expect(at('go 1.26.3')).toContain('go-patterns-go-mod-00001')
    expect(at('')).toContain('go-patterns-go-mod-00001')
  })

  const race = CHECKS['go-test-race'] ?? ((): string => 'missing')
  const vuln = CHECKS.govulncheck ?? ((): string => 'missing')
  const mod = { 'go.mod': 'module x\n' }
  const ungated = { Makefile: 'test:\n\tgo test ./...\n' }

  test('-race counts from a Makefile, .gate.toml or workflow, not a comment', () => {
    expect(race(trackedRepo({ ...mod, Makefile: 'test:\n\tgo test -race ./...\n' }))).toBeNull()
    expect(
      race(trackedRepo({ ...mod, '.gate.toml': '[gates.test]\nrun = "go test -race ./..."\n' })),
    ).toBeNull()
    const workflow =
      'steps:\n  - uses: Rethunk-Tech/gh-actions/setup-go@v1\n    with:\n      run-test-race: "true"\n'
    expect(race(trackedRepo({ ...mod, '.github/workflows/ci.yml': workflow }))).toBeNull()
    expect(
      race(trackedRepo({ ...mod, Makefile: '# go test -race\ntest:\n\tgo test ./...\n' })),
    ).not.toBeNull()
    expect(race(trackedRepo(mod))).toBeNull()
    expect(race(trackedRepo({ ...mod, Makefile: 'test:\n\tgo test ./...\n' }))).not.toBeNull()
  })

  test('-race counts from a Taskfile or justfile', () => {
    const task = 'tasks:\n  test:\n    cmds:\n      - go test -race ./...\n'
    expect(race(trackedRepo({ ...mod, 'Taskfile.yml': task }))).toBeNull()
    const just = 'test:\n    go test -race ./...\n'
    expect(race(trackedRepo({ ...mod, justfile: just }))).toBeNull()
  })

  test('a module in a subdirectory is gated from the repository root', () => {
    const repo = trackedRepo({ 'svc/go.mod': 'module x\n', Makefile: 'go test -race ./...\n' })
    expect(race(join(repo, 'svc'))).toBeNull()
  })

  test('govulncheck passes where a vuln gate exists and fails where it cannot be run', () => {
    const declared = trackedRepo({ ...mod, Makefile: 'vuln:\n\tgovulncheck ./...\n' })
    withTools([], () => expect(vuln(declared)).toBeNull())
    const bare = trackedRepo(mod)
    withTools(['govulncheck'], () => expect(vuln(bare)).toBeNull())
    withTools([], () => expect(vuln(bare)).not.toBeNull())
  })

  test('a repository without go.mod passes both checks without running gate', () => {
    const repo = trackedRepo({ 'package.json': '{}' })
    withTools(null, () => {
      expect(race(repo)).toBeNull()
      expect(vuln(repo)).toBeNull()
    })
  })

  test('a missing gate or unreadable doctor output is a reason, not a pass', () => {
    const repo = trackedRepo(mod)
    withTools(null, () => {
      expect(race(repo)).toContain('not on PATH')
      expect(vuln(repo)).toContain('not on PATH')
    })
    withTools([], () => expect(race(repo)).toContain('not JSON'), { gate: 'not json' })
  })

  test('a gate finding is required, and canon.toml declares it', () => {
    const repo = trackedRepo({ ...ungated, 'go.mod': 'module x\n\ngo 1.27.5\n' })
    const report = withTools([], () => verifyRepo(repo, goFiles))
    const found = report.deviations.filter((d) => d.key === 'gate')
    expect(found.map((d) => [d.id, d.severity])).toEqual([
      ['go-patterns-gate-00001', 'required'],
      ['go-patterns-gate-00002', 'required'],
    ])
    const toml = '[deviations]\n"go-patterns-gate-00002" = "scanned elsewhere"\n'
    const declared = trackedRepo({
      ...ungated,
      'go.mod': 'module x\n\ngo 1.27.5\n',
      'canon.toml': toml,
    })
    withTools([], () => expect(idsFor(declared)).toEqual(['go-patterns-gate-00001']))
  })

  test('a repository without go.mod gets no Go findings', () => {
    expect(idsFor(trackedRepo({ 'package.json': '{}' }))).toEqual([])
  })
})
