import { join, normalize } from 'node:path'
import { type Command, hookCommands, packageCommands } from './commands.ts'
import { isPlainObject, parseConfig } from './jsonc.ts'
import { read } from './tracked.ts'

const SOURCE = /\.[cm]?tsx?$/u
const FAILS_OR_WRITES = /^--(?:write|fix|apply|error-on-warnings)\b/u

/** Words that may stand between the start of a command and the program it runs. */
const RUNNER =
  /^(?:bunx|npx|pnpm|yarn|bun|x|exec|run|env|time|timeout|--bun|--no-install|\d+[smh]?|\w+=.*)$/u

/** The words after `program`, or null when the command runs something else. */
function argsOf(command: Command, program: RegExp): string[] | null {
  const at = command.words.findIndex((w) => program.test(w))
  return at >= 0 && command.words.slice(0, at).every((w) => RUNNER.test(w))
    ? command.words.slice(at + 1)
    : null
}

const TSC = /^(?:\S*\/)?tsc$/u
const NOT_A_CHECK = /^(?:-b|--build|-v|--version|--init|--showConfig|-h|--help)$/u

/** A `files: []` root with `references`: without `-b`, tsc loads no file at all and exits 0. */
function isSolution(dir: string, path: string): boolean {
  const text = read(dir, path) || read(dir, join(path, 'tsconfig.json'))
  if (text === '') {
    return false
  }
  let config: unknown
  try {
    config = parseConfig('tsconfig.json', text)
  } catch {
    return false
  }
  return (
    isPlainObject(config) &&
    Array.isArray(config.files) &&
    config.files.length === 0 &&
    config.include === undefined &&
    Array.isArray(config.references) &&
    config.references.length > 0
  )
}

function checksNothing(dir: string, command: Command): boolean {
  const args = argsOf(command, TSC)
  if (args === null || args.some((a) => NOT_A_CHECK.test(a))) {
    return false
  }
  const flag = args.findIndex((a) => a === '-p' || a === '--project')
  if (flag < 0 && args.some((a) => SOURCE.test(a))) {
    return false
  }
  const project = flag < 0 ? 'tsconfig.json' : (args[flag + 1] ?? 'tsconfig.json')
  return isSolution(dir, normalize(join(command.cwd, project)))
}

function tscSolutionBuild(dir: string): string | null {
  const hits = [...packageCommands(dir), ...hookCommands(dir)].filter((c) => checksNothing(dir, c))
  return hits.length === 0
    ? null
    : `${hits.map((c) => c.at).join(', ')} runs tsc without -b against a solution-style tsconfig, which checks nothing; use \`tsc -b\``
}

const BIOME = /^(?:\S*\/)?(?:biome|@biomejs\/biome(?:@\S+)?)$/u

function biomeErrorOnWarnings(dir: string): string | null {
  const hits = packageCommands(dir).filter((command) => {
    const args = argsOf(command, BIOME)
    const verb = args?.find((a) => !a.startsWith('-'))
    return (
      args !== null &&
      (verb === 'check' || verb === 'ci') &&
      !args.some((a) => FAILS_OR_WRITES.test(a))
    )
  })
  return hits.length === 0
    ? null
    : `${hits.map((c) => c.at).join(', ')} runs Biome without --error-on-warnings, so a warning passes; add the flag`
}

function biomeCheckNotFormat(dir: string): string | null {
  const hits = packageCommands(dir).filter((command) => {
    const args = argsOf(command, BIOME)
    const verb = args?.find((a) => !a.startsWith('-'))
    return args !== null && verb === 'format' && args.some((a) => a === '--write' || a === '--fix')
  })
  return hits.length === 0
    ? null
    : `${hits.map((c) => c.at).join(', ')} runs biome format --write, which misses lint; use \`biome check --write\``
}

export const TOOLCHAIN_CHECKS: Record<string, (dir: string) => string | null> = {
  'tsc-solution-build': tscSolutionBuild,
  'biome-error-on-warnings': biomeErrorOnWarnings,
  'biome-check-write': biomeCheckNotFormat,
}
