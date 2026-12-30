#!/usr/bin/env node
/**
 * Deterministically sync and validate Scoop, Winget, and Homebrew manifests
 * against a verified GitHub Release SHA256SUMS.txt file.
 *
 * Usage:
 *   node scripts/sync-packaging-manifests.mjs --version 0.2.0 --sums path/to/SHA256SUMS.txt [--json]
 *   node scripts/sync-packaging-manifests.mjs --check [--version 0.2.0] [--sums path/to/SHA256SUMS.txt] [--json]
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const DEFAULT_ROOT = resolve(__dirname, '..')
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/
const SHA256_RE = /^[a-f0-9]{64}$/i

export const MANIFEST_PATHS = {
  scoop: 'packaging/manifests/scoop/glassnews.json',
  winget: 'packaging/manifests/winget/Lucy77m.GlassNews.yaml',
  homebrew: 'packaging/manifests/homebrew/glassnews.rb',
}

export function normalizeVersion(raw) {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim().replace(/^v/i, '')
  return SEMVER_RE.test(trimmed) ? trimmed : null
}

export function requiredArtifacts(version) {
  return {
    portable: `GlassNews-Portable-${version}-x64.exe`,
    setup: `GlassNews-Setup-${version}-x64.exe`,
    dmgArm64: `GlassNews-${version}-arm64.dmg`,
    dmgX64: `GlassNews-${version}-x64.dmg`,
  }
}

export function parseSha256Sums(content) {
  const entries = new Map()
  const errors = []
  const lines = content.replace(/\r\n/g, '\n').split('\n')
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim()
    if (!line || line.startsWith('#')) continue
    const match = line.match(/^(\S+)\s+\*?(.+?)$/)
    if (!match) {
      errors.push(`Invalid SHA256SUMS line ${i + 1}: ${line}`)
      continue
    }
    const [, rawHash, rawFile] = match
    const file = basename(rawFile.trim())
    if (!SHA256_RE.test(rawHash)) {
      errors.push(`Invalid SHA-256 digest for ${file} on line ${i + 1}: ${rawHash}`)
      continue
    }
    const hash = rawHash.toLowerCase()
    const existing = entries.get(file)
    if (existing && existing !== hash) {
      errors.push(`Conflicting SHA-256 entries for ${file}`)
      continue
    }
    entries.set(file, hash)
  }
  return { entries, errors }
}

export function renderScoopManifest(version, portableHash) {
  const portable = `GlassNews-Portable-${version}-x64.exe`
  const payload = {
    '##': 'Synced from verified GitHub Release SHA256SUMS.txt via scripts/sync-packaging-manifests.mjs; submit upstream only on explicit release instruction.',
    version,
    description: 'Desktop newspaper for live headlines, RSS and GitHub, with side-by-side coverage and clean reading.',
    homepage: 'https://github.com/Lucy77m/GlassNews',
    license: 'MIT',
    architecture: {
      '64bit': {
        url: `https://github.com/Lucy77m/GlassNews/releases/download/v${version}/${portable}`,
        hash: portableHash.toLowerCase(),
      },
    },
    bin: portable,
    shortcuts: [[portable, 'GlassNews']],
    checkver: {
      github: 'https://github.com/Lucy77m/GlassNews',
    },
    autoupdate: {
      architecture: {
        '64bit': {
          url: 'https://github.com/Lucy77m/GlassNews/releases/download/v$version/GlassNews-Portable-$version-x64.exe',
        },
      },
    },
  }
  return `${JSON.stringify(payload, null, 2)}\n`
}

export function renderWingetManifest(version, setupHash) {
  const setup = `GlassNews-Setup-${version}-x64.exe`
  return [
    '# Synced from verified GitHub Release SHA256SUMS.txt via scripts/sync-packaging-manifests.mjs.',
    '# When submitting to microsoft/winget-pkgs, split this draft into standard version / installer / defaultLocale manifests.',
    '# yaml-language-server: $schema=https://aka.ms/winget-manifest.installer.1.10.0.schema.json',
    'PackageIdentifier: Lucy77m.GlassNews',
    `PackageVersion: ${version}`,
    'PackageLocale: en-US',
    'Publisher: Lucy77m',
    'PublisherUrl: https://github.com/Lucy77m',
    'PublisherSupportUrl: https://github.com/Lucy77m/GlassNews/issues',
    'Author: Lucy77m',
    'PackageName: GlassNews',
    'PackageUrl: https://github.com/Lucy77m/GlassNews',
    'License: MIT',
    'LicenseUrl: https://github.com/Lucy77m/GlassNews/blob/main/LICENSE',
    'ShortDescription: Desktop newspaper for live headlines, RSS and GitHub, with side-by-side coverage and clean reading.',
    'Description: |-',
    '  GlassNews turns live headlines, RSS feeds and GitHub activity into a desktop newspaper.',
    '  It groups reports on the same event so you can compare coverage, opens clean article text,',
    '  translates for free, and keeps your highlights, notes and briefings on your computer.',
    '  No account is needed. AI analysis and MCP access are optional.',
    'Moniker: glassnews',
    'Tags:',
    '  - news',
    '  - rss',
    '  - trending',
    '  - reader',
    '  - news-reader',
    '  - electron',
    `ReleaseNotesUrl: https://github.com/Lucy77m/GlassNews/releases/tag/v${version}`,
    'Installers:',
    '  - Architecture: x64',
    '    InstallerType: nullsoft',
    `    InstallerUrl: https://github.com/Lucy77m/GlassNews/releases/download/v${version}/${setup}`,
    `    InstallerSha256: ${setupHash.toLowerCase()}`,
    '    Scope: user',
    '    InstallerSwitches:',
    '      Custom: /currentuser',
    'ManifestType: installer',
    'ManifestVersion: 1.10.0',
    '',
  ].join('\n')
}

export function renderHomebrewManifest(version, armHash, intelHash) {
  return [
    '# Synced from verified GitHub Release SHA256SUMS.txt via scripts/sync-packaging-manifests.mjs.',
    '# Builds are currently unsigned and not notarized; see docs/CODE_SIGNING.md before upstream submission.',
    'cask "glassnews" do',
    `  version "${version}"`,
    `  sha256 arm:   "${armHash.toLowerCase()}",`,
    `         intel: "${intelHash.toLowerCase()}"`,
    '',
    '  url "https://github.com/Lucy77m/GlassNews/releases/download/v#{version}/GlassNews-#{version}-#{Hardware::CPU.arm? ? "arm64" : "x64"}.dmg"',
    '  name "GlassNews"',
    '  desc "Desktop newspaper for live headlines, RSS and GitHub"',
    '  homepage "https://github.com/Lucy77m/GlassNews"',
    '',
    '  livecheck do',
    '    url :url',
    '    strategy :github_latest',
    '  end',
    '',
    '  app "GlassNews.app"',
    '',
    '  # Current desktop releases are unsigned and not notarized; see docs/CODE_SIGNING.md.',
    '  caveats <<~EOS',
    '    GlassNews #{version} is currently unsigned and not notarized.',
    '    On first launch you may need to run:',
    '      xattr -dr com.apple.quarantine /Applications/GlassNews.app',
    '  EOS',
    'end',
    '',
  ].join('\n')
}

function readNormalized(filePath) {
  return readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n')
}

function extractManifestState(rootDir) {
  const errors = []
  const paths = {
    scoop: resolve(rootDir, MANIFEST_PATHS.scoop),
    winget: resolve(rootDir, MANIFEST_PATHS.winget),
    homebrew: resolve(rootDir, MANIFEST_PATHS.homebrew),
  }

  for (const [name, p] of Object.entries(paths)) {
    if (!existsSync(p)) {
      errors.push(`Missing ${name} manifest: ${p}`)
    }
  }
  if (errors.length > 0) {
    return { errors, paths, raw: {}, parsed: null }
  }

  const raw = {
    scoop: readNormalized(paths.scoop),
    winget: readNormalized(paths.winget),
    homebrew: readNormalized(paths.homebrew),
  }

  for (const [name, content] of Object.entries(raw)) {
    if (content.includes('TO_BE_FILLED')) {
      errors.push(`${name} manifest still contains TO_BE_FILLED placeholder`)
    }
    if (content.includes('TEMPLATE ONLY')) {
      errors.push(`${name} manifest still contains TEMPLATE ONLY header`)
    }
  }

  let scoopVersion = null
  let scoopHash = null
  try {
    const scoopJson = JSON.parse(raw.scoop)
    scoopVersion = normalizeVersion(scoopJson.version)
    scoopHash = typeof scoopJson?.architecture?.['64bit']?.hash === 'string'
      ? scoopJson.architecture['64bit'].hash.trim().toLowerCase()
      : null
    if (!scoopVersion) errors.push('scoop manifest has invalid or missing version')
    if (!scoopHash || !SHA256_RE.test(scoopHash)) errors.push('scoop manifest has invalid or missing 64-hex SHA-256 hash')
  } catch (err) {
    errors.push(`scoop manifest is not valid JSON: ${err instanceof Error ? err.message : String(err)}`)
  }

  const wingetVersionMatch = raw.winget.match(/^PackageVersion:\s*(\S+)\s*$/m)
  const wingetHashMatch = raw.winget.match(/^\s*InstallerSha256:\s*(\S+)\s*$/m)
  const wingetVersion = wingetVersionMatch ? normalizeVersion(wingetVersionMatch[1]) : null
  const wingetHash = wingetHashMatch ? wingetHashMatch[1].trim().toLowerCase() : null
  if (!wingetVersion) errors.push('winget manifest has invalid or missing PackageVersion')
  if (!wingetHash || !SHA256_RE.test(wingetHash)) errors.push('winget manifest has invalid or missing InstallerSha256')

  const brewVersionMatch = raw.homebrew.match(/^\s*version\s+"([^"]+)"\s*$/m)
  const brewArmMatch = raw.homebrew.match(/arm:\s+"([^"]+)"/)
  const brewIntelMatch = raw.homebrew.match(/intel:\s+"([^"]+)"/)
  const brewVersion = brewVersionMatch ? normalizeVersion(brewVersionMatch[1]) : null
  const brewArm = brewArmMatch ? brewArmMatch[1].trim().toLowerCase() : null
  const brewIntel = brewIntelMatch ? brewIntelMatch[1].trim().toLowerCase() : null
  if (!brewVersion) errors.push('homebrew manifest has invalid or missing version')
  if (!brewArm || !SHA256_RE.test(brewArm)) errors.push('homebrew manifest has invalid or missing arm sha256')
  if (!brewIntel || !SHA256_RE.test(brewIntel)) errors.push('homebrew manifest has invalid or missing intel sha256')

  return {
    errors,
    paths,
    raw,
    parsed: {
      scoop: { version: scoopVersion, hash: scoopHash },
      winget: { version: wingetVersion, hash: wingetHash },
      homebrew: { version: brewVersion, arm: brewArm, intel: brewIntel },
    },
  }
}

function loadRequiredHashes(sumsPath, version) {
  const errors = []
  if (!existsSync(sumsPath)) {
    return { hashes: null, errors: [`SHA256SUMS file not found: ${sumsPath}`] }
  }
  const parsed = parseSha256Sums(readFileSync(sumsPath, 'utf8'))
  errors.push(...parsed.errors)
  const req = requiredArtifacts(version)
  const hashes = {
    portable: parsed.entries.get(req.portable) ?? null,
    setup: parsed.entries.get(req.setup) ?? null,
    dmgArm64: parsed.entries.get(req.dmgArm64) ?? null,
    dmgX64: parsed.entries.get(req.dmgX64) ?? null,
  }
  for (const [key, filename] of Object.entries(req)) {
    if (!hashes[key]) {
      errors.push(`Missing required artifact hash in SHA256SUMS: ${filename}`)
    }
  }
  return { hashes, errors }
}

export function runManifestCli(argv) {
  let versionArg = null
  let sumsArg = null
  let checkOnly = false
  let jsonOut = false
  let rootDir = DEFAULT_ROOT

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--check') {
      checkOnly = true
    } else if (arg === '--json') {
      jsonOut = true
    } else if (arg === '--version' && i + 1 < argv.length) {
      versionArg = argv[++i]
    } else if (arg === '--sums' && i + 1 < argv.length) {
      sumsArg = argv[++i]
    } else if (arg === '--root' && i + 1 < argv.length) {
      rootDir = resolve(argv[++i])
    } else {
      return {
        exitCode: 1,
        jsonOut,
        report: { ok: false, mode: checkOnly ? 'check' : 'sync', version: null, errors: [`Unknown or incomplete argument: ${arg}`], manifests: null },
      }
    }
  }

  const normalizedVersion = versionArg === null ? null : normalizeVersion(versionArg)
  if (versionArg !== null && !normalizedVersion) {
    return {
      exitCode: 1,
      jsonOut,
      report: { ok: false, mode: checkOnly ? 'check' : 'sync', version: null, errors: [`Invalid semver version: ${versionArg}`], manifests: null },
    }
  }

  if (!checkOnly) {
    const errors = []
    if (!normalizedVersion) errors.push('Sync mode requires --version <semver>')
    if (!sumsArg) errors.push('Sync mode requires --sums <path-to-SHA256SUMS.txt>')
    if (errors.length > 0) {
      return { exitCode: 1, jsonOut, report: { ok: false, mode: 'sync', version: normalizedVersion, errors, manifests: null } }
    }
    const resolvedSums = resolve(sumsArg)
    const { hashes, errors: sumErrors } = loadRequiredHashes(resolvedSums, normalizedVersion)
    if (sumErrors.length > 0 || !hashes) {
      return { exitCode: 1, jsonOut, report: { ok: false, mode: 'sync', version: normalizedVersion, errors: sumErrors, manifests: null } }
    }

    const scoopText = renderScoopManifest(normalizedVersion, hashes.portable)
    const wingetText = renderWingetManifest(normalizedVersion, hashes.setup)
    const homebrewText = renderHomebrewManifest(normalizedVersion, hashes.dmgArm64, hashes.dmgX64)

    writeFileSync(resolve(rootDir, MANIFEST_PATHS.scoop), scoopText, 'utf8')
    writeFileSync(resolve(rootDir, MANIFEST_PATHS.winget), wingetText, 'utf8')
    writeFileSync(resolve(rootDir, MANIFEST_PATHS.homebrew), homebrewText, 'utf8')

    return {
      exitCode: 0,
      jsonOut,
      report: {
        ok: true,
        mode: 'sync',
        version: normalizedVersion,
        errors: [],
        manifests: {
          scoop: { path: MANIFEST_PATHS.scoop, version: normalizedVersion, hash: hashes.portable },
          winget: { path: MANIFEST_PATHS.winget, version: normalizedVersion, hash: hashes.setup },
          homebrew: { path: MANIFEST_PATHS.homebrew, version: normalizedVersion, arm: hashes.dmgArm64, intel: hashes.dmgX64 },
        },
      },
    }
  }

  // --check mode
  const state = extractManifestState(rootDir)
  const errors = [...state.errors]
  const parsed = state.parsed

  let targetVersion = normalizedVersion
  if (parsed) {
    const versions = new Set([parsed.scoop.version, parsed.winget.version, parsed.homebrew.version].filter(Boolean))
    if (versions.size > 1) {
      errors.push(`Version mismatch across manifests: scoop=${parsed.scoop.version}, winget=${parsed.winget.version}, homebrew=${parsed.homebrew.version}`)
    }
    if (!targetVersion && versions.size === 1) {
      targetVersion = [...versions][0]
    }
    if (targetVersion) {
      if (parsed.scoop.version && parsed.scoop.version !== targetVersion) {
        errors.push(`scoop manifest version ${parsed.scoop.version} does not match expected ${targetVersion}`)
      }
      if (parsed.winget.version && parsed.winget.version !== targetVersion) {
        errors.push(`winget manifest version ${parsed.winget.version} does not match expected ${targetVersion}`)
      }
      if (parsed.homebrew.version && parsed.homebrew.version !== targetVersion) {
        errors.push(`homebrew manifest version ${parsed.homebrew.version} does not match expected ${targetVersion}`)
      }
    }
  }

  let expectedHashes = null
  if (sumsArg) {
    if (!targetVersion) {
      errors.push('Cannot verify against --sums without a valid version')
    } else {
      const loaded = loadRequiredHashes(resolve(sumsArg), targetVersion)
      errors.push(...loaded.errors)
      expectedHashes = loaded.hashes
    }
  }

  if (parsed && targetVersion && errors.length === 0) {
    const scoopExpectedHash = expectedHashes ? expectedHashes.portable : parsed.scoop.hash
    const wingetExpectedHash = expectedHashes ? expectedHashes.setup : parsed.winget.hash
    const brewArmExpected = expectedHashes ? expectedHashes.dmgArm64 : parsed.homebrew.arm
    const brewIntelExpected = expectedHashes ? expectedHashes.dmgX64 : parsed.homebrew.intel

    if (parsed.scoop.hash !== scoopExpectedHash) {
      errors.push(`scoop manifest hash mismatch: got ${parsed.scoop.hash}, expected ${scoopExpectedHash}`)
    }
    if (parsed.winget.hash !== wingetExpectedHash) {
      errors.push(`winget manifest hash mismatch: got ${parsed.winget.hash}, expected ${wingetExpectedHash}`)
    }
    if (parsed.homebrew.arm !== brewArmExpected) {
      errors.push(`homebrew arm sha256 mismatch: got ${parsed.homebrew.arm}, expected ${brewArmExpected}`)
    }
    if (parsed.homebrew.intel !== brewIntelExpected) {
      errors.push(`homebrew intel sha256 mismatch: got ${parsed.homebrew.intel}, expected ${brewIntelExpected}`)
    }

    if (state.raw.scoop !== renderScoopManifest(targetVersion, scoopExpectedHash)) {
      errors.push('scoop manifest content differs from deterministic template')
    }
    if (state.raw.winget !== renderWingetManifest(targetVersion, wingetExpectedHash)) {
      errors.push('winget manifest content differs from deterministic template')
    }
    if (state.raw.homebrew !== renderHomebrewManifest(targetVersion, brewArmExpected, brewIntelExpected)) {
      errors.push('homebrew manifest content differs from deterministic template')
    }
  }

  const ok = errors.length === 0
  return {
    exitCode: ok ? 0 : 1,
    jsonOut,
    report: {
      ok,
      mode: 'check',
      version: targetVersion,
      errors,
      manifests: parsed
        ? {
            scoop: { path: MANIFEST_PATHS.scoop, ...parsed.scoop },
            winget: { path: MANIFEST_PATHS.winget, ...parsed.winget },
            homebrew: { path: MANIFEST_PATHS.homebrew, ...parsed.homebrew },
          }
        : null,
    },
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = runManifestCli(process.argv.slice(2))
  if (result.jsonOut) {
    process.stdout.write(`${JSON.stringify(result.report, null, 2)}\n`)
  } else if (result.report.ok) {
    process.stdout.write(
      `packaging manifests ${result.report.mode} OK (v${result.report.version}): scoop, winget, homebrew\n`,
    )
  } else {
    process.stderr.write(`packaging manifests ${result.report.mode} FAILED:\n`)
    for (const err of result.report.errors) {
      process.stderr.write(`  - ${err}\n`)
    }
  }
  process.exit(result.exitCode)
}
