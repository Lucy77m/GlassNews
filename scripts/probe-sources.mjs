import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { parseHTML } from 'linkedom'
import { Readability } from '@mozilla/readability'

const { values } = parseArgs({
  options: {
    tier: { type: 'string', default: 'all' },
    json: { type: 'boolean' },
    'write-lock': { type: 'boolean' },
    rounds: { type: 'string', default: '1' },
    'sample-readability': { type: 'boolean' },
    'readability-limit': { type: 'string', default: '40' },
    report: { type: 'string' },
  },
})
if (!['cn', 'global', 'all'].includes(values.tier)) throw new Error('--tier must be cn, global or all')
if (values['write-lock'] && values.tier !== 'all') throw new Error('--write-lock requires --tier all')
const rounds = Number.parseInt(values.rounds, 10)
if (!Number.isInteger(rounds) || rounds < 1 || rounds > 3) throw new Error('--rounds must be 1, 2 or 3')
const readabilityLimit = Number.parseInt(values['readability-limit'], 10)
if (!Number.isInteger(readabilityLimit) || readabilityLimit < 0) throw new Error('--readability-limit must be a non-negative integer')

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

const { listRegisteredAdapters } = await import('../electron/backend/sources/desktop-registry.ts')
await import('../electron/backend/dom-parser-node.ts')
const { requestAdapterItems, requestRssFeed } = await import('../electron/backend/source-requests.ts')
const { classifyNetError } = await import('../electron/backend/net-client.ts')
const { adapterTimePolicy, resolveReportTime } = await import('../electron/backend/time-provenance.ts')
const { getExpectedDomainRule } = await import('../electron/backend/domain-guard.ts')
const { fetchResponseText } = await import('../src/core/http-fetch.ts')
const { DEFAULT_CN_RSS_PRESETS, DEFAULT_GLOBAL_RSS_PRESETS } = await import('../src/contracts/desktop-rss-catalog.ts')
const { SOURCE_PACKS } = await import('../src/contracts/desktop-source-packs.ts')
const { SOURCE_DIRECTORY } = await import('../src/contracts/desktop-source-directory.ts')
const { extractBest } = await import('../electron/backend/article-recipes.ts')
hooks.deregister()

const PROBE_TIMEOUT_MS = 12_000
const CONCURRENCY = 6
const FRESH_MAX_DAYS = 7
const STALE_MAX_DAYS = 30
const ZOMBIE_MAX_DAYS = 90
const EXCERPT_MIN_CHARS = 20
const READABILITY_TIMEOUT_MS = 12_000
const READABILITY_MAX_BYTES = 2_500_000
const TRANSIENT_ERROR_KINDS = new Set(['timeout', 'network', 'http_429', 'http_5xx'])

const round3 = (value) => Math.round(value * 1000) / 1000
const round1 = (value) => Math.round(value * 10) / 10

function hostOf(rawUrl) {
  try { return new URL(rawUrl).hostname.toLowerCase() } catch { return '' }
}

function stripWww(host) {
  return host.replace(/^www\./, '')
}

function hostMatchesDomains(host, domains) {
  return domains.some((domain) => host === domain || host.endsWith(`.${domain}`))
}

function normalizeItemUrl(rawUrl) {
  try {
    const url = new URL(rawUrl)
    url.hash = ''
    return url.toString().replace(/\/$/, '')
  } catch {
    return String(rawUrl ?? '').trim()
  }
}

function failureClassOf(classified) {
  const status = classified.httpStatus ?? 0
  return TRANSIENT_ERROR_KINDS.has(classified.errorKind) || status >= 500 ? 'transient' : 'structural'
}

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

