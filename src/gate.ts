import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { changelogUnreleased } from './changelog.ts'
import {
  nextCachePersisted,
  workflowActionPins,
  workflowConcurrency,
  workflowNoMacos,
  workflowPermissions,
  workflowPersistCredentials,
  workflowTimeouts,
} from './ci.ts'
import { detectContexts } from './detect.ts'
import { AGENT_DOC_CHECKS } from './docs-agents.ts'
import { DOC_TIER_CHECKS } from './docs-tiers.ts'
import { TODO_CHECKS } from './docs-todo.ts'
import {
  securityHeadersCsp,
  securityHeadersCspDev,
  securityHeadersHsts,
  securityHeadersPinning,
} from './headers.ts'
import { HOOK_CHECKS } from './hooks.ts'
import { isPlainObject, parseConfig } from './jsonc.ts'
import { LIBRARY_CHECKS } from './library.ts'
import { NEXT_CHECKS } from './nextrules.ts'
import { PACKAGE_CHECKS } from './packages.ts'
import { reqNames } from './pyreq.ts'
import { REPO_TEXT_CHECKS } from './repo-text.ts'
import { SHARED_SCRIPTS, sharedScriptDrift } from './sharedscripts.ts'
import { SUPPRESSION_CHECKS } from './suppressions.ts'
import { TOOLCHAIN_CHECKS } from './toolchain.ts'
import { CLOSERS, OPENERS, tokenize } from './tstokens.ts'
import { workspaceManifests } from './workspaces.ts'

/** A check that fails when `gate doctor` reports `finding` for the module. */
function viaDoctor(finding: string, reason: string): (dir: string) => string | null {
  return (dir) => {
    if (!existsSync(join(dir, 'go.mod'))) {
      return null
    }
    let stdout = ''
    try {
      const run = Bun.spawnSync(['gate', '-C', dir, '--json', 'doctor'], {
        env: Bun.env,
        stderr: 'ignore',
        timeout: 60_000,
      })
      stdout = run.stdout.toString()
    } catch {
      return 'gate is not on PATH (go install github.com/Rethunk-Tech/rethunk-gate-cli/cmd/gate@<version>), so gate doctor could not run'
    }
    let findings: unknown
    try {
      ;({ findings } = JSON.parse(stdout) as { findings?: unknown })
    } catch {
      return 'gate doctor output is not JSON'
    }
    if (!Array.isArray(findings)) {
      return 'gate doctor output has no findings list'
    }
    return findings.some((f: { check?: string } | null) => f?.check === finding) ? reason : null
  }
}

/** Fails when a turbo project does not gitignore the cache directory turbo writes. */
function turboCacheIgnored(dir: string): string | null {
  if (!existsSync(join(dir, 'turbo.json'))) {
    return null
  }
  const run = Bun.spawnSync(['git', '-C', dir, 'check-ignore', '-q', '.turbo/cache'], {
    stderr: 'ignore',
    timeout: 30_000,
  })
  if (run.exitCode === 0) {
    return null
  }
  if (run.exitCode === 1) {
    return '.turbo is not gitignored'
  }
  // 128: no repository here, so there is no ignore file to hold the cache directory.
  if (run.exitCode === 128) {
    return null
  }
  return 'git check-ignore could not answer'
}

const TURBO_RUN = /\bturbo run\b/u

/** Fails when a workspace root has no turbo.json, or no root script that runs turbo. */
function workspaceTurbo(dir: string): string | null {
  if (!detectContexts(dir).has('monorepo')) {
    return null
  }
  if (!existsSync(join(dir, 'turbo.json'))) {
    return 'workspace root has no turbo.json'
  }
  const { scripts } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
    scripts?: Record<string, unknown>
  }
  const viaTurbo = Object.values(scripts ?? {}).some(
    (cmd) => typeof cmd === 'string' && TURBO_RUN.test(cmd),
  )
  return viaTurbo ? null : 'no root script runs `turbo run`'
}

