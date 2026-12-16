import { createHash } from 'node:crypto'
import { deepStrictEqual, match } from 'node:assert/strict'
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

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
  ...['THIRD_PARTY_NOTICES.md', 'ui-sdk-core.txt', 'ui-sdk-react.txt', 'inter.txt', 'newsreader.txt', 'NotoSansSC-OFL.txt'].map(f => 'licenses/' + f),
]
const sizes = Object.fromEntries(files.map(f => [f, statSync(join(resources, f)).size]))
const fonts = entries.filter(p => p.endsWith('.woff2')).length
const metadata = packed.filter(p => !p.name).map(p => p.path)
const unknown = packed.filter(p => p.name && !p.license)
const cjkDir = 'node_modules/@fontsource-variable/noto-sans-sc'
const hashBuffer = content => createHash('sha256').update(content).digest('hex')
const cjkSubsets = readdirSync(cjkDir + '/files').filter(p => p.startsWith('noto-sans-sc-') && p.endsWith('.woff2'))
  .map(p => hashBuffer(readFileSync(join(cjkDir, 'files', p)))).sort()
const actualCjk = entries.filter(p => p.startsWith('out/renderer/assets/noto-sans-sc-') && p.endsWith('.woff2'))
  .map(p => hashBuffer(extractFromArchive(p)))
// Vite inlines small subsets in the generated CSS. Check both layouts by
// exact font bytes; a filename match alone could accept a stale build.
const cjkSet = new Set(cjkSubsets)
const inlinedCjk = entries.filter(p => p.startsWith('out/renderer/assets/') && p.endsWith('.css'))
  .flatMap(p => [...extractFromArchive(p).toString().matchAll(/data:font\/woff2;base64,([A-Za-z0-9+/=]+)/g)])
  .map(m => hashBuffer(Buffer.from(m[1], 'base64'))).filter(hash => cjkSet.has(hash))
const cjkPacked = [...actualCjk, ...inlinedCjk].sort()
deepStrictEqual(cjkPacked, cjkSubsets, 'Missing or altered Noto Sans SC WOFF2 subsets from the pinned package')
if (!cjkPacked.length) throw new Error('No Noto Sans SC subsets packaged')
const ofl = readFileSync(join(resources, 'licenses/NotoSansSC-OFL.txt'))
deepStrictEqual(ofl, readFileSync(join(cjkDir, 'LICENSE')))
match(ofl.toString('utf8'), /SIL OPEN FONT LICENSE Version 1\.1/i)
const summary = {
  direct: direct.length, packed: packed.length - metadata.length, unknown, fonts, cjkFonts: cjkPacked.length,
  licenses: [...new Set(packed.filter(p => p.name).map(p => p.license))],
}
console.log(summary)
if (!fonts || Object.values(sizes).some(size => size <= 0) || (linux && unknown.length)) {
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
writeFileSync(join('artifacts/reports', report), JSON.stringify({ direct, packed, metadata, unknown, fonts, cjkFonts: cjkPacked.length, sizes, hashes }, null, 2))
