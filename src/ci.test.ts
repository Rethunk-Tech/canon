import { afterAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  nextCachePersisted,
  workflowActionPins,
  workflowConcurrency,
  workflowNoMacos,
  workflowPermissions,
  workflowPersistCredentials,
  workflowTimeouts,
} from './ci.ts'

const dirs: string[] = []
afterAll(() => {
  for (const d of dirs) {
    rmSync(d, { recursive: true, force: true })
  }
})

function repoWith(workflow: string | null): string {
  const dir = mkdtempSync(join(tmpdir(), 'canon-ci-'))
  dirs.push(dir)
  if (workflow !== null) {
    mkdirSync(join(dir, '.github/workflows'), { recursive: true })
    writeFileSync(join(dir, '.github/workflows/ci.yml'), workflow)
  }
  Bun.spawnSync(['git', 'init', '-q', dir])
  Bun.spawnSync(['git', '-C', dir, 'add', '.'])
  return dir
}

const compliant = `on: [push, pull_request]
permissions:
  contents: read
concurrency:
  group: ci-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - run: true
  reuse:
    uses: ./.github/workflows/other.yml
`

describe('ci workflow floor checks', () => {
  test('a compliant workflow and a repository with none pass every check', () => {
    for (const dir of [repoWith(compliant), repoWith(null)]) {
      expect(workflowConcurrency(dir)).toBeNull()
      expect(workflowTimeouts(dir)).toBeNull()
      expect(workflowPermissions(dir)).toBeNull()
    }
  })

  test('concurrency without cancel-in-progress fails a push workflow only', () => {
    const body = (on: string, concurrency: string): string =>
      `on: ${on}\n${concurrency}jobs:\n  a:\n    runs-on: x\n    timeout-minutes: 1\n`
    expect(workflowConcurrency(repoWith(body('push', '')))).toContain('ci.yml')
    expect(
      workflowConcurrency(repoWith(body('pull_request', 'concurrency:\n  group: g\n'))),
    ).not.toBeNull()
    expect(workflowConcurrency(repoWith(body('workflow_dispatch', '')))).toBeNull()
    expect(
      workflowConcurrency(
        repoWith(
          body(
            '{ push: {} }',
            `concurrency:\n  group: g\n  cancel-in-progress: \${{ github.event_name == 'pull_request' }}\n`,
          ),
        ),
      ),
    ).toBeNull()
  })

  test('a tag-only push workflow uses cancel-in-progress false', () => {
    const body = (on: string, cancel: string): string =>
      `on: ${on}\nconcurrency:\n  group: g\n  cancel-in-progress: ${cancel}\njobs:\n  a:\n    runs-on: x\n    timeout-minutes: 1\n`
    expect(workflowConcurrency(repoWith(body('{ push: { tags: [v*] } }', 'false')))).toBeNull()
    expect(workflowConcurrency(repoWith(body('{ push: { tags: [v*] } }', 'true')))).not.toBeNull()
    expect(workflowConcurrency(repoWith(body('push', 'false')))).not.toBeNull()
    expect(
      workflowConcurrency(
        repoWith(body('{ push: { tags: [v*] } }', `\${{ !startsWith(github.ref, 'refs/tags/') }}`)),
      ),
    ).toBeNull()
  })

  test('a job without timeout-minutes fails unless it calls a reusable workflow', () => {
    const dir = repoWith(
      'on: push\njobs:\n  slow:\n    runs-on: x\n  reuse:\n    uses: o/r/.github/workflows/w.yml@v1\n',
    )
    const reason = workflowTimeouts(dir)
    expect(reason).toContain('ci.yml#slow')
    expect(reason).not.toContain('reuse')
  })

  test('permissions must be declared at the top level as contents read', () => {
    const jobs = 'jobs:\n  a:\n    runs-on: x\n    timeout-minutes: 1\n'
    expect(workflowPermissions(repoWith(`on: push\n${jobs}`))).not.toBeNull()
    expect(
      workflowPermissions(repoWith(`on: push\npermissions:\n  contents: write\n${jobs}`)),
    ).not.toBeNull()
    expect(
      workflowPermissions(
        repoWith('on: push\njobs:\n  a:\n    permissions:\n      contents: read\n'),
      ),
    ).not.toBeNull()
    expect(workflowPermissions(repoWith(`on: push\npermissions: read-all\n${jobs}`))).not.toBeNull()
    expect(
      workflowPermissions(repoWith(`on: push\npermissions:\n  contents: read\n${jobs}`)),
    ).toBeNull()
    expect(
      workflowPermissions(
        repoWith(
          `on: push\npermissions:\n  contents: read\n  issues: read\n  pull-requests: read\n${jobs}`,
        ),
      ),
    ).not.toBeNull()
  })

  test('a write scope at the workflow level is reported by name', () => {
    const dir = repoWith(
      'on: push\npermissions:\n  contents: read\n  id-token: write\n  pull-requests: write\njobs:\n  a:\n    runs-on: x\n    timeout-minutes: 1\n',
    )
    const reason = workflowPermissions(dir)
    expect(reason).toContain('id-token: write')
    expect(reason).toContain('pull-requests: write')
    expect(reason).toContain('move it to the job that needs it')
    expect(reason).not.toContain('contents: read;')
  })

  test('a write scope on the job that needs it passes', () => {
    const dir = repoWith(
      'on: push\npermissions:\n  contents: read\njobs:\n  a:\n    runs-on: x\n    timeout-minutes: 1\n    permissions:\n      contents: read\n      pull-requests: write\n',
    )
    expect(workflowPermissions(dir)).toBeNull()
  })

  test('an unparseable workflow is a finding, not a skip', () => {
    const dir = repoWith('on: [push\n  jobs: : :')
    expect(workflowActionPins(dir)).toContain('unparseable')
    expect(workflowPermissions(dir)).toContain('unparseable')
  })

  test('an empty permissions mapping complies, an absent one does not', () => {
    const body = (perms: string): string =>
      `on: workflow_dispatch\n${perms}jobs:\n  a:\n    runs-on: x\n    timeout-minutes: 1\n`
    expect(workflowPermissions(repoWith(body('permissions: {}\n')))).toBeNull()
    expect(workflowPermissions(repoWith(body('')))).not.toBeNull()
  })

  test('actions must be pinned to a full commit SHA, local and docker refs exempt', () => {
    const sha = 'a'.repeat(40)
    const steps = (...uses: string[]): string =>
      `on: push\njobs:\n  a:\n    runs-on: x\n    steps:\n${uses.map((u) => `      - uses: ${u}\n`).join('')}`
    expect(
      workflowActionPins(
        repoWith(steps(`actions/checkout@${sha} # v6`, './.github/actions/x', 'docker://alpine:3')),
      ),
    ).toBeNull()
    expect(workflowActionPins(repoWith(steps('actions/checkout@v6')))).toContain('a/1')
    expect(workflowActionPins(repoWith(steps(`actions/checkout@${sha.slice(1)}`)))).not.toBeNull()
    expect(
      workflowActionPins(
        repoWith('on: push\njobs:\n  r:\n    uses: o/r/.github/workflows/w.yml@main\n'),
      ),
    ).toContain('#r')
    expect(workflowActionPins(repoWith(null))).toBeNull()
  })

  test('macOS runners fail, including through a matrix; Windows passes', () => {
    const job = (runsOn: string, extra = ''): string =>
      `on: push\njobs:\n  a:\n    runs-on: ${runsOn}\n${extra}`
    expect(workflowNoMacos(repoWith(job('ubuntu-24.04-arm')))).toBeNull()
    expect(workflowNoMacos(repoWith(job('macos-latest')))).toContain('#a')
    expect(workflowNoMacos(repoWith(job('[self-hosted, windows-2022]')))).toBeNull()
    const matrix = job(
      ['$', '{{ matrix.os }}'].join(''),
      '    strategy:\n      matrix:\n        os: [ubuntu-latest, windows-latest, macos-14]\n',
    )
    expect(workflowNoMacos(repoWith(matrix))).toContain('macos-14')
  })

  test('checkout must set persist-credentials false', () => {
    const sha = 'a'.repeat(40)
    const body = (withBlock: string): string =>
      `on: push\njobs:\n  a:\n    runs-on: x\n    steps:\n      - uses: actions/checkout@${sha}\n${withBlock}`
    expect(
      workflowPersistCredentials(
        repoWith(body('        with:\n          persist-credentials: false\n')),
      ),
    ).toBeNull()
    expect(workflowPersistCredentials(repoWith(body('')))).toContain('#a/1')
    expect(
      workflowPersistCredentials(
        repoWith(body('        with:\n          persist-credentials: true\n')),
      ),
    ).not.toBeNull()
    expect(workflowPersistCredentials(repoWith(null))).toBeNull()
    expect(
      workflowPersistCredentials(
        repoWith('on: push\njobs:\n  a:\n    runs-on: x\n    steps:\n      - run: true\n'),
      ),
    ).toBeNull()
  })

  test('a Next program caches .next/cache in some workflow step', () => {
    const body = (path: string): string =>
      `on: push\njobs:\n  a:\n    runs-on: x\n    steps:\n      - uses: actions/cache@${'b'.repeat(40)}\n        with:\n          path: |\n            ${path}\n`
    expect(nextCachePersisted(repoWith(body('.next/cache')))).toBeNull()
    expect(nextCachePersisted(repoWith(body('node_modules')))).not.toBeNull()
    const action = `on: push\njobs:\n  a:\n    runs-on: x\n    steps:\n      - uses: Rethunk-Tech/gh-actions/setup-nextjs-bun@${'c'.repeat(40)}\n`
    expect(nextCachePersisted(repoWith(action))).toBeNull()
    expect(nextCachePersisted(repoWith(null))).toBeNull()
  })
})

test('GitHub-valid workflow YAML is not unparseable, including when git lists it off-disk', () => {
  const src = readFileSync(join(import.meta.dir, 'ci.fixtures', 'spellCheck.yaml'), 'utf8')
  const dir = mkdtempSync(join(tmpdir(), 'canon-ci-'))
  dirs.push(dir)
  mkdirSync(join(dir, '.github/workflows'), { recursive: true })
  writeFileSync(join(dir, '.github/workflows/spellCheck.yaml'), src)
  Bun.spawnSync(['git', 'init', '-q', dir])
  Bun.spawnSync(['git', '-C', dir, 'add', '.'])
  expect(workflowActionPins(dir) ?? '').not.toContain('unparseable')
  expect(workflowPermissions(dir) ?? '').not.toContain('unparseable')
  unlinkSync(join(dir, '.github/workflows/spellCheck.yaml'))
  expect(workflowActionPins(dir)).toBeNull()
  expect(workflowPermissions(dir)).toBeNull()
})
