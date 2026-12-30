import { describe, expect, it } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const REPO_ROOT = resolve(__dirname, '..', '..')
const SCRIPT_PATH = resolve(REPO_ROOT, 'scripts', 'sync-packaging-manifests.mjs')

const V012_SUMS = [
  '0c18e2eb84dbf3e4db64ae44173e8041a1ec2d9243feeac1fed433c7e8c23409  GlassNews-Setup-0.1.2-x64.exe',
  'bc4826476b08a320a09d7c1e92a79a3b08484adae7f43775da6c3258d43e0d87  GlassNews-Portable-0.1.2-x64.exe',
  'e2d50675ad6c15824b51252fbbbaa5510dea5eb230882549f6cdbe3d3bad2559  GlassNews-0.1.2-arm64.dmg',
  '65ac3ec32384e26ab5a82c97d9b36833e41d96e44a99195e0c7cfde51ec165e0  GlassNews-0.1.2-x64.dmg',
].join('\n') + '\n'

function runScript(args: string[]) {
  return spawnSync(process.execPath, [SCRIPT_PATH, ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  })
}

function makeTempWorkspace() {
  const dir = mkdtempSync(join(tmpdir(), 'glassnews-manifests-'))
  cpSync(resolve(REPO_ROOT, 'packaging'), join(dir, 'packaging'), { recursive: true })
  return dir
}

