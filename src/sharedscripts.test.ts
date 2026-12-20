import { expect, test } from 'bun:test'
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { rewriteEnums } from '../shared/erasable-bindings.ts'
import { CHECKS } from './gate.ts'
import { SHARED_SCRIPTS, sharedScriptDrift } from './sharedscripts.ts'

const CANON = join(import.meta.dirname, '..')

test('shared-script checks pass on canon bytes, fire on a drifted copy, ignore untracked repos', () => {
  const check = CHECKS['shared-script-pinned.sh'] ?? ((): string => 'missing')
  const dir = mkdtempSync(join(tmpdir(), 'canon-shared-'))
  try {
    expect(check(dir)).toBeNull()
    Bun.spawnSync(['git', '-C', dir, 'init', '-q'])
    mkdirSync(join(dir, 'scripts'))
    const src = readFileSync(join(import.meta.dirname, '..', 'shared', 'pinned.sh'), 'utf8')
    writeFileSync(join(dir, 'scripts', 'pinned.sh'), src)
    Bun.spawnSync(['git', '-C', dir, 'add', '.'])
    expect(check(dir)).toBeNull()
    writeFileSync(join(dir, 'scripts', 'pinned.sh'), `${src}# local\n`)
    expect(check(dir)).toContain('scripts/pinned.sh')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a copy is compared with the tree in use; vendored and excluded copies are skipped', () => {
  const root = mkdtempSync(join(tmpdir(), 'canon-shared-root-'))
  try {
    const [home, repo] = [join(root, 'home'), join(root, 'repo')]
    mkdirSync(join(home, 'shared'), { recursive: true })
    writeFileSync(join(home, 'shared', 'check-pack.ts'), '// other tree\n')
    for (const at of ['scripts', 'vendor/x', 'fork/scripts']) {
      mkdirSync(join(repo, at), { recursive: true })
      writeFileSync(
        join(repo, at, 'check-pack.ts'),
        at === 'scripts' ? '// other tree\n' : '// theirs\n',
      )
    }
    writeFileSync(join(repo, 'canon.toml'), 'exclude = ["fork"]\n')
    Bun.spawnSync(['git', '-C', repo, 'init', '-q'])
    Bun.spawnSync(['git', '-C', repo, 'add', '.'])
    expect(sharedScriptDrift('check-pack.ts', repo, home)).toBeNull()
    expect(sharedScriptDrift('check-pack.ts', repo, CANON)).toBe(
      "scripts/check-pack.ts differs from canon's shared/check-pack.ts; copy it over",
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('SHARED_SCRIPTS, shared/ and the shared-scripts entry name the same files', () => {
  const entry = readFileSync(join(CANON, '__patterns', 'shared-scripts.md'), 'utf8')
  const checked = [...entry.matchAll(/^check: shared-script-(.+)$/gmu)].map((m) => m[1])
  expect(readdirSync(join(CANON, 'shared')).sort()).toEqual([...SHARED_SCRIPTS])
  expect(new Set(checked)).toEqual(new Set(SHARED_SCRIPTS))
})

test('the compiled binary carries the shared scripts and reports drift from outside the repo', () => {
  const root = mkdtempSync(join(tmpdir(), 'canon-compiled-'))
  try {
    const bin = join(root, 'canon')
    const build = Bun.spawnSync(
      ['bun', 'build', '--compile', '--outfile', bin, join(import.meta.dirname, 'cli.ts')],
      { stderr: 'pipe' },
    )
    expect(build.exitCode, build.stderr.toString()).toBe(0)
    const repo = join(root, 'repo')
    mkdirSync(join(repo, 'scripts'), { recursive: true })
    writeFileSync(join(repo, 'package.json'), '{"name":"x","version":"1.0.0"}\n')
    writeFileSync(join(repo, 'scripts', 'pinned.sh'), '# drifted\n')
    Bun.spawnSync(['git', '-C', repo, 'init', '-q'])
    Bun.spawnSync(['git', '-C', repo, 'add', '.'])
    const run = Bun.spawnSync([bin, 'verify', repo], {
      cwd: root,
      env: { ...Bun.env, CANON_HOME: join(import.meta.dirname, '..') },
      stdout: 'pipe',
      stderr: 'pipe',
    })
    const out = run.stdout.toString() + run.stderr.toString()
    expect(out).not.toContain('ENOENT')
    expect(out).toContain("differs from canon's shared/pinned.sh")
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('pinned refuses a download that fails its checksum, with or without set -e', () => {
  const root = mkdtempSync(join(tmpdir(), 'canon-pinned-'))
  try {
    const bin = join(root, 'bin')
    mkdirSync(bin)
    // Stands in for curl: writes bytes that match no checksum to the -o target.
    writeFileSync(
      join(bin, 'curl'),
      '#!/bin/sh\nwhile [ "$1" != -o ]; do shift; done\necho wrong >"$2"\n',
    )
    chmodSync(join(bin, 'curl'), 0o755)
    const script = `. "${join(CANON, 'shared', 'pinned.sh')}"
if ! pinned tool 1 ${'0'.repeat(64)} https://example.invalid/tool; then echo refused; fi
pinned tool 1 ${'0'.repeat(64)} https://example.invalid/tool
[ -e "$bin" ] && echo present
echo end`
    const run = Bun.spawnSync(['sh', '-c', script], {
      env: { ...Bun.env, XDG_CACHE_HOME: root, PATH: `${bin}:${Bun.env.PATH}` },
      stdout: 'pipe',
      stderr: 'pipe',
    })
    expect(run.stdout.toString()).toBe('refused\nend\n')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('erasable-bindings rewrites enum member names and leaves a value holding " = " alone', () => {
  const out = rewriteEnums(
    'export enum State {\n    Done = "done = finished",\n    $zero = "",\n};',
  )
  expect(out).toContain('Done: "done = finished",')
  expect(out).toContain('$zero: "",')
})