const rawTargets = [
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

const targets = rawTargets.map((target) => {
  const platform = target.adapter ? target.adapter.id : 'rss'
  return {
    ...target,
    platform,
    timePolicy: adapterTimePolicy(platform),
    fetchKey: target.adapter ? `adapter:${target.adapter.id}` : `rss:${target.url}`,
  }
})

async function probeTarget(target, nowMs) {
  const started = performance.now()
  const capturedAt = new Date(nowMs).toISOString()
  let httpStatus
  let finalUrl = null
  let redirected = false
  const options = { timeoutMs: PROBE_TIMEOUT_MS, retries: 0 }
  try {
    let items
    if (target.adapter) {
      let observedUrl = ''
      let observedRedirect = false
      items = await requestAdapterItems(target.adapter, options, (response) => {
        httpStatus = response.status
        if (response.url) observedUrl = response.url
        if (response.redirected) observedRedirect = true
      })
      finalUrl = observedUrl || null
      redirected = observedRedirect
    } else {
      const { entries, response } = await requestRssFeed(target.url, options)
      items = entries
      httpStatus = response.status
      finalUrl = response.finalUrl || null
      redirected = Boolean(finalUrl && finalUrl !== target.url)
    }
    const valid = items.filter((item) => item.title && /^https?:\/\//i.test(item.url))
    if (!valid.length) throw new Error('未解析到有标题和有效链接的条目')
    let parseableTime = 0
    let sourceTimeKnown = 0
    let newestMs = null
    let newestUrl = null
    for (const item of valid) {
      if (!item.publishedAt) continue
      if (!Number.isFinite(Date.parse(item.publishedAt))) continue
      parseableTime += 1
      const resolved = resolveReportTime({
        platform: target.platform,
        declaredPublishedAt: item.publishedAt,
        capturedAt,
      })
      if (resolved.timeBasis === 'source-published' || resolved.timeBasis === 'source-updated') {
        sourceTimeKnown += 1
        const resolvedMs = Date.parse(resolved.publishedAt)
        if (Number.isFinite(resolvedMs) && (newestMs === null || resolvedMs > newestMs)) {
          newestMs = resolvedMs
          newestUrl = item.url
        }
      }
    }
    let newestPublishedAt = null
    let newestItemAgeDays = null
    let freshnessStatus = target.timePolicy === 'observation-only' ? 'observation-only' : 'unknown'
    if (newestMs !== null) {
      const ageDays = Math.max(0, (nowMs - newestMs) / 86_400_000)
      newestPublishedAt = new Date(newestMs).toISOString()
      newestItemAgeDays = round1(ageDays)
      freshnessStatus = ageDays <= FRESH_MAX_DAYS ? 'fresh'
        : ageDays <= STALE_MAX_DAYS ? 'aging'
          : ageDays <= ZOMBIE_MAX_DAYS ? 'stale' : 'zombie'
    }
    const excerptCount = valid.filter((item) => {
      const excerpt = String(item.excerpt ?? '').trim()
      return excerpt.length >= EXCERPT_MIN_CHARS && excerpt !== String(item.title ?? '').trim()
    }).length
    const uniqueUrlCount = new Set(valid.map((item) => normalizeItemUrl(item.url))).size
    let domainDrift = false
    if (finalUrl) {
      const finalHost = hostOf(finalUrl)
      if (target.adapter) {
        const rule = getExpectedDomainRule(target.adapter.id === 'googletrends' ? 'rss' : target.adapter.id)
        if (rule.domains.length > 0 && !rule.allowExternal) {
          domainDrift = !hostMatchesDomains(finalHost, rule.domains)
        }
      } else {
        domainDrift = stripWww(finalHost) !== stripWww(hostOf(target.url))
      }
    }
    return {
      pass: true,
      httpStatus,
      latencyMs: Math.round(performance.now() - started),
      count: valid.length,
      parseableTime,
      sourceTimeKnown,
      dated: parseableTime,
      excerptCount,
      excerptRate: round3(excerptCount / valid.length),
      uniqueUrlCount,
      duplicateUrlRate: round3(1 - uniqueUrlCount / valid.length),
      newestPublishedAt,
      newestItemAgeDays,
      freshnessStatus,
      finalUrl,
      redirected,
      domainDrift,
      topItemUrl: newestUrl || valid[0]?.url || null,
    }
  } catch (error) {
    const classified = classifyNetError(error, httpStatus)
    if (!finalUrl && error && typeof error.finalUrl === 'string') {
      finalUrl = error.finalUrl
      if (!target.adapter) redirected = Boolean(finalUrl && finalUrl !== target.url)
    }
    return {
      pass: false,
      httpStatus: classified.httpStatus,
      latencyMs: Math.round(performance.now() - started),
      count: 0,
      parseableTime: 0,
      sourceTimeKnown: 0,
      dated: 0,
      excerptCount: 0,
      excerptRate: 0,
      uniqueUrlCount: 0,
      duplicateUrlRate: 0,
      newestPublishedAt: null,
      newestItemAgeDays: null,
      freshnessStatus: target.timePolicy === 'observation-only' ? 'observation-only' : 'unknown',
      finalUrl,
      redirected,
      domainDrift: false,
      topItemUrl: null,
      errorKind: classified.errorKind,
      failureClass: failureClassOf(classified),
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

async function probeReadability(url) {
  const started = performance.now()
  try {
    const response = await fetchResponseText(url, {
      timeoutMs: READABILITY_TIMEOUT_MS,
      maxBytes: READABILITY_MAX_BYTES,
      retries: 0,
    })
    const { document } = parseHTML(response.text)
    const parsed = new Readability(document).parse()
    const chars = (parsed?.textContent ?? '').replace(/\s+/g, ' ').trim().length
    const recipeChars = extractBest(response.text, url, '').best?.plainText.length ?? 0
    const ok = Math.max(chars, recipeChars) >= 200
    return {
      sampled: true,
      url,
      ok,
      chars, recipeChars,
      ...(parsed?.title ? { title: String(parsed.title).trim().slice(0, 120) } : {}),
      latencyMs: Math.round(performance.now() - started),
      ...(ok ? {} : { note: 'below_200_chars' }),
    }
  } catch (error) {
    return {
      sampled: true,
      url,
      ok: false,
      chars: 0,
      latencyMs: Math.round(performance.now() - started),
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

const groups = new Map()
for (const target of targets) {
  const group = groups.get(target.fetchKey) ?? { key: target.fetchKey, targets: [], attempts: [] }
  group.targets.push(target)
  groups.set(target.fetchKey, group)
}
const groupList = [...groups.values()]
const totalTasks = groupList.length * rounds
let completed = 0
const runStarted = performance.now()

for (let round = 1; round <= rounds; round += 1) {
  const roundNow = Date.now()
  let next = 0
  process.stderr.write(`[probe] round ${round}/${rounds}: ${groupList.length} unique fetches for ${targets.length} targets\n`)
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (true) {
      const index = next++
      if (index >= groupList.length) return
      const group = groupList[index]
      const result = await probeTarget(group.targets[0], roundNow)
      group.attempts.push({ round, ...result })
      completed += 1
      if (completed % 25 === 0 || completed === totalTasks) {
        process.stderr.write(`[probe] progress ${completed}/${totalTasks}\n`)
      }
    }
  }))
}

function compactAttempt(attempt) {
  return {
    round: attempt.round,
    pass: attempt.pass,
    httpStatus: attempt.httpStatus,
    latencyMs: attempt.latencyMs,
    count: attempt.count,
    ...(attempt.errorKind ? { errorKind: attempt.errorKind } : {}),
    ...(attempt.failureClass ? { failureClass: attempt.failureClass } : {}),
  }
}

const topUrlByRow = new WeakMap()
const rows = []
for (const group of groupList) {
  for (const target of group.targets) {
    const { adapter, platform, fetchKey, ...meta } = target
    const attempts = group.attempts
    const passedAttempts = attempts.filter((attempt) => attempt.pass)
    const failedAttempts = attempts.filter((attempt) => !attempt.pass)
    const lastAttempt = attempts[attempts.length - 1]
    const primary = passedAttempts[0] ?? lastAttempt
    const pass = passedAttempts.length > 0
    const intermittent = pass && failedAttempts.length > 0
    const averageLatency = Math.round(attempts.reduce((sum, attempt) => sum + attempt.latencyMs, 0) / attempts.length)
    const row = {
      ...meta,
      pass,
      httpStatus: pass ? primary.httpStatus : lastAttempt.httpStatus,
      latencyMs: averageLatency,
      count: pass ? primary.count : 0,
      parseableTime: pass ? primary.parseableTime : 0,
      sourceTimeKnown: pass ? primary.sourceTimeKnown : 0,
      dated: pass ? primary.dated : 0,
      excerptCount: pass ? primary.excerptCount : 0,
      excerptRate: pass ? primary.excerptRate : 0,
      uniqueUrlCount: pass ? primary.uniqueUrlCount : 0,
      duplicateUrlRate: pass ? primary.duplicateUrlRate : 0,
      newestPublishedAt: pass ? primary.newestPublishedAt : null,
      newestItemAgeDays: pass ? primary.newestItemAgeDays : null,
      freshnessStatus: primary.freshnessStatus,
      timePolicy: target.timePolicy,
      finalUrl: pass ? primary.finalUrl : (lastAttempt.finalUrl ?? null),
      redirected: pass ? primary.redirected : Boolean(lastAttempt.redirected),
      domainDrift: pass ? primary.domainDrift : false,
      ...(rounds > 1 ? {
        roundsPassed: passedAttempts.length,
        roundsTotal: attempts.length,
        stable: passedAttempts.length === attempts.length,
        roundResults: attempts.map(compactAttempt),
      } : {}),
      ...(intermittent ? { intermittent: true, failureClass: 'intermittent' } : {}),
      ...(!pass ? {
        errorKind: lastAttempt.errorKind,
        failureClass: failedAttempts.some((attempt) => attempt.failureClass === 'transient') ? 'transient' : 'structural',
        error: lastAttempt.error,
      } : {}),
    }
    topUrlByRow.set(row, primary.topItemUrl ?? null)
    rows.push(row)
  }
}

async function runReadabilitySampling() {
  if (!values['sample-readability'] || readabilityLimit === 0) return
  const byUrl = new Map()
  for (const row of rows) {
    const url = topUrlByRow.get(row)
    if (!row.pass || !url) continue
    const list = byUrl.get(url) ?? []
    list.push(row)
    byUrl.set(url, list)
  }
  const uniqueUrls = [...byUrl.keys()]
  if (!uniqueUrls.length) return
  const picks = readabilityLimit >= uniqueUrls.length
    ? uniqueUrls
    : Array.from({ length: readabilityLimit }, (_, index) => uniqueUrls[Math.floor((index * uniqueUrls.length) / readabilityLimit)])
  const results = new Map()
  let next = 0
  process.stderr.write(`[probe] readability sampling ${picks.length}/${uniqueUrls.length} unique article pages\n`)
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (true) {
      const index = next++
      if (index >= picks.length) return
      const url = picks[index]
      results.set(url, await probeReadability(url))
    }
  }))
  for (const [url, list] of byUrl) {
    const result = results.get(url)
    if (!result) continue
    for (const row of list) row.readability = result
  }
}

await runReadabilitySampling()

function buildAudit() {
  const byUrl = new Map()
  for (const row of rows) {
    if (!/^https?:\/\//i.test(row.url)) continue
    const list = byUrl.get(row.url) ?? []
    list.push(row)
    byUrl.set(row.url, list)
  }
  const duplicateUrlGroups = [...byUrl.entries()]
    .filter(([, list]) => list.length > 1)
    .map(([url, list]) => {
      const kinds = [...new Set(list.map((row) => row.directoryId ? 'directory' : row.packId ? 'pack' : row.enabled ? 'default' : 'optional'))]
      return {
        url,
        ids: list.map((row) => row.id),
        kinds,
        packDirectoryMirror: kinds.includes('pack') && kinds.includes('directory') && list.every((row) => row.packId || row.directoryId),
      }
    })
  const hostIndex = new Map()
  const addHost = (host, entry) => {
    if (!host) return
    const list = hostIndex.get(host) ?? []
    list.push(entry)
    hostIndex.set(host, list)
  }
  for (const row of rows) {
    if (/^https?:\/\//i.test(row.url)) {
      addHost(hostOf(row.url), { id: row.id, kind: row.directoryId ? 'directory' : row.packId ? 'pack' : row.enabled ? 'default' : 'optional' })
    } else if (row.finalUrl) {
      addHost(hostOf(row.finalUrl), { id: row.id, kind: 'adapter' })
    }
  }
  const outletOverlaps = [...hostIndex.entries()]
    .filter(([, list]) => list.some((entry) => entry.kind === 'adapter') && list.some((entry) => entry.kind !== 'adapter'))
    .map(([host, list]) => ({
      host,
      matches: [...new Set(list.map((entry) => `${entry.kind}:${entry.id}`))],
    }))
  return {
    duplicateUrlGroupCount: duplicateUrlGroups.length,
    mirrorPackDirectoryGroupCount: duplicateUrlGroups.filter((group) => group.packDirectoryMirror).length,
    uniqueFetchUrls: new Set(targets.filter((target) => !target.adapter).map((target) => target.url)).size + targets.filter((target) => target.adapter).length,
    duplicateUrlGroups,
    outletOverlaps,
  }
}

const audit = buildAudit()
const passedRows = rows.filter((row) => row.pass)
const enabledRows = rows.filter((row) => row.enabled)
const freshnessCounts = {}
for (const status of ['fresh', 'aging', 'stale', 'zombie', 'unknown', 'observation-only']) {
  freshnessCounts[status] = rows.filter((row) => row.freshnessStatus === status).length
}
const readabilityRows = rows.filter((row) => row.readability)
const summary = {
  total: rows.length,
  passed: passedRows.length,
  failed: rows.length - passedRows.length,
  stable: rows.filter((row) => row.pass && !row.intermittent).length,
  intermittent: rows.filter((row) => row.intermittent).length,
  enabledTotal: enabledRows.length,
  enabledPassed: enabledRows.filter((row) => row.pass).length,
  defaultCatalog: {
    cnDirect: enabledRows.filter((row) => row.tier === 'cn-direct').length,
    global: enabledRows.filter((row) => row.tier === 'global').length,
  },
  packs: {
    count: SOURCE_PACKS.length,
    rows: rows.filter((row) => row.packId).length,
    passed: rows.filter((row) => row.packId && row.pass).length,
  },
  directory: {
    entries: SOURCE_DIRECTORY.length,
    rows: rows.filter((row) => row.directoryId).length,
    passed: rows.filter((row) => row.directoryId && row.pass).length,
  },
  freshness: freshnessCounts,
  zombies: rows.filter((row) => row.freshnessStatus === 'zombie').map((row) => ({
    id: row.id, enabled: row.enabled, newestPublishedAt: row.newestPublishedAt,
    newestItemAgeDays: row.newestItemAgeDays, tier: row.tier, ...(row.packId ? { packId: row.packId } : {}), ...(row.directoryId ? { directoryId: row.directoryId } : {}),
  })),
  staleSources: rows.filter((row) => row.freshnessStatus === 'stale').map((row) => ({
    id: row.id, enabled: row.enabled, newestPublishedAt: row.newestPublishedAt,
    newestItemAgeDays: row.newestItemAgeDays, tier: row.tier, ...(row.packId ? { packId: row.packId } : {}), ...(row.directoryId ? { directoryId: row.directoryId } : {}),
  })),
  missingTimeSources: rows.filter((row) => row.pass && row.parseableTime === 0).map((row) => ({
    id: row.id, count: row.count, timePolicy: row.timePolicy, enabled: row.enabled, tier: row.tier,
  })),
  lowExcerptSources: rows.filter((row) => row.pass && row.excerptRate < 0.5).map((row) => ({
    id: row.id, excerptRate: row.excerptRate, count: row.count, enabled: row.enabled,
  })),
  duplicateUrlSources: rows.filter((row) => row.pass && row.duplicateUrlRate >= 0.2).map((row) => ({
    id: row.id, duplicateUrlRate: row.duplicateUrlRate, uniqueUrlCount: row.uniqueUrlCount, count: row.count, enabled: row.enabled,
  })),
  domainDrifts: rows.filter((row) => row.pass && row.domainDrift).map((row) => ({
    id: row.id, url: row.url, finalUrl: row.finalUrl, enabled: row.enabled,
  })),
  redirects: rows.filter((row) => row.pass && row.redirected).map((row) => ({
    id: row.id, url: row.url, finalUrl: row.finalUrl, domainDrift: row.domainDrift, enabled: row.enabled,
  })),
  failures: rows.filter((row) => !row.pass).map((row) => ({
    id: row.id, tier: row.tier, enabled: row.enabled, httpStatus: row.httpStatus,
    errorKind: row.errorKind, failureClass: row.failureClass, error: row.error,
  })),
  readability: {
    requested: values['sample-readability'] ? readabilityLimit : 0,
    sampled: readabilityRows.length,
    ok: readabilityRows.filter((row) => row.readability.ok).length,
    failed: readabilityRows.filter((row) => !row.readability.ok).length,
  },
}

const report = {
  schema: 'glassnews-r26-source-probe-v1',
  probedAt: new Date().toISOString(),
  durationMs: Math.round(performance.now() - runStarted),
  options: {
    tier: values.tier,
    rounds,
    sampleReadability: Boolean(values['sample-readability']),
    readabilityLimit,
    thresholds: {
      freshnessDays: { fresh: FRESH_MAX_DAYS, aging: STALE_MAX_DAYS, stale: ZOMBIE_MAX_DAYS, zombie: `>${ZOMBIE_MAX_DAYS}` },
      excerptMinChars: EXCERPT_MIN_CHARS,
      timeoutMs: PROBE_TIMEOUT_MS,
    },
  },
  summary,
  audit,
  rows,
}

if (values.json) console.log(JSON.stringify(rows, null, 2))
else {
  console.table(rows.map((row) => ({
    id: row.id,
    tier: row.tier,
    enabled: row.enabled,
    pass: row.pass,
    httpStatus: row.httpStatus,
    latencyMs: row.latencyMs,
    count: row.count,
    parseableTime: row.parseableTime,
    sourceTimeKnown: row.sourceTimeKnown,
    excerptRate: row.excerptRate,
    duplicateUrlRate: row.duplicateUrlRate,
    freshnessStatus: row.freshnessStatus,
    newestItemAgeDays: row.newestItemAgeDays,
    failureClass: row.failureClass ?? '',
    errorKind: row.errorKind ?? '',
  })))
  console.log(`${summary.passed}/${summary.total} sources passed (enabled defaults ${summary.enabledPassed}/${summary.enabledTotal}; packs ${summary.packs.passed}/${summary.packs.rows}; directory ${summary.directory.passed}/${summary.directory.rows}; stable ${summary.stable}/${summary.total}, intermittent ${summary.intermittent})`)
  console.log(`freshness: fresh=${freshnessCounts.fresh} aging=${freshnessCounts.aging} stale=${freshnessCounts.stale} zombie=${freshnessCounts.zombie} unknown=${freshnessCounts.unknown} observation-only=${freshnessCounts['observation-only']}`)
  console.log(`cross-catalog duplicate URL groups: ${audit.duplicateUrlGroupCount} (mirror pack/directory ${audit.mirrorPackDirectoryGroupCount}); fetches deduplicated to ${audit.uniqueFetchUrls} unique targets for ${summary.total} rows`)
  if (values['sample-readability']) console.log(`readability sample: ${summary.readability.ok}/${summary.readability.sampled} ok`)
  if (summary.zombies.length) console.log(`zombies (>${ZOMBIE_MAX_DAYS}d): ${summary.zombies.map((row) => `${row.id}(${row.newestItemAgeDays}d)`).join(', ')}`)
  if (summary.missingTimeSources.length) console.log(`missing-time rows: ${summary.missingTimeSources.map((row) => row.id).join(', ')}`)
}
if (rows.some((row) => row.enabled && !row.pass)) process.exitCode = 1
if (values.report) {
  const reportPath = resolve(String(values.report))
  mkdirSync(dirname(reportPath), { recursive: true })
  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`)
  console.log(`wrote ${values.report}`)
}
if (values['write-lock']) {
  if (rows.some((row) => !row.pass)) throw new Error('Current catalog includes a failed source; lock left intact')
  if (rows.some((row) => row.intermittent)) process.stderr.write('[probe] warning: intermittent sources present; lock records round results\n')
  const reportUrl = new URL('tests/fixtures/sources-probe.json', repo)
  writeFileSync(reportUrl, JSON.stringify(rows, null, 2) + '\n')
  console.log('wrote tests/fixtures/sources-probe.json')
}
