import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { hashUrl, normalizeArticleUrl } from '@/core'
import {
  DEFAULT_MOBILE_SETTINGS,
  InMemoryMobileRepository,
  legacyMobileSettingsNeedsOnboarding,
  markLegacyOnboardingCompleted,
  mergeMobileSettings,
  MOBILE_SCHEMA_ALL_TABLES,
  MOBILE_SCHEMA_TABLES,
  MOBILE_SCHEMA_V2_TABLES,
  MOBILE_SCHEMA_V3_TABLES,
  MOBILE_SCHEMA_V4_STATEMENTS,
  MOBILE_SCHEMA_V4_TABLES,
  MOBILE_SCHEMA_VERSION,
  runMobileRetentionCleanup,
  type MobileArticleCacheRow,
  type MobileAudioQueueRow,
  type MobileLanTransferRunRow,
  type MobileLocalAutomationRuleRow,
  type MobileOfflineImageCacheRow,
  type MobileSmartChannelRow,
} from '@/mobile/storage'
import {
  cacheMobileOfflineImagesForArticle,
  cleanupMobileStorage,
  clearMobileOfflineImages,
  DEFAULT_OFFLINE_IMAGE_CACHE_MB,
  detectImageMagic,
  evictMobileOfflineImages,
  exportMobileBackupV4,
  getMobileOfflineImageCacheStats,
  getMobileStorageReport,
  importMobileBackupV4,
  offlineImageBudgetBytes,
  offlineImageCacheKey,
  OFFLINE_IMAGE_DIR,
  OFFLINE_IMAGE_MAX_BYTES,
  pinMobileOfflineImagesForArticle,
  touchMobileOfflineImage,
  type MobileOfflineFilesystemLike,
} from '@/mobile/engine'

const ROOT = resolve(process.cwd())
const mkUrl = (host: string, path: string) => `https:/` + `/${host}${path}`
const NOW_ISO = '2026-06-20T00:00:00.000Z'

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

function makeImageRow(overrides: Partial<MobileOfflineImageCacheRow> & { cache_key: string }): MobileOfflineImageCacheRow {
  return {
    cache_key: overrides.cache_key,
    article_url: overrides.article_url ?? mkUrl('example.com', '/article'),
    image_url: overrides.image_url ?? mkUrl('img.example.com', `/${overrides.cache_key}.png`),
    local_path: overrides.local_path ?? `${OFFLINE_IMAGE_DIR}/${overrides.cache_key}.png`,
    byte_size: overrides.byte_size ?? 100,
    mime: overrides.mime ?? 'image/png',
    pinned: overrides.pinned ?? 0,
    last_accessed_at: overrides.last_accessed_at ?? NOW_ISO,
    cached_at: overrides.cached_at ?? NOW_ISO,
  }
}

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d])
const PNG_B64 = Buffer.from(PNG_BYTES).toString('base64')
const PNG_DATA_URL = `data:image/png;base64,${PNG_B64}`
const JPEG_HEADER = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
const JPEG_B64 = Buffer.from(JPEG_HEADER).toString('base64')

function makeFakeFilesystem() {
  const writes: Array<{ path: string; data: string; directory: string }> = []
  const deletes: string[] = []
  const fs: MobileOfflineFilesystemLike = {
    writeFile: vi.fn(async (options) => {
      writes.push({ path: options.path, data: options.data, directory: String(options.directory) })
      return { uri: `file:///cache/${options.path}` }
    }),
    deleteFile: vi.fn(async (options) => {
      deletes.push(options.path)
    }),
  }
  return { fs, writes, deletes }
}

