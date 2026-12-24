import { createHash } from 'node:crypto'
import { deepStrictEqual, match } from 'node:assert/strict'
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

// These exact private entry-point manifests ship inside two MIT npm distributions.
// They are not independently published packages. Bind every attribution to the
// frozen tarball identity, original bundled license and reviewed marker bytes.
const knownOwners = [
  {
    name: '@stencil/core', version: '4.45.6',
    integrity: 'sha512-nmg+4zTPOc691c4+ZJvjuGBghGWLS98H23CtHWrry9tWWhCzXIsXnB3qwNB3Mr1xJcTDNiWitMclW7jxD7H1+g==',
    licenseHash: 'bc40e84d379da4988d8d9bc806eed129f12bbae61c67f54cd9816bd073f92688',
    markers: [
      ['cli', '4e39f6b6320e888f66a771447766cb0ecae2bdba1f901639c98934c5dbc8a7de'],
      ['compiler', 'af03399e1ca62212e6688acd931e02e19b7a3e7ec473c9b2c196146280073777'],
      ['dev-server/client', '6fb8601b817c57458b0cf41b333233ca2e1e53bedbd995a923405756ceb4e0bb'],
      ['dev-server', 'd0eebab522db2cfe382051e0cae5f27dc3ae2cc49faa0026542fc98b3585f5f9'],
      ['internal/app-data', '7030dcd9e2de0131c57c05013ed99da43678cc7e2bbd0254a40db2861062fc2b'],
      ['internal/app-globals', 'd296ace48edbe1d6c2c6d992ce6e36ffde473074588c28992bc853e140aaff28'],
      ['internal/client', 'f99f18b76c86aa020f57720cc36b78f9f6ebeaa9a0d4c43091006137ec9a8b8b'],
      ['internal/hydrate', '3f561ab914aa23dd3735267b2e9b5c81240fc5e3fd0337df0b50b3032f25c174'],
      ['internal', 'af3becfd7de5dc9ed020716aef6760fec50d0dd86a7c3d4c943885a25e791f63'],
      ['internal/testing', '646e1dcf16afb0b94dffff9be896b55d9614d4dc979db66c7a32e73630c84e1b'],
      ['mock-doc', '99cd4e480b5596c4b8ef3e94f1e84c19d6a2eda04efe442b40b21cf563b6e09c'],
      ['screenshot', '8ca3e9eef601220dc3be50b80a810fc18eb1f32ef0d9e5a9cd498daf0e3c4110'],
      ['sys/node', '8edec2675653397334c764321ef16bd9938224049b0fc2e929d870ca410c90cc'],
      ['testing', 'af6fed7949486427c0e5f98bf4d6450277c110896e21d99d731b00dfffd06448'],
    ],
  },
  {
    name: 'jeep-sqlite', version: '2.8.0',
    integrity: 'sha512-FWNUP6OAmrUHwiW7H1xH5YUQ8tN2O4l4psT1sLd7DQtHd5PfrA1nvNdeKPNj+wQBtu7elJa8WoUibTytNTaaCg==',
    licenseHash: '9ea8a12deea1b232d639881e35b0540f8678315ebcc27053a9d8359bd78ad040',
    markers: [
      ['loader', '81b346dca5c11c9327545d8e41f4fdb932fd652ef7d11c3abc8fdf95b3710f01'],
    ],
  },
]

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const licenseBoundaryFields = [
  'license', 'licenses', 'publishConfig', 'dependencies', 'devDependencies',
  'optionalDependencies', 'peerDependencies', 'peerDependenciesMeta', 'bundleDependencies', 'bundledDependencies',
]

function lockOwnsDistribution(lockfile, owner) {
  const lines = lockfile.split(/\r?\n/)
  const start = lines.indexOf('packages:')
  if (start === -1) return false
  const nextSection = lines.findIndex((line, index) => index > start && /^\S/.test(line))
  const packages = lines.slice(start + 1, nextSection === -1 ? undefined : nextSection)
  const identity = owner.name + '@' + owner.version
  const matches = packages.map((line, index) => (
    line === '  ' + identity + ':' || line === "  '" + identity + "':" ? index : -1
  )).filter((index) => index !== -1)
  return matches.length === 1 && packages[matches[0] + 1] === '    resolution: {integrity: ' + owner.integrity + '}'
}

