import { basename, dirname, join } from 'node:path'
import { mapping, parseData, scriptsOf } from './commands.ts'
import { withoutComments } from './comments.ts'
import { isPlainObject } from './jsonc.ts'
import { ownFiles, read } from './tracked.ts'

const ROUTER = /^(?:src\/)?(?:app|pages)\//u
const INSTRUMENTATION = /\binstrumentationHook\b/u
const TSC = /\btsc\b/u
const TYPEGEN_FIRST = /\bnext typegen\b[\s\S]*\btsc\b/u
const MIDDLEWARE = /^middleware\.[jt]s$/u
const OLD_EXPORT = /export\s+(?:default\s+)?(?:async\s+)?(?:function|const)\s+middleware\b/u
const PROXY = /^proxy\.[jt]s$/u

type Check = (dir: string) => string | null

const CONFIG = /^next\.config\.(?:[cm]?[jt]s)$/u

/** Each Next app under `dir`: a package depending on `next` beside a config or a router directory. */
function apps(dir: string): { at: string; config: string | undefined }[] {
  const files = ownFiles(dir)
  return files
    .filter((f) => basename(f) === 'package.json')
    .flatMap((manifest) => {
      const parsed = parseData(manifest, read(dir, manifest))
      if (!isPlainObject(parsed)) {
        return []
      }
      const deps = { ...mapping(parsed.dependencies), ...mapping(parsed.devDependencies) }
      const at = dirname(manifest)
      const own = files.filter((f) => at === '.' || f.startsWith(`${at}/`))
      const local = own.map((f) => (at === '.' ? f : f.slice(at.length + 1)))
      const config = local.find((f) => CONFIG.test(f))
      const routed = local.some((f) => ROUTER.test(f))
      return deps.next !== undefined && (config !== undefined || routed)
        ? [{ at, config: config === undefined ? undefined : join(at, config) }]
        : []
    })
}

const configCode = (dir: string, config: string): string => withoutComments(read(dir, config), 'js')

function lineIn(dir: string, config: string, pattern: RegExp): string[] {
  return configCode(dir, config)
    .split('\n')
    .flatMap((line, i) => (pattern.test(line) ? [`${config}:${i + 1}`] : []))
}

function failing(hits: string[], fix: string): string | null {
  return hits.length === 0 ? null : `${hits.join(', ')}: ${fix}`
}

const SCRIPT = /\.[cm]?[jt]sx?$/u
const GOOGLE_FONT = /(?:from\s+|require\(\s*|import\(\s*)['"]next\/font\/google['"]/u

function noGoogleFont(dir: string): string | null {
  const files = ownFiles(dir)
  const hits = apps(dir).flatMap(({ at }) => {
    const own = files.filter((f) => at === '.' || f.startsWith(`${at}/`))
    return own
      .filter((f) => SCRIPT.test(f))
      .flatMap((f) => {
        const src = withoutComments(read(dir, f), 'js')
        if (!src.includes('next/font/google')) {
          return []
        }
        return src
          .split('\n')
          .flatMap((line, i) => (GOOGLE_FONT.test(line) ? [`${f}:${i + 1}`] : []))
      })
  })
  return failing(hits, 'import from next/font/local; fonts are self-hosted')
}

const WEBPACK_HOOK = /(?:^|[{,]|\bconfig\.)\s*webpack\s*(?:[:(]|=(?!=)|,|$)/u
const BUNDLER_FLAG = /\bnext\s+(?:dev|build)\b[^&|;]*\s--(?:webpack|turbopack|turbo)\b/u

function turbopackOnly(dir: string): string | null {
  const hooks = apps(dir).flatMap(({ config }) =>
    config === undefined ? [] : lineIn(dir, config, WEBPACK_HOOK),
  )
  const flags = ownFiles(dir)
    .filter((f) => basename(f) === 'package.json')
    .flatMap((f) =>
      Object.entries(scriptsOf(dir, f))
        .filter(([, run]) => BUNDLER_FLAG.test(run))
        .map(([name]) => `${f} script ${name}`),
    )
  return failing(
    [...hooks, ...flags],
    'remove the webpack hook or bundler flag; Turbopack is the only bundler',
  )
}

function noDeadConfig(dir: string): string | null {
  const hits = apps(dir).flatMap(({ at, config }) => {
    const manifest = join(at, 'package.json')
    const text = read(dir, manifest)
    return [
      ...(config === undefined ? [] : lineIn(dir, config, INSTRUMENTATION)),
      ...(text.includes('"@next/bundle-analyzer"') ? [`${manifest} @next/bundle-analyzer`] : []),
    ]
  })
  return failing(hits, 'remove it; use instrumentation.ts and `next experimental-analyze`')
}

/** A script's command with every `bun run <script>` it names spliced in. */
function expanded(scripts: Record<string, string>, run: string, seen: Set<string>): string {
  return run.replace(/\b(?:bun|npm|pnpm|yarn)(?: run)? ([\w:-]+)/gu, (all, name: string) => {
    const inner = scripts[name]
    if (inner === undefined || seen.has(name)) {
      return all
    }
    return expanded(scripts, inner, new Set([...seen, name]))
  })
}

function ignored(dir: string, file: string): boolean {
  const run = Bun.spawnSync(['git', '-C', dir, 'check-ignore', '-q', '--no-index', file], {
    stderr: 'ignore',
    timeout: 30_000,
  })
  return run.exitCode !== 1
}

function typegen(dir: string): string | null {
  const hits = apps(dir).flatMap(({ at }) => {
    const env = join(at, 'next-env.d.ts')
    const manifest = join(at, 'package.json')
    const scripts = scriptsOf(dir, manifest)
    const run = expanded(scripts, scripts.typecheck || '', new Set(['typecheck']))
    return [
      ...(ownFiles(dir).includes(env) ? [`${env} is tracked`] : []),
      ...(ignored(dir, env) ? [] : [`${env} is not ignored`]),
      ...(TSC.test(run) && !TYPEGEN_FIRST.test(run)
        ? [`${manifest} typecheck runs tsc before \`next typegen\``]
        : []),
    ]
  })
  return failing(hits, 'untrack and gitignore next-env.d.ts, and run `next typegen` first')
}

function proxyNotMiddleware(dir: string): string | null {
  const files = ownFiles(dir)
  const hits = apps(dir).flatMap(({ at }) => {
    const roots = [at, join(at, 'src')]
    const old = files.filter((f) => roots.includes(dirname(f)) && MIDDLEWARE.test(basename(f)))
    const exported = files
      .filter((f) => roots.includes(dirname(f)) && PROXY.test(basename(f)))
      .filter((f) => OLD_EXPORT.test(configCode(dir, f)))
    return [...old, ...exported]
  })
  return failing(hits, 'name the file proxy.ts and its function proxy')
}

export const NEXT_CHECKS: Record<string, Check> = {
  'next-turbopack-only': turbopackOnly,
  'next-no-dead-config': noDeadConfig,
  'next-typegen': typegen,
  'next-proxy': proxyNotMiddleware,
  'next-font-local': noGoogleFont,
}
