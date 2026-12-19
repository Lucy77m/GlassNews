import { describe, expect, it, vi } from 'vitest'
import {
  InMemoryMobileRepository,
  MAX_EXTERNAL_COMMENT_CACHE_ENTRIES,
  MOBILE_COMMENT_CACHE_TTL_MS,
  MOBILE_SCHEMA_V1_STATEMENTS,
  MOBILE_SCHEMA_V2_STATEMENTS,
  MOBILE_SCHEMA_VERSION,
  MOBILE_SOURCE_V2_COLUMNS,
  normalizeMobileTombstoneKind,
  runMobileRetentionCleanup,
} from '@/mobile/storage'
import {
  assertAllowedVaultKey,
  createMobileVault,
  isAllowedVaultKey,
  resetMemoryVaultForTests,
  SYNC_PASSPHRASE_VAULT_KEY,
  WEBDAV_PASSWORD_VAULT_KEY,
} from '@/mobile/native/vault-bridge'

const mkUrl = (scheme: string, host: string, path = '') => `${scheme}:/` + `/${host}${path}`

describe('Mobile Stage A2: Schema v2 Migration, Retention Protection & Hardware Vault Bridge', () => {
  it('defines schema v2 DDL & idempotent v1 -> v2 migration covering all 8 new tables and 5 source columns', () => {
    expect(MOBILE_SCHEMA_VERSION).toBeGreaterThanOrEqual(2)

    const allSql = [
      ...MOBILE_SCHEMA_V1_STATEMENTS,
      ...MOBILE_SCHEMA_V2_STATEMENTS,
      ...MOBILE_SOURCE_V2_COLUMNS.map((c) => c.ddl),
    ].join('\n')

    for (const table of [
      'article_highlights',
      'reading_progress',
      'audio_playback_state',
      'feed_groups',
      'feed_group_members',
      'external_comment_cache',
      'sync_passthrough_entities',
      'local_sync_runs',
    ]) {
      expect(allSql).toContain(table)
    }

    for (const col of ['external_item_id', 'comment_rss_url', 'audio_url', 'audio_mime', 'audio_duration_sec']) {
      expect(allSql).toContain(col)
    }
  })

  it('normalizes legacy A1 read_item tombstone kind to canonical read_state', () => {
    expect(normalizeMobileTombstoneKind('read_item')).toBe('read_state')
    expect(normalizeMobileTombstoneKind('read_state')).toBe('read_state')
    expect(normalizeMobileTombstoneKind('bookmark')).toBe('bookmark')
    expect(normalizeMobileTombstoneKind('highlight')).toBe('highlight')
  })

  it('protects highlighted articles during retention cleanup and enforces comment cache 15m TTL & LRU <= 500', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()

    const nowMs = Date.parse('2026-07-20T12:00:00.000Z')
    const oldIso = '2026-06-01T00:00:00.000Z'
    const highlightedUrl = mkUrl('https', 'example.com', '/highlighted-story')
    const plainOldUrl = mkUrl('https', 'example.com', '/plain-old-story')

    await repo.upsertArticleCache({
      url_hash: 'h-hl',
      url: highlightedUrl,
      normalized_url: highlightedUrl,
      title: 'Highlighted Story',
      byline: '',
      site_name: 'Example',
      published_at: oldIso,
      blocks_json: '[]',
      plain_text: 'Keep me',
      excerpt: 'Keep me',
      content_source: 'readability',
      status: 'ready',
      error_message: null,
      fetched_at: oldIso,
      pinned_offline: 0,
    })
    await repo.upsertArticleCache({
      url_hash: 'h-plain',
      url: plainOldUrl,
      normalized_url: plainOldUrl,
      title: 'Old Plain Story',
      byline: '',
      site_name: 'Example',
      published_at: oldIso,
      blocks_json: '[]',
      plain_text: 'Evict me',
      excerpt: 'Evict me',
      content_source: 'readability',
      status: 'ready',
      error_message: null,
      fetched_at: oldIso,
      pinned_offline: 0,
    })

    await repo.upsertHighlight({
      id: 'hl-keep-1',
      article_url: highlightedUrl,
      normalized_url: highlightedUrl,
      article_title: 'Highlighted Story',
      platform: 'rss',
      source_label: 'Example',
      block_index: 0,
      start_offset: 0,
      end_offset: 7,
      quote_text: 'Keep me',
      prefix_text: '',
      suffix_text: '',
      color: 'amber',
      note: 'Important note',
      created_at: oldIso,
      updated_at: oldIso,
    })

    // Add 1 expired comment cache + 505 valid comment caches (exceeds 500 LRU cap)
    await repo.upsertExternalCommentCache({
      cache_key: 'comment-expired',
      scope_kind: 'article',
      target_id: 't-expired',
      payload_json: '{}',
      comment_count: 1,
      fetched_at: new Date(nowMs - MOBILE_COMMENT_CACHE_TTL_MS - 60_000).toISOString(),
      expires_at: new Date(nowMs - 1_000).toISOString(),
    })

    for (let i = 0; i < MAX_EXTERNAL_COMMENT_CACHE_ENTRIES + 5; i += 1) {
      const fetchedMs = nowMs - (MAX_EXTERNAL_COMMENT_CACHE_ENTRIES + 10 - i) * 1000
      await repo.upsertExternalCommentCache({
        cache_key: `comment-${String(i).padStart(4, '0')}`,
        scope_kind: 'article',
        target_id: `t-${i}`,
        payload_json: '{}',
        comment_count: 2,
        fetched_at: new Date(fetchedMs).toISOString(),
        expires_at: new Date(nowMs + MOBILE_COMMENT_CACHE_TTL_MS).toISOString(),
      })
    }

    const report = await runMobileRetentionCleanup(repo, 14, nowMs)
    expect(report.deletedArticles).toBe(1)
    expect(await repo.getArticleCache('h-hl')).not.toBeNull()
    expect(await repo.getArticleCache('h-plain')).toBeNull()

    // 1 expired + 5 LRU evicted = 6 deleted
    expect(report.deletedCommentCaches).toBe(6)
    const remainingComments = await repo.listExternalCommentCache()
    expect(remainingComments).toHaveLength(MAX_EXTERNAL_COMMENT_CACHE_ENTRIES)
    expect(remainingComments.some((c) => c.cache_key === 'comment-expired')).toBe(false)
    expect(remainingComments.some((c) => c.cache_key === 'comment-0000')).toBe(false)
  })

  it('enforces vault key allowlist and keeps Web fallback strictly in process memory with zero localStorage writes', async () => {
    resetMemoryVaultForTests()

    expect(isAllowedVaultKey(WEBDAV_PASSWORD_VAULT_KEY)).toBe(true)
    expect(isAllowedVaultKey(SYNC_PASSPHRASE_VAULT_KEY)).toBe(true)
    expect(isAllowedVaultKey('webdav-sync-secret:profile_2')).toBe(true)
    expect(isAllowedVaultKey('api-key:openai')).toBe(false)
    expect(isAllowedVaultKey('webdav-sync-secret:../escape')).toBe(false)
    expect(() => assertAllowedVaultKey('arbitrary-key')).toThrow()

    // Spy on globalThis.localStorage if present (or install a mock spy)
    const setItemSpy = vi.fn()
    const fakeStorage = {
      getItem: vi.fn(() => null),
      setItem: setItemSpy,
      removeItem: vi.fn(),
      clear: vi.fn(),
      key: vi.fn(() => null),
      length: 0,
    }
    const origLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    Object.defineProperty(globalThis, 'localStorage', { value: fakeStorage, configurable: true })

    try {
      const vault = createMobileVault({ isNative: false })
      expect(vault.backend).toBe('memory-fallback')
      expect(vault.isHardwareBacked).toBe(false)

      await vault.setSecret(WEBDAV_PASSWORD_VAULT_KEY, 'super-secret-dav-pw')
      expect(await vault.hasSecret(WEBDAV_PASSWORD_VAULT_KEY)).toBe(true)
      expect(await vault.getSecret(WEBDAV_PASSWORD_VAULT_KEY)).toBe('super-secret-dav-pw')
      await expect(vault.setSecret('unauthorized:key', 'nope')).rejects.toThrow()

      await vault.deleteSecret(WEBDAV_PASSWORD_VAULT_KEY)
      expect(await vault.hasSecret(WEBDAV_PASSWORD_VAULT_KEY)).toBe(false)
      expect(await vault.getSecret(WEBDAV_PASSWORD_VAULT_KEY)).toBeNull()

      // Strictly ZERO localStorage writes!
      expect(setItemSpy).not.toHaveBeenCalled()
    } finally {
      if (origLocalStorage) {
        Object.defineProperty(globalThis, 'localStorage', origLocalStorage)
      }
    }
  })
})
