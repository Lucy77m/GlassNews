import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { classifyPackedLicenseMetadata } from '../scripts/report-r11-resources.mjs'

const stencil = 'node_modules/@stencil/core/'
const jeep = 'node_modules/jeep-sqlite/'
const markerPaths = [
  'node_modules/@stencil/core/cli/package.json',
  'node_modules/@stencil/core/compiler/package.json',
  'node_modules/@stencil/core/dev-server/client/package.json',
  'node_modules/@stencil/core/dev-server/package.json',
  'node_modules/@stencil/core/internal/app-data/package.json',
  'node_modules/@stencil/core/internal/app-globals/package.json',
  'node_modules/@stencil/core/internal/client/package.json',
  'node_modules/@stencil/core/internal/hydrate/package.json',
  'node_modules/@stencil/core/internal/package.json',
  'node_modules/@stencil/core/internal/testing/package.json',
  'node_modules/@stencil/core/mock-doc/package.json',
  'node_modules/@stencil/core/screenshot/package.json',
  'node_modules/@stencil/core/sys/node/package.json',
  'node_modules/@stencil/core/testing/package.json',
  'node_modules/jeep-sqlite/loader/package.json',
]
const asJson = (value: unknown) => Buffer.from(JSON.stringify(value))

function candidate() {
  const parents = [stencil, jeep].flatMap((prefix) => [prefix + 'package.json', prefix + 'LICENSE'])
  const installed = new Map([...parents, ...markerPaths].map((path) => [path, readFileSync(path)]))
  const archive = new Map(installed)
  let lockfile = readFileSync('pnpm-lock.yaml', 'utf8')
  function read(inventory: Map<string, Buffer>, path: string) {
    const bytes = inventory.get(path)
    if (!bytes) throw new Error('Missing package bytes: ' + path)
    return bytes
  }
  function inspect() {
    const packed = [...archive.keys()].filter((path) => path.endsWith('/package.json')).map((path) => {
      const { name, version, license } = JSON.parse(read(archive, path).toString('utf8'))
      return { path, name, version, license }
    })
    return classifyPackedLicenseMetadata({
      packed, lockfile, readPackaged: (path: string) => read(archive, path),
      readInstalled: (path: string) => read(installed, path),
    })
  }
  return { archive, installed, inspect, changeLock: (edit: (current: string) => string) => { lockfile = edit(lockfile) } }
}

describe('R28 packed distribution license attribution', () => {
  it('attributes all 15 byte-exact known private manifests while preserving the raw audit rows', () => {
    const result = candidate().inspect()
    expect(result.unknown.map((row: { path: string }) => row.path)).toEqual(markerPaths)
    expect(result.resolvedUnknown.map((row: { path: string }) => row.path)).toEqual(markerPaths)
    expect(result.resolvedUnknown.every((row: { license: string }) => row.license === 'MIT')).toBe(true)
    expect(result.unresolvedUnknown).toEqual([])
  })

  it('keeps an unlicensed root or a non-audited nested package unclassified', () => {
    const { archive, installed, inspect } = candidate()
    const arbitrary = [
      'node_modules/new-root/package.json',
      stencil + 'new-marker/package.json',
      stencil + 'node_modules/@stencil/core/cli/package.json',
    ]
    for (const path of arbitrary) {
      const bytes = asJson({ name: '@stencil/core/cli', version: '4.45.6', private: true })
      archive.set(path, bytes)
      installed.set(path, bytes)
    }
    expect(inspect().unresolvedUnknown.map((row: { path: string }) => row.path)).toEqual(arbitrary)
  })

  it('rejects a changed packed marker even if the parsed JSON still matches', () => {
    const { archive, inspect } = candidate()
    const path = stencil + 'cli/package.json'
    archive.set(path, Buffer.concat([archive.get(path)!, Buffer.from('\n')]))
    expect(inspect().unresolvedUnknown.map((row: { path: string }) => row.path)).toEqual([path])
  })

  it('rejects a changed installed marker even when the packed hash is the expected one', () => {
    const { installed, inspect } = candidate()
    const path = jeep + 'loader/package.json'
    installed.set(path, Buffer.concat([installed.get(path)!, Buffer.from('\n')]))
    expect(inspect().unresolvedUnknown.map((row: { path: string }) => row.path)).toEqual([path])
  })

  it('rejects a changed parent license even if the installed and packed replacements agree', () => {
    const { archive, installed, inspect } = candidate()
    const path = jeep + 'LICENSE'
    const bytes = Buffer.concat([archive.get(path)!, Buffer.from('\n')])
    archive.set(path, bytes)
    installed.set(path, bytes)
    expect(inspect().unresolvedUnknown.map((row: { path: string }) => row.path)).toEqual([jeep + 'loader/package.json'])
  })

  it('rejects an absent bundled license, a wrong parent identity, and an unknown lock pin', () => {
    const missing = candidate()
    missing.archive.delete(stencil + 'LICENSE')
    expect(missing.inspect().unresolvedUnknown).toHaveLength(14)

    const wrong = candidate()
    const parent = jeep + 'package.json'
    const meta = JSON.parse(wrong.archive.get(parent)!.toString('utf8'))
    wrong.archive.set(parent, asJson({ ...meta, version: '2.8.1' }))
    expect(wrong.inspect().unresolvedUnknown.map((row: { path: string }) => row.path)).toEqual([jeep + 'loader/package.json'])

    const lock = candidate()
    lock.changeLock((text) => text.replace('  jeep-sqlite@2.8.0:\n', '  jeep-sqlite@2.8.1:\n').replace('  jeep-sqlite@2.8.0:\r\n', '  jeep-sqlite@2.8.1:\r\n'))
    expect(lock.inspect().unresolvedUnknown.map((row: { path: string }) => row.path)).toEqual([jeep + 'loader/package.json'])
  })

  it('rejects a changed tarball integrity even with the same parent name and version', () => {
    const data = candidate()
    data.changeLock((text) => {
      const known = 'sha512-FWNUP6OAmrUHwiW7H1xH5YUQ8tN2O4l4psT1sLd7DQtHd5PfrA1nvNdeKPNj+wQBtu7elJa8WoUibTytNTaaCg=='
      expect(text).toContain(known)
      return text.replace(known, known.replace('FWNU', 'AWNU'))
    })
    expect(data.inspect().unresolvedUnknown.map((row: { path: string }) => row.path)).toEqual([jeep + 'loader/package.json'])
  })
})
