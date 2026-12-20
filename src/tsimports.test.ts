import { afterAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { parseConfig } from './jsonc.ts'
import { UnreadableConfig } from './tstokens.ts'

const scratchDirs: string[] = []

afterAll(() => {
  for (const dir of scratchDirs) {
    rmSync(dir, { recursive: true, force: true })
  }
})

/** Writes the files and reads the config at `entry` the way verify does. */
function readAt(files: Record<string, string>, entry: string): unknown {
  const dir = mkdtempSync(join(tmpdir(), 'canon-test-'))
  scratchDirs.push(dir)
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), body)
  }
  const abs = join(dir, entry)
  return parseConfig(abs, readFileSync(abs, 'utf8'))
}

const FACTORY = `
export function base(origin: string, overrides: { readonly root?: string } = {}): Cfg {
  return {
    reactCompiler: true,
    allowedDevOrigins: [origin],
    root: overrides.root,
    experimental: { typedEnv: true },
    headers() {
      return []
    },
  }
}
`

describe('static config reader follows imports', () => {
  test('a spread of an imported factory call brings in its literal, call arguments bound', () => {
    const config = readAt(
      {
        'cfg.ts': FACTORY,
        'next.config.ts': `import { base } from './cfg.ts'\nexport default { ...base('a.local'), typedRoutes: true }`,
      },
      'next.config.ts',
    )
    expect(config).toEqual({
      reactCompiler: true,
      allowedDevOrigins: ['a.local'],
      experimental: { typedEnv: true },
      typedRoutes: true,
    })
  })

  test('a later literal key replaces the factory key, and an unreadable one removes it', () => {
    const src = (override: string) => ({
      'cfg.ts': FACTORY,
      'next.config.ts': `import { base } from './cfg.ts'\nexport default { ...base('a'), reactCompiler: ${override} }`,
    })
    expect(readAt(src('false'), 'next.config.ts')).toMatchObject({ reactCompiler: false })
    expect(readAt(src('flag()'), 'next.config.ts')).not.toHaveProperty('reactCompiler')
  })

  test('an object argument is spread by the factory and the call site wins', () => {
    const config = readAt(
      {
        'cfg.ts': 'export const withDefaults = (c: Cfg) => ({ a: 1, b: 1, ...c })',
        'next.config.ts': `import { withDefaults } from './cfg.ts'\nexport default withDefaults({ b: 2 })`,
      },
      'next.config.ts',
    )
    expect(config).toEqual({ a: 1, b: 2 })
  })

  test('a const bound to a factory call, spread later, and an imported const', () => {
    const config = readAt(
      {
        'cfg.ts': `${FACTORY}\nexport const shared = { poweredByHeader: false }`,
        'next.config.ts': `import { base, shared } from './cfg.ts'
const built = base('b')
const nextConfig = { ...built, ...shared }
export default nextConfig`,
      },
      'next.config.ts',
    )
    expect(config).toMatchObject({ allowedDevOrigins: ['b'], poweredByHeader: false })
  })

  test('a workspace package resolves through its exports without an install', () => {
    const config = readAt(
      {
        'package.json': JSON.stringify({ workspaces: ['apps/*', 'packages/*'] }),
        'packages/auth/package.json': JSON.stringify({
          name: '@x/auth',
          exports: { './next-config': './src/next-config.ts' },
        }),
        'packages/auth/src/next-config.ts': FACTORY,
        'apps/web/package.json': '{"name":"web"}',
        'apps/web/next.config.ts': `import { base } from '@x/auth/next-config'\nexport default { ...base('w') }`,
      },
      'apps/web/next.config.ts',
    )
    expect(config).toMatchObject({ reactCompiler: true, allowedDevOrigins: ['w'] })
  })

  test('a factory called as the default export is read', () => {
    const config = readAt(
      {
        'package.json': JSON.stringify({ workspaces: ['packages/*'] }),
        'packages/c/package.json': JSON.stringify({ name: 'c', main: './index.ts' }),
        'packages/c/index.ts': 'export default function make() { return { a: 1 } }',
        'next.config.ts': `import make from 'c'\nexport default make()`,
      },
      'next.config.ts',
    )
    expect(config).toEqual({ a: 1 })
  })

  test('what cannot be resolved stays unreadable or unset, never guessed', () => {
    const files = {
      'next.config.ts': `import { base } from 'not-a-workspace'\nexport default base()`,
    }
    expect(() => readAt(files, 'next.config.ts')).toThrow(UnreadableConfig)
    expect(
      readAt(
        { 'next.config.ts': `import { base } from 'left-pad'\nexport default { a: 1, ...base() }` },
        'next.config.ts',
      ),
    ).toEqual({ a: 1 })
    expect(() =>
      readAt(
        {
          'cfg.ts': 'export const base = () => compute()',
          'next.config.ts': `import { base } from './cfg.ts'\nexport default base()`,
        },
        'next.config.ts',
      ),
    ).toThrow(UnreadableConfig)
  })

  test('a package under node_modules is not followed, and an import cycle terminates', () => {
    expect(
      readAt(
        {
          'package.json': JSON.stringify({ workspaces: [] }),
          'node_modules/dep/package.json': JSON.stringify({ name: 'dep', main: './i.ts' }),
          'node_modules/dep/i.ts': 'export const x = { a: 1 }',
          'next.config.ts': `import { x } from 'dep'\nexport default { b: 1, ...x }`,
        },
        'next.config.ts',
      ),
    ).toEqual({ b: 1 })
    expect(
      readAt(
        {
          'a.ts': `import { b } from './b.ts'\nexport const a = () => ({ ...b(), a: 1 })`,
          'b.ts': `import { a } from './a.ts'\nexport const b = () => ({ ...a(), b: 1 })`,
          'next.config.ts': `import { a } from './a.ts'\nexport default a()`,
        },
        'next.config.ts',
      ),
    ).toMatchObject({ a: 1 })
  })
})
