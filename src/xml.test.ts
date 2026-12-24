import { describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { lintTree } from './lint.ts'
import { loadTree } from './tree.ts'
import { verifyRepo } from './verify.ts'
import { parseXml } from './xml.ts'

describe('parseXml', () => {
  test('reads an MSBuild file as nested properties', () => {
    const src = `<?xml version="1.0"?>
<Project Sdk="X">
  <!-- a comment -->
  <PropertyGroup><RestorePackagesWithLockFile>true</RestorePackagesWithLockFile></PropertyGroup>
  <ItemGroup><Reference Include="a"/><Reference Include="b"/></ItemGroup>
</Project>`
    expect(parseXml(src)).toEqual({
      Project: {
        '@Sdk': 'X',
        PropertyGroup: { RestorePackagesWithLockFile: 'true' },
        ItemGroup: { Reference: [{ '@Include': 'a' }, { '@Include': 'b' }] },
      },
    })
  })

  test('refuses what a real XML reader refuses', () => {
    for (const bad of [
      '<Project><!-- restores with --locked-mode --></Project>',
      '<Project><A></B></Project>',
      '<Project><A x=1/></Project>',
      '<Project>',
      '<A/><B/>',
      '<Project>a & b</Project>',
    ]) {
      expect(() => parseXml(bad)).toThrow()
    }
  })
})

describe('lint of shipped MSBuild files', () => {
  test('a .targets with a double hyphen in a comment is a finding', () => {
    const dir = mkdtempSync(join(tmpdir(), 'canon-test-'))
    try {
      mkdirSync(join(dir, 'dotnet', 'build'), { recursive: true })
      writeFileSync(join(dir, 'dotnet', 'build.md'), '---\nused-by: x/y\n---\n')
      writeFileSync(
        join(dir, 'dotnet', 'build', 'Directory.Build.targets'),
        '<Project><!-- --locked-mode --></Project>',
      )
      const messages = lintTree(loadTree(dir, ['dotnet'])).map((f) => f.message)
      expect(messages.some((m) => m.includes('not well-formed XML'))).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('verify of a .NET build file', () => {
  const real = loadTree(join(import.meta.dir, '..'), ['dotnet'])
  const found = (targets: string, props?: string, at = '.'): string[] => {
    const dir = mkdtempSync(join(tmpdir(), 'canon-test-'))
    try {
      mkdirSync(join(dir, at), { recursive: true })
      writeFileSync(join(dir, at, 'Directory.Build.targets'), targets)
      if (props !== undefined) {
        writeFileSync(join(dir, 'Directory.Build.props'), props)
      }
      Bun.spawnSync(['git', 'init', '-q', dir])
      Bun.spawnSync(['git', '-C', dir, 'add', '.'])
      return verifyRepo(join(dir, at), real, dir)
        .deviations.filter((d) => d.id === 'dotnet-build-00001')
        .map((d) => d.detail)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  test('the restore lock property is read from the repository XML', () => {
    const locked =
      '<Project><PropertyGroup><RestorePackagesWithLockFile>true</RestorePackagesWithLockFile></PropertyGroup></Project>'
    expect(found(locked)).toEqual([])
    expect(found('<Project/>')).toEqual(['not set'])
    expect(found('<Project/>', locked)).toEqual([])
    expect(found('<Project/>', locked, 'tests')).toEqual([])
    const group = '<PropertyGroup><LangVersion>latest</LangVersion></PropertyGroup>'
    expect(found(locked.replace('<Project>', `<Project>${group}`))).toEqual([])
    expect(found(locked.replace('<PropertyGroup>', '<PropertyGroup Condition="x">'))).toEqual([
      'not set',
    ])
  })
})
