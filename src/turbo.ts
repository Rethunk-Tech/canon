import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { isPlainObject, parseJsonc } from './jsonc.ts'
import { readManifest, workspaceManifests } from './workspaces.ts'

const TSC_COMMAND = /(?:^|[\s;&|])(?:tsc|tsgo)(?:\s|$)/u
const TSBUILDINFO_KEY = 'tasks.typecheck.outputs'

type TurboConfig = {
  label: string
  config: Record<string, unknown>
}

/**
 * Turbo merges a workspace package's `turbo.json` that extends `//` over the root's task
 * by task: a field the package states replaces the root's, and one it omits is inherited.
 */
export function inheritRootTasks<T extends TurboConfig>(programs: T[]): T[] {
  const root = programs.find((p) => dirname(p.label) === '.')
  const rootTasks = isPlainObject(root?.config.tasks) ? root.config.tasks : null
  if (root === undefined || rootTasks === null) {
    return programs
  }
  return programs.map((p) => {
    const { extends: parents, tasks } = p.config
    if (p === root || !Array.isArray(parents) || !parents.includes('//')) {
      return p
    }
    const merged: Record<string, unknown> = { ...rootTasks }
    for (const [name, task] of Object.entries(isPlainObject(tasks) ? tasks : {})) {
      const base = rootTasks[name]
      merged[name] = isPlainObject(base) && isPlainObject(task) ? { ...base, ...task } : task
    }
    return { ...p, config: { ...p.config, tasks: merged } }
  })
}

const TURBO_COMMAND = /(?:^|[\s;&|])turbo(?:\s|$)/u

function typecheckScript(dir: string): string | undefined {
  const scripts = readManifest(join(dir, 'package.json'))?.scripts
  const script = isPlainObject(scripts) ? scripts.typecheck : undefined
  return typeof script === 'string' ? script : undefined
}

/** A package's own `turbo.json` states `typecheck` outputs, so it does not inherit the root's. */
function statesTypecheckOutputs(dir: string): boolean {
  for (const name of ['turbo.json', 'turbo.jsonc']) {
    const path = join(dir, name)
    if (existsSync(path)) {
      try {
        const tasks = (parseJsonc(readFileSync(path, 'utf8')) as { tasks?: unknown } | null)?.tasks
        const task = isPlainObject(tasks) ? tasks.typecheck : undefined
        return isPlainObject(task) && task.outputs !== undefined
      } catch {
        return true
      }
    }
  }
  return false
}

/**
 * Whether the root task is owed the glob: its own script runs tsc, or, when that script only
 * delegates to turbo (or is absent), any workspace package that inherits the task does.
 */
function rootOwes(repo: string): boolean {
  const script = typecheckScript(repo)
  if (script !== undefined && !TURBO_COMMAND.test(script)) {
    return TSC_COMMAND.test(script)
  }
  const packages = workspaceManifests(repo).map((rel) => dirname(join(repo, rel)))
  if (packages.length === 0) {
    return true
  }
  return packages.some((dir) => {
    const own = typecheckScript(dir)
    return own !== undefined && TSC_COMMAND.test(own) && !statesTypecheckOutputs(dir)
  })
}

/**
 * Whether a `turbo.json` key is owed by the config at `label`. Only a typecheck that runs
 * `tsc` or `tsgo` writes a `.tsbuildinfo`; a Go package's `typecheck` script emits nothing
 * for `outputs` to carry. The root's task is what its tsc-running packages inherit.
 */
export function ownsTurboKey(repo: string, label: string, path: string): boolean {
  if (path !== TSBUILDINFO_KEY) {
    return true
  }
  if (dirname(label) === '.') {
    return rootOwes(repo)
  }
  const script = typecheckScript(join(repo, dirname(label)))
  return script === undefined || TSC_COMMAND.test(script)
}
