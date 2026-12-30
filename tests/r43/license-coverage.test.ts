import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

type Checked = { key: string; role: string; license: string }
type Review = {
  checked: Checked[]; nestedOnly: Checked[]; unknown: Checked[]; copyleft: Checked[]
  problems: Array<{ path: string; kind: string }>; private: string[]; reviewed: string[]; links: number
}
let root: string
let review: (root: string) => Review

const write = (path: string, text: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), text)
}
const add = (path: string, manifest: Record<string, unknown>) =>
  write(join(path, 'package.json'), JSON.stringify({ version: '1.0.0', license: 'MIT', ...manifest }))
const keys = (items: Checked[]) => items.map((item) => item.key).sort()

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'gn-r43-license-'))
  // @ts-expect-error A plain script without type declarations.
  review = (await import('../../scripts/check-r43-license-coverage.mjs')).review
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('R43-33 licences of nested packages', () => {
  it('finds scoped and nested versions and says who they belong to', () => {
    write('package.json', JSON.stringify({ dependencies: { app: '1' }, devDependencies: { tool: '1', '@scope/kit': '1' } }))
    add('node_modules/app', { name: 'app', dependencies: { shared: '2' } })
    add('node_modules/app/node_modules/shared', { name: 'shared', version: '2.0.0' })
    add('node_modules/shared', { name: 'shared' })
    add('node_modules/tool', { name: 'tool', dependencies: { shared: '1' } })
    add('node_modules/@scope/kit', { name: '@scope/kit' })
    add('node_modules/@scope/kit/node_modules/@other/part', { name: '@other/part', license: 'ISC' })
    add('node_modules/left', { name: 'left' })
    add('node_modules/inside', { name: 'inside', private: true, license: undefined })
    write('node_modules/.bin/tool', '')
    const result = review(root)
    expect(keys(result.checked)).toEqual(['@other/part@1.0.0', '@scope/kit@1.0.0', 'app@1.0.0', 'left@1.0.0', 'shared@1.0.0', 'shared@2.0.0', 'tool@1.0.0'])
    expect(keys(result.nestedOnly)).toEqual(['@other/part@1.0.0', 'shared@2.0.0'])
    const role = (key: string) => result.checked.find((item) => item.key === key)?.role
    expect([role('shared@2.0.0'), role('shared@1.0.0'), role('left@1.0.0')]).toEqual(['production', 'development', 'unreferenced'])
    expect(result.private).toEqual(['inside@1.0.0'])
    expect(result.problems).toEqual([])
  })

  it('counts a package once however many links lead to it, and survives a loop', () => {
    add('node_modules/.pnpm/a@1.0.0/node_modules/a', { name: 'a' })
    mkdirSync(join(root, 'node_modules/.pnpm/a@1.0.0/node_modules/a/node_modules'))
    symlinkSync(join(root, 'node_modules/.pnpm/a@1.0.0/node_modules/a'), join(root, 'node_modules/a'), 'junction')
    symlinkSync(join(root, 'node_modules/.pnpm/a@1.0.0/node_modules/a'), join(root, 'node_modules/.pnpm/a@1.0.0/node_modules/a/node_modules/a'), 'junction')
    const result = review(root)
    expect(keys(result.checked)).toEqual(['a@1.0.0'])
    expect(result.links).toBe(2)
  })

  it('says who a package belongs to when the project itself is reached through a link', () => {
    write('real/package.json', JSON.stringify({ dependencies: { app: '1' }, devDependencies: { tool: '1' } }))
    add('real/node_modules/app', { name: 'app' })
    add('real/node_modules/tool', { name: 'tool' })
    symlinkSync(join(root, 'real'), join(root, 'linked'), 'junction')
    const result = review(join(root, 'linked'))
    expect(result.checked.map((item) => [item.key, item.role]).sort()).toEqual([['app@1.0.0', 'production'], ['tool@1.0.0', 'development']])
  })

  it('reports what it could not read instead of skipping it', () => {
    mkdirSync(join(root, 'node_modules/empty'), { recursive: true })
    write('node_modules/broken/package.json', '{')
    write('node_modules/nameless/package.json', '{}')
    symlinkSync(join(root, 'gone'), join(root, 'node_modules/dangling'), 'junction')
    expect(review(root).problems.map((item) => item.kind).sort())
      .toEqual(['broken-link', 'missing-manifest', 'unnamed-manifest', 'unreadable-manifest'])
  })

  it('separates unknown, strong copyleft and reviewed licences', () => {
    add('node_modules/none', { name: 'none', license: undefined })
    add('node_modules/old', { name: 'old', license: undefined, licenses: [{ type: 'MIT' }, { type: 'ISC' }] })
    for (const [name, license] of [['gpl', 'GPL-3.0-only'], ['agpl', 'AGPL-3.0'], ['gplv2', 'GPLv2'], ['lgpl', 'LGPL-3.0'], ['mpl', 'MPL-2.0']]) {
      add('node_modules/' + name, { name, license })
    }
    add('node_modules/jszip', { name: 'jszip', version: '3.10.2', license: '(MIT OR GPL-3.0-or-later)' })
    add('node_modules/old/node_modules/jszip', { name: 'jszip', version: '3.9.0', license: '(MIT OR GPL-3.0-or-later)' })
    const result = review(root)
    expect(keys(result.unknown)).toEqual(['none@1.0.0'])
    expect(keys(result.copyleft)).toEqual(['agpl@1.0.0', 'gpl@1.0.0', 'gplv2@1.0.0', 'jszip@3.9.0'])
    expect(result.reviewed).toEqual(['jszip@3.10.2'])
    expect(result.checked.find((item) => item.key === 'old@1.0.0')?.license).toBe('MIT OR ISC')
  })
})
