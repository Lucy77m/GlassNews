import { describe, expect, it } from 'vitest'
import {
  InMemoryMobileRepository,
  MOBILE_SCHEMA_V3_TABLES,
  MOBILE_SCHEMA_V3_STATEMENTS,
  MOBILE_SCHEMA_VERSION,
  MOBILE_SCHEMA_ALL_TABLES,
  MOBILE_SCHEMA_TABLES,
  MOBILE_SCHEMA_V2_TABLES,
  runMobileRetentionCleanup,
  type MobileArticleCacheRow,
  type MobileSourceRow,
  type MobileTopicRow,
} from '@/mobile/storage'
import {
  cleanupMobileStorage,
  disableMobileDeadSources,
  getMobileStorageReport,
  runMobileStorageIntegrityCheck,
  vacuumMobileStorage,
} from '@/mobile/engine/storage-maintenance-service'

const mkUrl = (host: string, path: string) => `https:/` + `/${host}${path}`

function makeSource(id: string, capturedAt: string, url: string): MobileSourceRow {
  return {
    id,
    url,
    normalized_url: url,
    platform: 'cls',
    region: 'cn',
    detected_lang: 'zh-CN',
    title: `Title ${id}`,
    excerpt: `Excerpt ${id}`,
    author_handle: '',
    published_at: null,
    source_updated_at: null,
    captured_at: capturedAt,
    time_basis: 'unknown',
    category: 'finance',
    source_rank: 1,
    heat_raw: '100',
    network_tier: 'cn-direct',
    engagement_score: 50,
    is_ai_related: 0,
    ai_tags_json: '[]',
    culture_tags_json: '[]',
    source_label: 'CLS',
    content_hash: id,
    raw_payload: '',
  }
}

