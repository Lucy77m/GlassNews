import { mkdirSync, writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

import { migrateDatabase } from '../electron/backend/database'
import { addDossierItem, buildDossierPacket, createDossier, listDossiers } from '../electron/backend/dossier-store'
import { buildFrontPageOverview, getReportDifferenceById } from '../electron/backend/front-page'
import { askLocalLibrary, getTopicCoverage } from '../electron/backend/library-qa'
import { getTrendSeries, progressScope } from '../electron/backend/progress'
import { buildTopicProvenancePacket } from '../electron/backend/provenance'
import { listRumorTopics } from '../electron/backend/rumor-engine'
import { inferWebWatchSelectors } from '../electron/backend/web-watch-engine'
import { buildCitationExport } from '../src/lib/citation-export'
import { buildCreatorBrief, buildResearchBrief } from '../src/lib/creator-briefs'
import { generateWeeklyReview } from '../electron/backend/weekly-review'
import { computeLocalReadingStats } from '../electron/backend/reading-stats'
import { mergeLocalSyncEnvelope } from '../electron/backend/local-sync-merge'
import { renderStandaloneBroadsheetHtml } from '../electron/backend/broadsheet-html-exporter'
import type { LocalSyncEnvelope } from '../src/contracts/r21'
import { fetchTopicDiscussions } from '../electron/backend/comments/aggregator'
import { buildCommentCacheKey, writeCommentCache } from '../electron/backend/comments/cache-store'
import { sanitizeCommentThread, type RawExternalCommentInput } from '../electron/backend/comments/sanitize'
import { assignFeedUrlToGroup, listFeedGroups } from '../electron/backend/feed-groups'
import {
  SOURCE_DIRECTORY,
  filterSourceDirectory,
  type SourceDirectoryEntry,
} from '../src/contracts/source-directory'
import type { CommentSourceResult, ExternalComment, TopicDiscussionsResult } from '../src/contracts/r22'

const makeHttps = (host: string, path: string) => ['https:', '', host, path].join('/')

function measurePercentiles(work: () => unknown, warm = 5, runs = 25): { p50Ms: number; p95Ms: number } {
  for (let i = 0; i < warm; i += 1) work()
  const samples = Array.from({ length: runs }, () => {
    const start = performance.now()
    work()
    return performance.now() - start
  }).sort((a, b) => a - b)
  const p50 = samples[Math.max(0, Math.ceil(samples.length * 0.5) - 1)]
  const p95 = samples[Math.max(0, Math.ceil(samples.length * 0.95) - 1)]
  return {
    p50Ms: Number(p50.toFixed(2)),
    p95Ms: Number(p95.toFixed(2)),
  }
}

async function measureAsyncPercentiles(
  work: () => Promise<unknown>,
  warm = 5,
  runs = 25,
): Promise<{ p50Ms: number; p95Ms: number }> {
  for (let i = 0; i < warm; i += 1) await work()
  const samples: number[] = []
  for (let i = 0; i < runs; i += 1) {
    const start = performance.now()
    await work()
    samples.push(performance.now() - start)
  }
  samples.sort((a, b) => a - b)
  const p50 = samples[Math.max(0, Math.ceil(samples.length * 0.5) - 1)]
  const p95 = samples[Math.max(0, Math.ceil(samples.length * 0.95) - 1)]
  return {
    p50Ms: Number(p50.toFixed(2)),
    p95Ms: Number(p95.toFixed(2)),
  }
}

function buildWatchListHtml(itemCount: number): string {
  const items: string[] = []
  for (let i = 1; i <= itemCount; i += 1) {
    items.push(
      `<article class="news-item"><h2 class="title"><a href="/news/${i}">News headline ${i}</a></h2>` +
      `<p class="summary">Summary ${i} with market and technology details</p>` +
      `<time datetime="2026-12-17T0${i % 10}:00:00.000Z">12-17</time></article>`,
    )
  }
  return `<!doctype html><html><head><title>Bench Watch</title></head><body>${items.join('')}</body></html>`
}

function seedWatchTopic(db: DatabaseSync, topicId: string, sourceCount: number, nowIso: string): void {
  const platforms: Array<[string, string, string]> = [
    ['cls', 'cn', '财联社'],
    ['reuters', 'global', 'Reuters'],
    ['weibo', 'cn', '微博热搜'],
    ['github', 'global', 'GitHub'],
    ['gov', 'cn', '政府公告'],
  ]
  const insertSource = db.prepare(`
    INSERT OR REPLACE INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', 'neutral', 'source-published', ?)
  `)
  const insertLink = db.prepare('INSERT OR IGNORE INTO topic_sources(topic_id, source_id) VALUES (?, ?)')
  const insertProv = db.prepare(`
    INSERT OR REPLACE INTO source_provenance(source_id, shingle_sig, reprint_group_key, is_reprint, provenance_kind, rumor_signal, computed_at)
    VALUES (?, ?, ?, ?, ?, 'none', ?)
  `)
  for (let i = 0; i < sourceCount; i += 1) {
    const sid = `watch-${topicId}-s${i}`
    const [platform, region, label] = platforms[i % platforms.length]
    const isReprint = i % 9 === 8
    insertSource.run(
      sid,
      makeHttps('watch.bench', `${topicId}/${i}`),
      platform,
      region,
      `Watch source ${i} for ${topicId}`,
      `Watch excerpt ${i}: revenue climbed ${10 + (i % 15)} percent in Q4`,
      nowIso,
      nowIso,
      `hw-${topicId}-${i}`,
      label,
    )
    insertLink.run(topicId, sid)
    insertProv.run(
      sid,
      String(i + 1).padStart(16, '0'),
      `rg-watch-${topicId}-${Math.floor(i / 2)}`,
      isReprint ? 1 : 0,
      isReprint ? 'syndicated_reprint' : i % 5 === 4 ? 'primary_clue' : 'earliest_observed',
      nowIso,
    )
  }
}

function buildDirtyComments(count: number, nowMs: number): RawExternalCommentInput[] {
  return Array.from({ length: count }, (_, i) => {
    const externalId = String(1000 + i)
    return {
      externalId,
      parentId: i === 0 ? undefined : String(1000 + Math.floor((i - 1) / 2)),
      author: i % 5 === 0 ? `<b>user${i}</b><script>alert(${i})</script>` : `user_${i}`,
      authorUrl: makeHttps('example.com', `u/${i}?utm_source=bench`),
      body:
        `<article><p>Bench comment ${i} <script>alert('x${i}')</script>` +
        `<img src=x onerror="alert(${i})"><a href="${makeHttps('example.com', `c/${i}`)}">source link</a> ` +
        `${'substantive discussion text '.repeat(6)}</p></article>`,
      publishedAt: new Date(nowMs - i * 45_000).toISOString(),
      likeCount: (i * 7) % 97,
      replyCount: i % 3,
      depth: i % 4,
      url: makeHttps('example.com', `c/${i}`),
    }
  })
}

function buildCachedTopicPayload(topicId: string, nowIso: string, count: number): TopicDiscussionsResult {
  const nowMs = Date.parse(nowIso)
  const comments: ExternalComment[] = Array.from({ length: count }, (_, i) => {
    const id = `hackernews:${i + 1}`
    const hasParent = i > 0 && i % 5 === 0
    return {
      id,
      platform: 'hackernews',
      platformLabel: 'Hacker News',
      externalId: String(i + 1),
      ...(hasParent ? { parentId: `hackernews:${i}` } : {}),
      author: `bench_user_${i}`,
      authorUrl: makeHttps('news.ycombinator.com', `user?id=bench_user_${i}`),
      body: `Benchmark comment ${i} for cached topic discussions with enough words.`,
      publishedAt: new Date(nowMs - i * 60_000).toISOString(),
      likeCount: count - i,
      replyCount: hasParent ? 1 : 0,
      depth: hasParent ? 1 : 0,
      url: makeHttps('news.ycombinator.com', `item?id=${i + 1}`),
    }
  })
  const source: CommentSourceResult = {
    platform: 'hackernews',
    platformLabel: 'Hacker News',
    status: 'ok',
    role: 'primary',
    sourceUrl: 'https://news.ycombinator.com/item?id=1',
    sourceLabel: 'Hacker News',
    comments,
    totalCount: count,
    truncated: false,
    fromCache: false,
    fetchedAt: nowIso,
  }
  return {
    ok: true,
    scope: 'topic',
    topicId,
    headline: `Benchmark topic ${topicId}`,
    sources: [source],
    comments,
    totalCount: count,
    fromCache: false,
    fetchedAt: nowIso,
  }
}

describe('R22 Performance Benchmark · Directory Filter, Comment Sanitizer/Cache & Feed Group P95', () => {
  it('smoke-checks R22 directory, comment cache/sanitizer and feed group pipeline before the gated benchmark', async () => {
    const db = new DatabaseSync(':memory:')
    try {
      migrateDatabase(db)
      const now = new Date('2026-12-17T12:00:00.000Z')
      const nowIso = now.toISOString()
      const nowMs = now.getTime()
      db.prepare(`
        INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
        VALUES ('smoke-topic', 'R22 冒烟议题', '摘要', '[]', 'tech', 80, 0, '', '[]', ?)
      `).run(nowIso)

      const directoryEntries: SourceDirectoryEntry[] = [
        ...SOURCE_DIRECTORY,
        { ...SOURCE_DIRECTORY[0], id: 'dir-bench-extra' },
      ]
      expect(directoryEntries).toHaveLength(100)
      const filtered = filterSourceDirectory(directoryEntries, {
        query: 'solidot',
        tier: 'all',
        category: 'all',
        capability: 'fulltext',
        language: 'all',
      })
      expect(filtered.some((entry) => entry.id === 'dir-cn-solidot')).toBe(true)

      const thread = sanitizeCommentThread(buildDirtyComments(24, nowMs), {
        platform: 'hackernews',
        platformLabel: 'Hacker News',
        nowMs,
      })
      expect(thread.comments).toHaveLength(24)
      expect(thread.comments.every((c) => !/<script/i.test(c.body) && !/onerror/i.test(c.body))).toBe(true)
      expect(thread.comments.every((c) => c.depth <= 2)).toBe(true)

      const payload = buildCachedTopicPayload('smoke-topic', nowIso, 12)
      const cacheKey = buildCommentCacheKey('topic', 'smoke-topic')
      expect(
        writeCommentCache(db, {
          cacheKey,
          scopeKind: 'topic',
          targetId: 'smoke-topic',
          payload,
          commentCount: 12,
          nowMs,
        }),
      ).toBe(true)
      const cached = await fetchTopicDiscussions(
        db,
        { topicId: 'smoke-topic', allowLiveFetch: false },
        { now: () => nowMs },
      )
      expect(cached.ok).toBe(true)
      expect(cached.fromCache).toBe(true)
      expect(cached.totalCount).toBe(12)
      expect(cached.sources[0]?.fromCache).toBe(true)
      expect(cached.comments).toHaveLength(12)

      const root = assignFeedUrlToGroup(
        db,
        { feedUrl: 'https://feeds.example.com/root.xml', feedTitle: 'Root Feed', groupName: '科技' },
        nowIso,
      )
      expect(root.ok).toBe(true)
      const child = assignFeedUrlToGroup(
        db,
        {
          feedUrl: 'https://feeds.example.com/child.xml',
          feedTitle: 'Child Feed',
          groupName: 'AI',
          parentId: root.groupId,
        },
        nowIso,
      )
      expect(child.ok).toBe(true)
      const groups = listFeedGroups(db)
      expect(groups.groups).toHaveLength(2)
      expect(groups.groups.reduce((sum, group) => sum + group.memberCount, 0)).toBe(2)
      expect(groups.groups.find((group) => group.name === 'AI')?.depth).toBe(1)
    } finally {
      db.close()
    }
  }, 30_000)

  it.skipIf(process.env.GLASSNEWS_R22_BENCHMARK !== '1')(
    'measures R22 P95 benchmarks and R18/R19/R20/R21 15-budget zero-regression on 10k topics / 100k sources / 1M observations',
    async () => {
      const db = new DatabaseSync(':memory:')
      try {
        migrateDatabase(db)
        const now = new Date('2026-12-17T12:00:00.000Z')
        const nowIso = now.toISOString()
        const nowMs = now.getTime()
        const windowStart = new Date(now.getTime() - 24 * 3_600_000).toISOString()
        const tOld = new Date(now.getTime() - 30 * 3_600_000).toISOString()
        const tRecent = new Date(now.getTime() - 3_600_000).toISOString()
        const baseHost = makeHttps('example.com', '')

        db.exec(`
          WITH RECURSIVE ids(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM ids WHERE i < 10000)
          INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
          SELECT 't'||i, 'Public report '||i, 'Neutral summary '||i, '[]', CASE WHEN i%3=0 THEN 'finance' WHEN i%3=1 THEN 'tech' ELSE 'hot' END, (i%100), 0, '', '[]', '${nowIso}' FROM ids;

          WITH RECURSIVE ids(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM ids WHERE i < 100000)
          INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
          SELECT 's'||i, '${baseHost}'||i, CASE WHEN i%2=0 THEN 'reuters' ELSE 'weibo' END, CASE WHEN i%2=0 THEN 'global' ELSE 'cn' END,
            'Article '||i||' revenue +'||(10 + i%20)||'%', 'Excerpt '||i||' Q4 volume '||(100 + i%500),
            '${windowStart}', '${nowIso}', 'h'||i, '{}', 'neutral', 'source-published', CASE WHEN i%2=0 THEN 'Reuters' ELSE 'Weibo' END
          FROM ids;

          WITH RECURSIVE ids(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM ids WHERE i < 2000)
          INSERT INTO topic_sources(topic_id, source_id)
          SELECT 't'||((i-1)%500 + 1), 's'||i FROM ids;

          WITH RECURSIVE ids(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM ids WHERE i < 2000)
          INSERT INTO source_provenance(source_id, shingle_sig, reprint_group_key, is_reprint, provenance_kind, rumor_signal, computed_at)
          SELECT 's'||i, '0000000000000001', 'rg-'||((i-1)%500 + 1), CASE WHEN i%2=0 THEN 1 ELSE 0 END,
            CASE WHEN i%2=0 THEN 'syndicated_reprint' ELSE 'earliest_observed' END, 'rumor', '${nowIso}'
          FROM ids;

          WITH RECURSIVE ids(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM ids WHERE i < 500)
          INSERT INTO topic_rumor_state(topic_id, rumor_domain, auto_state, before_source_id, before_snippet, after_source_id, after_snippet, transitioned_at, updated_at)
          SELECT 't'||i,
            CASE WHEN i%5=0 THEN 'tech-ai' WHEN i%5=1 THEN 'finance-biz' WHEN i%5=2 THEN 'society' WHEN i%5=3 THEN 'ent-gossip' ELSE 'sports' END,
            CASE WHEN i%4=0 THEN 'confirmed' WHEN i%4=1 THEN 'debunked' WHEN i%4=2 THEN 'disputed' ELSE 'unverified' END,
            's'||i, 'Initial rumor snippet '||i, 's'||(i+500), 'Official update snippet '||i, '${tRecent}', '${nowIso}'
          FROM ids;

          WITH RECURSIVE ids(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM ids WHERE i < 99)
          INSERT INTO topic_observations(topic_id, source_id, board, tier, observed_at, kind, title, excerpt, time_basis, rank, eligible)
          SELECT 't'||(((CAST(substr(s.id,2) AS INTEGER)-1)%10000)+1),
            s.id, 'board-'||(CAST(substr(s.id,2) AS INTEGER)%56), 'cn-direct',
            strftime('%Y-%m-%dT%H:%M:%fZ', '${nowIso}', '-'||(ids.i*7 + CAST(substr(s.id,2) AS INTEGER)%5)||' hours'),
            'sample', s.title, s.excerpt, 'source-published', 10 + (CAST(substr(s.id,2) AS INTEGER)%40), 0
          FROM ids
          CROSS JOIN (SELECT id, title, excerpt FROM sources WHERE CAST(substr(id,2) AS INTEGER) % 10 = 0) s;

          INSERT INTO observation_runs(board, observed_at, status, tier) VALUES ('board-1', '${nowIso}', 'success', 'cn-direct');
          INSERT INTO observation_runs(board, observed_at, status, tier) VALUES ('history', '2026-12-01T00:00:00.000Z', 'success', 'cn-direct');

          WITH RECURSIVE ids(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM ids WHERE i < 5000)
          INSERT INTO report_revisions(topic_id, source_id, board, observed_seq, observed_at, title, excerpt, url, published_at, time_basis, content_key, recorded_at)
          SELECT 't'||i, 's'||(i*10 - 9), 'board-1', 0, '${tOld}',
            'Order volume $'||(120+i%7), 'Quarterly data', '${baseHost}a', '${windowStart}', 'source-published', 'k-old-'||i, '${tOld}'
          FROM ids;

          WITH RECURSIVE ids(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM ids WHERE i < 5000)
          INSERT INTO report_revisions(topic_id, source_id, board, observed_seq, observed_at, title, excerpt, url, published_at, time_basis, content_key, recorded_at)
          SELECT 't'||i, 's'||(i*10 - 9), 'board-1', 0, '${tRecent}',
            'Order volume $'||(150+i%7), 'Quarterly data', '${baseHost}a', '${windowStart}', 'source-published', 'k-new-'||i, '${tRecent}'
          FROM ids;
        `)

        // R20 watch fixtures: enrich topic t1 with independent sources across all five coverage dimensions.
        seedWatchTopic(db, 't1', 40, nowIso)
        const watchHtml = buildWatchListHtml(80)
        const fetchImpl = async () => new Response(watchHtml, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })
        const pointPath = 'body:nth-of-type(1) > article:nth-of-type(1)'

        let targetDossierId = ''
        for (let d = 0; d < 50; d += 1) {
          const dossier = createDossier(db, {
            title: `Bench Dossier #${d + 1}`,
            angleNote: 'Scale verification dossier',
            targetPlatform: d % 4 === 0 ? 'wechat' : d % 4 === 1 ? 'bilibili' : d % 4 === 2 ? 'xiaohongshu' : 'research',
            status: d % 2 === 0 ? 'drafting' : 'researching',
            tags: ['benchmark', 'r20'],
          })
          if (d === 0) {
            targetDossierId = dossier.id
            for (let t = 1; t <= 10; t += 1) {
              addDossierItem(db, dossier.id, { itemKind: 'topic', entityId: `t${t}`, title: `Public report ${t}` })
            }
          } else {
            addDossierItem(db, dossier.id, { itemKind: 'topic', entityId: `t${(d % 50) + 1}`, title: `Public report ${(d % 50) + 1}` })
          }
        }

        const askStats = measurePercentiles(
          () => askLocalLibrary(db, { query: 'Order volume revenue', scopeKind: 'topic', scopeEntityId: 't1' }, nowIso),
          5,
          25,
        )
        const coverageStats = measurePercentiles(() => getTopicCoverage(db, 't1'), 5, 25)

        const inferSamples: number[] = []
        for (let i = 0; i < 5; i += 1) {
          await inferWebWatchSelectors({ pageUrl: 'https://watch.bench/list', pointPaths: [pointPath] }, { fetchImpl })
        }
        for (let i = 0; i < 25; i += 1) {
          const start = performance.now()
          const inferred = await inferWebWatchSelectors({ pageUrl: 'https://watch.bench/list', pointPaths: [pointPath] }, { fetchImpl })
          inferSamples.push(performance.now() - start)
          expect(inferred.ok).toBe(true)
          expect(inferred.matchedCount).toBe(80)
        }
        inferSamples.sort((a, b) => a - b)
        const inferP95Ms = Number(inferSamples[Math.max(0, Math.ceil(inferSamples.length * 0.95) - 1)].toFixed(2))

        const askSample = askLocalLibrary(db, { query: 'Order volume revenue', scopeKind: 'topic', scopeEntityId: 't1' }, nowIso)
        const coverageSample = getTopicCoverage(db, 't1')
        expect(askSample.citations.length).toBeGreaterThan(0)
        expect(coverageSample?.independentSourceCount).toBeGreaterThan(10)

        const listStats = measurePercentiles(() => listDossiers(db, { status: 'all', targetPlatform: 'all' }), 5, 25)
        const packetStats = measurePercentiles(() => buildDossierPacket(db, targetDossierId), 5, 25)
        const packet = buildDossierPacket(db, targetDossierId)!
        const briefAndCitationsStats = measurePercentiles(() => {
          buildCreatorBrief(packet, 'wechat', 'wechat-html')
          buildCreatorBrief(packet, 'bilibili', 'markdown')
          buildCreatorBrief(packet, 'xiaohongshu', 'markdown')
          buildResearchBrief(packet)
          for (const fmt of ['csl-json', 'bibtex', 'ris', 'gbt7714', 'apa7'] as const) {
            buildCitationExport(packet, fmt)
          }
        }, 5, 25)

        const changeRow = db.prepare('SELECT id, topic_id FROM report_revisions ORDER BY id ASC LIMIT 1').get() as { id: number; topic_id: string }
        const changeAfter = db.prepare('SELECT id, topic_id FROM report_revisions WHERE topic_id = ? ORDER BY id DESC LIMIT 1').get(changeRow.topic_id) as { id: number; topic_id: string }
        const differenceId = `${changeAfter.topic_id}|number|qty:USD|${changeRow.id}|${changeAfter.id}`
        const scope = progressScope({})

        const frontPageStats = measurePercentiles(() => buildFrontPageOverview(db, {}, {}, now), 3, 25)
        const rumorsListStats = measurePercentiles(() => listRumorTopics(db, { domain: 'all', status: 'all', hours: 72, limit: 60 }, now), 3, 25)
        const provenanceStats = measurePercentiles(() => buildTopicProvenancePacket(db, 't1'), 5, 25)
        const differenceStats = measurePercentiles(() => getReportDifferenceById(db, changeAfter.topic_id, differenceId), 5, 20)
        const trends30dStats = measurePercentiles(() => getTrendSeries(db, scope, 30, false, now), 1, 10)

        // R21 workloads: 7-day weekly review, local reading stats, 2,000-entity local sync merge and broadsheet HTML.
        for (let r = 0; r < 60; r += 1) {
          db.prepare(`INSERT INTO read_items(item_key, kind, read_at) VALUES (?, 'url', ?)`).run(
            `url:${makeHttps(`read${r % 9}.example.com`, `item/${r}`)}`,
            new Date(now.getTime() - (r % 7) * 3_600_000).toISOString(),
          )
        }
        const weeklyMetrics = measurePercentiles(() => generateWeeklyReview(db, { now }), 3, 25)
        const readingStatsMetrics = measurePercentiles(() => computeLocalReadingStats(db, { days: 7, now }), 3, 25)

        const makeSyncEnvelope = (deviceId: string, offset: number): LocalSyncEnvelope => {
          const entities = Array.from({ length: 1000 }, (_, i) => ({
            kind: (i % 2 === 0 ? 'highlight' : 'read_state') as 'highlight' | 'read_state',
            id: `${deviceId}-entity-${offset + i}`,
            updatedAt: new Date(now.getTime() - (i % 17) * 60_000).toISOString(),
            deviceId,
            payload: { note: `device-${deviceId}-${i}`, revision: i + offset },
          }))
          const tombstones = Array.from({ length: 100 }, (_, i) =>
            offset === 100
              ? { kind: 'highlight' as const, id: `dev-a-entity-${i}`, deletedAt: now.toISOString(), deviceId }
              : { kind: 'read_state' as const, id: `dev-b-entity-${i}`, deletedAt: now.toISOString(), deviceId },
          )
          return { schema: 1, deviceId, exportedAt: now.toISOString(), entities, tombstones }
        }
        const syncA = makeSyncEnvelope('dev-a', 0)
        const syncB = makeSyncEnvelope('dev-b', 100)
        const mergeMetrics = measurePercentiles(() => mergeLocalSyncEnvelope(syncA, syncB), 5, 25)

        const broadsheetInput = {
          kind: 'daily' as const,
          title: 'R22 基准大报日报',
          dateLine: '2026-12-17',
          paperTheme: 'newsprint-burgundy' as const,
          sections: Array.from({ length: 12 }, (_, s) => ({
            heading: `版块 ${s + 1}`,
            paragraphs: [`本版块第 ${s + 1} 段摘要，供本地大报导出基准使用。`],
            items: Array.from({ length: 4 }, (_, i) => ({
              title: `要闻标题 ${s + 1}-${i + 1}`,
              meta: '来源 · 刚刚',
              body: `要闻正文摘录 ${s + 1}-${i + 1}，包含本地证据与时间提示。`,
              url: makeHttps('example.com', `bench/${s}/${i}`),
            })),
          })),
        }
        const broadsheetMetrics = measurePercentiles(() => renderStandaloneBroadsheetHtml(broadsheetInput), 5, 25)

        // R22 workloads: 100-source directory filter, 120 dirty-HTML comment thread, cached topic discussions and 30/200 feed groups.
        const directoryEntries: SourceDirectoryEntry[] = [
          ...SOURCE_DIRECTORY,
          { ...SOURCE_DIRECTORY[0], id: 'dir-bench-extra' },
        ]
        expect(directoryEntries).toHaveLength(100)
        const directoryStats = measurePercentiles(
          () =>
            filterSourceDirectory(directoryEntries, {
              query: 'solidot',
              tier: 'all',
              category: 'all',
              capability: 'fulltext',
              language: 'all',
            }),
          5,
          25,
        )
        const directorySample = filterSourceDirectory(directoryEntries, {
          query: 'solidot',
          tier: 'all',
          category: 'all',
          capability: 'fulltext',
          language: 'all',
        })
        expect(directorySample.some((entry) => entry.id === 'dir-cn-solidot')).toBe(true)

        const dirtyComments = buildDirtyComments(120, nowMs)
        const sanitizeStats = measurePercentiles(
          () =>
            sanitizeCommentThread(dirtyComments, {
              platform: 'hackernews',
              platformLabel: 'Hacker News',
              nowMs,
            }),
          5,
          25,
        )
        const sanitizeSample = sanitizeCommentThread(dirtyComments, {
          platform: 'hackernews',
          platformLabel: 'Hacker News',
          nowMs,
        })
        expect(sanitizeSample.comments).toHaveLength(120)
        expect(sanitizeSample.comments.every((c) => !/<script/i.test(c.body) && !/onerror/i.test(c.body))).toBe(true)
        expect(sanitizeSample.comments.every((c) => c.depth <= 2)).toBe(true)

        const cachedPayload = buildCachedTopicPayload('t1', nowIso, 120)
        const writeCacheOk = writeCommentCache(db, {
          cacheKey: buildCommentCacheKey('topic', 't1'),
          scopeKind: 'topic',
          targetId: 't1',
          payload: cachedPayload,
          commentCount: 120,
          nowMs,
        })
        expect(writeCacheOk).toBe(true)
        const cachedTopicStats = await measureAsyncPercentiles(
          () => fetchTopicDiscussions(db, { topicId: 't1', allowLiveFetch: false }, { now: () => nowMs }),
          5,
          25,
        )
        const cachedTopicSample = await fetchTopicDiscussions(
          db,
          { topicId: 't1', allowLiveFetch: false },
          { now: () => nowMs },
        )
        expect(cachedTopicSample.ok).toBe(true)
        expect(cachedTopicSample.fromCache).toBe(true)
        expect(cachedTopicSample.totalCount).toBe(120)
        expect(cachedTopicSample.comments).toHaveLength(120)
        expect(cachedTopicSample.sources[0]?.fromCache).toBe(true)

        const insertFeedGroup = db.prepare(`
          INSERT INTO feed_groups (id, name, parent_id, sort_order, source, created_at, updated_at)
          VALUES (?, ?, ?, ?, 'manual', ?, ?)
        `)
        for (let g = 0; g < 30; g += 1) {
          insertFeedGroup.run(
            `bench-grp-${g}`,
            `基准分组 ${g + 1}`,
            g < 3 ? null : `bench-grp-${g - 3}`,
            g % 3,
            nowIso,
            nowIso,
          )
        }
        const insertFeedMember = db.prepare(`
          INSERT INTO feed_group_members (group_id, feed_url, feed_title, created_at)
          VALUES (?, ?, ?, ?)
        `)
        for (let m = 0; m < 200; m += 1) {
          const g = m % 30
          insertFeedMember.run(
            `bench-grp-${g}`,
            `https://feeds.bench.example/${g}/${m}.xml`,
            `Bench Feed ${m}`,
            nowIso,
          )
        }
        const feedGroupsStats = measurePercentiles(() => listFeedGroups(db), 5, 25)
        const feedGroupsSample = listFeedGroups(db)
        expect(feedGroupsSample.groups).toHaveLength(30)
        expect(feedGroupsSample.groups.reduce((sum, group) => sum + group.memberCount, 0)).toBe(200)

        const result = {
          generatedAt: new Date().toISOString(),
          cpu: cpus()[0]?.model.trim(),
          corpus: {
            topics: 10_000,
            sources: 100_000,
            observations: 1_000_000,
            rumorTopics: 500,
            dossiers: 50,
            watchTopicSources: 40,
            watchListItems: 80,
            askCitations: askSample.citations.length,
            coverageIndependentSources: coverageSample?.independentSourceCount ?? 0,
            syncEntities: 2_000,
            syncTombstones: 200,
            directoryEntries: 100,
            dirtyComments: 120,
            cachedTopicComments: 120,
            feedGroups: 30,
            feedGroupMembers: 200,
          },
          r22MetricsMs: {
            filterSourceDirectoryP50Ms: directoryStats.p50Ms,
            filterSourceDirectoryP95Ms: directoryStats.p95Ms,
            sanitizeExternalCommentsP50Ms: sanitizeStats.p50Ms,
            sanitizeExternalCommentsP95Ms: sanitizeStats.p95Ms,
            readCachedTopicDiscussionsP50Ms: cachedTopicStats.p50Ms,
            readCachedTopicDiscussionsP95Ms: cachedTopicStats.p95Ms,
            listFeedGroupsWithCountsP50Ms: feedGroupsStats.p50Ms,
            listFeedGroupsWithCountsP95Ms: feedGroupsStats.p95Ms,
          },
          r22BudgetsMs: {
            filterSourceDirectoryP95Ms: 5,
            sanitizeExternalCommentsP95Ms: 15,
            readCachedTopicDiscussionsP95Ms: 25,
            listFeedGroupsWithCountsP95Ms: 20,
          },
          r20MetricsMs: {
            askLocalLibraryP50Ms: askStats.p50Ms,
            askLocalLibraryP95Ms: askStats.p95Ms,
            computeTopicCoverageP50Ms: coverageStats.p50Ms,
            computeTopicCoverageP95Ms: coverageStats.p95Ms,
            inferWebWatchSelectorsP50Ms: Number(
              inferSamples[Math.max(0, Math.ceil(inferSamples.length * 0.5) - 1)].toFixed(2),
            ),
            inferWebWatchSelectorsP95Ms: inferP95Ms,
            listDossiersP95Ms: listStats.p95Ms,
            buildDossierPacketP95Ms: packetStats.p95Ms,
            buildCreatorBriefAndCitationsP95Ms: briefAndCitationsStats.p95Ms,
            frontPageP95Ms: frontPageStats.p95Ms,
            rumorsListP95Ms: rumorsListStats.p95Ms,
            provenancePacketP95Ms: provenanceStats.p95Ms,
            differenceP95Ms: differenceStats.p95Ms,
            trends30dP95Ms: trends30dStats.p95Ms,
          },
          r20BudgetsMs: {
            askLocalLibraryP95Ms: 120,
            computeTopicCoverageP95Ms: 15,
            inferWebWatchSelectorsP95Ms: 30,
          },
          r21MetricsMs: {
            generateWeeklyReviewP95Ms: weeklyMetrics.p95Ms,
            computeLocalReadingStatsP95Ms: readingStatsMetrics.p95Ms,
            mergeLocalSyncEnvelopeP95Ms: mergeMetrics.p95Ms,
            renderStandaloneBroadsheetHtmlP95Ms: broadsheetMetrics.p95Ms,
          },
          r21BudgetsMs: {
            generateWeeklyReviewP95Ms: 180,
            computeLocalReadingStatsP95Ms: 80,
            mergeLocalSyncEnvelopeP95Ms: 60,
            renderStandaloneBroadsheetHtmlP95Ms: 40,
          },
          zeroRegressionP95Ms: {
            generateWeeklyReviewP95Ms: weeklyMetrics.p95Ms,
            computeLocalReadingStatsP95Ms: readingStatsMetrics.p95Ms,
            mergeLocalSyncEnvelopeP95Ms: mergeMetrics.p95Ms,
            renderStandaloneBroadsheetHtmlP95Ms: broadsheetMetrics.p95Ms,
            askLocalLibraryP95Ms: askStats.p95Ms,
            computeTopicCoverageP95Ms: coverageStats.p95Ms,
            inferWebWatchSelectorsP95Ms: inferP95Ms,
            listDossiersP95Ms: listStats.p95Ms,
            buildDossierPacketP95Ms: packetStats.p95Ms,
            buildCreatorBriefAndCitationsP95Ms: briefAndCitationsStats.p95Ms,
            frontPageP95Ms: frontPageStats.p95Ms,
            rumorsListP95Ms: rumorsListStats.p95Ms,
            provenancePacketP95Ms: provenanceStats.p95Ms,
            differenceP95Ms: differenceStats.p95Ms,
            trends30dP95Ms: trends30dStats.p95Ms,
          },
          zeroRegressionBudgetsMs: {
            generateWeeklyReviewP95Ms: 180,
            computeLocalReadingStatsP95Ms: 80,
            mergeLocalSyncEnvelopeP95Ms: 60,
            renderStandaloneBroadsheetHtmlP95Ms: 40,
            askLocalLibraryP95Ms: 120,
            computeTopicCoverageP95Ms: 15,
            inferWebWatchSelectorsP95Ms: 30,
            listDossiersP95Ms: 100,
            buildDossierPacketP95Ms: 120,
            buildCreatorBriefAndCitationsP95Ms: 50,
            frontPageP95Ms: 150,
            rumorsListP95Ms: 150,
            provenancePacketP95Ms: 100,
            differenceP95Ms: 100,
            trends30dP95Ms: 300,
          },
          passed:
            directoryStats.p95Ms <= 5 &&
            sanitizeStats.p95Ms <= 15 &&
            cachedTopicStats.p95Ms <= 25 &&
            feedGroupsStats.p95Ms <= 20 &&
            weeklyMetrics.p95Ms <= 180 &&
            readingStatsMetrics.p95Ms <= 80 &&
            mergeMetrics.p95Ms <= 60 &&
            broadsheetMetrics.p95Ms <= 40 &&
            askStats.p95Ms <= 120 &&
            coverageStats.p95Ms <= 15 &&
            inferP95Ms <= 30 &&
            listStats.p95Ms <= 100 &&
            packetStats.p95Ms <= 120 &&
            briefAndCitationsStats.p95Ms <= 50 &&
            frontPageStats.p95Ms <= 150 &&
            rumorsListStats.p95Ms <= 150 &&
            provenanceStats.p95Ms <= 100 &&
            differenceStats.p95Ms <= 100 &&
            trends30dStats.p95Ms <= 300,
        }

        const outDir = resolve(process.cwd(), 'artifacts', 'r22')
        mkdirSync(outDir, { recursive: true })
        writeFileSync(join(outDir, 'benchmark-r22.json'), JSON.stringify(result, null, 2), 'utf8')
        process.stdout.write('R22 Benchmark ' + JSON.stringify(result) + '\n')

        expect(result.r22MetricsMs.filterSourceDirectoryP95Ms).toBeLessThanOrEqual(5)
        expect(result.r22MetricsMs.sanitizeExternalCommentsP95Ms).toBeLessThanOrEqual(15)
        expect(result.r22MetricsMs.readCachedTopicDiscussionsP95Ms).toBeLessThanOrEqual(25)
        expect(result.r22MetricsMs.listFeedGroupsWithCountsP95Ms).toBeLessThanOrEqual(20)
        expect(result.zeroRegressionP95Ms.generateWeeklyReviewP95Ms).toBeLessThanOrEqual(180)
        expect(result.zeroRegressionP95Ms.computeLocalReadingStatsP95Ms).toBeLessThanOrEqual(80)
        expect(result.zeroRegressionP95Ms.mergeLocalSyncEnvelopeP95Ms).toBeLessThanOrEqual(60)
        expect(result.zeroRegressionP95Ms.renderStandaloneBroadsheetHtmlP95Ms).toBeLessThanOrEqual(40)
        expect(result.zeroRegressionP95Ms.askLocalLibraryP95Ms).toBeLessThanOrEqual(120)
        expect(result.zeroRegressionP95Ms.computeTopicCoverageP95Ms).toBeLessThanOrEqual(15)
        expect(result.zeroRegressionP95Ms.inferWebWatchSelectorsP95Ms).toBeLessThanOrEqual(30)
        expect(result.zeroRegressionP95Ms.listDossiersP95Ms).toBeLessThanOrEqual(100)
        expect(result.zeroRegressionP95Ms.buildDossierPacketP95Ms).toBeLessThanOrEqual(120)
        expect(result.zeroRegressionP95Ms.buildCreatorBriefAndCitationsP95Ms).toBeLessThanOrEqual(50)
        expect(result.zeroRegressionP95Ms.frontPageP95Ms).toBeLessThanOrEqual(150)
        expect(result.zeroRegressionP95Ms.rumorsListP95Ms).toBeLessThanOrEqual(150)
        expect(result.zeroRegressionP95Ms.provenancePacketP95Ms).toBeLessThanOrEqual(100)
        expect(result.zeroRegressionP95Ms.differenceP95Ms).toBeLessThanOrEqual(100)
        expect(result.zeroRegressionP95Ms.trends30dP95Ms).toBeLessThanOrEqual(300)
      } finally {
        db.close()
      }
    },
    300_000,
  )
})
