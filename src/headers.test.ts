import { afterAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  securityHeadersCsp,
  securityHeadersCspDev,
  securityHeadersHsts,
  securityHeadersPinning,
} from './headers.ts'

const dirs: string[] = []
afterAll(() => {
  for (const d of dirs) {
    rmSync(d, { recursive: true, force: true })
  }
})

function repoWith(tree: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'canon-headers-'))
  dirs.push(dir)
  for (const [path, body] of Object.entries(tree)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), body)
  }
  return dir
}

/** A Next config kept as a fixture file. */
function shipped(fixture: string): string {
  return readFileSync(join(import.meta.dir, 'headers.fixtures', fixture), 'utf8')
}

const clean = `import type { NextConfig } from 'next'

const dev = process.env.NODE_ENV === 'development'
const csp = [
  "default-src 'self'",
  \`script-src 'self' 'unsafe-inline'\${dev ? " 'unsafe-eval'" : ''}\`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  \`connect-src 'self'\${dev ? ' ws: wss:' : ''}\`,
  "object-src 'none'",
  "frame-ancestors 'none'",
].join('; ')

const config: NextConfig = {
  headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Content-Security-Policy-Report-Only', value: csp },
        ],
      },
      {
        source: '/:path*',
        has: [{ type: 'host', value: 'example.com' }],
        headers: [{ key: 'Strict-Transport-Security', value: 'max-age=31536000' }],
      },
    ]
  },
}

export default config
`

describe('security headers checks', () => {
  test('a preloaded, NODE_ENV-gated HSTS, a fixed ws origin and upgrade-insecure-requests each fail', () => {
    const dir = repoWith({ 'next.config.ts': shipped('broken.txt') })
    const hsts = securityHeadersHsts(dir) ?? ''
    const csp = securityHeadersCsp(dir) ?? ''
    expect(hsts).toContain('next.config.ts:37: sends HSTS with preload')
    expect(hsts).toContain(
      'gates HSTS on NODE_ENV instead of the hostname or a deploy-time variable',
    )
    expect(securityHeadersCspDev(dir)).toContain('next.config.ts:6: lists a fixed ws://host:port')
    expect(csp).toContain('next.config.ts:18: sends upgrade-insecure-requests')
  })

  test('each shipped compliant fixture reports nothing', () => {
    for (const fixture of [
      'compliant-array.txt',
      'compliant-directive-list.txt',
      'compliant-hsts-host.txt',
    ]) {
      const dir = repoWith({ 'next.config.ts': shipped(fixture) })
      expect([fixture, securityHeadersHsts(dir)]).toEqual([fixture, null])
      expect([fixture, securityHeadersCsp(dir)]).toEqual([fixture, null])
    }
  })

  test('a report-only CSP with host-gated HSTS reports nothing', () => {
    const dir = repoWith({ 'next.config.ts': clean })
    expect(securityHeadersHsts(dir)).toBeNull()
    expect(securityHeadersCsp(dir)).toBeNull()
  })

  test('a pinned key or certificate fails, in any header', () => {
    const dir = repoWith({
      'next.config.ts': `export default {
  headers: () => [{ source: '/:path*', headers: [
    { key: 'Public-Key-Pins', value: 'pin-sha256="abc"' },
  ] }],
}`,
    })
    expect(securityHeadersPinning(dir)).toContain('next.config.ts:3: pins a key or certificate')
  })

  test('a next.config.mts is read for headers', () => {
    const dir = repoWith({
      'next.config.mts': `export default {
  headers: () => [{ source: '/:path*', headers: [
    { key: 'Public-Key-Pins', value: 'pin-sha256="abc"' },
  ] }],
}`,
    })
    expect(securityHeadersPinning(dir)).toContain('next.config.mts:3: pins a key or certificate')
  })

  test('a nonce in style-src fails', () => {
    const dir = repoWith({
      'next.config.ts': `const csp = ["default-src 'self'", \`style-src 'self' 'nonce-\${nonce}'\`, "frame-ancestors 'none'"].join('; ')
export default { headers: () => [{ source: '/:path*', headers: [
  { key: 'Content-Security-Policy', value: csp },
] }] }
`,
    })
    expect(securityHeadersCsp(dir)).toContain("drops 'unsafe-inline'")
  })

  test('frame-ancestors that disagrees with X-Frame-Options fails', () => {
    const dir = repoWith({
      'next.config.ts': `const csp = ["default-src 'self'", "frame-ancestors 'self'"].join('; ')
export default { headers: () => [{ source: '/:path*', headers: [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Content-Security-Policy', value: csp },
] }] }
`,
    })
    expect(securityHeadersCsp(dir)).toContain('sends X-Frame-Options DENY')
  })

  test('a CSP with no frame-ancestors fails', () => {
    const dir = repoWith({
      'next.config.ts': `const csp = "default-src 'self'; object-src 'none'"
export default { headers: () => [{ source: '/:path*', headers: [
  { key: 'Content-Security-Policy', value: csp },
] }] }
`,
    })
    expect(securityHeadersCsp(dir)).toContain('has no frame-ancestors')
  })

  test('a CSP sent only in production fails', () => {
    const dir = repoWith({
      'next.config.ts': `const headers = []
if (process.env.NODE_ENV === 'production') {
  headers.push({
    key: 'Content-Security-Policy',
    value: "default-src 'self'; frame-ancestors 'none'",
  })
}
export default { headers: () => [{ source: '/:path*', headers }] }
`,
    })
    expect(securityHeadersCsp(dir)).toContain('sends the CSP only in production')
  })

  test('a Vite config whose dev server relaxes only in dev passes', () => {
    const dir = repoWith({
      'vite.config.ts': `import { defineConfig } from 'vite'
const csp = (dev: boolean) => [
  "default-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  \`connect-src 'self'\${dev ? ' ws: wss:' : ''}\`,
  "frame-ancestors 'none'",
].join('; ')
export default defineConfig({
  server: { headers: { 'Content-Security-Policy-Report-Only': csp(true) } },
  preview: { headers: { 'Content-Security-Policy-Report-Only': csp(false) } },
})
`,
    })
    expect(securityHeadersCsp(dir)).toBeNull()
  })

  test('a proxy that sets the CSP is read; one that does not is not', () => {
    const cspProxy = `export function proxy() {
  response.headers.set('Content-Security-Policy', "default-src 'self'")
}`
    const plainProxy = `export function proxy() {
  response.headers.set('Referrer-Policy', 'no-referrer')
}`
    const withProxy = repoWith({ 'src/proxy.ts': cspProxy })
    expect(securityHeadersCsp(withProxy)).toContain('has no frame-ancestors')
    const without = repoWith({ 'src/proxy.ts': plainProxy })
    expect(securityHeadersCsp(without)).toBeNull()
  })

  test('a repository with no config has nothing to check', () => {
    const dir = repoWith({ 'package.json': '{}' })
    expect(securityHeadersHsts(dir)).toBeNull()
    expect(securityHeadersCsp(dir)).toBeNull()
  })
})
