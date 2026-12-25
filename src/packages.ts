import { basename } from 'node:path'
import { mapping, parseData } from './commands.ts'
import { type Lang, withoutComments } from './comments.ts'
import { publishes } from './detect.ts'
import { isPlainObject } from './jsonc.ts'
import { ownFiles, read } from './tracked.ts'

const ONLY_V4 = /^\{\s*v4(?:\s+as\s+\w+)?\s*,?\s*\}$/u

type Check = (dir: string) => string | null

const DEP_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']
const SCRIPT = /\.[cm]?[jt]sx?$/u

/** `file:line` for each declared dependency `banned` names, in every tracked manifest. */
function declared(dir: string, banned: (name: string) => boolean): string[] {
  return ownFiles(dir)
    .filter((f) => basename(f) === 'package.json')
    .flatMap((file) => {
      const text = read(dir, file)
      const manifest = parseData(file, text)
      if (!isPlainObject(manifest)) {
        return []
      }
      return DEP_FIELDS.flatMap((field) => Object.keys(mapping(manifest[field])))
        .filter(banned)
        .map(
          (name) =>
            `${file}:${text.slice(0, text.indexOf(`"${name}"`)).split('\n').length} ${name}`,
        )
    })
}

function never(names: RegExp, instead: string): Check {
  return (dir) => {
    const hits = declared(dir, (name) => names.test(name))
    return hits.length === 0 ? null : `${hits.join(', ')}: ${instead}`
  }
}

/** `uuid` is only replaceable when every import takes `v4` and nothing else. */
function uuidV4Only(dir: string): string | null {
  const hits = declared(dir, (name) => name === 'uuid')
  if (hits.length === 0) {
    return null
  }
  const uses = ownFiles(dir)
    .filter((f) => SCRIPT.test(f))
    .flatMap((f) => {
      const src = read(dir, f)
      return src.includes('uuid')
        ? [
            ...withoutComments(src, 'js').matchAll(
              /(?:import\s+([^'";]*?)\s+from\s+|require\(\s*|import\(\s*)['"]uuid(?:\/v4)?['"]/gu,
            ),
          ]
        : []
    })
  const onlyV4 = uses.every(([, clause]) => ONLY_V4.test(clause ?? ''))
  return uses.length > 0 && onlyV4
    ? `${hits.join(', ')}: only v4 is used; call crypto.randomUUID() and drop the package`
    : null
}

const FOREIGN_LOCK = /^(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/u

function bunLockfileOnly(dir: string): string | null {
  const hits = ownFiles(dir).filter((f) => FOREIGN_LOCK.test(basename(f)))
  return hits.length === 0 ? null : `${hits.join(', ')} is tracked; delete it and commit bun.lock`
}

/** Reads of the variable, so prose, URLs and messages that name it are not hits. */
const VERCEL_ENV =
  /(?:\benv(?:\.|\[['"])|getenv\(\s*['"]|Getenv\(\s*"|\$\{?)(?:NEXT_PUBLIC_)?VERCEL_URL\b/u
const READS_ENV: [RegExp, Lang][] = [
  [SCRIPT, 'js'],
  [/\.go$/u, 'go'],
  [/\.(?:py|sh)$/u, 'py'],
]

function noVercel(dir: string): string | null {
  const files = ownFiles(dir)
  const reads = files.flatMap((file) => {
    const lang = READS_ENV.find(([ext]) => ext.test(file))?.[1]
    const src = lang === undefined ? '' : read(dir, file)
    if (lang === undefined || !src.includes('VERCEL_URL')) {
      return []
    }
    return withoutComments(src, lang)
      .split('\n')
      .flatMap((line, i) => (VERCEL_ENV.test(line) ? [`${file}:${i + 1} VERCEL_URL`] : []))
  })
  const hits = [
    ...files.filter((f) => basename(f) === 'vercel.json'),
    ...declared(dir, (name) => name.startsWith('@vercel/')),
    ...reads,
  ]
  return hits.length === 0
    ? null
    : `${hits.join(', ')}: remove it; deployments do not run on Vercel`
}

function testingLibraryInApp(dir: string): string | null {
  const hits = ownFiles(dir)
    .filter((f) => basename(f) === 'package.json')
    .flatMap((file) => {
      const text = read(dir, file)
      const manifest = parseData(file, text)
      if (!isPlainObject(manifest) || publishes(manifest)) {
        return []
      }
      return DEP_FIELDS.flatMap((field) => Object.keys(mapping(manifest[field])))
        .filter((name) => name === '@testing-library/react')
        .map(
          (name) =>
            `${file}:${text.slice(0, text.indexOf(`"${name}"`)).split('\n').length} ${name}`,
        )
    })
  return hits.length === 0
    ? null
    : `${hits.join(', ')}: drop it; app tests use the framework runner, not Testing Library`
}

export const PACKAGE_CHECKS: Record<string, Check> = {
  'no-testing-library-react': testingLibraryInApp,
  'no-ts-node': never(/^ts-node$/u, 'run TypeScript with tsx'),
  'no-jest': never(
    /^(?:jest|ts-jest|babel-jest|@jest\/globals|@types\/jest|jest-environment-jsdom)$/u,
    'test with Vitest or bun test',
  ),
  'no-framer-motion': never(/^framer-motion$/u, 'depend on motion and import motion/react'),
  'no-abandoned-packages': never(
    /^(?:moment|request|node-sass|colors|event-stream|left-pad)$/u,
    'replace it (Temporal or date-fns, fetch, sass, picocolors, streams, padStart)',
  ),
  'uuid-v4-only': uuidV4Only,
  'no-withdrawn-oss': never(
    /^minio$/u,
    'its open-source edition was withdrawn; use a maintained S3 client or server',
  ),
  'bun-lockfile-only': bunLockfileOnly,
  'no-vercel': noVercel,
}