export function classifyPackedLicenseMetadata({ packed, lockfile, readPackaged, readInstalled }) {
  const unknown = packed.filter((entry) => entry.name && !entry.license)
  const counts = new Map()
  for (const { path } of packed) counts.set(path, (counts.get(path) ?? 0) + 1)
  const byPath = new Map(unknown.map((entry) => [entry.path, entry]))
  const resolvedUnknown = []
  for (const owner of knownOwners) {
    const prefix = 'node_modules/' + owner.name + '/'
    const ownerPath = prefix + 'package.json'
    const licensePath = prefix + 'LICENSE'
    if (counts.get(ownerPath) !== 1 || !lockOwnsDistribution(lockfile, owner)) continue

    try {
      const packedOwner = JSON.parse(readPackaged(ownerPath))
      const installedOwner = JSON.parse(readInstalled(ownerPath))
      if (![packedOwner, installedOwner].every((entry) => (
        entry.name === owner.name && entry.version === owner.version && entry.license === 'MIT'
      ))) continue
      const bundledLicense = readPackaged(licensePath)
      if (!bundledLicense.equals(readInstalled(licensePath)) || sha256(bundledLicense) !== owner.licenseHash) continue
    } catch {
      // No evidence for this owner: leave its entries unresolved.
      continue
    }

    for (const [subpath, expectedHash] of owner.markers) {
      // A full ASAR path is required, never a name-only match or an ancestor
      // lookup across /node_modules boundaries.
      const path = prefix + subpath + '/package.json'
      const entry = byPath.get(path)
      const name = owner.name === 'jeep-sqlite' ? 'jeep-sqlite-loader' : owner.name + '/' + subpath
      const version = owner.name === 'jeep-sqlite' ? undefined : owner.version
      if (!entry || counts.get(path) !== 1 || entry.name !== name || entry.version !== version) continue
      try {
        const bytes = readPackaged(path)
        if (sha256(bytes) !== expectedHash || !bytes.equals(readInstalled(path))) continue
        const manifest = JSON.parse(bytes)
        if (manifest.private !== true || manifest.name !== name || manifest.version !== version ||
            licenseBoundaryFields.some((key) => Object.hasOwn(manifest, key))) continue
        resolvedUnknown.push({ path, owner: owner.name, version: owner.version, license: 'MIT', licensePath })
      } catch {
        // The record stays unknown even if a required byte read or parse fails.
      }
    }
  }
  const resolvedPaths = new Set(resolvedUnknown.map(({ path }) => path))
  return { unknown, resolvedUnknown, unresolvedUnknown: unknown.filter(({ path }) => !resolvedPaths.has(path)) }
}