describe('R33 W3 · sync-packaging-manifests.mjs', () => {
  it('validates the repository v0.2.0 manifests with --check --json and zero stale placeholders', () => {
    const out = execFileSync(process.execPath, [SCRIPT_PATH, '--check', '--json'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    })
    const report = JSON.parse(out) as {
      ok: boolean
      version: string
      errors: string[]
      manifests: { scoop: { hash: string }; winget: { hash: string }; homebrew: { arm: string; intel: string } }
    }
    expect(report.ok).toBe(true)
    expect(report.version).toBe('0.2.0')
    expect(report.errors).toEqual([])
    expect(report.manifests.scoop.hash).toBe('d7ab7e88077e91295fb6e2bb34a284827a355357ab931f0807969dab383cff00')
    expect(report.manifests.winget.hash).toBe('cae20aacebbe4bf44592450ef6af5c3d89ab35ae762bfdcf4cae11dec7edd3df')
    expect(report.manifests.homebrew.arm).toBe('7f0cbbea110bd6160cb240f3b25156dfc531bbfb897675401178d5396987ca5c')
    expect(report.manifests.homebrew.intel).toBe('c57aad6836db7c3dc64d5e3e10c1e66dfba94742390f9a21db83fa59f0df5e2a')

    for (const rel of [
      'packaging/manifests/scoop/glassnews.json',
      'packaging/manifests/winget/Lucy77m.GlassNews.yaml',
      'packaging/manifests/homebrew/glassnews.rb',
    ]) {
      const content = readFileSync(resolve(REPO_ROOT, rel), 'utf8')
      expect(content, rel).not.toContain('0.1.1')
      expect(content, rel).not.toContain('TO_BE_FILLED')
    }
  })

  it('deterministically syncs all three manifests from --version and --sums and passes --check', () => {
    const dir = makeTempWorkspace()
    try {
      const sumsPath = join(dir, 'SHA256SUMS.txt')
      const nextSums = [
        '1111111111111111111111111111111111111111111111111111111111111111  GlassNews-Setup-0.2.0-x64.exe',
        '2222222222222222222222222222222222222222222222222222222222222222  GlassNews-Portable-0.2.0-x64.exe',
        '3333333333333333333333333333333333333333333333333333333333333333  GlassNews-0.2.0-arm64.dmg',
        '4444444444444444444444444444444444444444444444444444444444444444  GlassNews-0.2.0-x64.dmg',
      ].join('\n') + '\n'
      writeFileSync(sumsPath, nextSums, 'utf8')

      const syncRes = runScript(['--root', dir, '--version', 'v0.2.0', '--sums', sumsPath, '--json'])
      expect(syncRes.status, syncRes.stderr).toBe(0)
      const syncJson = JSON.parse(syncRes.stdout) as { ok: boolean; version: string }
      expect(syncJson.ok).toBe(true)
      expect(syncJson.version).toBe('0.2.0')

      const scoop = JSON.parse(readFileSync(join(dir, 'packaging/manifests/scoop/glassnews.json'), 'utf8')) as {
        version: string
        bin: string
        architecture: { '64bit': { url: string; hash: string } }
      }
      expect(scoop.version).toBe('0.2.0')
      expect(scoop.bin).toBe('GlassNews-Portable-0.2.0-x64.exe')
      expect(scoop.architecture['64bit'].hash).toBe('2'.repeat(64))

      const winget = readFileSync(join(dir, 'packaging/manifests/winget/Lucy77m.GlassNews.yaml'), 'utf8')
      expect(winget).toContain('PackageVersion: 0.2.0')
      expect(winget).toContain(`InstallerSha256: ${'1'.repeat(64)}`)
      expect(winget).toContain('GlassNews-Setup-0.2.0-x64.exe')

      const brew = readFileSync(join(dir, 'packaging/manifests/homebrew/glassnews.rb'), 'utf8')
      expect(brew).toContain('version "0.2.0"')
      expect(brew).toContain(`arm:   "${'3'.repeat(64)}"`)
      expect(brew).toContain(`intel: "${'4'.repeat(64)}"`)

      const checkRes = runScript(['--root', dir, '--version', '0.2.0', '--sums', sumsPath, '--check', '--json'])
      expect(checkRes.status, checkRes.stderr).toBe(0)
      expect(JSON.parse(checkRes.stdout).ok).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('rejects tampered manifest hash or version drift in --check mode', () => {
    const dir = makeTempWorkspace()
    try {
      const sumsPath = join(dir, 'SHA256SUMS.txt')
      writeFileSync(sumsPath, V012_SUMS, 'utf8')
      expect(runScript(['--root', dir, '--version', '0.1.2', '--sums', sumsPath]).status).toBe(0)

      const scoopPath = join(dir, 'packaging/manifests/scoop/glassnews.json')
      const tampered = readFileSync(scoopPath, 'utf8').replace(
        'bc4826476b08a320a09d7c1e92a79a3b08484adae7f43775da6c3258d43e0d87',
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      )
      writeFileSync(scoopPath, tampered, 'utf8')

      const checkAgainstSums = runScript(['--root', dir, '--version', '0.1.2', '--sums', sumsPath, '--check', '--json'])
      expect(checkAgainstSums.status).not.toBe(0)
      const report = JSON.parse(checkAgainstSums.stdout) as { ok: boolean; errors: string[] }
      expect(report.ok).toBe(false)
      expect(report.errors.some((e) => e.toLowerCase().includes('scoop'))).toBe(true)

      const wingetPath = join(dir, 'packaging/manifests/winget/Lucy77m.GlassNews.yaml')
      writeFileSync(wingetPath, readFileSync(wingetPath, 'utf8').replace('PackageVersion: 0.1.2', 'PackageVersion: 0.1.1'), 'utf8')
      const checkStandalone = runScript(['--root', dir, '--check', '--json'])
      expect(checkStandalone.status).not.toBe(0)
      expect(JSON.parse(checkStandalone.stdout).ok).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('rejects missing artifact hashes or malformed SHA-256 entries in --sums', () => {
    const dir = makeTempWorkspace()
    try {
      const missingSums = join(dir, 'missing.txt')
      writeFileSync(
        missingSums,
        '0c18e2eb84dbf3e4db64ae44173e8041a1ec2d9243feeac1fed433c7e8c23409  GlassNews-Setup-0.1.2-x64.exe\n',
        'utf8',
      )
      const resMissing = runScript(['--root', dir, '--version', '0.1.2', '--sums', missingSums, '--json'])
      expect(resMissing.status).not.toBe(0)
      expect(JSON.parse(resMissing.stdout).ok).toBe(false)

      const badHashSums = join(dir, 'bad-hash.txt')
      writeFileSync(
        badHashSums,
        V012_SUMS.replace('0c18e2eb84dbf3e4db64ae44173e8041a1ec2d9243feeac1fed433c7e8c23409', 'TO_BE_FILLED'),
        'utf8',
      )
      const resBad = runScript(['--root', dir, '--version', '0.1.2', '--sums', badHashSums, '--json'])
      expect(resBad.status).not.toBe(0)
      expect(JSON.parse(resBad.stdout).ok).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
