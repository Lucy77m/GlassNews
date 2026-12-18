import { existsSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const { values } = parseArgs({
  options: {
    tier: { type: 'string', default: 'all' },
    json: { type: 'boolean' },
    'write-lock': { type: 'boolean' },
  },
})
if (!['cn', 'global', 'all'].includes(values.tier)) throw new Error('--tier must be cn, global or all')
if (values['write-lock'] && values.tier !== 'all') throw new Error('--write-lock requires --tier all')

// Run the production catalog and parsers directly from TypeScript in Node 24.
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

const { listRegisteredAdapters } = await import('../electron/backend/sources/registry.ts')
const { requestAdapterItems, requestRssFeed } = await import('../electron/backend/source-requests.ts')
const { classifyNetError } = await import('../electron/backend/net-client.ts')
const { resolveReportTime } = await import('../electron/backend/time-provenance.ts')
const { DEFAULT_CN_RSS_PRESETS, DEFAULT_GLOBAL_RSS_PRESETS } = await import('../src/contracts/rss-catalog.ts')
const { SOURCE_PACKS } = await import('../src/contracts/source-packs.ts')
const { SOURCE_DIRECTORY } = await import('../src/contracts/source-directory.ts')
hooks.deregister()

const packTargets = SOURCE_PACKS.flatMap((pack) => pack.feeds.map((feed) => ({
  ...feed,
  tier: pack.networkMode,
  enabled: false,
  packId: pack.id,
})))

const directoryTargets = SOURCE_DIRECTORY.map((entry) => ({
  id: `dir:${entry.id}`,
  directoryId: entry.id,
  url: entry.url,
  label: entry.label,
  tier: entry.networkTier,
  category: entry.category,
  enabled: false,
  ...(entry.packId ? { packId: entry.packId } : {}),
}))

const targets = [
  ...listRegisteredAdapters().map((adapter) => ({
    adapter, id: adapter.id, url: adapter.id, label: adapter.label, tier: adapter.networkTier,
    category: adapter.defaultCategory, enabled: adapter.defaultEnabled,
    ...(adapter.packId ? { packId: adapter.packId } : {}),
  })),
  ...[...DEFAULT_CN_RSS_PRESETS.map((feed) => ({ ...feed, tier: 'cn-direct' })),
    ...DEFAULT_GLOBAL_RSS_PRESETS.map((feed) => ({ ...feed, tier: 'global' }))],
  ...packTargets,
  ...directoryTargets,
].filter(({ tier }) => values.tier === 'all' || tier === (values.tier === 'cn' ? 'cn-direct' : 'global'))

async function probe({ adapter, ...target }) {
  const start = performance.now()
  let httpStatus
  const options = { timeoutMs: 10_000, retries: 0 }
  try {
    let items
    if (adapter) {
      items = await requestAdapterItems(adapter, options, (response) => { httpStatus = response.status })
    } else {
      const { entries, response } = await requestRssFeed(target.url, options)
      items = entries
      httpStatus = response.status
    }
    const valid = items.filter((item) => item.title && /^https?:\/\//i.test(item.url))
    if (!valid.length) throw new Error('未解析到有标题和有效链接的条目')
    return {
      ...target, pass: true, httpStatus, latencyMs: Math.round(performance.now() - start),
      count: valid.length,
      parseableTime: valid.filter((item) => item.publishedAt && Number.isFinite(Date.parse(item.publishedAt))).length,
      sourceTimeKnown: valid.filter((item) => {
        const resolved = resolveReportTime({ platform: adapter ? adapter.id : 'rss', declaredPublishedAt: item.publishedAt, capturedAt: new Date().toISOString() })
        return resolved.timeBasis === 'source-published' || resolved.timeBasis === 'source-updated'
      }).length,
      dated: valid.filter((item) => item.publishedAt && Number.isFinite(Date.parse(item.publishedAt))).length,
    }
  } catch (error) {
    const classified = classifyNetError(error, httpStatus)
    return {
      ...target, pass: false, httpStatus: classified.httpStatus, latencyMs: Math.round(performance.now() - start),
      count: 0, parseableTime: 0, sourceTimeKnown: 0, dated: 0, errorKind: classified.errorKind,
      failureClass: classified.httpStatus === 429 || classified.errorKind === 'timeout' || (classified.httpStatus ?? 0) >= 500 ? 'transient' : 'structural',
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

const rows = []
let next = 0
await Promise.all(Array.from({ length: 6 }, async () => {
  while (next < targets.length) {
    const index = next++
    rows[index] = await probe(targets[index])
  }
}))

if (values.json) console.log(JSON.stringify(rows, null, 2))
else {
  console.table(rows.map(({ id, tier, enabled, pass, httpStatus, latencyMs, count, parseableTime, sourceTimeKnown, errorKind }) =>
    ({ id, tier, enabled, pass, httpStatus, latencyMs, count, parseableTime, sourceTimeKnown, errorKind })))
  console.log(`${rows.filter((row) => row.pass).length}/${rows.length} sources passed`)
}
if (rows.some((row) => row.enabled && !row.pass)) process.exitCode = 1
if (values['write-lock']) {
  if (rows.some((row) => !row.pass)) throw new Error('Current catalog includes a failed source; lock left intact')
  const report = new URL('tests/fixtures/sources-probe.json', repo)
  writeFileSync(report, JSON.stringify(rows, null, 2) + '\n')
}
