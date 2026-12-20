import { afterAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { applyOverlays, projectRoots } from './detect.ts'
import { resolveArtifact } from './resolve.ts'
import { loadTree, TREE_ROOTS } from './tree.ts'
import { verifyRepo } from './verify.ts'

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

const emptyXdg = (() => {
  const dir = mkdtempSync(join(tmpdir(), 'canon-xdg-'))
  scratchDirs.push(dir)
  mkdirSync(join(dir, 'canon'), { recursive: true })
  return dir
})()

function runCanon(
  args: string[],
  env: Record<string, string> = {},
): { status: number | null; stdout: string } {
  const run = Bun.spawnSync(['bun', join(import.meta.dir, 'cli.ts'), ...args], {
    stdout: 'pipe',
    stderr: 'pipe',
    env: { ...process.env, XDG_CONFIG_HOME: emptyXdg, ...env },
  })
  return { status: run.exitCode, stdout: run.stdout.toString() }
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

function overlayEntry(id: string, keyLine = ''): string {
  return [
    '---',
    'used-by: test',
    '---',
    `### canon ${id}`,
    '**Rule.** r',
    '**Why.** w',
    '**Instead of.** i',
    keyLine,
    'severity: recommended',
  ]
    .filter(Boolean)
    .join('\n')
}

describe('consumer canon.toml overlays', () => {
  test('exclude still skips projects when canon.toml names nothing else', () => {
    const repo = trackedRepo({
      'web/package.json': '{}',
      'mobile/package.json': '{}',
      'canon.toml': 'exclude = ["mobile"]',
    })
    expect(projectRoots(repo).map((r) => r.slice(repo.length + 1))).toEqual(['web'])
  })

  test('a later overlay wins on a shared artifact key and appears in bound', () => {
    const first = scratch()
    mkdirSync(join(first, 'ts'), { recursive: true })
    writeFileSync(join(first, 'ts', 'win.jsonc'), JSON.stringify({ flag: 1 }))
    writeFileSync(join(first, 'ts', 'win.md'), overlayEntry('ts-win-00001', 'key: win.jsonc#flag'))
    const second = scratch()
    mkdirSync(join(second, 'ts'), { recursive: true })
    writeFileSync(join(second, 'ts', 'win.jsonc'), JSON.stringify({ flag: 2 }))
    writeFileSync(join(second, 'ts', 'win.md'), overlayEntry('ts-win-00001', 'key: win.jsonc#flag'))
    const repo = trackedRepo({
      'package.json': JSON.stringify({ dependencies: { win: '1' } }),
      'canon.toml': `overlays = [${JSON.stringify(first)}, ${JSON.stringify(second)}]`,
    })
    const { files } = applyOverlays([], TREE_ROOTS, repo)
    const resolved = resolveArtifact(
      files,
      { packages: new Set(['win']), contexts: new Set() },
      'win.jsonc',
    )
    expect(resolved?.config.flag).toBe(2)
    const { stdout, status } = runCanon(['detect', '--json', repo])
    expect(status).toBe(0)
    const body = JSON.parse(stdout) as { projects: { bound: string[] }[] }[]
    expect(body[0]?.projects[0]?.bound.some((p) => p.endsWith('ts/win.md'))).toBe(true)
  })

  test('reconciled round-trips in detect --json and is empty when absent', () => {
    const withLine = trackedRepo({
      'package.json': '{}',
      'canon.toml': 'reconciled = "canon 1.0.0"',
    })
    const without = trackedRepo({ 'package.json': '{}' })
    const labelled = JSON.parse(runCanon(['detect', '--json', withLine]).stdout) as {
      reconciled: string[]
    }[]
    const blank = JSON.parse(runCanon(['detect', '--json', without]).stdout) as {
      reconciled: string[]
    }[]
    expect(labelled[0]?.reconciled).toEqual(['canon 1.0.0'])
    expect(blank[0]?.reconciled).toEqual([])
  })

  test('a missing overlay source is an error that names the source', () => {
    const repo = trackedRepo({
      'package.json': '{}',
      'canon.toml': 'overlays = ["missing-overlay"]',
    })
    const { status, stdout } = runCanon(['detect', repo])
    expect(status).toBe(1)
    expect(stdout).toContain('missing-overlay')
  })

  test('user-level fallback supplies overlays and context order only when the repo omits them', () => {
    const overlay = scratch()
    mkdirSync(join(overlay, '__patterns'), { recursive: true })
    writeFileSync(join(overlay, '__patterns', 'user.md'), overlayEntry('patterns-user-00001'))
    mkdirSync(join(overlay, 'ts', '__context', 'single-package'), { recursive: true })
    mkdirSync(join(overlay, 'ts', '__context', 'application'), { recursive: true })
    writeFileSync(
      join(overlay, 'ts', '__context', 'single-package', 'win.jsonc'),
      JSON.stringify({ flag: 1 }),
    )
    writeFileSync(
      join(overlay, 'ts', '__context', 'single-package', 'win.md'),
      overlayEntry('ts-context-single-package-win-00001', 'key: win.jsonc#flag'),
    )
    writeFileSync(
      join(overlay, 'ts', '__context', 'application', 'win.jsonc'),
      JSON.stringify({ flag: 2 }),
    )
    writeFileSync(
      join(overlay, 'ts', '__context', 'application', 'win.md'),
      overlayEntry('ts-context-application-win-00001', 'key: win.jsonc#flag'),
    )
    const xdg = scratch()
    mkdirSync(join(xdg, 'canon'), { recursive: true })
    writeFileSync(
      join(xdg, 'canon', 'canon.toml'),
      [
        `overlays = [${JSON.stringify(overlay)}]`,
        'contexts = ["single-package", "application"]',
        '[deviations]',
        'ts-biomejs-biome-00001 = "from-user"',
      ].join('\n'),
    )
    const omitted = trackedRepo({
      'package.json': JSON.stringify({ private: true, dependencies: { win: '1' } }),
    })
    const { stdout } = runCanon(['detect', '--json', omitted], { XDG_CONFIG_HOME: xdg })
    const report = JSON.parse(stdout) as { projects: { bound: string[] }[] }[]
    expect(report[0]?.projects[0]?.bound.some((p) => p.endsWith('__patterns/user.md'))).toBe(true)
    const saved = Bun.env.XDG_CONFIG_HOME
    Bun.env.XDG_CONFIG_HOME = xdg
    try {
      const { files } = applyOverlays([], TREE_ROOTS, omitted)
      const resolved = resolveArtifact(
        files,
        {
          packages: new Set(['win']),
          contexts: new Set(['single-package', 'application']),
          contextOrder: ['single-package', 'application'],
        },
        'win.jsonc',
      )
      expect(resolved?.config.flag).toBe(2)
      const { warnings } = verifyRepo(omitted, loadTree(join(import.meta.dir, '..'), ['ts']))
      expect(warnings.some((w) => w.includes('ts-biomejs-biome-00001'))).toBe(false)
    } finally {
      Bun.env.XDG_CONFIG_HOME = saved
    }
    const repoOverrides = trackedRepo({
      'package.json': JSON.stringify({ private: true, dependencies: { win: '1' } }),
      'canon.toml': 'overlays = []',
    })
    const skipped = JSON.parse(
      runCanon(['detect', '--json', repoOverrides], { XDG_CONFIG_HOME: xdg }).stdout,
    ) as { projects: { bound: string[] }[] }[]
    expect(skipped[0]?.projects[0]?.bound.some((p) => p.endsWith('__patterns/user.md'))).toBe(false)
  })
})
