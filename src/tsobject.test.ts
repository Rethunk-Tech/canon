import { describe, expect, test } from 'bun:test'
import { parseConfig } from './jsonc.ts'
import { UnreadableConfig } from './tstokens.ts'

const read = (src: string): unknown => parseConfig('next.config.ts', src)

describe('static TypeScript config reader', () => {
  test('reads a typed const exported by name, ignoring what it cannot evaluate', () => {
    const src = `
      import type { NextConfig } from 'next'
      const SIZES = [1, 2]
      const config: NextConfig = {
        reactCompiler: true,
        root: join(import.meta.dirname),
        images: { deviceSizes: SIZES, pattern: /a\\/b/u },
        ...(process.env.X && { devIndicators: false }),
        headers() { return [] },
        experimental: { typedEnv: true, useTypeScriptCli: false },
      }
      export default config
    `
    expect(read(src)).toEqual({
      reactCompiler: true,
      images: { deviceSizes: [1, 2] },
      experimental: { typedEnv: true, useTypeScriptCli: false },
    })
  })

  test('sees through wrapper calls, satisfies and function bodies', () => {
    expect(
      read('const c = { a: 1 } satisfies X\nexport default withA(withB(c), { z: 1 })'),
    ).toEqual({ a: 1 })
    expect(read('export default () => { const base: X = { a: 1 }\n return base }')).toEqual({
      a: 1,
    })
    expect(read('export default (phase) => ({ a: `t` })')).toEqual({ a: 't' })
  })

  test('refuses a shape it cannot read instead of returning an empty config', () => {
    expect(() => read('export default buildConfig()')).toThrow(UnreadableConfig)
    expect(() => read('import c from "./c"\nexport default c')).toThrow(UnreadableConfig)
    expect(() => read('const a = 1')).toThrow(UnreadableConfig)
  })
})
