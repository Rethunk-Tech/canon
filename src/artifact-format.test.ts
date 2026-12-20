import { afterAll, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TREE_ROOTS } from './tree.ts'

const ROOT = join(import.meta.dirname, '..')
const scratch = mkdtempSync(join(tmpdir(), 'canon-format-'))
afterAll(() => rmSync(scratch, { recursive: true, force: true }))

/** `text` as Biome formats it under canon's own artifact; stdin keeps the scanner off the tree. */
function biomeFormat(text: string): string {
  const run = Bun.spawnSync(
    [
      join(ROOT, 'node_modules', '.bin', 'biome'),
      'format',
      `--config-path=${join(ROOT, 'ts', '@biomejs')}`,
      '--stdin-file-path=artifact.jsonc',
    ],
    { cwd: ROOT, stdin: Buffer.from(text), stdout: 'pipe', stderr: 'pipe' },
  )
  expect(run.exitCode, run.stderr.toString()).toBe(0)
  return run.stdout.toString()
}

function resolveIn(name: string, files: Record<string, string>, artifact: string): string {
  const repo = join(scratch, name)
  mkdirSync(repo)
  for (const [path, body] of Object.entries(files)) {
    writeFileSync(join(repo, path), body)
  }
  Bun.spawnSync(['git', '-C', repo, 'init', '-q'])
  Bun.spawnSync(['git', '-C', repo, 'add', '.'])
  const run = Bun.spawnSync(
    ['bun', join(ROOT, 'src', 'cli.ts'), 'resolve', artifact, '--repo', repo],
    {
      stdout: 'pipe',
    },
  )
  expect(run.exitCode).toBe(0)
  return run.stdout.toString()
}

test('every JSON artifact in the tree is formatted as Biome formats it', () => {
  const unformatted = TREE_ROOTS.flatMap((root) =>
    [...new Bun.Glob('**/*.{json,jsonc}').scanSync({ cwd: join(ROOT, root), dot: true })].map(
      (path) => join(root, path),
    ),
  ).filter((path) => {
    const text = readFileSync(join(ROOT, path), 'utf8')
    return biomeFormat(text) !== text
  })
  expect(unformatted).toEqual([])
})

test('resolve prints a JSON artifact formatted and any other artifact as its own file', () => {
  const pkg = '{"name":"x","devDependencies":{"@biomejs/biome":"2"}}\n'
  const biome = resolveIn('ts', { 'package.json': pkg }, 'biome.jsonc')
  expect(biomeFormat(biome)).toBe(biome)

  const toml = resolveIn('py', { 'pyproject.toml': '[project]\nname = "x"\n' }, 'pyproject.toml')
  expect(toml).toBe(readFileSync(join(ROOT, 'python', 'pyproject', 'pyproject.toml'), 'utf8'))
  expect(() => Bun.TOML.parse(toml)).not.toThrow()

  const xml = resolveIn(
    'net',
    { 'x.csproj': '<Project Sdk="Microsoft.NET.Sdk" />\n' },
    'Directory.Build.targets',
  )
  expect(xml).toBe(readFileSync(join(ROOT, 'dotnet', 'build', 'Directory.Build.targets'), 'utf8'))
})

test('Biome artifacts extend nothing, so a consumer extends order cannot reset a rule', () => {
  const lintsImg = (order: string[]): boolean => {
    const repo = mkdtempSync(join(scratch, 'order-'))
    Bun.spawnSync(['git', 'init', '-q'], { cwd: repo })
    const paths = order.map((p) => join(ROOT, 'ts', p, '@biomejs', 'biome.jsonc'))
    writeFileSync(join(repo, 'biome.jsonc'), JSON.stringify({ extends: paths }))
    writeFileSync(join(repo, 'x.tsx'), 'export const X = () => <img src="a" alt="" />;\n')
    const run = Bun.spawnSync([join(ROOT, 'node_modules', '.bin', 'biome'), 'lint', 'x.tsx'], {
      cwd: repo,
      stdout: 'pipe',
      stderr: 'pipe',
    })
    return `${run.stdout}${run.stderr}`.includes('noImgElement')
  }
  expect(lintsImg(['', 'next', 'react'])).toBe(true)
  expect(lintsImg(['', 'react', 'next'])).toBe(true)
}, 30_000)
