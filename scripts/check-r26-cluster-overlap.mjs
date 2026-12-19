import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const readJson = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'))
const normalizeTitle = (value) => String(value ?? '').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, '')
const normalizeUrl = (value) => {
  try {
    const url = new URL(String(value ?? '').trim())
    url.hash = ''
    url.hostname = url.hostname.toLowerCase().replace(/^www\./, '')
    url.search = ''
    return `${url.hostname}${url.pathname.replace(/\/+$/, '')}`
  } catch {
    return ''
  }
}
const sha256 = (value) => createHash('sha256').update(value).digest('hex')

function fail(message) {
  console.error('[r26-cluster-benchmark] FAIL: ' + message)
  process.exit(1)
}

function fingerprints(items) {
  const ids = new Set()
  const titles = new Set()
  const urls = new Set()
  for (const item of items) {
    ids.add(String(item.id))
    const title = normalizeTitle(item.title)
    if (title) titles.add(title)
    const url = normalizeUrl(item.url ?? item.link)
    if (url) urls.add(url)
  }
  return { ids, titles, urls }
}

const fixtureDir = 'tests/fixtures/r26-cluster-benchmark'
const itemsRaw = readFileSync(join(root, fixtureDir, 'items.json'), 'utf8')
const manifestRaw = readFileSync(join(root, fixtureDir, 'manifest.json'), 'utf8')
const sumsRaw = readFileSync(join(root, fixtureDir, 'SHA256SUMS'), 'utf8').trim()
const expectedSums = `sha256  ${sha256(itemsRaw)}  items.json\nsha256  ${sha256(manifestRaw)}  manifest.json`
if (sumsRaw.replace(/\r\n/g, '\n') !== expectedSums) fail('SHA256SUMS mismatch for R26 cluster benchmark fixture')
const items = JSON.parse(itemsRaw)
if (!Array.isArray(items) || items.length < 40) fail('R26 benchmark fixture has too few items')
const ids = new Set()
for (const item of items) {
  if (!item.id || !item.clusterId || !item.title || !item.url || !item.publishedAt || !item.excerpt) {
    fail('R26 benchmark item is missing required provenance fields')
  }
  if (ids.has(item.id)) fail('duplicate R26 item id: ' + item.id)
  ids.add(item.id)
  if (!/^https?:\/\//.test(item.url)) fail(`non-public URL for ${item.id}`)
}

const frozen = [
  ['r17-corpus', 'tests/fixtures/r17-corpus/items.json'],
  ['r24-xlingual', 'tests/fixtures/r24-xlingual/items.json'],
  ['r25-xlingual', 'tests/fixtures/r25-xlingual/items.json'],
]
const own = fingerprints(items)
const overlaps = []
for (const [name, path] of frozen) {
  const other = fingerprints(readJson(path))
  const idOverlap = [...own.ids].filter((id) => other.ids.has(id))
  const titleOverlap = [...own.titles].filter((title) => other.titles.has(title))
  const urlOverlap = [...own.urls].filter((url) => other.urls.has(url))
  const count = idOverlap.length + titleOverlap.length + urlOverlap.length
  if (count) overlaps.push({ name, count })
}
if (overlaps.length) {
  fail('fixture overlaps frozen corpora: ' + overlaps.map((o) => `${o.name}=${o.count}`).join(', '))
}
// Also ensure cluster labels never collide with a frozen event identifier or pair id
const frozenPairIds = new Set()
for (const path of [
  'tests/fixtures/r17-corpus/aggregation-pairs.json',
  'tests/fixtures/r24-xlingual/pairs.json',
  'tests/fixtures/r25-xlingual/pairs.json',
]) {
  const raw = readJson(path)
  for (const list of Object.values(raw)) {
    if (!Array.isArray(list)) continue
    for (const pair of list) if (pair?.id) frozenPairIds.add(String(pair.id))
  }
}
for (const item of items) {
  if (frozenPairIds.has(item.clusterId)) fail('cluster id collides with frozen pair id: ' + item.clusterId)
}
const manifest = JSON.parse(manifestRaw)
if (manifest.counts?.items !== items.length) fail('manifest item count does not match items.json')
console.log(`[r26-cluster-benchmark] PASS: ${items.length} items, ${new Set(items.map((i) => i.clusterId)).size} clusters, zero overlap with R17/R24/R25 (id/title/url)`)
