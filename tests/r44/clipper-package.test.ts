import { afterEach, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { inflateRawSync } from 'node:zlib'

const REPO = resolve(__dirname, '..', '..')
const { version } = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8')) as { version: string }
const roots: string[] = []

/** buildClipper rewrites out/extensions, so work on a copy and leave the shared folder to the R37 tests. */
function workspace() {
  const root = mkdtempSync(join(tmpdir(), 'glassnews-clipper-'))
  roots.push(root)
  mkdirSync(join(root, 'extensions'))
  cpSync(join(REPO, 'extensions/glassnews-clipper'), join(root, 'extensions/glassnews-clipper'), { recursive: true })
  cpSync(join(REPO, 'package.json'), join(root, 'package.json'))
  return root
}

function pack(root: string) {
  const script = `import { packClipper } from ${JSON.stringify(pathToFileURL(join(REPO, 'scripts/pack-clipper.mjs')).href)}
    console.log(JSON.stringify(packClipper(${JSON.stringify({ root, outDir: join(root, 'release') })})))`
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' })
  expect(run.status, run.stderr).toBe(0)
  return JSON.parse(run.stdout) as { ok: boolean; errors: string[]; packages: Array<{ path: string; files: number }> }
}

function unzip(path: string) {
  const zip = readFileSync(path)
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  const files = new Map<string, Buffer>()
  let at = zip.readUInt32LE(end + 16)
  for (let i = 0; i < zip.readUInt16LE(end + 10); i += 1) {
    const nameLength = zip.readUInt16LE(at + 28)
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength)
    const local = zip.readUInt32LE(at + 42)
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28)
    const data = zip.subarray(start, start + zip.readUInt32LE(at + 20))
    const raw = zip.readUInt16LE(at + 10) === 8 ? inflateRawSync(data) : data
    expect(raw.length, name).toBe(zip.readUInt32LE(at + 24))
    files.set(name, raw)
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32)
  }
  return files
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('R44 W5 clipper packages', () => {
  it('ships one loadable ZIP per browser with only the audited files', () => {
    const root = workspace()
    const result = pack(root)
    expect(result.errors).toEqual([])
    expect(result.packages.map((item) => item.path)).toEqual(['chromium', 'firefox']
      .map((target) => join(root, 'release', `glassnews-clipper-${target}-${version}.zip`)))

    for (const item of result.packages) {
      const files = unzip(item.path)
      expect([...files.keys()].sort()).toEqual([
        'LICENSE',
        ...['en', 'ja', 'ko', 'zh_CN'].map((locale) => `_locales/${locale}/messages.json`),
        'background.js', 'clip-builder.js', 'extract.js', 'manifest.json', 'popup.css', 'popup.html', 'popup.js',
      ])
      const manifest = JSON.parse(files.get('manifest.json')!.toString('utf8')) as { version: string; permissions: string[] }
      expect(manifest.version).toBe(version)
      expect([...manifest.permissions].sort()).toEqual(['activeTab', 'contextMenus', 'scripting', 'storage'])
      expect(files.get('LICENSE')!.toString('utf8')).toContain('MIT License')
      expect(files.get('popup.js')).toEqual(readFileSync(join(REPO, 'extensions/glassnews-clipper/src/popup.js')))
    }
  })

  it('writes nothing when a manifest asks for more or carries another version', () => {
    const root = workspace()
    const path = join(root, 'extensions/glassnews-clipper/src/manifest.firefox.json')
    const manifest = JSON.parse(readFileSync(path, 'utf8')) as { version: string; permissions: string[] }
    writeFileSync(path, JSON.stringify({ ...manifest, version: '9.9.9', permissions: [...manifest.permissions, 'cookies'] }))
    const result = pack(root)
    expect(result.ok).toBe(false)
    expect(result.packages).toEqual([])
    expect(result.errors.join('\n')).toContain('9.9.9')
    expect(result.errors.join('\n')).toContain('cookies')
  })
})
