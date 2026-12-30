#!/usr/bin/env node
/**
 * R43 W7 · 依赖许可补充核对（只读，不写任何文件）。
 *
 * `check-licenses.mjs` 只看顶层和 .pnpm。hoisted 布局会把第二个版本放在包自己的 node_modules 里，那里它看不到。
 * 本脚本按真实目录走完整棵树，按 包名@版本 去重，列出差额属于谁、是否随应用分发、读不出来的清单和待核对的许可。
 *
 * 用法：node scripts/check-r43-license-coverage.mjs [--root=<目录>] [--list]
 * 退出码：0 = 没有未知、强著佐权或读不出来的包，1 = 有。
 */
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'

const COPYLEFT = /\b(AGPL|GPL|SSPL|CPAL|EUPL|OSL)(?:v?\d|-|\b)/i

function licenseOf(manifest) {
  const text = (value) => (typeof value === 'object' && value ? value.type : value)
  const listed = Array.isArray(manifest.licenses) ? manifest.licenses : Array.isArray(manifest.license) ? manifest.license : [manifest.license]
  return listed.map(text).filter((value) => typeof value === 'string' && value.trim()).join(' OR ')
}

/** Every package folder below a node_modules folder. Links are followed once, by the folder they lead to. */
export function scanInstalled(projectRoot) {
  // Package folders are compared by real path, and the project may sit behind a link (macOS /var, junctions).
  const root = realpathSync(projectRoot)
  const packages = new Map()
  const problems = []
  const visited = new Set()
  let links = 0

  const read = (folder, depth) => {
    const path = join(folder, 'package.json')
    if (!existsSync(path)) {
      problems.push({ path: relative(root, folder), kind: 'missing-manifest' })
      return
    }
    let manifest
    try {
      manifest = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
    } catch (error) {
      problems.push({ path: relative(root, folder), kind: 'unreadable-manifest', detail: error.message })
      return
    }
    if (!manifest?.name) {
      problems.push({ path: relative(root, folder), kind: 'unnamed-manifest' })
      return
    }
    const key = `${manifest.name}@${manifest.version ?? '0.0.0'}`
    const known = packages.get(key)
    if (known) {
      known.paths.push(relative(root, folder))
      known.depth = Math.min(known.depth, depth)
    } else {
      packages.set(key, {
        key, name: manifest.name, license: licenseOf(manifest), private: Boolean(manifest.private),
        depth, paths: [relative(root, folder)], manifest,
      })
    }
  }

  const visit = (folder, depth, isLink) => {
    let real
    try {
      real = realpathSync(folder)
    } catch (error) {
      problems.push({ path: relative(root, folder), kind: 'broken-link', detail: error.code })
      return
    }
    if (isLink) links += 1
    if (visited.has(real)) return
    visited.add(real)
    read(real, depth)
    walk(join(real, 'node_modules'), depth + 1)
  }

  const walk = (modules, depth) => {
    if (!existsSync(modules)) return
    let entries
    try {
      entries = readdirSync(modules, { withFileTypes: true })
    } catch (error) {
      problems.push({ path: relative(root, modules), kind: 'unreadable-folder', detail: error.code })
      return
    }
    for (const entry of entries) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue
      const folder = join(modules, entry.name)
      if (entry.name === '.pnpm') {
        for (const store of readdirSync(folder, { withFileTypes: true })) if (store.isDirectory()) walk(join(folder, store.name, 'node_modules'), depth)
      } else if (entry.name.startsWith('@')) {
        for (const scoped of readdirSync(folder, { withFileTypes: true })) {
          if (scoped.isDirectory() || scoped.isSymbolicLink()) visit(join(folder, scoped.name), depth, scoped.isSymbolicLink())
        }
      } else if (!entry.name.startsWith('.')) visit(folder, depth, entry.isSymbolicLink())
    }
  }

  walk(join(root, 'node_modules'), 1)
  return { packages: [...packages.values()], problems, links }
}

