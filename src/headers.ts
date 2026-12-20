import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Where a web UI states HSTS and CSP. The Next proxy may set the CSP per request, so it
 * is read too, but only when it names the header. Anything that does not read plainly
 * here is reported as nothing: a wrong finding costs more than a missed one.
 */
const CONFIG_FILES = [
  'next.config.ts',
  'next.config.mts',
  'next.config.cts',
  'next.config.js',
  'next.config.cjs',
  'next.config.mjs',
  'vite.config.ts',
  'vite.config.js',
  'vite.config.mjs',
]
const PROXY_FILES = ['proxy.ts', 'src/proxy.ts', 'middleware.ts', 'src/middleware.ts']

const CSP = /Content-Security-Policy/u
const HSTS = /Strict-Transport-Security/u
const POLICY = /frame-ancestors/u
const HEADER_KEY = /key:\s*['"][^'"]+['"]/u
const COMMENT = /^\s*(?:\/\/|\/\*|\*)/u
const PRELOAD = /preload/iu
const PINNING = /Public-Key-Pins|Expect-CT/u
const PRODUCTION = /NODE_ENV\s*===\s*['"]production['"]|isProduction\(\)/u
const HOST_GATE = /'host'|hostname|DEPLOY_|_HOST/u
const ANCESTORS = /frame-ancestors\s+(?:'([^']*)'|"([^"]*)")/u
const XFO_KEY = /['"]X-Frame-Options['"]/u
const XFO_VALUE = /value:\s*['"](DENY|SAMEORIGIN)['"]/iu
const FIXED_WS = /ws:\/\/\S/u
const CONNECT_SRC = /connect-src|connectSrc/u
const UPGRADE = /upgrade-insecure-requests/u
const STYLE_SRC = /style-src/u
const STYLE_KEY = /nonce-|sha(?:256|384|512)-/u

/** How far a header's value may sit from its key, in a literal or a push. */
const WINDOW = 8

type Finding = {
  path: string
  line: number
  reason: string
}

type Config = {
  path: string
  lines: string[]
}

function read(dir: string, path: string): Config | null {
  try {
    return { path, lines: readFileSync(join(dir, path), 'utf8').split('\n') }
  } catch {
    return null
  }
}

/** Line numbers whose text matches and is not a comment: prose never states a header. */
function linesMatching({ lines }: Config, pattern: RegExp): number[] {
  return lines.flatMap((line, i) => (pattern.test(line) && !COMMENT.test(line) ? [i] : []))
}

/** Every config canon can read, and every proxy that sets the CSP, in tree order. */
function configsIn(dir: string): Config[] {
  const found = CONFIG_FILES.flatMap((path) => read(dir, path) ?? [])
  const proxies = PROXY_FILES.flatMap((path) => {
    const config = read(dir, path)
    return config !== null && linesMatching(config, CSP).length > 0 ? [config] : []
  })
  return [...found, ...proxies]
}

/** The header entry starting at `at`: its own line and up to `WINDOW` more, to the next key. */
function entryAt({ lines }: Config, at: number): string[] {
  const out = [lines[at] ?? '']
  for (let i = at + 1; i < lines.length && i <= at + WINDOW; i++) {
    const line = lines[i] ?? ''
    if (HEADER_KEY.test(line)) {
      break
    }
    out.push(line)
  }
  return out
}

/** A `production` test just above `at` that no hostname match or deploy variable guards. */
function productionGate({ lines }: Config, at: number): boolean {
  const around = lines.slice(Math.max(0, at - WINDOW), at + 3).join('\n')
  return !HOST_GATE.test(around) && PRODUCTION.test(around)
}

function hsts(config: Config): Finding[] {
  const { path } = config
  const out: Finding[] = []
  for (const at of linesMatching(config, HSTS)) {
    // The value is the entry's own line, or a variable it takes its value from.
    const value = entryAt(config, at).join('\n')
    if (PRELOAD.test(value)) {
      out.push({ path, line: at + 1, reason: 'sends HSTS with preload' })
    }
    if (productionGate(config, at)) {
      out.push({
        path,
        line: at + 1,
        reason: 'gates HSTS on NODE_ENV instead of the hostname or a deploy-time variable',
      })
    }
  }
  return out
}

function pinning(config: Config): Finding[] {
  return linesMatching(config, PINNING).map((at) => ({
    path: config.path,
    line: at + 1,
    reason: 'pins a key or certificate',
  }))
}

/** The single quoted `frame-ancestors` value, or null when the policy is built at run time. */
function frameAncestors({ lines }: Config): string | null {
  const values = new Set<string>()
  for (const line of lines) {
    const match = ANCESTORS.exec(line)
    const value = match?.[1] ?? match?.[2]
    if (value !== undefined) {
      values.add(value)
    }
  }
  return values.size === 1 ? ([...values][0] ?? null) : null
}

/** The single `X-Frame-Options` value sent from this file, or null when there are several. */
function xFrameOptions(config: Config): { at: number; value: string } | null {
  const { lines } = config
  const found = lines.flatMap((line, i) => {
    if (!XFO_KEY.test(line) || COMMENT.test(line)) {
      return []
    }
    const value = XFO_VALUE.exec(lines.slice(i, i + 4).join('\n'))?.[1]
    return value === undefined ? [] : [{ at: i, value: value.toUpperCase() }]
  })
  return found.length === 1 ? (found[0] ?? null) : null
}

/** `DENY` pairs with `'none'` and `SAMEORIGIN` with `'self'`; nothing else agrees. */
const PAIRED: Record<string, string> = { DENY: 'none', SAMEORIGIN: 'self' }

function frames(holders: Config[], configs: Config[]): Finding[] {
  const [declaring] = holders.filter((c) => linesMatching(c, POLICY).length > 0)
  const [holder] = holders
  if (declaring === undefined) {
    if (holder === undefined) {
      return []
    }
    const at = linesMatching(holder, CSP)[0] ?? 0
    return [{ path: holder.path, line: at + 1, reason: 'has no frame-ancestors' }]
  }
  const frame = frameAncestors(declaring)
  return configs.flatMap((config) => {
    const xfo = xFrameOptions(config)
    if (frame === null || xfo === null || PAIRED[xfo.value] === frame) {
      return []
    }
    return [
      {
        path: config.path,
        line: xfo.at + 1,
        reason: `sends X-Frame-Options ${xfo.value} while the CSP sends frame-ancestors '${frame}'`,
      },
    ]
  })
}

/** Lines whose scheme literal belongs to a `connect-src` built nearby. */
function connectSrcLines({ lines }: Config): number[] {
  return lines.flatMap((line, i) => {
    if (!FIXED_WS.test(line)) {
      return []
    }
    const above = lines.slice(Math.max(0, i - WINDOW), i + 1).join('\n')
    return CONNECT_SRC.test(above) ? [i] : []
  })
}

/** The first line of each run: one list of fixed origins is one finding. */
function firstOfRuns(ats: number[]): number[] {
  return ats.filter((at, i) => i === 0 || at !== (ats[i - 1] ?? 0) + 1)
}

const sendsCsp = (config: Config): boolean => linesMatching(config, CSP).length > 0

function cspDev(configs: Config[]): Finding[] {
  return configs.filter(sendsCsp).flatMap((config) =>
    firstOfRuns(connectSrcLines(config)).map((at) => ({
      path: config.path,
      line: at + 1,
      reason: 'lists a fixed ws://host:port in connect-src instead of `ws: wss:`',
    })),
  )
}

function csp(configs: Config[]): Finding[] {
  const holders = configs.filter(sendsCsp)
  const out = holders.flatMap((config) => {
    const { path } = config
    const found: Finding[] = []
    for (const at of linesMatching(config, UPGRADE)) {
      found.push({ path, line: at + 1, reason: 'sends upgrade-insecure-requests' })
    }
    for (const at of linesMatching(config, STYLE_SRC)) {
      if (STYLE_KEY.test(config.lines[at] ?? '')) {
        found.push({
          path,
          line: at + 1,
          reason: "puts a nonce or hash in style-src, which drops 'unsafe-inline'",
        })
      }
    }
    const header = linesMatching(config, CSP)[0]
    if (header !== undefined && productionGate(config, header)) {
      found.push({
        path,
        line: header + 1,
        reason: 'sends the CSP only in production, so dev never sees it',
      })
    }
    return found
  })
  return holders.length === 0 ? out : [...out, ...frames(holders, configs)]
}

function detail(found: Finding[]): string | null {
  if (found.length === 0) {
    return null
  }
  return found
    .sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line)
    .map(({ path, line, reason }) => `${path}:${line}: ${reason}`)
    .join('; ')
}

/** When a repository sends HSTS, the rules of patterns-security-headers-00002 that constrain it. */
export function securityHeadersHsts(dir: string): string | null {
  return detail(configsIn(dir).flatMap(hsts))
}

/** patterns-security-headers-00004: no pinning header. */
export function securityHeadersPinning(dir: string): string | null {
  return detail(configsIn(dir).flatMap(pinning))
}

/** The CSP rules of patterns-security-headers-00003. */
export function securityHeadersCsp(dir: string): string | null {
  return detail(csp(configsIn(dir)))
}

/** patterns-security-headers-00006: what development adds to the CSP. */
export function securityHeadersCspDev(dir: string): string | null {
  return detail(cspDev(configsIn(dir)))
}
