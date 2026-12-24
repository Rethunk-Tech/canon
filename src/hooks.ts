import { holding, LEFTHOOK, parseData, scriptsOf } from './commands.ts'
import { languageManifests } from './detect.ts'
import { isPlainObject } from './jsonc.ts'
import { ownFiles, read } from './tracked.ts'

const MANIFEST = /(?:^|\/)package\.json$/u
const SPACES = /\s+/u
const DOT_SLASH = /^\.\//u
const GITLEAKS = /\bgitleaks\b/u
const COMMENT_LINE = /^\s*#.*$/gmu

const STAGED_SCAN = /\bgitleaks\b.*--staged\b/u
/** `gate` as a command, or the package script or make target that wraps it. */
const GATE =
  /(?:^|[\s;&|(/])gate(?=$|[\s;&|)])|\b(?:bun|npm|pnpm|yarn)(?: run)? (?:ci|prepush|pre-push)\b/mu

function lefthook(dir: string): { file: string; config: Record<string, unknown> } | null {
  const file = ownFiles(dir).find((f) => LEFTHOOK.test(f))
  if (file === undefined) {
    return null
  }
  const config = parseData(file, read(dir, file))
  return { file, config: isPlainObject(config) ? config : {} }
}

/** What a hook runs: each job's command, with the text of any tracked script it names. */
function hookText(dir: string, hook: unknown, name: string): string {
  const files = ownFiles(dir)
  const commands = holding(hook, 'run').map((j) => String(j.run))
  // lefthook runs a `script:` job from `.lefthook/<hook>/`.
  const scripts = holding(hook, 'script').map((j) => `.lefthook/${name}/${String(j.script)}`)
  const named = [...commands, ...scripts]
    .flatMap((run) => run.split(SPACES))
    .map((word) => word.replace(DOT_SLASH, ''))
    .filter((word) => files.includes(word))
  return [...commands, ...[...scripts, ...named].map((f) => read(dir, f))].join('\n')
}

/** Fails when the hook holds no job matching `want`; a config that pulls in another is not judged. */
function hookRuns(dir: string, hook: string, want: (text: string) => boolean, what: string) {
  const found = lefthook(dir)
  if (found === null) {
    // A checkout with no language manifest is not a project the hook floor applies to.
    if (languageManifests(dir).size === 0 && !ownFiles(dir).some((f) => MANIFEST.test(f))) {
      return null
    }
    return `no lefthook config, so ${hook} has no ${what}; add lefthook.yml`
  }
  const { file, config } = found
  if (config.extends !== undefined || config.remotes !== undefined) {
    return null
  }
  return want(hookText(dir, config[hook], hook))
    ? null
    : `${file}: ${hook} has no ${what}; add the job`
}

function stagedScan(dir: string): string | null {
  return hookRuns(
    dir,
    'pre-commit',
    (text) => STAGED_SCAN.test(text),
    'staged gitleaks scan (`gitleaks git --pre-commit --staged`)',
  )
}

function prePushGate(dir: string): string | null {
  const wrapsGate = (name: string): boolean => GATE.test(scriptsOf(dir, 'package.json')[name] ?? '')
  return hookRuns(
    dir,
    'pre-push',
    (text) =>
      GATE.test(text) ||
      [...text.matchAll(/\b(?:bun|npm|pnpm|yarn)(?: run)? ([\w:-]+)/gu)].some((m) =>
        wrapsGate(m[1] ?? ''),
      ),
    'gate job (`gate`)',
  )
}

/** Fails when the hooks run gitleaks and the checkout has no config of its own for it. */
function gitleaksConfig(dir: string): string | null {
  const found = lefthook(dir)
  return found !== null &&
    GITLEAKS.test(read(dir, found.file).replace(COMMENT_LINE, '')) &&
    !ownFiles(dir).includes('.gitleaks.toml')
    ? `${found.file} runs gitleaks and no .gitleaks.toml is tracked; add canon's gitleaks/.gitleaks.toml`
    : null
}

export const HOOK_CHECKS: Record<string, (dir: string) => string | null> = {
  'hooks-staged-scan': stagedScan,
  'hooks-pre-push-gate': prePushGate,
  'gitleaks-config': gitleaksConfig,
}
