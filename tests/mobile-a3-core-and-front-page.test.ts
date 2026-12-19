import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  buildReportDifference,
  classifyRumorDomain,
  classifySourceRumorSignal,
  comparableModels,
  computeClusterLifecycleBadges,
  computeLifecycleBadges,
  diffRevisionPair,
  parseDifferenceId,
  platformKeyOf,
  resolveRumorTransition,
  scoreFrontPageHeadline,
  type RevisionInput,
} from '@/core'
import { InMemoryMobileRepository } from '@/mobile/storage'
import type {
  MobileSourceRow,
  MobileTopicRow,
} from '@/mobile/storage'
import {
  buildMobileFrontPageOverview,
  getMobileReportDifference,
  getMobileTopicDifferences,
  recordMobileReportRevisions,
} from '@/mobile/engine/front-page-diff-service'

const ROOT = resolve(process.cwd())
const mkUrl = (host: string, path: string) => `https:/` + `/${host}${path}`

function makeSource(overrides: Partial<MobileSourceRow> & { id: string; title: string; excerpt: string }): MobileSourceRow {
  return {
    id: overrides.id,
    url: overrides.url ?? mkUrl('example.com', `/${overrides.id}`),
    normalized_url: overrides.normalized_url ?? overrides.url ?? mkUrl('example.com', `/${overrides.id}`),
    platform: overrides.platform ?? 'cls',
    region: overrides.region ?? 'cn',
    detected_lang: 'zh-CN',
    title: overrides.title,
    excerpt: overrides.excerpt,
    author_handle: '',
    published_at: overrides.published_at ?? null,
    source_updated_at: null,
    captured_at: overrides.captured_at ?? '2026-06-20T00:00:00.000Z',
    time_basis: overrides.time_basis ?? 'unknown',
    category: overrides.category ?? 'finance',
    source_rank: overrides.source_rank ?? 1,
    heat_raw: '100',
    network_tier: 'cn-direct',
    engagement_score: 50,
    is_ai_related: 0,
    ai_tags_json: '[]',
    culture_tags_json: '[]',
    source_label: overrides.source_label ?? 'CLS',
    content_hash: overrides.content_hash ?? overrides.id,
    raw_payload: '',
  }
}

function makeTopic(id: string, headline: string, updatedAt = '2026-06-20T00:00:00.000Z'): MobileTopicRow {
  return {
    id,
    headline,
    neutral_summary: '',
    category: 'finance',
    tags_json: '[]',
    heat_index: 80,
    temperature_gap_score: 0,
    temperature_gap_label: '',
    is_ai_related: 0,
    ai_tags_json: '[]',
    culture_tags_json: '[]',
    updated_at: updatedAt,
  }
}

function rev(partial: Partial<RevisionInput> & { id: number; title: string; excerpt: string }): RevisionInput {
  return {
    id: partial.id,
    topicId: partial.topicId ?? 'topic-1',
    sourceId: partial.sourceId ?? 'src-1',
    label: partial.label ?? 'CLS',
    observedAt: partial.observedAt ?? '2026-06-20T00:00:00.000Z',
    title: partial.title,
    excerpt: partial.excerpt,
    url: partial.url ?? mkUrl('example.com', '/story'),
    publishedAt: partial.publishedAt,
    timeBasis: partial.timeBasis ?? 'unknown',
  }
}