function withPythonToml(
  dir: string,
  run: (toml: Record<string, unknown>) => string | null,
): string | null {
  const path = join(dir, 'pyproject.toml')
  if (!existsSync(path)) {
    return null
  }
  try {
    const parsed = Bun.TOML.parse(readFileSync(path, 'utf8'))
    if (!isPlainObject(parsed)) {
      return 'pyproject.toml is not valid TOML'
    }
    return run(parsed)
  } catch {
    return 'pyproject.toml is not valid TOML'
  }
}

/** Fails when a Python project configures mypy or pyright instead of pyrefly alone. */
function pythonTypeChecker(dir: string): string | null {
  return withPythonToml(dir, (toml) => {
    const tool = toml.tool
    return isPlainObject(tool) && (Object.hasOwn(tool, 'mypy') || Object.hasOwn(tool, 'pyright'))
      ? '[tool.mypy] or [tool.pyright] is present'
      : null
  })
}

/** Fails when pytest or ruff is published as an extra instead of a dependency group. */
function pythonDependencyGroups(dir: string): string | null {
  return withPythonToml(dir, (toml) => {
    const project = toml.project
    const extras = isPlainObject(project) ? project['optional-dependencies'] : undefined
    if (!isPlainObject(extras)) {
      return null
    }
    const names = Object.values(extras).flatMap(reqNames)
    return names.some((n) => n === 'pytest' || n === 'ruff')
      ? 'project.optional-dependencies holds pytest or ruff'
      : null
  })
}

/** Fails when a project still carries a pre-commit config file. */
function pythonPreCommit(dir: string): string | null {
  return existsSync(join(dir, '.pre-commit-config.yaml'))
    ? '.pre-commit-config.yaml is present'
    : null
}

const NEXT_CONFIGS = ['ts', 'mts', 'cts', 'js', 'cjs', 'mjs'].map((ext) => `next.config.${ext}`)

/**
 * Whether the `turbopack: {...}` literal in `src`, or a `const turbopack = {...}` the config
 * names in shorthand, holds `root`; null when `turbopack` is given some other expression
 * (a call, a conditional), and false when the file never names it.
 */
function turbopackLiteralHasRoot(src: string): boolean | null {
  const toks = tokenize(src)
  const named = (i: number, text: string): boolean =>
    toks[i]?.kind === 'id' && toks[i]?.text === text
  const at = toks.findIndex(
    (_, i) =>
      named(i, 'turbopack') &&
      [':', '='].includes(toks[i + 1]?.text ?? '') &&
      toks[i + 2]?.text === '{',
  )
  if (at === -1) {
    return toks.some((_, i) => named(i, 'turbopack')) ? null : false
  }
  let depth = 0
  for (let i = at + 2; i < toks.length; i++) {
    const tok = toks[i]
    if (tok?.kind === 'punct' && Object.hasOwn(OPENERS, tok.text)) {
      depth += 1
    } else if (tok?.kind === 'punct' && CLOSERS.has(tok.text)) {
      depth -= 1
      if (depth === 0) {
        return false
      }
    } else if (
      depth === 1 &&
      named(i, 'root') &&
      [':', ',', '}'].includes(toks[i + 1]?.text ?? '')
    ) {
      return true
    }
  }
  return false
}

/**
 * Fails when a Next config, the project's or a workspace member's, does not set
 * `turbopack.root`. The root is an expression, which the static reader leaves out, so a
 * `turbopack` object it returns without one is settled by the literal in the file; when
 * the value is some other expression, or the config is unreadable, it is not judged.
 */
function nextTurbopackRoot(dir: string): string | null {
  const members = workspaceManifests(dir).map((manifest) => dirname(manifest))
  const missing = ['.', ...members].flatMap((member) => {
    const name = NEXT_CONFIGS.find((f) => existsSync(join(dir, member, f)))
    if (name === undefined) {
      return []
    }
    const path = join(dir, member, name)
    try {
      const src = readFileSync(path, 'utf8')
      const config = parseConfig(path, src)
      const turbopack = isPlainObject(config) ? config.turbopack : undefined
      const set =
        (isPlainObject(turbopack) && Object.hasOwn(turbopack, 'root')) ||
        turbopackLiteralHasRoot(src) !== false
      return set ? [] : [join(member, name)]
    } catch {
      return []
    }
  })
  return missing.length === 0 ? null : `${missing.join(', ')} does not set turbopack.root`
}

