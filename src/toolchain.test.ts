import { afterAll, expect, test } from 'bun:test'
import { rmSync } from 'node:fs'
import { CHECKS } from './gate.ts'
import { fixtureRepo } from './test-repo.ts'

const dirs: string[] = []
afterAll(() => {
  for (const d of dirs) {
    rmSync(d, { recursive: true, force: true })
  }
})
const repo = (files: Record<string, string>): string => {
  const dir = fixtureRepo(files)
  dirs.push(dir)
  return dir
}
const check = (name: string, dir: string): string | null =>
  (CHECKS[name] ?? ((): string => 'no such check'))(dir)
const json = JSON.stringify
const scripts = (s: Record<string, string>): string => json({ scripts: s }, null, 2)
const SCAN = 'gitleaks git --pre-commit --staged --redact'
const hooks = (pre: string, push: string): string =>
  `pre-commit:\n  jobs:\n    - run: ${pre}\npre-push:\n  jobs:\n    - run: ${push}\n`

test('tsc without -b fails only against a solution-style tsconfig', () => {
  const solution = json({ files: [], references: [{ path: 'a' }] })
  expect(
    check(
      'tsc-solution-build',
      repo({ 'tsconfig.json': solution, 'package.json': scripts({ t: 'x && bunx tsc --noEmit' }) }),
    ),
  ).toStartWith('package.json:3 ')
  expect(
    check(
      'tsc-solution-build',
      repo({
        'tsconfig.json': solution,
        'a/tsconfig.json': '{}',
        'package.json': scripts({
          t: 'tsc -b --noEmit',
          u: 'tsc -p a',
          v: 'cd a && tsc --noEmit',
          w: 'echo tsc',
        }),
      }),
    ),
  ).toBeNull()
})

test('biome check needs --error-on-warnings unless it writes', () => {
  expect(
    check('biome-error-on-warnings', repo({ 'package.json': scripts({ lint: 'biome check .' }) })),
  ).not.toBeNull()
  expect(
    check(
      'biome-error-on-warnings',
      repo({
        'package.json': scripts({
          lint: 'bunx @biomejs/biome ci --error-on-warnings',
          fix: 'biome check --write .',
        }),
      }),
    ),
  ).toBeNull()
})

test('biome format --write is the wrong write command', () => {
  expect(
    check(
      'biome-check-write',
      repo({ 'package.json': scripts({ fmt: 'biome format --write .' }) }),
    ),
  ).not.toBeNull()
  expect(
    check(
      'biome-check-write',
      repo({ 'package.json': scripts({ fmt: 'biome check --write .', show: 'biome format .' }) }),
    ),
  ).toBeNull()
})

test('hooks need a staged scan, a pre-push gate and a gitleaks config', () => {
  const bad = repo({ 'lefthook.yml': hooks('gitleaks dir .', 'bun test') })
  expect(check('hooks-staged-scan', bad)).not.toBeNull()
  expect(check('hooks-pre-push-gate', bad)).not.toBeNull()
  expect(check('gitleaks-config', bad)).not.toBeNull()
  for (const push of [
    'gate',
    'env -u GIT_DIR gate',
    'bun run gate',
    'bun run check',
    'scripts/push.sh',
  ]) {
    const good = repo({
      'lefthook.yml': hooks(SCAN, push),
      '.gitleaks.toml': '',
      'package.json': scripts({ check: 'gate' }),
      'scripts/push.sh': 'exec gate\n',
    })
    expect(check('hooks-pre-push-gate', good), push).toBeNull()
    expect(check('hooks-staged-scan', good)).toBeNull()
    expect(check('gitleaks-config', good)).toBeNull()
  }
  // patterns-hooks-00001 lets pre-commit carry staged lint and type checks beside the scan.
  const withLint = repo({
    'lefthook.yml': `pre-commit:\n  jobs:\n    - run: scripts/check-staged.sh\n    - run: ${SCAN}\npre-push:\n  jobs:\n    - run: gate\n`,
  })
  expect(check('hooks-staged-scan', withLint)).toBeNull()
}, 60_000)

test('banned packages, uuid, lockfiles and Vercel', () => {
  // Spelled apart so canon's own verify does not read the fixture as an environment read.
  const env = ['process.env', 'VERCEL_URL'].join('.')
  const bad = repo({
    'package.json': json({ dependencies: { moment: '1', uuid: '1', '@vercel/og': '1' } }),
    'a.ts': `import { v4 as id } from 'uuid'\nconst u = ${env}\n`,
    'yarn.lock': '',
  })
  for (const name of ['no-abandoned-packages', 'uuid-v4-only', 'bun-lockfile-only']) {
    expect(check(name, bad), name).not.toBeNull()
  }
  expect(check('no-vercel', bad)).toContain('a.ts:2')
  const good = repo({
    'package.json': json({ dependencies: { uuid: '1' } }),
    'a.ts': `import { v4, v7 } from 'uuid'\n// ${env} is https://vercel.com\nconst s = 'VERCEL_URL is unset'\n`,
    'bun.lock': '',
  })
  for (const name of [
    'no-abandoned-packages',
    'uuid-v4-only',
    'bun-lockfile-only',
    'no-vercel',
    'no-jest',
    'no-testing-library-react',
  ]) {
    expect(check(name, good), name).toBeNull()
  }
  const app = repo({
    'package.json': json({ private: true, dependencies: { '@testing-library/react': '1' } }),
  })
  expect(check('no-testing-library-react', app)).not.toBeNull()
  const lib = repo({
    'package.json': json({
      name: 'react-load-hooks',
      exports: { '.': './dist/index.js' },
      dependencies: { '@testing-library/react': '1' },
    }),
  })
  expect(check('no-testing-library-react', lib)).toBeNull()
})

test('Next rules', () => {
  const next = (run: string) =>
    json({ dependencies: { next: '16' }, scripts: { typecheck: run, build: 'next build' } })
  const names = [
    'next-turbopack-only',
    'next-no-dead-config',
    'next-typegen',
    'next-proxy',
    'next-font-local',
  ]
  const bad = repo({
    'package.json': next('tsc -b'),
    'next.config.ts':
      'export default {\n  webpack: (c) => c,\n  experimental: { instrumentationHook: true },\n}\n',
    'next-env.d.ts': '',
    'src/middleware.ts': '',
    'src/fonts.ts': "import { Inter } from 'next/font/google'\n",
  })
  for (const name of names) {
    expect(check(name, bad), name).not.toBeNull()
  }
  const good = repo({
    'package.json': next('next typegen && tsc -b'),
    'next.config.ts': '// webpack: none\nexport default { turbopack: {} }\n',
    '.gitignore': 'next-env.d.ts\n',
    'src/proxy.ts': 'export function proxy() {}\n',
    'src/fonts.ts': "import localFont from 'next/font/local'\n",
  })
  for (const name of names) {
    expect(check(name, good), name).toBeNull()
  }
}, 60_000)