describe('Mobile Stage A3 W6 — Core portability + R17 front page / diff + R15 badges + R18 rumor', () => {
  it('keeps the 8 shared *-pure core modules free of electron / node: / linkedom / Buffer imports', () => {
    const files = [
      'report-diff-pure.ts',
      'rumor-pure.ts',
      'feed-sync-protocols-pure.ts',
      'feed-discovery-pure.ts',
      'web-watch-pure.ts',
      'search-watch-pure.ts',
      'byok-provider-pure.ts',
      'briefing-stats-pure.ts',
    ]
    const forbidden = [
      /from\s+['"]electron['"]/,
      /from\s+['"]node:[^'"]+['"]/,
      /from\s+['"]linkedom['"]/,
      /\bBuffer\.(?:from|alloc|concat|isBuffer)\b/,
    ]
    const violations: string[] = []
    for (const file of files) {
      const content = readFileSync(join(ROOT, 'src', 'core', file), 'utf8')
      for (const pattern of forbidden) {
        if (pattern.test(content)) violations.push(`${file} matched ${pattern.source}`)
      }
    }
    expect(violations).toEqual([])
  })

  it('scores the R17 front page with the frozen 35% / 30% / 20% / 15% weights', () => {
    const nowMs = Date.parse('2026-06-20T12:00:00.000Z')
    const full = scoreFrontPageHeadline({
      coverageCount: 3,
      bestRank: 1,
      nowMs,
      latestRevisionMs: nowMs,
      effectiveUpdate: true,
      surgeDelta: 20,
    })
    expect(full).toBeCloseTo(1, 5)
    const zero = scoreFrontPageHeadline({
      coverageCount: 0,
      bestRank: null,
      nowMs,
      latestRevisionMs: nowMs - 48 * 3_600_000,
      effectiveUpdate: false,
      surgeDelta: 0,
    })
    expect(zero).toBe(0)
    // coverage dominates a same-rank same-freshness comparison
    const moreCoverage = scoreFrontPageHeadline({ coverageCount: 3, bestRank: 5, nowMs, latestRevisionMs: nowMs, effectiveUpdate: false, surgeDelta: 0 })
    const lessCoverage = scoreFrontPageHeadline({ coverageCount: 1, bestRank: 5, nowMs, latestRevisionMs: nowMs, effectiveUpdate: false, surgeDelta: 0 })
    expect(moreCoverage).toBeGreaterThan(lessCoverage)
  })

  it('detects verifiable number / date / status differences but rejects different models, years and pure reprints', () => {
    const numberDiff = diffRevisionPair(
      rev({ id: 1, title: '公司员工人数', excerpt: '公司员工人数为100人。' }),
      rev({ id: 2, title: '公司员工人数', excerpt: '公司员工人数为200人。' }),
    )
    expect(numberDiff.some((d) => d.kind === 'number' && d.beforeValue.includes('100') && d.afterValue.includes('200'))).toBe(true)

    const dateDiff = diffRevisionPair(
      rev({ id: 1, title: '发布会时间', excerpt: '新品发布会定于2026年6月10日举行。' }),
      rev({ id: 2, title: '发布会时间', excerpt: '新品发布会定于2026年6月18日举行。' }),
    )
    expect(dateDiff.some((d) => d.kind === 'date')).toBe(true)

    // Different model/year -> conservative reject
    expect(comparableModels('iPhone 15 销量', 'iPhone 16 销量')).toBe(false)
    const modelDiff = diffRevisionPair(
      rev({ id: 1, title: 'iPhone 15 销量', excerpt: 'iPhone 15 销量为100万台。' }),
      rev({ id: 2, title: 'iPhone 16 销量', excerpt: 'iPhone 16 销量为200万台。' }),
    )
    expect(modelDiff).toEqual([])

    const yearDiff = diffRevisionPair(
      rev({ id: 1, title: '营收', excerpt: '2024年营收为100亿元。' }),
      rev({ id: 2, title: '营收', excerpt: '2025年营收为200亿元。' }),
    )
    expect(yearDiff).toEqual([])

    // Pure reprint (same normalized text) -> no difference
    const reprint = diffRevisionPair(
      rev({ id: 1, title: '同一条报道', excerpt: '完全相同的内容。' }),
      rev({ id: 2, title: '同一条报道', excerpt: '完全相同的内容。' }),
    )
    expect(reprint).toEqual([])
  })

  it('handles debunk context: rumor -> official debunk registers as a status change', () => {
    const before = rev({ id: 1, title: '某公司将被收购', excerpt: '网传该公司将被收购。' })
    const after = rev({ id: 2, title: '某公司将被收购', excerpt: '官方辟谣：网传该公司将被收购系不实消息。' })
    const diffs = diffRevisionPair(before, after)
    expect(diffs.some((d) => d.kind === 'status')).toBe(true)

    // Evidence honesty: unknown time basis must not fabricate publishedAt
    const diff = diffs.find((d) => d.kind === 'status')!
    const built = buildReportDifference(before, after, diff)
    expect(built.before.timeBasis).toBe('unknown')
    expect(built.before.publishedAt).toBeUndefined()
    expect(built.after.publishedAt).toBeUndefined()
    const parsed = parseDifferenceId(built.id)
    expect(parsed?.kind).toBe('status')
  })

  it('computes R15 lifecycle badges (new / surging / evergreen) deterministically', () => {
    const nowMs = Date.parse('2026-06-20T12:00:00.000Z')
    const fresh = computeLifecycleBadges({ firstSeenAt: '2026-06-20T11:30:00.000Z', consecutiveRuns: 1, rankDelta: 8 }, nowMs)
    expect(fresh).toContain('new')
    expect(fresh).toContain('surging')

    const evergreen = computeLifecycleBadges({ firstSeenAt: '2026-06-01T00:00:00.000Z', consecutiveRuns: 9, rankDelta: 0 }, nowMs)
    expect(evergreen).toContain('evergreen')
    expect(evergreen).not.toContain('new')

    expect(platformKeyOf('rss', 'Finance Wire')).toBe('rss:Finance Wire')
    expect(platformKeyOf('weibo')).toBe('weibo')

    const cluster = computeClusterLifecycleBadges(
      {
        sources: [
          { platform: 'weibo', firstSeenAt: '2026-06-20T11:40:00.000Z', consecutiveRuns: 1, rankDelta: 6 },
          { platform: 'cls', firstSeenAt: '2026-06-20T11:45:00.000Z', consecutiveRuns: 1, rankDelta: 0 },
        ],
      },
      nowMs,
    )
    expect(cluster).toContain('new')
    expect(cluster).toContain('surging')
  })

  it('classifies R18 rumor signals and aggregates event-level transitions', () => {
    expect(classifySourceRumorSignal({ id: 'a', url: mkUrl('x.com', '/1'), platform: 'weibo', title: '网传某明星将退圈', excerpt: '知情人士透露' } as never).signal).toBe('rumor')
    expect(classifySourceRumorSignal({ id: 'b', url: mkUrl('x.com', '/2'), platform: 'cls', title: '官方辟谣：系不实消息', excerpt: '已辟谣' } as never).signal).toBe('debunked')
    expect(classifySourceRumorSignal({ id: 'c', url: mkUrl('x.com', '/3'), platform: 'cls', title: '官方确认属实', excerpt: '正式宣布' } as never).signal).toBe('confirmed')
    expect(classifySourceRumorSignal({ id: 'd', url: mkUrl('x.com', '/4'), platform: 'polymarket', title: 'Market Odds', excerpt: '0.63' } as never).signal).toBe('market_signal')
    expect(classifySourceRumorSignal({ id: 'e', url: mkUrl('x.com', '/5'), platform: 'cls', title: '普通财经报道', excerpt: '常规内容' } as never).signal).toBe('none')

    expect(classifyRumorDomain('tech', '新一代芯片发布', '')).toBe('tech-ai')
    expect(classifyRumorDomain('sports', '英超转会传闻', '')).toBe('sports')

    const unverified = resolveRumorTransition(
      [{ sourceId: 's1', title: '网传某公司将裁员', signal: 'rumor', rumorSnippet: '网传某公司将裁员', capturedAt: '2026-06-20T10:00:00.000Z' }],
      '2026-06-20T10:00:00.000Z',
    )
    expect(unverified.autoState).toBe('unverified')
    expect(unverified.beforeSourceId).toBe('s1')

    const debunked = resolveRumorTransition(
      [
        { sourceId: 's1', title: '网传某公司将裁员', signal: 'rumor', rumorSnippet: '网传某公司将裁员', capturedAt: '2026-06-20T10:00:00.000Z' },
        { sourceId: 's2', title: '官方辟谣：不实消息', signal: 'debunked', rumorSnippet: '官方辟谣：不实消息', capturedAt: '2026-06-20T12:00:00.000Z' },
      ],
      '2026-06-20T12:00:00.000Z',
    )
    expect(debunked.autoState).toBe('debunked')
    expect(debunked.beforeSourceId).toBe('s1')
    expect(debunked.afterSourceId).toBe('s2')

    const confirmed = resolveRumorTransition(
      [
        { sourceId: 's1', title: '网传将发布新品', signal: 'rumor', rumorSnippet: '网传将发布新品' },
        { sourceId: 's2', title: '官方确认属实', signal: 'confirmed', rumorSnippet: '官方确认属实' },
      ],
      '2026-06-20T12:00:00.000Z',
    )
    expect(confirmed.autoState).toBe('confirmed')
  })

  it('separates observed time from publication corrections and ignores repeated captures', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    const source = makeSource({
      id: 'report', title: 'Report', excerpt: 'Same content', time_basis: 'published',
      published_at: '2026-06-19T12:00:00.000Z',
    })
    await repo.upsertSources([source])
    await repo.replaceTopicsAndLinks([makeTopic('topic', 'Report')], [{ topic_id: 'topic', source_id: source.id }])
    await recordMobileReportRevisions(repo)
    await repo.upsertSources([{ ...source, published_at: '2026-06-19T13:00:00.000Z' }])
    expect(await recordMobileReportRevisions(repo)).toEqual({ revisions: 1, rankSnapshots: 0 })
    expect(await recordMobileReportRevisions(repo)).toEqual({ revisions: 0, rankSnapshots: 0 })
    expect((await repo.listReportRevisions('topic'))[1]).toMatchObject({
      observed_at: source.captured_at, published_at: '2026-06-19T13:00:00.000Z',
    })
  })

  it('records report revisions only on genuine change and builds the deterministic front page (unverified excluded)', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    const nowIso = '2026-06-20T12:00:00.000Z'

    await repo.upsertSources([
      makeSource({ id: 'src-1', title: '公司员工人数', excerpt: '公司员工人数为100人。', source_rank: 2, captured_at: '2026-06-20T10:00:00.000Z' }),
      makeSource({ id: 'src-2', title: 'AI 芯片发布', excerpt: '网传新一代芯片将发布。', source_rank: 3, captured_at: '2026-06-20T10:05:00.000Z', category: 'tech', platform: 'weibo' }),
    ])
    await repo.replaceTopicsAndLinks(
      [makeTopic('topic-1', '某公司员工人数变化'), makeTopic('topic-2', 'AI 芯片传闻')],
      [
        { topic_id: 'topic-1', source_id: 'src-1' },
        { topic_id: 'topic-2', source_id: 'src-2' },
      ],
    )

    const first = await recordMobileReportRevisions(repo, nowIso)
    expect(first.revisions).toBe(2)

    // Idempotent second pass with no change -> no new revisions
    const second = await recordMobileReportRevisions(repo, nowIso)
    expect(second.revisions).toBe(0)

    // Change src-1 excerpt -> append exactly one revision
    await repo.upsertSources([
      makeSource({ id: 'src-1', title: '公司员工人数', excerpt: '公司员工人数为200人。', source_rank: 1, captured_at: '2026-06-20T11:30:00.000Z' }),
    ])
    const third = await recordMobileReportRevisions(repo, '2026-06-20T11:35:00.000Z')
    expect(third.revisions).toBe(1)

    // Mark topic-2 as unverified rumor -> excluded from headlines
    await repo.upsertTopicRumorState({
      topic_id: 'topic-2',
      auto_state: 'unverified',
      effective_state: 'unverified',
      user_override_state: null,
      user_override_note: '',
      user_override_at: null,
      rumor_domain: 'tech-ai',
      before_source_id: 'src-2',
      before_snippet: '网传新一代芯片将发布',
      after_source_id: null,
      after_snippet: null,
      transitioned_at: null,
      updated_at: nowIso,
    })

    const overview = await buildMobileFrontPageOverview(repo, { now: new Date(nowIso) })
    expect(overview.headlines.length).toBeLessThanOrEqual(3)
    expect(overview.headlines.some((h) => h.topicId === 'topic-2')).toBe(false)
    expect(overview.hasHistory).toBe(true)
    expect(overview.changes.length).toBeLessThanOrEqual(2)

    const diffs = await getMobileTopicDifferences(repo, 'topic-1')
    expect(diffs.some((d) => d.kind === 'number')).toBe(true)
    const firstDiff = diffs.find((d) => d.kind === 'number')!
    const resolved = await getMobileReportDifference(repo, 'topic-1', firstDiff.id)
    expect(resolved?.id).toBe(firstDiff.id)
    // Wrong topic id must not resolve
    expect(await getMobileReportDifference(repo, 'topic-2', firstDiff.id)).toBeNull()
  })
})