/** Fails when the checkout carries a Dependabot config; `repo-ops apply` owns version updates. */
function noDependabotConfig(dir: string): string | null {
  const found = ['dependabot.yml', 'dependabot.yaml'].find((f) =>
    existsSync(join(dir, '.github', f)),
  )
  return found === undefined ? null : `.github/${found} is present`
}

/** Checks that read the checkout's `.github/workflows`, which sit above any project. */
export const WORKFLOW_CHECKS: ReadonlySet<string> = new Set([
  'workflow-concurrency',
  'workflow-timeouts',
  'workflow-permissions',
  'workflow-action-pins',
  'workflow-no-macos',
  'workflow-persist-credentials',
  'next-cache-persisted',
])

/**
 * Checks that judge the whole checkout, so verify runs them once, not once per project.
 * `next-cache-persisted` is not among them: it governs each Next program.
 */
export const CHECKOUT_CHECKS: ReadonlySet<string> = new Set([
  ...[...WORKFLOW_CHECKS].filter((name) => name !== 'next-cache-persisted'),
  'changelog-unreleased',
  'no-dependabot-config',
  ...Object.keys(SUPPRESSION_CHECKS),
  ...Object.keys(TOOLCHAIN_CHECKS),
  ...Object.keys(PACKAGE_CHECKS),
  ...Object.keys(HOOK_CHECKS),
  ...Object.keys(AGENT_DOC_CHECKS),
  ...Object.keys(TODO_CHECKS),
  ...Object.keys(DOC_TIER_CHECKS),
  ...Object.keys(LIBRARY_CHECKS),
  ...Object.keys(REPO_TEXT_CHECKS),
  ...SHARED_SCRIPTS.map((name) => `shared-script-${name}`),
])

/**
 * Checks for rules no config value carries. Each returns why a project fails, or null when
 * it passes or the rule has nothing to govern there. `gate doctor` is the one reader of the gate.
 */
export const CHECKS: Record<string, ((dir: string) => string | null) | undefined> = {
  'go-test-race': viaDoctor('go-test-no-race', 'gate doctor reports go-test-no-race'),
  govulncheck: viaDoctor('go-no-govulncheck', 'gate doctor reports go-no-govulncheck'),
  'workflow-concurrency': workflowConcurrency,
  'turbo-cache-ignored': turboCacheIgnored,
  'workspace-turbo': workspaceTurbo,
  'python-type-checker': pythonTypeChecker,
  'python-dependency-groups': pythonDependencyGroups,
  'python-pre-commit': pythonPreCommit,
  'workflow-timeouts': workflowTimeouts,
  'workflow-permissions': workflowPermissions,
  'workflow-action-pins': workflowActionPins,
  'workflow-no-macos': workflowNoMacos,
  'workflow-persist-credentials': workflowPersistCredentials,
  'next-cache-persisted': nextCachePersisted,
  'next-turbopack-root': nextTurbopackRoot,
  'security-headers-hsts': securityHeadersHsts,
  'security-headers-csp': securityHeadersCsp,
  'security-headers-csp-dev': securityHeadersCspDev,
  'security-headers-pinning': securityHeadersPinning,
  'changelog-unreleased': changelogUnreleased,
  'no-dependabot-config': noDependabotConfig,
  ...SUPPRESSION_CHECKS,
  ...NEXT_CHECKS,
  ...TOOLCHAIN_CHECKS,
  ...PACKAGE_CHECKS,
  ...HOOK_CHECKS,
  ...AGENT_DOC_CHECKS,
  ...TODO_CHECKS,
  ...DOC_TIER_CHECKS,
  ...LIBRARY_CHECKS,
  ...REPO_TEXT_CHECKS,
  ...Object.fromEntries(
    SHARED_SCRIPTS.map((name) => [
      `shared-script-${name}`,
      (dir: string) => sharedScriptDrift(name, dir),
    ]),
  ),
}
