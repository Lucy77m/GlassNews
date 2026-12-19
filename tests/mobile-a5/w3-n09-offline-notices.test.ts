import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { mobileOfflineNotices, noticeAssets } from '../../scripts/mobile-notices/assets.mjs'
import { checkNativeGraph, checkWebLicenseJson, expectedWebGrants } from '../../scripts/mobile-notices/archive-inputs.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

function field(id: number, value: string | Buffer) {
  const buf = typeof value === 'string' ? Buffer.from(value) : value
  const pre: number[] = [id * 8 + 2]
  let len = buf.length
  while (len >= 128) { pre.push((len % 128) + 128); len = Math.floor(len / 128) }
  return Buffer.concat([Buffer.from([...pre, len]), buf])
}

function library(group: string, name: string, version: string, binary?: Buffer) {
  const id = field(1, Buffer.concat([field(1,group),field(2,name),field(5,version)]))
  return field(1, binary ? Buffer.concat([id, field(2,field(1,binary))]) : id)
}

describe('N09: offline Android notices, renderer materials and native archive provenance', () => {
  it('emits the real root notice, package font copyrights and publisher grants as unmodified static bytes', () => {
    const out = new Map<string, Uint8Array>()
    const hook = mobileOfflineNotices(root).generateBundle as unknown as (this: unknown) => void
    hook.call({emitFile: (x: {fileName: string; source: Uint8Array}) => out.set(x.fileName,x.source)})
    for (const [url, source] of [
      ['THIRD_PARTY_NOTICES.md','THIRD_PARTY_NOTICES.md'], ['LICENSE','LICENSE'],
      ['Inter-OFL.txt','node_modules/@fontsource/inter/LICENSE'],
      ['Newsreader-OFL.txt','node_modules/@fontsource/newsreader/LICENSE'],
      ['Sqlcipher-Android-LICENSE.txt','mobile/legal/Sqlcipher-Android-LICENSE.txt'],
      ['Sqlcipher-Core-LICENSE.txt','mobile/legal/Sqlcipher-Core-LICENSE.txt'],
      ['Apache-2.0.txt','mobile/legal/Apache-2.0.txt'],
      ['capacitor-community-sqlite-MIT.txt','node_modules/@capacitor-community/sqlite/LICENSE'],
    ]) expect(out.get('licenses/'+url)).toEqual(readFileSync(resolve(root,source)))
    expect(out.size).toBe(noticeAssets(root).size)
    const a = Buffer.from(out.get('licenses/Inter-OFL.txt')!).toString()
    const b = Buffer.from(out.get('licenses/Newsreader-OFL.txt')!).toString()
    expect(a).toContain('The Inter Project Authors')
    expect(b).toContain('The Newsreader Project Authors')
    expect(a).not.toBe(b)
  })

  it('accepts reviewed Maven components and BOMs, but not an unreviewed binary, coordinate or truncated metadata', () => {
    const a = Buffer.alloc(32, 17)
    const graph = (artifact='library', hash=a) => Buffer.concat([
      library('example','platform','1'),library('example',artifact,'3',hash),
    ])
    const inventory = 'example:library:3 | '+a.toString('hex')+' | Apache-2.0\nexample:platform:1 | - | MIT'
    expect(checkNativeGraph(graph(),inventory)).toBe(2)
    expect(() => checkNativeGraph(graph('unreviewed'),inventory)).toThrow()
    expect(() => checkNativeGraph(graph('library',Buffer.alloc(32,18)),inventory)).toThrow()
    expect(() => checkNativeGraph(graph().subarray(0,-1),inventory)).toThrow()
  })

  it('rejects a missing, disallowed or empty web grant, not just the presence of a JSON filename', () => {
    const bundled = expectedWebGrants()
    const asBytes = (value: unknown) => Buffer.from(JSON.stringify(value))
    expect(checkWebLicenseJson(asBytes(bundled))).toBe(17)
    expect(() => checkWebLicenseJson(asBytes(bundled.filter(r => r.name !== 'lucide-react')))).toThrow()
    expect(() => checkWebLicenseJson(asBytes(bundled.map(r => r.name === 'scheduler' ? bundled[0] : r)))).toThrow()
    expect(() => checkWebLicenseJson(asBytes([{...bundled[0],identifier:'unreviewed'},...bundled.slice(1)]))).toThrow()
    expect(() => checkWebLicenseJson(asBytes([{...bundled[0],text:bundled[0].text+' changed'},...bundled.slice(1)]))).toThrow()
    expect(() => checkWebLicenseJson(asBytes([{...bundled[0],text:''},...bundled.slice(1)]))).toThrow()
  })
})
