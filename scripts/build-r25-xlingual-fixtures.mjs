#!/usr/bin/env node
/** Build the R25 evaluation snapshot from explicitly annotated, public source metadata.
 * Usage: node scripts/build-r25-xlingual-fixtures.mjs --shard annotated-a.json --shard annotated-b.json [--preview]
 * Inputs are short metadata plus labels, not model output. Never constructs labels from similarity or scores.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const { values: args } = parseArgs({
  options: { shard: { type: 'string', multiple: true }, preview: { type: 'boolean' } },
})
if (!args.shard?.length) throw new Error('Supply one or more --shard annotated.json inputs')
const hash = (input) => createHash('sha256').update(input).digest('hex')
const json = (data) => JSON.stringify(data, null, 2) + '\n'
const read = (path) => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
const root = process.cwd()
const lines = (value) => typeof value === 'string' ? value.replace(/\s+/gu, ' ').trim() : ''
const titleKey = (v) => lines(v).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
function urlKey(value) {
  try {
    const url = new URL(value)
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return ''
    const host = url.hostname.toLowerCase().replace(/^www\./, '')
    for (const key of [...url.searchParams.keys()]) {
      if (/^utm_|^(?:fbclid|gclid|spm|ref)$/i.test(key)) url.searchParams.delete(key)
    }
    url.searchParams.sort()
    return host + (url.pathname.replace(/\/+$/, '') || '/') + url.search
  } catch { return '' }
}
const frozen = ['r17-corpus', 'r24-xlingual'].map((name) => {
  const items = read(join(root, 'tests/fixtures', name, 'items.json'))
  return {
    name, items: items.length,
    titles: new Set(items.map((item) => titleKey(item.title)).filter(Boolean)),
    urls: new Set(items.map((item) => urlKey(item.url)).filter(Boolean)),
  }
})
const shardIds = new Set()
const items = new Map()
let pairs = []
const provenance = []
for (const shard of args.shard) {
  const file = resolve(shard)
  const data = read(file)
  if (!Array.isArray(data.items) || !Array.isArray(data.pairs)) throw new Error('Invalid shard structure: ' + basename(shard))
  const sha256 = hash(readFileSync(file))
  if (shardIds.has(sha256)) continue
  shardIds.add(sha256)
  provenance.push({ name: basename(file), sha256, itemCount: data.items.length, pairCount: data.pairs.length })
  for (const row of data.items) {
    const item = {
      id: lines(row.id), lang: lines(row.lang), title: lines(row.title), excerpt: lines(row.excerpt),
      url: lines(row.url), publisher: lines(row.publisher),
      ...(lines(row.publishedAt) ? { publishedAt: lines(row.publishedAt) } : {}),
      event: lines(row.event), domain: lines(row.domain),
    }
    if (!item.id || !['en', 'zh'].includes(item.lang) || !titleKey(item.title) || !urlKey(item.url) ||
        !item.publisher || !item.event || !item.domain || item.title.length > 360 || item.excerpt.length > 400 ||
        (item.publishedAt && !Number.isFinite(Date.parse(item.publishedAt)))) {
      throw new Error('Missing or invalid source metadata: ' + item.id)
    }
    if (items.has(item.id) && JSON.stringify(items.get(item.id)) !== JSON.stringify(item)) {
      throw new Error('Ambiguous duplicate article ID: ' + item.id)
    }
    items.set(item.id, item)
  }
  pairs.push(...data.pairs.map((row) => ({
    id: lines(row.id), itemA: lines(row.itemA), itemB: lines(row.itemB),
    label: lines(row.label), rationale: lines(row.rationale),
  })))
}
const dropped = new Map()
for (const item of items.values()) {
  for (const set of frozen) {
    if (set.titles.has(titleKey(item.title)) || set.urls.has(urlKey(item.url))) dropped.set(item.id, set.name)
  }
}
const collidedEvents = new Set([...dropped.keys()].map((id) => items.get(id).event))
const undatedEvents = new Set([...items.values()].filter((row) => !row.publishedAt).map((row) => row.event))
const compared = new Set()
const pairIds = new Set()
pairs = pairs.sort((a, b) => a.id.localeCompare(b.id)).filter((pair) => {
  const a = items.get(pair.itemA)
  const b = items.get(pair.itemB)
  if (!pair.id || !a || !b || a.lang === b.lang || !pair.rationale || !['same-event', 'different-event'].includes(pair.label) ||
      (pair.label === 'same-event') !== (a.event === b.event)) {
    throw new Error('Invalid annotation or inconsistent event IDs: ' + pair.id)
  }
  if (pairIds.has(pair.id)) throw new Error('Duplicate pair ID: ' + pair.id)
  pairIds.add(pair.id)
  if ([a.event, b.event].some((event) => collidedEvents.has(event) || undatedEvents.has(event))) return false
  if (a.lang === 'zh') [pair.itemA, pair.itemB] = [pair.itemB, pair.itemA]
  const key = pair.itemA + '\0' + pair.itemB
  if (compared.has(key)) return false
  compared.add(key)
  return true
})
const usedIDs = new Set(pairs.flatMap((p) => [p.itemA, p.itemB]))
const parents = new Map([...usedIDs].map((id) => [id, id]))
function find(id) {
  const parent = parents.get(id)
  if (parent === id) return id
  const root = find(parent)
  parents.set(id, root)
  return root
}
function joinComponent(a, b) {
  const x = find(a), y = find(b)
  if (x !== y) parents.set(x < y ? y : x, x < y ? x : y)
}
const first = new Map()
for (const id of usedIDs) {
  const item = items.get(id)
  for (const key of ['url:' + urlKey(item.url), 'title:' + titleKey(item.title), 'event:' + item.event]) {
    if (first.has(key)) joinComponent(id, first.get(key))
    else first.set(key, id)
  }
}
for (const p of pairs) joinComponent(p.itemA, p.itemB)
const components = new Map()
for (const p of pairs) {
  const k = find(p.itemA)
  const group = components.get(k) ?? []
  group.push(p)
  components.set(k, group)
}
const count = (pairs) => {
  const positive = pairs.filter((p) => p.label === 'same-event').length
  return { total: pairs.length, positive, negative: pairs.length - positive }
}
const split = { dev: [], holdout: [] }
const groups = { dev: 0, holdout: 0 }
const byDomain = { dev: new Map(), holdout: new Map() }
let totals = { positive: 0, negative: 0 }
for (const [minKey, group] of [...components].sort(([a], [b]) => hash(a).localeCompare(hash(b)))) {
  const next = count(group)
  if (totals.positive + next.positive > 180 || totals.negative + next.negative > 180) continue
  const domain = items.get(group[0].itemA).domain
  const tally = (name) => {
    const c = count(split[name])
    return c.total * 3 + c.positive * 0.7 + (byDomain[name].get(domain) ?? 0)
  }
  const side = tally('dev') <= tally('holdout') ? 'dev' : 'holdout'
  split[side].push(...group)
  groups[side]++
  byDomain[side].set(domain, (byDomain[side].get(domain) ?? 0) + next.total)
  totals.positive += next.positive
  totals.negative += next.negative
}
const selected = new Set(Object.values(split).flat().flatMap((p) => [p.itemA, p.itemB]))
const kept = [...selected].sort().map((id) => items.get(id))
const breakdown = (rows, key) => Object.fromEntries([...rows.reduce((m, row) => {
  const v = key(row); m.set(v, (m.get(v) ?? 0) + 1); return m
}, new Map())].sort(([a], [b]) => a.localeCompare(b)))
const proof = {
  format: 'r25-xlingual-v1',
  articles: kept.length, events: new Set(kept.map((item) => item.event)).size,
  pairs: { dev: count(split.dev), holdout: count(split.holdout), ...totals },
  shortWindowNegativePairs: Object.values(split).flat().filter((p) => p.label === 'different-event' &&
    Math.abs(Date.parse(items.get(p.itemA).publishedAt) - Date.parse(items.get(p.itemB).publishedAt)) <= 48 * 3600_000).length,
  domains: breakdown(kept, (item) => item.domain),
  publishers: breakdown(kept, (item) => item.publisher),
  components: groups,
  frozenItemCounts: Object.fromEntries(frozen.map(({ name, items }) => [name, items])),
  collidingEventsExcluded: collidedEvents.size,
  undatedEventsExcluded: undatedEvents.size,
  droppedOverlapBeforeSplit: breakdown([...dropped.values()], (name) => name),
  annotationPolicy: 'Reviewed original headlines and source metadata; rationale establishes specific shared or conflicting event facts. Excerpts (when present) are brief editorial paraphrases, not copied articles.',
  splitPolicy: 'Components share article IDs, normalized titles, canonical URL, explicit event IDs or pair endpoints. Sort minimum ID by SHA-256 and greedily balance counts and domain across splits; retain whole components. Exclude events linked to an older URL/title collision before pairing.',
  sourceShardFingerprints: provenance.sort((a, b) => a.name.localeCompare(b.name)),
}
console.log(JSON.stringify(proof))
if (args.preview) process.exit(0)
if (split.dev.length < 150 || split.holdout.length < 150 || totals.positive < 120 || totals.negative < 120) {
  throw new Error('Genuine selected pairs do not meet independent split and label minima; no fixture written')
}
const seen = { dev: new Set(), holdout: new Set() }
for (const side of ['dev', 'holdout']) {
  for (const p of split[side]) for (const id of [p.itemA, p.itemB]) {
    const row = items.get(id)
    for (const key of ['id:' + id, 'event:' + row.event, 'title:' + titleKey(row.title), 'url:' + urlKey(row.url)]) seen[side].add(key)
  }
}
if ([...seen.dev].some((key) => seen.holdout.has(key))) throw new Error('Partition leakage; no fixture written')
const outputs = {
  'items.json': json(kept),
  'pairs.json': json(split),
  'manifest.json': json(proof),
}
const sums = Object.entries(outputs).map(([name, contents]) => hash(contents) + '  ' + name).join('\n') + '\n'
const spotlight = [
  '# R25 跨语样本盲抽复核（30 对）', '',
  '按 pair.id 的 SHA-256 在各区独立选最小 15 对，先于留出审计生成。只有文章来源、标注与依据，不含模型得分。', '',
]
for (const [side, rows] of Object.entries(split)) {
  spotlight.push('## ' + side, '')
  for (const p of [...rows].sort((a, b) => hash(a.id).localeCompare(hash(b.id))).slice(0, 15)) {
    const en = items.get(p.itemA), zh = items.get(p.itemB)
    spotlight.push('### ' + p.id + ' · ' + p.label, '',
      '- EN: ' + en.title + ' · <' + en.url + '>',
      ...(en.excerpt ? ['  - ' + en.excerpt] : []),
      '- 中文：' + zh.title + ' · <' + zh.url + '>',
      ...(zh.excerpt ? ['  - ' + zh.excerpt] : []),
      '- 依据：' + p.rationale, '')
  }
}
const dir = join(root, 'tests/fixtures/r25-xlingual')
const devItems = new Set(split.dev.flatMap((p) => [p.itemA, p.itemB]))
const files = new Map([
  ...Object.entries(outputs).map(([name, value]) => [join(dir, name), value]),
  [join(dir, 'SHA256SUMS'), sums],
  [join(dir, '.gitattributes'), '*.json text eol=lf\nSHA256SUMS text eol=lf\n'],
  [join(root, 'docs/design/r25/xlingual-spotcheck-30.md'), spotlight.join('\n')],
  [join(root, 'artifacts/r25/corpus-dev.json'), json({ items: kept.filter((i) => devItems.has(i.id)), pairs: split.dev })],
])
for (const [path, bytes] of files) {
  if (existsSync(path) && readFileSync(path, 'utf8') !== bytes) throw new Error('Refusing to overwrite frozen or preexisting file: ' + basename(path))
}
for (const [path, bytes] of files) {
  mkdirSync(dirname(path), { recursive: true })
  if (!existsSync(path)) writeFileSync(path, bytes, { flag: 'wx' })
}
console.log('Wrote frozen R25 snapshot and labels-only spotcheck. No holdout scoring performed.')