describe('Mobile Stage A4 W7 — Storage schema v4, migration, retention and offline image LRU cache', () => {
  it('upgrades to schema v4 with six incremental tables, new settings defaults and legacy onboarding guard', () => {
    expect(MOBILE_SCHEMA_VERSION).toBe(4)
    expect(MOBILE_SCHEMA_TABLES).toHaveLength(13)
    expect(MOBILE_SCHEMA_V2_TABLES).toHaveLength(8)
    expect(MOBILE_SCHEMA_V3_TABLES).toHaveLength(13)
    expect(MOBILE_SCHEMA_V4_TABLES).toHaveLength(6)
    expect(MOBILE_SCHEMA_ALL_TABLES).toHaveLength(40)
    expect([...MOBILE_SCHEMA_V4_TABLES]).toEqual([
      'smart_channels',
      'local_automation_rules',
      'rule_match_logs',
      'audio_play_queue',
      'offline_image_cache',
      'lan_transfer_runs',
    ])
    const ddl = MOBILE_SCHEMA_V4_STATEMENTS.join('\n')
    for (const table of MOBILE_SCHEMA_V4_TABLES) {
      expect(ddl).toContain(`CREATE TABLE IF NOT EXISTS ${table}`)
    }
    expect(ddl).toContain('CREATE UNIQUE INDEX IF NOT EXISTS idx_mobile_rule_match_logs_dedupe ON rule_match_logs(rule_id, entity_key)')
    expect(ddl).toContain('CREATE INDEX IF NOT EXISTS idx_mobile_offline_image_cache_lru ON offline_image_cache(pinned, last_accessed_at)')

    const sqliteDriver = readFileSync(join(ROOT, 'src/mobile/storage/capacitor-sqlite-driver.ts'), 'utf8')
    const idbDriver = readFileSync(join(ROOT, 'src/mobile/storage/indexeddb-driver.ts'), 'utf8')
    const memoryDriver = readFileSync(join(ROOT, 'src/mobile/storage/driver.ts'), 'utf8')
    expect(sqliteDriver).toContain('MOBILE_SCHEMA_V4_STATEMENTS')
    expect(sqliteDriver).toContain('legacyMobileSettingsNeedsOnboarding')
    expect(idbDriver).toContain('legacyMobileSettingsNeedsOnboarding')
    expect(idbDriver).toContain("'offline_image_cache'")
    expect(memoryDriver).toContain('legacyMobileSettingsNeedsOnboarding')
    const schemaSource = readFileSync(join(ROOT, 'src/mobile/storage/schema.ts'), 'utf8')
    expect(schemaSource).toContain('CREATE UNIQUE INDEX IF NOT EXISTS idx_mobile_rule_match_logs_dedupe ON rule_match_logs(rule_id, entity_key)')
    expect(schemaSource).toContain('CREATE INDEX IF NOT EXISTS idx_mobile_offline_image_cache_lru ON offline_image_cache(pinned, last_accessed_at)')
    expect(idbDriver).toContain("'lan_transfer_runs'")

    expect(DEFAULT_MOBILE_SETTINGS).toMatchObject({
      onboardingCompleted: false,
      backgroundSyncEnabled: false,
      backgroundSyncIntervalMinutes: 60,
      backgroundSyncWifiOnly: true,
      notificationsEnabled: false,
      quietHoursStart: '23:00',
      quietHoursEnd: '07:00',
      dailyNotificationCap: 3,
      sleepTimerMinutes: 0,
      swipeGesturesEnabled: true,
      offlineImageCacheMaxMb: 80,
    })
    const merged = mergeMobileSettings(
      JSON.stringify({
        sleepTimerMinutes: 17,
        offlineImageCacheMaxMb: 999,
        backgroundSyncIntervalMinutes: 5,
        quietHoursStart: '8:05',
        quietHoursEnd: 'bad',
        dailyNotificationCap: 100,
        onboardingCompleted: true,
      }),
    )
    expect(merged.sleepTimerMinutes).toBe(0)
    expect(merged.offlineImageCacheMaxMb).toBe(500)
    expect(merged.backgroundSyncIntervalMinutes).toBe(15)
    expect(merged.quietHoursStart).toBe('08:05')
    expect(merged.quietHoursEnd).toBe('07:00')
    expect(merged.dailyNotificationCap).toBe(20)
    expect(merged.onboardingCompleted).toBe(true)
    expect(mergeMobileSettings(JSON.stringify({ sleepTimerMinutes: 45, offlineImageCacheMaxMb: 2 }))).toMatchObject({
      sleepTimerMinutes: 45,
      offlineImageCacheMaxMb: 10,
    })

    expect(legacyMobileSettingsNeedsOnboarding(null)).toBe(true)
    expect(legacyMobileSettingsNeedsOnboarding(JSON.stringify({ paperTheme: 'studio-white' }))).toBe(true)
    expect(legacyMobileSettingsNeedsOnboarding(JSON.stringify({ onboardingCompleted: false }))).toBe(false)
    const migrated = JSON.parse(markLegacyOnboardingCompleted(JSON.stringify({ paperTheme: 'stone-pine' }))) as {
      onboardingCompleted: boolean
      paperTheme: string
    }
    expect(migrated.onboardingCompleted).toBe(true)
    expect(migrated.paperTheme).toBe('stone-pine')
    expect(markLegacyOnboardingCompleted(null)).toContain('"onboardingCompleted":true')
  })

  it('round-trips all v4 entities, storage stats and per-category cleanup in the repository', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    expect(await repo.getSchemaVersion()).toBe(MOBILE_SCHEMA_VERSION)

    const channel: MobileSmartChannelRow = {
      id: 'ch-1',
      name: 'AI Channel',
      include_keywords_json: '["AI"]',
      exclude_keywords_json: '[]',
      categories_json: '["ai"]',
      platforms_json: '[]',
      min_heat_index: 50,
      rumor_filter: 'exclude_unverified',
      sort_order: 0,
      enabled: 1,
      created_at: NOW_ISO,
      updated_at: NOW_ISO,
    }
    await repo.upsertSmartChannel(channel)
    expect((await repo.listSmartChannels()).map((c) => c.id)).toEqual(['ch-1'])
    expect((await repo.getSmartChannel('ch-1'))?.rumor_filter).toBe('exclude_unverified')
    await repo.deleteSmartChannel('ch-1')
    expect(await repo.getSmartChannel('ch-1')).toBeNull()

    const rule: MobileLocalAutomationRuleRow = {
      id: 'rule-1',
      name: 'Rule',
      enabled: 1,
      template_id: null,
      conditions_json: '{"matchMode":"all","keywords":["AI"]}',
      actions_json: '{"autoBookmark":true}',
      quiet_hours_start: '00:00',
      quiet_hours_end: '00:00',
      cooldown_minutes: 0,
      daily_limit: 5,
      created_at: NOW_ISO,
      updated_at: NOW_ISO,
    }
    await repo.upsertLocalAutomationRule(rule)
    expect((await repo.listLocalAutomationRules()).map((r) => r.id)).toEqual(['rule-1'])
    expect((await repo.getLocalAutomationRule('rule-1'))?.name).toBe('Rule')
    await repo.deleteLocalAutomationRule('rule-1')
    expect(await repo.getLocalAutomationRule('rule-1')).toBeNull()

    expect(
      await repo.insertRuleMatchLog({ rule_id: 'r1', entity_key: 'e1', entity_id: 't1', matched_at: '2026-06-20T01:00:00.000Z', actions_json: '["autoBookmark"]' }),
    ).toBe(true)
    expect(
      await repo.insertRuleMatchLog({ rule_id: 'r1', entity_key: 'e1', entity_id: 't1', matched_at: '2026-06-20T01:00:00.000Z', actions_json: '[]' }),
    ).toBe(false)
    await repo.insertRuleMatchLog({ rule_id: 'r2', entity_key: 'e2', entity_id: 't2', matched_at: '2026-06-01T01:00:00.000Z', actions_json: '[]' })
    expect(await repo.listRuleMatchLogs('r1')).toHaveLength(1)
    expect(await repo.deleteRuleMatchLogsBefore('2026-06-10T00:00:00.000Z')).toBe(1)
    await repo.deleteRuleMatchLogsByRule('r1')
    expect(await repo.listRuleMatchLogs()).toHaveLength(0)

    const queueRow: MobileAudioQueueRow = {
      id: 'aq-1',
      audio_url: mkUrl('cdn.example.com', '/ep.mp3'),
      kind: 'podcast',
      title: 'Episode',
      source_url: mkUrl('example.com', '/ep'),
      duration_sec: 120,
      position_sec: 0,
      sort_order: 0,
      is_current: 0,
      updated_at: NOW_ISO,
    }
    await repo.upsertAudioQueueItem(queueRow)
    expect(await repo.listAudioPlayQueue()).toHaveLength(1)
    await repo.replaceAudioPlayQueue([{ ...queueRow, sort_order: 1, is_current: 1 }])
    expect((await repo.listAudioPlayQueue())[0]?.is_current).toBe(1)
    await repo.deleteAudioQueueItem('aq-1')
    expect(await repo.listAudioPlayQueue()).toHaveLength(0)
    await repo.upsertAudioQueueItem(queueRow)
    await repo.clearAudioPlayQueue()
    expect(await repo.listAudioPlayQueue()).toHaveLength(0)

    await repo.upsertOfflineImageCache(makeImageRow({ cache_key: 'pinned', pinned: 1, byte_size: 200 }))
    await repo.upsertOfflineImageCache(makeImageRow({ cache_key: 'free', pinned: 0, byte_size: 100, last_accessed_at: '2026-06-01T00:00:00.000Z' }))
    await repo.touchOfflineImageCache('free', '2026-06-19T00:00:00.000Z')
    expect((await repo.getOfflineImageCache('free'))?.last_accessed_at).toBe('2026-06-19T00:00:00.000Z')
    await repo.setOfflineImagePinned('free', true)
    expect((await repo.getOfflineImageCache('free'))?.pinned).toBe(1)
    await repo.setOfflineImagePinned('free', false)

    const run: MobileLanTransferRunRow = {
      id: 'lan-1',
      direction: 'import',
      mode: 'gnxfer',
      status: 'completed',
      peer_label: 'gnxfer-package',
      item_count: 2,
      byte_size: 300,
      duration_ms: 12,
      error_code: null,
      started_at: NOW_ISO,
      completed_at: NOW_ISO,
    }
    await repo.insertLanTransferRun(run)
    await repo.insertLanTransferRun({ ...run, id: 'lan-2', started_at: '2026-06-21T00:00:00.000Z' })
    expect((await repo.listLanTransferRuns(1)).map((r) => r.id)).toEqual(['lan-2'])

    const stats = await getMobileStorageReport(repo)
    for (const name of ['smart_channels', 'local_automation_rules', 'rule_match_logs', 'audio_play_queue', 'offline_image_cache', 'lan_transfer_runs']) {
      expect(stats.tables.some((t) => t.name === name)).toBe(true)
    }
    expect((await cleanupMobileStorage(repo, 'offline-images')).deleted).toBe(1)
    expect(await repo.getOfflineImageCache('free')).toBeNull()
    expect(await repo.getOfflineImageCache('pinned')).not.toBeNull()

    await repo.insertRuleMatchLog({ rule_id: 'r9', entity_key: 'e9', entity_id: 't9', matched_at: NOW_ISO, actions_json: '[]' })
    expect((await cleanupMobileStorage(repo, 'rule-logs')).deleted).toBe(1)
    expect(await repo.listRuleMatchLogs()).toHaveLength(0)
  })

  it('protects pinned offline images during retention while pruning expired unpinned images and rule logs', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    const nowMs = Date.parse('2026-06-20T00:00:00.000Z')
    const oldIso = '2026-06-01T00:00:00.000Z'
    const freshIso = '2026-06-18T00:00:00.000Z'
    const pinnedArticleUrl = normalizeArticleUrl(mkUrl('example.com', '/pinned-article'))
    await repo.upsertArticleCache(makeArticle('h-pinned', pinnedArticleUrl, oldIso, 1))
    await repo.upsertOfflineImageCache(
      makeImageRow({ cache_key: 'img-pinned', article_url: pinnedArticleUrl, pinned: 1, last_accessed_at: oldIso, cached_at: oldIso }),
    )
    await repo.upsertOfflineImageCache(
      makeImageRow({ cache_key: 'img-protected-article', article_url: pinnedArticleUrl, pinned: 0, last_accessed_at: oldIso, cached_at: oldIso }),
    )
    await repo.upsertOfflineImageCache(
      makeImageRow({ cache_key: 'img-expired', article_url: normalizeArticleUrl(mkUrl('example.com', '/gone')), pinned: 0, last_accessed_at: oldIso, cached_at: oldIso }),
    )
    await repo.upsertOfflineImageCache(
      makeImageRow({ cache_key: 'img-fresh', article_url: normalizeArticleUrl(mkUrl('example.com', '/fresh')), pinned: 0, last_accessed_at: freshIso, cached_at: freshIso }),
    )
    await repo.insertRuleMatchLog({ rule_id: 'r-old', entity_key: 'old', entity_id: 't', matched_at: oldIso, actions_json: '[]' })
    await repo.insertRuleMatchLog({ rule_id: 'r-new', entity_key: 'new', entity_id: 't', matched_at: freshIso, actions_json: '[]' })

    const report = await runMobileRetentionCleanup(repo, 14, nowMs)
    expect(report.deletedOfflineImages).toBe(1)
    expect(report.deletedRuleLogs).toBe(1)
    const remainingImages = (await repo.listOfflineImageCache()).map((row) => row.cache_key).sort()
    expect(remainingImages).toEqual(['img-fresh', 'img-pinned', 'img-protected-article'])
    expect((await repo.listRuleMatchLogs()).map((row) => row.rule_id)).toEqual(['r-new'])
  })

  it('validates image magic bytes, caches pinned article images with https-only + 3MB limits, and evicts LRU', async () => {
    expect(detectImageMagic(PNG_BYTES)).toEqual({ mime: 'image/png', ext: 'png' })
    expect(detectImageMagic(JPEG_HEADER)).toEqual({ mime: 'image/jpeg', ext: 'jpg' })
    expect(detectImageMagic(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x00]))).toEqual({ mime: 'image/gif', ext: 'gif' })
    expect(detectImageMagic(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))).toEqual({ mime: 'image/webp', ext: 'webp' })
    expect(detectImageMagic(new Uint8Array([0, 0, 0, 0, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66]))).toEqual({ mime: 'image/avif', ext: 'avif' })
    expect(detectImageMagic(new Uint8Array([0x42, 0x4d, 0x00, 0x00]))).toEqual({ mime: 'image/bmp', ext: 'bmp' })
    expect(detectImageMagic(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull()
    expect(detectImageMagic(new TextEncoder().encode('<html>not image</html>'))).toBeNull()
    expect(detectImageMagic(new Uint8Array([1, 2]))).toBeNull()

    const articleUrl = mkUrl('example.com', '/pinned')
    expect(offlineImageCacheKey(articleUrl, mkUrl('img.example.com', '/a.png'))).toMatch(/^[0-9a-f]{48}$/)
    expect(offlineImageCacheKey(articleUrl, mkUrl('img.example.com', '/a.png'))).toBe(
      offlineImageCacheKey(articleUrl, mkUrl('img.example.com', '/a.png')),
    )
    expect(offlineImageBudgetBytes(undefined)).toBe(DEFAULT_OFFLINE_IMAGE_CACHE_MB * 1024 * 1024)
    expect(offlineImageBudgetBytes(2)).toBe(8 * 1024 * 1024)
    expect(offlineImageBudgetBytes(9999)).toBe(4096 * 1024 * 1024)

    const repo = new InMemoryMobileRepository()
    await repo.init()
    const { fs, writes } = makeFakeFilesystem()

    const webResult = await cacheMobileOfflineImagesForArticle(
      repo,
      { articleUrl, imageUrls: [mkUrl('img.example.com', '/ok.png')] },
      { isNative: false, filesystem: fs, pinned: true },
    )
    expect(webResult.supported).toBe(false)
    expect(writes).toHaveLength(0)

    const notPinned = await cacheMobileOfflineImagesForArticle(
      repo,
      { articleUrl, imageUrls: [mkUrl('img.example.com', '/ok.png')] },
      { isNative: true, filesystem: fs },
    )
    expect(notPinned.skippedNotPinned).toBe(1)

    const tooLargePng = Buffer.alloc(OFFLINE_IMAGE_MAX_BYTES + 16, 0)
    PNG_BYTES.forEach((byte, index) => {
      tooLargePng[index] = byte
    })
    const dataByUrl: Record<string, string | null> = {
      [mkUrl('img.example.com', '/ok.png')]: PNG_DATA_URL,
      [mkUrl('img.example.com', '/mismatch.png')]: `data:image/jpeg;base64,${PNG_B64}`,
      [mkUrl('img.example.com', '/html.png')]: `data:image/png;base64,${Buffer.from('<html>not image</html>').toString('base64')}`,
      [mkUrl('img.example.com', '/large.png')]: `data:image/png;base64,${tooLargePng.toString('base64')}`,
      [mkUrl('img.example.com', '/null.png')]: null,
    }
    const downloadImage = vi.fn(async (url: string) => {
      if (url.endsWith('/throw.png')) throw new Error('network down')
      return dataByUrl[url] ?? null
    })
    const cached = await cacheMobileOfflineImagesForArticle(
      repo,
      {
        articleUrl,
        imageUrls: [
          mkUrl('img.example.com', '/ok.png'),
          mkUrl('img.example.com', '/ok.png'),
          'http://img.example.com/insecure.png',
          mkUrl('img.example.com', '/mismatch.png'),
          mkUrl('img.example.com', '/html.png'),
          mkUrl('img.example.com', '/large.png'),
          mkUrl('img.example.com', '/null.png'),
          mkUrl('img.example.com', '/throw.png'),
        ],
      },
      { isNative: true, filesystem: fs, downloadImage, pinned: true, now: new Date(NOW_ISO) },
    )
    expect(cached.supported).toBe(true)
    expect(cached.totalRequested).toBe(7)
    expect(cached.downloaded).toBe(1)
    expect(cached.skippedUnsafe).toBe(1)
    expect(cached.skippedInvalid).toBe(2)
    expect(cached.skippedTooLarge).toBe(1)
    expect(cached.failed).toBe(2)
    expect(writes).toHaveLength(1)
    expect(writes[0]?.path).toMatch(/^offline-images\/[0-9a-f]{48}\.png$/)
    expect(writes[0]?.data).toBe(PNG_B64)
    expect(writes[0]?.data.startsWith('data:')).toBe(false)
    const rows = await repo.listOfflineImageCache()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ mime: 'image/png', pinned: 1, byte_size: PNG_BYTES.byteLength })

    const repeat = await cacheMobileOfflineImagesForArticle(
      repo,
      { articleUrl, imageUrls: [mkUrl('img.example.com', '/ok.png')] },
      { isNative: true, filesystem: fs, downloadImage, pinned: true, now: new Date('2026-06-21T00:00:00.000Z') },
    )
    expect(repeat.skippedExisting).toBe(1)
    expect((await repo.listOfflineImageCache())[0]?.last_accessed_at).toBe('2026-06-21T00:00:00.000Z')
    await touchMobileOfflineImage(repo, offlineImageCacheKey(articleUrl, mkUrl('img.example.com', '/ok.png')), '2026-06-22T00:00:00.000Z')
    expect((await repo.listOfflineImageCache())[0]?.last_accessed_at).toBe('2026-06-22T00:00:00.000Z')

    const failRepo = new InMemoryMobileRepository()
    await failRepo.init()
    const failingFs: MobileOfflineFilesystemLike = {
      writeFile: async () => {
        throw new Error('disk full')
      },
      deleteFile: async () => {},
    }
    const failResult = await cacheMobileOfflineImagesForArticle(
      failRepo,
      { articleUrl, imageUrls: [mkUrl('img.example.com', '/ok.png')] },
      { isNative: true, filesystem: failingFs, downloadImage: async () => PNG_DATA_URL, pinned: true },
    )
    expect(failResult.failed).toBe(1)
    expect(await failRepo.listOfflineImageCache()).toHaveLength(0)
  })

  it('evicts unpinned images in LRU order under budget while never evicting pinned entries', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    const { fs, deletes } = makeFakeFilesystem()
    await repo.upsertOfflineImageCache(makeImageRow({ cache_key: 'pinned-old', pinned: 1, byte_size: 300, last_accessed_at: '2026-01-01T00:00:00.000Z' }))
    await repo.upsertOfflineImageCache(makeImageRow({ cache_key: 'lru-a', pinned: 0, byte_size: 100, last_accessed_at: '2026-01-02T00:00:00.000Z' }))
    await repo.upsertOfflineImageCache(makeImageRow({ cache_key: 'lru-b', pinned: 0, byte_size: 100, last_accessed_at: '2026-01-03T00:00:00.000Z' }))

    const evicted = await evictMobileOfflineImages(repo, { maxBytes: 400, isNative: true, filesystem: fs })
    expect(evicted).toEqual({ evicted: 1, freedBytes: 100, totalBytes: 400, overBudget: false })
    expect(await repo.getOfflineImageCache('lru-a')).toBeNull()
    expect(await repo.getOfflineImageCache('lru-b')).not.toBeNull()
    expect(deletes).toEqual([`${OFFLINE_IMAGE_DIR}/lru-a.png`])

    const overBudget = await evictMobileOfflineImages(repo, { maxBytes: 250, isNative: true, filesystem: fs })
    expect(overBudget.evicted).toBe(1)
    expect(overBudget.overBudget).toBe(true)
    expect(await repo.getOfflineImageCache('pinned-old')).not.toBeNull()
    expect(await repo.listOfflineImageCache()).toHaveLength(1)

    const stats = await getMobileOfflineImageCacheStats(repo, { isNative: true })
    expect(stats).toMatchObject({ supported: true, count: 1, pinnedCount: 1, totalBytes: 300 })
    expect(stats.maxBytes).toBe(80 * 1024 * 1024)

    await repo.upsertOfflineImageCache(makeImageRow({ cache_key: 'free-2', pinned: 0, byte_size: 50 }))
    expect(await pinMobileOfflineImagesForArticle(repo, normalizeArticleUrl(mkUrl('example.com', '/article')), true)).toBe(1)
    expect((await repo.getOfflineImageCache('free-2'))?.pinned).toBe(1)
    await repo.upsertOfflineImageCache(makeImageRow({ cache_key: 'free-3', pinned: 0, byte_size: 50 }))

    const cleared = await clearMobileOfflineImages(repo, { filesystem: fs, isNative: true })
    expect(cleared.deleted).toBe(1)
    expect(await repo.getOfflineImageCache('pinned-old')).not.toBeNull()
    expect(await repo.getOfflineImageCache('free-2')).not.toBeNull()
    const clearedAll = await clearMobileOfflineImages(repo, { includePinned: true, filesystem: fs, isNative: true })
    expect(clearedAll.deleted).toBe(2)
    expect(await repo.listOfflineImageCache()).toHaveLength(0)
  })

  it('exports Backup v4 with A4 channels/rules while never exporting caches, queues, logs or audit tables', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    const url = mkUrl('example.com', '/bk')
    await repo.upsertBookmark({
      item_key: url,
      url,
      normalized_url: url,
      title: 'Saved',
      platform: 'rss',
      topic_id: null,
      excerpt: '',
      created_at: NOW_ISO,
      updated_at: NOW_ISO,
    })
    await repo.upsertSmartChannel({
      id: 'ch-backup',
      name: 'Backup Channel',
      include_keywords_json: '["AI"]',
      exclude_keywords_json: '[]',
      categories_json: '[]',
      platforms_json: '[]',
      min_heat_index: 0,
      rumor_filter: 'any',
      sort_order: 0,
      enabled: 1,
      created_at: NOW_ISO,
      updated_at: NOW_ISO,
    })
    await repo.upsertLocalAutomationRule({
      id: 'rule-backup',
      name: 'Backup Rule',
      enabled: 1,
      template_id: null,
      conditions_json: '{"matchMode":"all","keywords":["AI"],"excludeKeywords":[],"platforms":[],"categories":[],"lifecycleStates":[]}',
      actions_json: '{"autoBookmark":true,"routeToChannel":false,"promotedToSidebar":false,"pinBoost":false,"mute":false,"autoOfflineCache":false,"desktopNotify":true,"webhookChannelIds":[]}',
      quiet_hours_start: '00:00',
      quiet_hours_end: '00:00',
      cooldown_minutes: 0,
      daily_limit: 5,
      created_at: NOW_ISO,
      updated_at: NOW_ISO,
    })
    await repo.insertRuleMatchLog({ rule_id: 'rule-backup', entity_key: 'e1', entity_id: 't1', matched_at: NOW_ISO, actions_json: '[]' })
    await repo.upsertAudioQueueItem({
      id: 'aq-backup',
      audio_url: url,
      kind: 'article',
      title: 'Queued',
      source_url: url,
      duration_sec: 0,
      position_sec: 0,
      sort_order: 0,
      is_current: 0,
      updated_at: NOW_ISO,
    })
    await repo.upsertOfflineImageCache(makeImageRow({ cache_key: 'img-backup' }))
    await repo.insertLanTransferRun({
      id: 'lan-backup',
      direction: 'export',
      mode: 'gnxfer',
      status: 'completed',
      peer_label: 'gnxfer-package',
      item_count: 1,
      byte_size: 10,
      duration_ms: 1,
      error_code: null,
      started_at: NOW_ISO,
      completed_at: NOW_ISO,
    })

    const backup = await exportMobileBackupV4(repo)
    expect(backup.schemaVersion).toBe(4)
    expect(backup.secretFree).toBe(true)
    expect(backup.data.a4?.smartChannels.map((c) => c.id)).toEqual(['ch-backup'])
    expect(backup.data.a4?.automationRules.map((r) => r.id)).toEqual(['rule-backup'])
    const serialized = JSON.stringify(backup)
    for (const forbidden of ['rule_match_logs', 'audio_play_queue', 'offline_image_cache', 'lan_transfer_runs']) {
      expect(serialized).not.toContain(forbidden)
    }

    const fresh = new InMemoryMobileRepository()
    await fresh.init()
    const summary = await importMobileBackupV4(fresh, serialized)
    expect(summary.ok).toBe(true)
    expect(summary.importedSmartChannels).toBe(1)
    expect(summary.importedAutomationRules).toBe(1)
    expect((await fresh.getSmartChannel('ch-backup'))?.name).toBe('Backup Channel')
    expect((await fresh.getLocalAutomationRule('rule-backup'))?.name).toBe('Backup Rule')
    expect(await fresh.listAudioPlayQueue()).toHaveLength(0)
    expect(await fresh.listOfflineImageCache()).toHaveLength(0)
    expect(await fresh.listLanTransferRuns()).toHaveLength(0)
    expect(await fresh.listRuleMatchLogs()).toHaveLength(0)
    // hashUrl import sanity for offline cache key stability across normalized URLs
    expect(hashUrl(normalizeArticleUrl(url))).toBe(hashUrl(normalizeArticleUrl(url)))
  })
})