/** Follows declared dependencies the way Node finds them, so a nested version is credited to who really gets it. */
export function classify(root, packages) {
  const byPath = new Map(packages.flatMap((item) => item.paths.map((path) => [path, item])))
  const manifest = existsSync(join(root, 'package.json')) ? JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) : {}
  const find = (from, name) => {
    for (let folder = from; ; folder = dirname(folder)) {
      const hit = byPath.get(join(folder === '.' ? '' : folder, 'node_modules', name))
      if (hit) return { item: hit, path: join(folder === '.' ? '' : folder, 'node_modules', name) }
      if (folder === '.') return undefined
    }
  }
  const reach = (names) => {
    const reached = new Set()
    const seen = new Set()
    const queue = names.map((name) => ({ name, from: '.' }))
    while (queue.length) {
      const { name, from } = queue.pop()
      const hit = find(from, name)
      if (!hit || seen.has(hit.path)) continue
      seen.add(hit.path)
      reached.add(hit.item.key)
      const { dependencies, optionalDependencies, peerDependencies } = hit.item.manifest
      for (const next of Object.keys({ ...dependencies, ...optionalDependencies, ...peerDependencies })) queue.push({ name: next, from: hit.path })
    }
    return reached
  }
  const production = reach(Object.keys(manifest.dependencies ?? {}))
  const optional = reach(Object.keys(manifest.optionalDependencies ?? {}))
  const development = reach(Object.keys(manifest.devDependencies ?? {}))
  return (key) => production.has(key) ? 'production' : optional.has(key) ? 'optional' : development.has(key) ? 'development' : 'unreferenced'
}

export function review(root) {
  const { packages, problems, links } = scanInstalled(root)
  const roleOf = classify(root, packages)
  const checked = packages.filter((item) => !item.private).map(({ manifest: _manifest, ...item }) => ({ ...item, role: roleOf(item.key) }))
  // The older check already compares this grant with the full reviewed text. Any other version is listed again.
  const reviewed = (item) => item.key === 'jszip@3.10.2' && item.license === '(MIT OR GPL-3.0-or-later)'
  return {
    checked, problems, links,
    private: packages.filter((item) => item.private).map((item) => item.key),
    nestedOnly: checked.filter((item) => item.depth > 1),
    unknown: checked.filter((item) => !item.license || /^(unknown|unlicensed|see license)/i.test(item.license.trim())),
    copyleft: checked.filter((item) => COPYLEFT.test(item.license.replace(/\bLGPL\b/gi, '')) && !reviewed(item)),
    reviewed: checked.filter(reviewed).map((item) => item.key),
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const root = process.argv.find((arg) => arg.startsWith('--root='))?.slice(7) ?? process.cwd()
  const result = review(root)
  const count = (items) => JSON.stringify(Object.fromEntries(Object.entries(Object.groupBy(items, (item) => item.role)).map(([role, group]) => [role, group.length])))
  const licenses = Object.entries(Object.groupBy(result.checked, (item) => item.license || 'UNKNOWN')).map(([name, group]) => `${name} ${group.length}`)
  console.log(`[r43-license] 共 ${result.checked.length} 个包，按用途 ${count(result.checked)}`)
  console.log(`[r43-license] 只在嵌套目录里的 ${result.nestedOnly.length} 个，按用途 ${count(result.nestedOnly)}`)
  console.log(`[r43-license] 链接 ${result.links}，私有包 ${result.private.length}，已核对的豁免 ${result.reviewed.join('、') || '无'}`)
  console.log(`[r43-license] 许可：${licenses.join('，')}`)
  if (process.argv.includes('--list')) for (const item of result.nestedOnly) console.log(`  ${item.role}\t${item.key}\t${item.license || 'UNKNOWN'}\t${item.paths[0]}`)
  for (const item of result.problems) console.error(`[r43-license] ${item.kind}：${item.path} ${item.detail ?? ''}`)
  for (const item of result.unknown) console.error(`[r43-license] 许可未知：${item.key}（${item.role}）`)
  for (const item of result.copyleft) console.error(`[r43-license] 强著佐权：${item.key} ${item.license}（${item.role}）`)
  process.exitCode = result.unknown.length || result.copyleft.length || result.problems.length ? 1 : 0
}
