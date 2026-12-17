import { existsSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const { values } = parseArgs({
  options: {
    days: { type: 'string', default: '8' },
    out: { type: 'string', default: 'artifacts/r17/corpus-raw.json' },
    max: { type: 'string', default: '200' },
    adapters: { type: 'boolean', default: true },
  },
})
const days = Number(values.days)
const maxEntries = Number(values.max)

const repo = new URL('../', import.meta.url)
const hooks = registerHooks({
  resolve(specifier, context, next) {
    const parent = context.parentURL
    if (parent?.startsWith(repo.href) && !parent.includes('/node_modules/') &&
      (specifier.startsWith('./') || specifier.startsWith('../') || specifier.startsWith('@/'))) {
      const url = specifier.startsWith('@/') ? new URL('src/' + specifier.slice(2), repo) : new URL(specifier, parent)
      for (const candidate of [url.href + '.ts', url.href.replace(/\/$/, '') + '/index.ts']) {
        if (existsSync(fileURLToPath(candidate))) return next(candidate, context)
      }
    }
    return next(specifier, context)
  },
})
const { requestRssFeed, requestAdapterItems } = await import('../electron/backend/source-requests.ts')
const { listRegisteredAdapters } = await import('../electron/backend/sources/registry.ts')
const { DEFAULT_CN_RSS_PRESETS, DEFAULT_GLOBAL_RSS_PRESETS } = await import('../src/contracts/rss-catalog.ts')
const { SOURCE_PACKS } = await import('../src/contracts/source-packs.ts')
const { resolveReportTime } = await import('../electron/backend/time-provenance.ts')
hooks.deregister()

const feeds = [
  ...DEFAULT_CN_RSS_PRESETS.map((feed) => ({ ...feed, tier: 'cn-direct' })),
  ...DEFAULT_GLOBAL_RSS_PRESETS.map((feed) => ({ ...feed, tier: 'global' })),
  ...SOURCE_PACKS.flatMap((pack) => pack.feeds.map((feed) => ({ ...feed, tier: 'global', packId: pack.id }))),
]
const adapters = values.adapters ? listRegisteredAdapters() : []

const now = Date.now()
const nowIso = new Date(now).toISOString()
const since = now - days * 86_400_000
const items = []
const failures = []

const push = (base, title, excerpt, url, rawPublishedAt, captureIso) => {
  if (!title || !/^https?:\/\//i.test(url)) return
  const resolved = resolveReportTime({
    platform: base.kind === 'rss' ? 'rss' : base.sourceId,
    declaredPublishedAt: rawPublishedAt,
    capturedAt: captureIso ?? nowIso,
  })
  if (resolved.timeBasis !== 'source-published') return
  const parsed = Date.parse(resolved.publishedAt)
  if (parsed < since || parsed > now + 3_600_000) return
  items.push({
    ...base,
    title: title.replace(/\s+/g, ' ').trim(),
    excerpt: (excerpt || '').replace(/\s+/g, ' ').trim().slice(0, 300),
    url,
    publishedAt: resolved.publishedAt,
    timeBasis: resolved.timeBasis,
  })
}

let cursor = 0
await Promise.all(Array.from({ length: 6 }, async () => {
  while (cursor < feeds.length) {
    const feed = feeds[cursor++]
    try {
      const { entries } = await requestRssFeed(feed.url, { timeoutMs: 15_000, retries: 1 }, maxEntries)
      for (const entry of entries) {
        push({ sourceId: feed.id, sourceLabel: feed.label, category: feed.category, tier: feed.tier, kind: 'rss' },
          entry.title, entry.excerpt, entry.url, entry.publishedAt)
      }
    } catch (error) {
      failures.push({ id: feed.id, error: error instanceof Error ? error.message : String(error) })
    }
  }
}))

cursor = 0
await Promise.all(Array.from({ length: 5 }, async () => {
  while (cursor < adapters.length) {
    const adapter = adapters[cursor++]
    try {
      const captureIso = new Date().toISOString()
      const list = await requestAdapterItems(adapter, { timeoutMs: 15_000, retries: 0, now: new Date(captureIso) })
      for (const raw of list) {
        push({ sourceId: adapter.id, sourceLabel: adapter.label, category: adapter.defaultCategory, tier: adapter.networkTier, kind: 'adapter' },
          raw.title, raw.excerpt ?? raw.title, raw.url, raw.publishedAt, captureIso)
      }
    } catch (error) {
      failures.push({ id: adapter.id, error: error instanceof Error ? error.message : String(error) })
    }
  }
}))

const dedup = new Map()
for (const item of items) {
  const key = `${item.sourceId}|${item.url}|${item.title}`
  if (!dedup.has(key)) dedup.set(key, item)
}
const unique = [...dedup.values()]
const bySource = new Map()
for (const item of unique) {
  const row = bySource.get(item.sourceId) ?? { count: 0, min: item.publishedAt, max: item.publishedAt, category: item.category, tier: item.tier, kind: item.kind }
  row.count += 1
  if (item.publishedAt < row.min) row.min = item.publishedAt
  if (item.publishedAt > row.max) row.max = item.publishedAt
  bySource.set(item.sourceId, row)
}
const summary = [...bySource.entries()].map(([id, row]) => ({
  id, ...row, spanDays: Math.round((Date.parse(row.max) - Date.parse(row.min)) / 86_400_000 * 10) / 10,
})).sort((a, b) => b.spanDays - a.spanDays || b.count - a.count)

writeFileSync(new URL('../' + values.out, import.meta.url), JSON.stringify({
  collectedAt: nowIso, days, windowStart: new Date(since).toISOString(), items: unique,
}, null, 1))
console.log(`feeds=${feeds.length} adapters=${adapters.length} failures=${failures.length} items=${unique.length} sources=${summary.length}`)
for (const row of summary) console.log(`${row.id}\t${row.kind}\t${row.category}\t${row.tier}\t${row.count}\tspan=${row.spanDays}d\t${row.min.slice(0, 10)}..${row.max.slice(0, 10)}`)
if (failures.length) console.log('failures', JSON.stringify(failures))
