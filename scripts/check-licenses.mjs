#!/usr/bin/env node
/**
 * R24 W6 · 依赖许可证再扫描（零新增依赖，纯 Node 内置模块）。
 *
 * 扫描已安装的全部包（含 pnpm 虚拟 store 里的传递依赖），汇总 license 字段：
 *   - unknown = 缺少 license / 空串 / 'UNKNOWN' 的包，必须为 0；
 *   - 检出 GPL / AGPL / SSPL 等强著佐权许可证即 FAIL（MIT 协议防火墙）；
 *   - 核对离线双语词典的 CC0 归属已在 THIRD_PARTY_NOTICES.md 中声明。
 *
 * 输出 artifacts/r24/license-scan.json；退出码 0 = 通过，1 = 失败。
 */

import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'

const root = process.cwd()
const seen = new Map() // key: name@version

const noticesPath = join(root, 'THIRD_PARTY_NOTICES.md')
const notices = existsSync(noticesPath) ? readFileSync(noticesPath, 'utf8') : ''

// The upstream OR grant permits MIT. Require the reviewed grant and full notice.
// An AND expression, another version or a changed license still fails the scan.
function hasReviewedMitGrant(key, license, pkgJsonPath) {
  if (key !== 'jszip@3.10.2' || license !== '(MIT OR GPL-3.0-or-later)') return false
  const path = join(dirname(pkgJsonPath), 'LICENSE.markdown')
  if (!existsSync(path)) return false
  const grant = readFileSync(path, 'utf8').replaceAll('\r\n', '\n')
  const digest = createHash('sha256').update(grant).digest('hex')
  if (digest !== '566c953c6090b1218ca6217dd7359d45dde46581968586dc607d59a78af6a9c4') return false
  const mit = grant.slice(grant.indexOf('The MIT License'), grant.indexOf('GPL version 3')).trim()
  return notices.includes('GlassNews uses JSZip under the MIT option.') &&
    notices.replaceAll('\r\n', '\n').includes(mit)
}

function addPackageJson(pkgJsonPath) {
  let raw
  try {
    raw = JSON.parse(readFileSync(pkgJsonPath, 'utf8'))
  } catch {
    return
  }
  if (!raw.name) return
  const key = `${raw.name}@${raw.version ?? '0.0.0'}`
  if (seen.has(key)) return
  let license = raw.license
  if (license && typeof license === 'object') license = license.type
  if (Array.isArray(raw.licenses)) license = raw.licenses.map((l) => l.type ?? l).join(' OR ')
  if (!license && Array.isArray(raw.license)) license = raw.license.join(' OR ')
  if (hasReviewedMitGrant(key, license, pkgJsonPath)) license = 'MIT'
  seen.set(key, { name: raw.name, version: raw.version ?? '0.0.0', license: license || '', privatePkg: !!raw.private })
}

function listDirs(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
}

// 1) 顶层 / 作用域包
const nm = join(root, 'node_modules')
for (const e of listDirs(nm)) {
  if (!e.isDirectory() && !e.isSymbolicLink()) continue
  if (e.name.startsWith('.')) continue
  if (e.name.startsWith('@')) {
    for (const s of listDirs(join(nm, e.name))) {
      if (s.isDirectory() || s.isSymbolicLink()) addPackageJson(join(nm, e.name, s.name, 'package.json'))
    }
  } else {
    addPackageJson(join(nm, e.name, 'package.json'))
  }
}

// 2) pnpm 虚拟 store：node_modules/.pnpm/<pkg@ver>/node_modules/<name>/package.json
const store = join(nm, '.pnpm')
for (const e of listDirs(store)) {
  if (!e.isDirectory()) continue
  const inner = join(store, e.name, 'node_modules')
  for (const s of listDirs(inner)) {
    if (s.name.startsWith('.')) continue
    if (s.name.startsWith('@')) {
      for (const ss of listDirs(join(inner, s.name))) {
        if (ss.isDirectory() || ss.isSymbolicLink()) addPackageJson(join(inner, s.name, ss.name, 'package.json'))
      }
    } else {
      addPackageJson(join(inner, s.name, 'package.json'))
    }
  }
}

const packages = [...seen.values()].filter((p) => !p.privatePkg)
const unknown = packages.filter((p) => !p.license || /^unknown$/i.test(p.license.trim()))
const forbiddenRe = /\b(AGPL|GPL|SSPL|CPAL|EUPL|OSL)\b/i
const forbidden = packages.filter((p) => p.license && forbiddenRe.test(p.license))
const licenseCounts = {}
for (const p of packages) {
  const key = p.license || 'UNKNOWN'
  licenseCounts[key] = (licenseCounts[key] || 0) + 1
}

// 3) 离线双语词典 CC0 归属核对
const cc0AttributionOk =
  /CC0/i.test(notices) && /bilingual-entities\.json/.test(notices) && /Wikidata/i.test(notices)

const report = {
  scannedAt: new Date().toISOString(),
  packageCount: packages.length,
  licenseCounts,
  unknown,
  forbidden,
  cc0AttributionOk,
  ok: unknown.length === 0 && forbidden.length === 0 && cc0AttributionOk,
}
mkdirSync(join(root, 'artifacts/r24'), { recursive: true })
writeFileSync(join(root, 'artifacts/r24/license-scan.json'), JSON.stringify(report, null, 2))

console.log(
  `[license-scan] packages=${packages.length} unknown=${unknown.length} forbidden=${forbidden.length} cc0=${cc0AttributionOk}`,
)
console.log('[license-scan] licenses:', JSON.stringify(licenseCounts))
if (unknown.length) console.error('[license-scan] UNKNOWN:', unknown.map((p) => `${p.name}@${p.version}`).join(', '))
if (forbidden.length) console.error('[license-scan] FORBIDDEN:', forbidden.map((p) => `${p.name}@${p.version} (${p.license})`).join(', '))
if (!cc0AttributionOk) console.error('[license-scan] CC0 attribution for bilingual-entities.json missing in THIRD_PARTY_NOTICES.md')

process.exit(report.ok ? 0 : 1)
