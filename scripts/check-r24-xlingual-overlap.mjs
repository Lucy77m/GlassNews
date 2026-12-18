#!/usr/bin/env node
/**
 * R24 跨语数据集与冻结 R17 600 对验证集零重叠校验（CI 化门禁）。
 *
 * 比对方式：规范化标题 SHA-256 + 规范化 URL SHA-256 双重比对。
 * 任何一条 R24 条目的标题或 URL 与冻结集（tuning + validation 全部 itemA/itemB）
 * 重合即 FAIL。退出码：0 = 零重叠，1 = 发现重叠。
 */

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

function sha256(text) {
  return createHash('sha256').update(text).digest('hex')
}

/** 规范化标题：去空白/标点/大小写，保留 CJK 与字母数字。 */
function normalizeTitle(title) {
  return String(title ?? '')
    .toLowerCase()
    .replace(/[\u200b-\u200f\ufeff]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '')
    .trim()
}

/** 规范化 URL：小写主机名、去 www、去跟踪参数、去尾斜杠。 */
function normalizeUrl(raw) {
  try {
    const u = new URL(String(raw ?? '').trim())
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    u.hash = ''
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, '')
    for (const key of [...u.searchParams.keys()]) {
      if (['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid', 'spm', 'ref'].includes(key.toLowerCase())) {
        u.searchParams.delete(key)
      }
    }
    const path = u.pathname.replace(/\/+$/, '') || '/'
    return `${u.hostname}${path}${u.searchParams.toString() ? '?' + u.searchParams.toString() : ''}`
  } catch {
    return null
  }
}

const root = process.cwd()
const r17Items = JSON.parse(readFileSync(join(root, 'tests/fixtures/r17-corpus/items.json'), 'utf8'))
const r17Pairs = JSON.parse(readFileSync(join(root, 'tests/fixtures/r17-corpus/aggregation-pairs.json'), 'utf8'))
const r24Items = JSON.parse(readFileSync(join(root, 'tests/fixtures/r24-xlingual/items.json'), 'utf8'))

// 冻结集全部条目的标题/URL 指纹
const frozenTitles = new Set()
const frozenUrls = new Set()
for (const item of r17Items) {
  frozenTitles.add(sha256(normalizeTitle(item.title)))
  const url = normalizeUrl(item.url)
  if (url) frozenUrls.add(sha256(url))
}
for (const list of [r17Pairs.tuning, r17Pairs.validation]) {
  for (const pair of list ?? []) {
    for (const id of [pair.itemA, pair.itemB]) {
      const item = r17Items.find((i) => i.id === id)
      if (item) {
        frozenTitles.add(sha256(normalizeTitle(item.title)))
        const url = normalizeUrl(item.url)
        if (url) frozenUrls.add(sha256(url))
      }
    }
  }
}

// R24 数据集逐条比对
const overlaps = []
for (const item of r24Items) {
  const titleKey = sha256(normalizeTitle(item.title))
  if (frozenTitles.has(titleKey)) {
    overlaps.push({ id: item.id, kind: 'title', value: item.title.slice(0, 80) })
    continue
  }
  const url = normalizeUrl(item.url)
  if (url && frozenUrls.has(sha256(url))) {
    overlaps.push({ id: item.id, kind: 'url', value: url })
  }
}

if (overlaps.length) {
  console.error(`OVERLAP FAIL: ${overlaps.length} R24 items overlap with the frozen R17 600-pair set`)
  for (const o of overlaps) console.error(`  [${o.kind}] ${o.id}: ${o.value}`)
  process.exit(1)
}
console.log(`zero-overlap OK: ${r24Items.length} R24 items vs frozen R17 set (${frozenTitles.size} title fingerprints, ${frozenUrls.size} url fingerprints)`)