function makeTopic(id: string, updatedAt: string): MobileTopicRow {
  return {
    id,
    headline: `Topic ${id}`,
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

function makeArticle(urlHash: string, url: string, fetchedAt: string, pinned = 0): MobileArticleCacheRow {
  return {
    url_hash: urlHash,
    url,
    normalized_url: url,
    title: `Article ${urlHash}`,
    byline: '',
    site_name: 'Example',
    published_at: null,
    blocks_json: '[]',
    plain_text: 'Body',
    excerpt: 'Excerpt',
    content_source: 'readability',
    status: 'ready',
    error_message: null,
    fetched_at: fetchedAt,
    pinned_offline: pinned,
  }
}

describe('Mobile Stage A3 W6 — Storage schema v3, retention protection & storage maintenance', () => {
  it('upgrades to schema v3 with all 13 incremental tables and idempotent DDL', async () => {
    expect(MOBILE_SCHEMA_VERSION).toBeGreaterThanOrEqual(3)
    expect(MOBILE_SCHEMA_TABLES).toHaveLength(13)
    expect(MOBILE_SCHEMA_V2_TABLES).toHaveLength(8)
    expect(MOBILE_SCHEMA_V3_TABLES).toHaveLength(13)
    expect(MOBILE_SCHEMA_ALL_TABLES.length).toBeGreaterThanOrEqual(34)

    const joinedSql = MOBILE_SCHEMA_V3_STATEMENTS.join('\n')
    for (const table of MOBILE_SCHEMA_V3_TABLES) {
      expect(joinedSql).toContain(`CREATE TABLE IF NOT EXISTS ${table}`)
    }
    const repo = new InMemoryMobileRepository()
    await repo.init()
    expect(await repo.getSchemaVersion()).toBe(MOBILE_SCHEMA_VERSION)
    await repo.init()
    expect(await repo.getSchemaVersion()).toBe(MOBILE_SCHEMA_VERSION)
  })

  it('self-heals residual running copilot messages to aborted on init', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    await repo.upsertCopilotMessage({
      id: 'msg-1',
      session_id: 'sess-1',
      role: 'assistant',
      mode: 'byok_grounded',
      content: '',
      citations_json: '[]',
      provider_id: null,
      model: null,
      status: 'running',
      token_budget: 6000,
      tokens_used: 0,
      usage_estimated: 0,
      error_code: null,
      error_message: null,
      created_at: '2026-06-20T00:00:00.000Z',
    })
    // Re-run init to trigger self-heal
    await repo.init()
    const messages = await repo.listCopilotMessages('sess-1')
    expect(messages[0]?.status).toBe('aborted')
    // abortRunningCopilotMessages is idempotent once healed
    expect(await repo.abortRunningCopilotMessages()).toBe(0)
  })

  it('round-trips all v3 entities through the in-memory repository', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()

    const revId = await repo.insertReportRevision({
      topic_id: 't1',
      source_id: 's1',
      label: 'CLS',
      url: mkUrl('example.com', '/1'),
      title: 'Title',
      excerpt: 'Excerpt',
      observed_at: '2026-06-20T00:00:00.000Z',
      published_at: null,
      time_basis: 'unknown',
      content_hash: 'h1',
      created_at: '2026-06-20T00:00:00.000Z',
    })
    expect(revId).toBe(1)
    expect(await repo.listReportRevisions('t1')).toHaveLength(1)

    await repo.upsertSourceRankHistory({ topic_id: 't1', source_id: 's1', platform: 'cls', rank: 2, rank_delta: 1, captured_at: '2026-06-20T00:00:00.000Z' })
    expect(await repo.listSourceRankHistory('t1')).toHaveLength(1)

    await repo.upsertTopicRumorState({
      topic_id: 't1',
      auto_state: 'unverified',
      effective_state: 'unverified',
      user_override_state: null,
      user_override_note: '',
      user_override_at: null,
      rumor_domain: 'tech-ai',
      before_source_id: 's1',
      before_snippet: 'x',
      after_source_id: null,
      after_snippet: null,
      transitioned_at: null,
      updated_at: '2026-06-20T00:00:00.000Z',
    })
    expect((await repo.getTopicRumorState('t1'))?.effective_state).toBe('unverified')

    await repo.upsertTopicDossier({ id: 'd1', title: 'Dossier', angle: '', status: 'inbox', target_platform: 'wechat', created_at: '2026-06-20T00:00:00.000Z', updated_at: '2026-06-20T00:00:00.000Z' })
    await repo.upsertDossierItem({ id: 'di1', dossier_id: 'd1', item_kind: 'topic', entity_id: 't1', url: mkUrl('example.com', '/1'), title: 'Item', excerpt: '', user_note: '', sort_order: 0, added_at: '2026-06-20T00:00:00.000Z' })
    expect(await repo.listDossierItems('d1')).toHaveLength(1)

    await repo.upsertFeedSyncAccount({ id: 'acc1', provider: 'freshrss', name: 'Fresh', base_url: mkUrl('freshrss.example.com', '/'), username: 'u', enabled: 1, allow_lan_self_hosted: 0, has_secret_configured: 1, last_synced_at: null, last_success_at: null, last_error: null, consecutive_failures: 0, item_count: 0, created_at: '2026-06-20T00:00:00.000Z', updated_at: '2026-06-20T00:00:00.000Z' })
    await repo.upsertFeedSyncItemMap({ account_id: 'acc1', remote_item_id: 'r1', local_normalized_url: mkUrl('example.com', '/1'), title: 'Mapped', published_at: null, mapped_at: '2026-06-20T00:00:00.000Z' })
    expect(await repo.getFeedSyncItemMap('acc1', 'r1')).not.toBeNull()
    await repo.upsertFeedSyncOutbox({ id: 'o1', account_id: 'acc1', remote_item_id: 'r1', action: 'read', value: 1, attempts: 0, created_at: '2026-06-20T00:00:00.000Z' })
    expect(await repo.listFeedSyncOutbox('acc1')).toHaveLength(1)

    await repo.upsertWebWatchSource({ id: 'w1', name: 'W', page_url: mkUrl('example.com', '/w'), item_selector: 'li', title_selector: 'a', link_selector: 'a', summary_selector: '', date_selector: '', category: 'hot', region: 'cn', enabled: 1, last_synced_at: null, last_success_at: null, last_error: null, consecutive_failures: 0, item_count: 0, created_at: '2026-06-20T00:00:00.000Z', updated_at: '2026-06-20T00:00:00.000Z' })
    expect(await repo.listWebWatchSources()).toHaveLength(1)
    await repo.upsertSearchWatchFeed({ id: 'sw1', name: 'S', query: 'RISC-V', exclude_terms_json: '[]', provider: 'bing-news-rss', custom_template_url: '', language: 'zh-CN', freshness_days: 7, category: 'hot', region: 'cn', enabled: 1, daily_quota_limit: 20, daily_requests_used: 0, quota_date: '', last_synced_at: null, last_success_at: null, last_error: null, consecutive_failures: 0, item_count: 0, created_at: '2026-06-20T00:00:00.000Z', updated_at: '2026-06-20T00:00:00.000Z' })
    expect(await repo.listSearchWatchFeeds()).toHaveLength(1)

    await repo.upsertCopilotSession({ id: 'cs1', title: 'Q', scope_kind: 'query', scope_entity_id: null, scope_url: null, created_at: '2026-06-20T00:00:00.000Z', updated_at: '2026-06-20T00:00:00.000Z' })
    expect(await repo.listCopilotSessions()).toHaveLength(1)

    await repo.upsertWeeklyReview({ id: 'wr1', week_key: '2026-W25', range_start: '2026-06-15T00:00:00.000Z', range_end: '2026-06-21T23:59:59.000Z', generated_at: '2026-06-21T00:00:00.000Z', topic_ids_json: '[]', payload_json: '{}' })
    expect((await repo.getWeeklyReview('2026-W25'))?.id).toBe('wr1')
  })

  it('protects dossier-referenced topics & articles during 14-day retention while deleting expired rows', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    const nowMs = Date.parse('2026-06-20T00:00:00.000Z')
    const oldIso = '2026-06-01T00:00:00.000Z'
    const freshIso = '2026-06-18T00:00:00.000Z'

    const urlExpired = mkUrl('example.com', '/expired')
    const urlDossier = mkUrl('example.com', '/dossier-kept')
    const urlFresh = mkUrl('example.com', '/fresh')

    await repo.upsertSources([
      makeSource('s-expired', oldIso, urlExpired),
      makeSource('s-dossier', oldIso, urlDossier),
      makeSource('s-fresh', freshIso, urlFresh),
    ])
    await repo.replaceTopicsAndLinks(
      [makeTopic('t-expired', oldIso), makeTopic('t-dossier', oldIso), makeTopic('t-fresh', freshIso)],
      [
        { topic_id: 't-dossier', source_id: 's-dossier' },
        { topic_id: 't-expired', source_id: 's-expired' },
      ],
    )
    await repo.upsertArticleCache(makeArticle('h-expired', urlExpired, oldIso))
    await repo.upsertArticleCache(makeArticle('h-dossier', urlDossier, oldIso))
    await repo.upsertArticleCache(makeArticle('h-fresh', urlFresh, freshIso))

    // A dossier referencing the topic must protect its topic + linked source
    await repo.upsertTopicDossier({ id: 'd1', title: 'D', angle: '', status: 'inbox', target_platform: 'wechat', created_at: oldIso, updated_at: oldIso })
    await repo.upsertDossierItem({ id: 'di1', dossier_id: 'd1', item_kind: 'topic', entity_id: 't-dossier', url: null, title: 'kept', excerpt: '', user_note: '', sort_order: 0, added_at: oldIso })
    await repo.upsertDossierItem({ id: 'di2', dossier_id: 'd1', item_kind: 'saved', entity_id: 'saved-1', url: urlDossier, title: 'kept article', excerpt: '', user_note: '', sort_order: 1, added_at: oldIso })

    const report = await runMobileRetentionCleanup(repo, 14, nowMs)
    expect(report.deletedSources).toBe(1)
    expect(report.deletedTopics).toBe(1)
    expect(report.deletedArticles).toBe(1)

    expect((await repo.listSources()).map((s) => s.id).sort()).toEqual(['s-dossier', 's-fresh'])
    expect((await repo.listTopics()).map((t) => t.id).sort()).toEqual(['t-dossier', 't-fresh'])
    expect((await repo.listArticleCache()).map((a) => a.url_hash).sort()).toEqual(['h-dossier', 'h-fresh'])
  })

  it('reports storage stats, per-category cleanup (protecting pinned), integrity honesty and dead-source disable', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    const nowIso = '2026-06-20T00:00:00.000Z'

    await repo.upsertArticleCache(makeArticle('h-pinned', mkUrl('example.com', '/p'), nowIso, 1))
    await repo.upsertArticleCache(makeArticle('h-free', mkUrl('example.com', '/f'), nowIso, 0))
    await repo.upsertExternalCommentCache({ cache_key: 'c1', scope_kind: 'article', target_id: 'x', payload_json: '[]', comment_count: 0, fetched_at: nowIso, expires_at: '2026-06-20T00:15:00.000Z' })
    await repo.upsertTranslationCache({ cache_key: 'tr1', target_lang: 'en', engine: 'free', translated_text: 'hi', updated_at: nowIso })

    const stats = await getMobileStorageReport(repo)
    expect(stats.driver).toBe('memory')
    expect(stats.tables.some((t) => t.name === 'report_revisions')).toBe(true)
    expect(stats.tables.some((t) => t.name === 'external_comment_cache' && t.rows === 1)).toBe(true)

    const offlineCleanup = await cleanupMobileStorage(repo, 'offline-articles')
    expect(offlineCleanup.deleted).toBe(1)
    expect(await repo.getArticleCache('h-pinned')).not.toBeNull()
    expect(await repo.getArticleCache('h-free')).toBeNull()

    expect((await cleanupMobileStorage(repo, 'comment-cache')).deleted).toBe(1)
    expect((await cleanupMobileStorage(repo, 'translation-cache')).deleted).toBe(1)

    const integrity = await runMobileStorageIntegrityCheck(repo)
    expect(integrity.ok).toBe(true)
    expect(integrity.honestStatus).toBe('unsupported')
    expect((await vacuumMobileStorage(repo)).driver).toBe('memory')

    await repo.upsertAdapterState({ adapter_id: 'dead-adapter', enabled: 1, network_tier: 'cn-direct', last_synced_at: null, last_success_at: null, last_error: 'timeout', consecutive_failures: 5, item_count: 0, error_kind: 'timeout' })
    const disabled = await disableMobileDeadSources(repo)
    expect(disabled.disabled).toContain('dead-adapter')
    expect((await repo.getSettings()).disabledAdapters).toContain('dead-adapter')
    // second call does not double-add
    expect((await disableMobileDeadSources(repo)).disabled).toEqual([])
  })
})