async function main() {
  const require = createRequire(import.meta.url)
  const asar = require('@electron/asar')
  const root = process.argv[2] ?? 'release'
  const linux = process.argv.includes('--linux')
  const resources = join(root, linux ? 'linux-unpacked' : 'win-unpacked', 'resources')
  const archive = join(resources, 'app.asar')
  const archiveEntryPath = (p) => (process.platform === 'win32' ? p.replace(/\//g, '\\') : p)
  const extractFromArchive = (p) => asar.extractFile(archive, archiveEntryPath(p))
  const entries = asar.listPackage(archive).map(p => p.replaceAll('\\', '/').replace(/^\//, ''))
  const pkg = JSON.parse(readFileSync('package.json'))
  const direct = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).map(key => {
    const { name, version, license } = JSON.parse(readFileSync('node_modules/' + key + '/package.json'))
    return { name, version, license }
  })
  const packed = entries.filter(p => p.startsWith('node_modules/') && p.endsWith('/package.json')).map(path => {
    const { name, version, license } = JSON.parse(extractFromArchive(path))
    return { name, version, license, path }
  })
  const files = [
    'build/icon.ico', 'build/icon.png',
    ...['THIRD_PARTY_NOTICES.md', 'ui-sdk-core.txt', 'ui-sdk-react.txt', 'inter.txt', 'newsreader.txt', 'NotoSansSC-OFL.txt', 'NotoSerifSC-OFL.txt'].map(f => 'licenses/' + f),
  ]
  const sizes = Object.fromEntries(files.map(f => [f, statSync(join(resources, f)).size]))
  const fonts = entries.filter(p => p.endsWith('.woff2')).length
  const metadata = packed.filter(p => !p.name).map(p => p.path)
  const { unknown, resolvedUnknown, unresolvedUnknown } = classifyPackedLicenseMetadata({
    packed, lockfile: readFileSync('pnpm-lock.yaml', 'utf8'),
    readPackaged: extractFromArchive, readInstalled: readFileSync,
  })
  const hashBuffer = content => createHash('sha256').update(content).digest('hex')
  const checkCjkFont = (family, license) => {
    const cjkDir = 'node_modules/@fontsource-variable/' + family
    const cjkSubsets = readdirSync(cjkDir + '/files').filter(p => p.startsWith(family + '-') && p.endsWith('.woff2'))
      .map(p => hashBuffer(readFileSync(join(cjkDir, 'files', p)))).sort()
    const actualCjk = entries.filter(p => p.startsWith('out/renderer/assets/' + family + '-') && p.endsWith('.woff2'))
      .map(p => hashBuffer(extractFromArchive(p)))
    // Vite inlines small subsets in the generated CSS. Check both layouts by
    // exact font bytes; a filename match alone could accept a stale build.
    const cjkSet = new Set(cjkSubsets)
    const inlinedCjk = entries.filter(p => p.startsWith('out/renderer/assets/') && p.endsWith('.css'))
      .flatMap(p => [...extractFromArchive(p).toString().matchAll(/data:font\/woff2;base64,([A-Za-z0-9+/=]+)/g)])
      .map(m => hashBuffer(Buffer.from(m[1], 'base64'))).filter(hash => cjkSet.has(hash))
    const cjkPacked = [...actualCjk, ...inlinedCjk].sort()
    deepStrictEqual(cjkPacked, cjkSubsets, `Missing or altered ${family} WOFF2 subsets from the pinned package`)
    if (!cjkPacked.length) throw new Error(`No ${family} subsets packaged`)
    const ofl = readFileSync(join(resources, 'licenses', license))
    deepStrictEqual(ofl, readFileSync(join(cjkDir, 'LICENSE')))
    match(ofl.toString('utf8'), /SIL OPEN FONT LICENSE Version 1\.1/i)
    return cjkPacked.length
  }
  const cjkFonts = checkCjkFont('noto-sans-sc', 'NotoSansSC-OFL.txt')
  const serifFonts = checkCjkFont('noto-serif-sc', 'NotoSerifSC-OFL.txt')
  const summary = {
    direct: direct.length, packed: packed.length - metadata.length, unknown, resolvedUnknown, unresolvedUnknown,
    fonts, cjkFonts, serifFonts,
    licenses: [...new Set(packed.filter(p => p.name).map(p => p.license))],
  }
  console.log(summary)
  if (!fonts || Object.values(sizes).some(size => size <= 0) || (linux && unresolvedUnknown.length)) {
    throw new Error('Missing packaged fonts, resources or license metadata')
  }

  const hashes = linux
    ? await (await import('./verify-linux-resources.mjs')).verifyLinuxResources(root, pkg, entries, files)
    : Object.fromEntries(['Setup', 'Portable'].map(kind => {
        const path = join(root, 'GlassNews-' + kind + '-' + pkg.version + '-x64.exe')
        return [kind, createHash('sha256').update(readFileSync(path)).digest('hex')]
      }))
  const report = linux ? 'dependency-notices-linux.json' : 'dependency-notices-report.json'
  mkdirSync('artifacts/reports', { recursive: true })
  writeFileSync(join('artifacts/reports', report), JSON.stringify({ direct, packed, metadata, unknown, resolvedUnknown, unresolvedUnknown, fonts, cjkFonts, serifFonts, sizes, hashes }, null, 2))
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) await main()
