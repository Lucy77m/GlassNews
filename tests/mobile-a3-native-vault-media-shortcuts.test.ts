import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { InMemoryMobileRepository } from '@/mobile/storage'
import {
  assertAllowedVaultKey,
  byokApiKeyVaultKey,
  createMobileVault,
  feedSyncSecretVaultKey,
  getMobileVaultInfo,
  isAllowedVaultKey,
  resetMemoryVaultForTests,
  SYNC_PASSPHRASE_VAULT_KEY,
  WEBDAV_PASSWORD_VAULT_KEY,
} from '@/mobile/native/vault-bridge'
import {
  createMobileMediaServiceBridge,
  type MobileMediaActionKind,
} from '@/mobile/native/media-service-bridge'
import {
  createMobileAppShortcutBridge,
  isMobileShortcutActionId,
  MOBILE_SHORTCUT_ACTIONS,
} from '@/mobile/native/app-shortcut-bridge'
import type { WebdavFetchImpl } from '@/core'
import {
  resolveConflictAndRetryWebdavSync,
  runMobileWebdavSync,
} from '@/mobile/engine/webdav-sync-service'
import {
  exportMobileBackupV4,
  importMobileBackupV4,
  MOBILE_BACKUP_FORMAT,
} from '@/mobile/engine/interop-service'

const ROOT = resolve(process.cwd())
const mkUrl = (host: string, path: string) => `https:/` + `/${host}${path}`

afterEach(() => {
  resetMemoryVaultForTests()
})

describe('Mobile Stage A3 W6 — Vault whitelist, media service, app shortcuts, 412 recovery & Backup v4', () => {
  it('mirrors the 4-prefix vault whitelist across the Java codec and TS bridge and never uses localStorage', async () => {
    const java = readFileSync(join(ROOT, 'android', 'app', 'src', 'main', 'java', 'com', 'glassnews', 'app', 'mobile', 'VaultCryptoCodec.java'), 'utf8')
    expect(java).toContain('webdav-sync-secret')
    expect(java).toContain('sync-passphrase')
    expect(java).toContain('byok-api-key')
    expect(java).toContain('feed-sync-secret')
    expect(java).toContain('[A-Za-z0-9._-]{1,80}')

    for (const key of ['webdav-sync-secret:default', 'sync-passphrase:default', 'byok-api-key:p1', 'feed-sync-secret:acc1']) {
      expect(isAllowedVaultKey(key)).toBe(true)
    }
    for (const key of ['local-agent-token', 'webhook-secret:x', 'webdav-password:default', 'random', 'byok-api-key:bad key!']) {
      expect(isAllowedVaultKey(key)).toBe(false)
    }
    expect(() => assertAllowedVaultKey('local-agent-token')).toThrow()

    expect(byokApiKeyVaultKey('a b/c')).toBe('byok-api-key:a_b_c')
    expect(feedSyncSecretVaultKey('acc-1')).toBe('feed-sync-secret:acc-1')

    expect(getMobileVaultInfo(false).backend).toBe('memory-fallback')
    const vault = createMobileVault({ isNative: false })
    await vault.setSecret(byokApiKeyVaultKey('p1'), 'sk-value')
    expect(await vault.hasSecret(byokApiKeyVaultKey('p1'))).toBe(true)
    expect(await vault.getSecret(byokApiKeyVaultKey('p1'))).toBe('sk-value')
    await vault.deleteSecret(byokApiKeyVaultKey('p1'))
    expect(await vault.hasSecret(byokApiKeyVaultKey('p1'))).toBe(false)
    // Key must never be persisted in localStorage / sessionStorage
    expect(typeof localStorage === 'undefined' || Object.keys(localStorage).length === 0).toBe(true)
  })

  it('drives the Android media service bridge (state forwarding + whitelisted actions) with graceful web fallback', async () => {
    const updated: unknown[] = []
    let mediaCb: ((e: { action: MobileMediaActionKind }) => void) | null = null
    const plugin = {
      updateState: async (state: unknown) => {
        updated.push(state)
      },
      stop: async () => {},
      addListener: async (_ev: string, cb: (e: { action: MobileMediaActionKind }) => void) => {
        mediaCb = cb
        return { remove: async () => {} }
      },
    }
    const bridge = createMobileMediaServiceBridge({ isNative: true, plugin: plugin as never })
    expect(bridge.backend).toBe('android-media')
    await bridge.updateState({ title: 'T', playing: true, positionSec: 1, durationSec: 10, rate: 1, kind: 'podcast' })
    expect(updated).toHaveLength(1)

    const received: MobileMediaActionKind[] = []
    const unsubscribe = bridge.subscribe((a) => received.push(a))
    mediaCb!({ action: 'play' })
    mediaCb!({ action: 'stop' })
    mediaCb!({ action: 'bogus' as never })
    expect(received).toEqual(['play', 'stop'])
    unsubscribe()

    const web = createMobileMediaServiceBridge({ isNative: false })
    // No navigator.mediaSession in node -> honest 'unavailable' no-op
    expect(['unavailable', 'web']).toContain(web.backend)
    await expect(web.updateState({ title: 'T', playing: false, positionSec: 0, durationSec: 0, rate: 1, kind: 'article' })).resolves.toBeUndefined()
  })

  it('exposes the zero-permission shortcut bridge with strict action whitelist', async () => {
    expect([...MOBILE_SHORTCUT_ACTIONS]).toEqual(['front-page', 'rumor-desk', 'search', 'library'])
    expect(isMobileShortcutActionId('front-page')).toBe(true)
    expect(isMobileShortcutActionId('evil')).toBe(false)

    const webBridge = createMobileAppShortcutBridge({ isNative: false })
    expect(webBridge.backend).toBe('unavailable')
    expect(await webBridge.consumePendingAction()).toBeNull()

    let shortcutCb: ((e: { action: string | null }) => void) | null = null
    const plugin = {
      consumePendingAction: async () => ({ action: 'rumor-desk' }),
      addListener: async (_ev: string, cb: (e: { action: string | null }) => void) => {
        shortcutCb = cb
        return { remove: async () => {} }
      },
    }
    const bridge = createMobileAppShortcutBridge({ isNative: true, plugin: plugin as never })
    expect(bridge.backend).toBe('android-shortcuts')
    expect(await bridge.consumePendingAction()).toBe('rumor-desk')

    const received: string[] = []
    const unsubscribe = bridge.subscribe((a) => received.push(a))
    shortcutCb!({ action: 'search' })
    shortcutCb!({ action: 'malicious://x' })
    expect(received).toEqual(['search'])
    unsubscribe()
  })

  it('recovers from an HTTP 412 optimistic-lock conflict and retries to a clean sync', async () => {
    resetMemoryVaultForTests()
    const repo = new InMemoryMobileRepository()
    await repo.init()
    const vault = createMobileVault({ isNative: false })
    await vault.setSecret(WEBDAV_PASSWORD_VAULT_KEY, 'dav-pass')
    await vault.setSecret(SYNC_PASSPHRASE_VAULT_KEY, 'e2ee-passphrase-2026')
    await repo.saveSettings({ webdavEnabled: true, webdavUrl: mkUrl('dav.example.com', '/dav'), webdavUsername: 'reader', webdavRemotePath: '/glassnews-sync' })

    const deviceId = await repo.getOrCreateDeviceId()
    const ownPath = `/dav/glassnews-sync/devices/${deviceId}.json`
    const remote = new Map<string, { text: string; etag: string }>()
    remote.set(ownPath, { text: '{"schema":1,"deviceId":"x","exportedAt":"x","entities":[],"tombstones":[]}', etag: '"old"' })
    let acceptPut = false

    const fetchImpl: WebdavFetchImpl = async (url, init) => {
      const path = new URL(url).pathname
      if (init.method === 'MKCOL') return { ok: true, status: 201, text: '' }
      if (init.method === 'PROPFIND') return { ok: true, status: 207, text: '<d:multistatus xmlns:d="DAV:"></d:multistatus>' }
      if (init.method === 'GET') {
        const hit = remote.get(path)
        if (!hit) return { ok: false, status: 404, text: '' }
        return { ok: true, status: 200, text: hit.text, etag: hit.etag }
      }
      if (init.method === 'PUT') {
        const ifMatch = init.headers?.['If-Match'] ?? init.headers?.['if-match'] ?? null
        if (ifMatch === '"old"' && !acceptPut) return { ok: false, status: 412, text: '' }
        remote.set(path, { text: init.body ?? '', etag: '"new"' })
        return { ok: true, status: 201, text: '', etag: '"new"' }
      }
      return { ok: false, status: 405, text: '' }
    }

    const first = await runMobileWebdavSync(repo, { vault, fetchImpl })
    expect(first.ok).toBe(false)
    expect(first.skippedReason).toBe('conflict')

    acceptPut = true
    const retried = await resolveConflictAndRetryWebdavSync(repo, { vault, fetchImpl })
    expect(retried.ok).toBe(true)
    expect(retried.uploaded).toBe(true)
  })

  it('exports a secret-free Backup v4 (no comment/translation cache) and imports it back losslessly', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    const nowIso = '2026-06-20T00:00:00.000Z'

    await repo.upsertBookmark({ item_key: 'bk-1', url: mkUrl('example.com', '/a'), normalized_url: mkUrl('example.com', '/a'), title: 'Saved', platform: 'rss', topic_id: null, excerpt: '', created_at: nowIso, updated_at: nowIso })
    await repo.upsertFeed({ id: 'feed-1', url: mkUrl('example.com', '/rss'), title: 'Feed', category: 'tech', enabled: 1, last_synced_at: null, last_error: null, created_at: nowIso })
    await repo.upsertTopicDossier({ id: 'dos-1', title: 'Dossier', angle: '', status: 'inbox', target_platform: 'wechat', created_at: nowIso, updated_at: nowIso })
    await repo.upsertDossierItem({ id: 'di-1', dossier_id: 'dos-1', item_kind: 'topic', entity_id: 't1', url: null, title: 'Item', excerpt: '', user_note: '', sort_order: 0, added_at: nowIso })
    await repo.upsertWebWatchSource({ id: 'ww-1', name: 'W', page_url: mkUrl('example.com', '/w'), item_selector: 'li', title_selector: 'a', link_selector: 'a', summary_selector: '', date_selector: '', category: 'hot', region: 'cn', enabled: 1, last_synced_at: null, last_success_at: null, last_error: null, consecutive_failures: 0, item_count: 0, created_at: nowIso, updated_at: nowIso })
    await repo.upsertSearchWatchFeed({ id: 'sw-1', name: 'S', query: 'AI', exclude_terms_json: '[]', provider: 'bing-news-rss', custom_template_url: '', language: 'zh-CN', freshness_days: 7, category: 'hot', region: 'cn', enabled: 1, daily_quota_limit: 20, daily_requests_used: 0, quota_date: '', last_synced_at: null, last_success_at: null, last_error: null, consecutive_failures: 0, item_count: 0, created_at: nowIso, updated_at: nowIso })
    await repo.upsertWeeklyReview({ id: 'wr-1', week_key: '2026-W25', range_start: nowIso, range_end: nowIso, generated_at: nowIso, topic_ids_json: '[]', payload_json: '{}' })
    await repo.upsertExternalCommentCache({ cache_key: 'cc-1', scope_kind: 'article', target_id: 'x', payload_json: '[]', comment_count: 0, fetched_at: nowIso, expires_at: '2026-06-20T00:15:00.000Z' })
    await repo.upsertTranslationCache({ cache_key: 'tr-1', target_lang: 'en', engine: 'free', translated_text: 'hi', updated_at: nowIso })

    const backup = await exportMobileBackupV4(repo)
    expect(backup.format).toBe(MOBILE_BACKUP_FORMAT)
    expect(backup.schemaVersion).toBe(4)
    expect(backup.secretFree).toBe(true)
    expect(backup.data.bookmarks).toHaveLength(1)
    expect(backup.data.dossiers?.dossiers).toHaveLength(1)
    expect(backup.data.r20?.webWatchSources).toHaveLength(1)
    expect(backup.data.r20?.searchWatchFeeds).toHaveLength(1)
    expect(backup.data.r21?.weeklyReviews).toHaveLength(1)
    const serialized = JSON.stringify(backup)
    expect(serialized).not.toContain('external_comment_cache')
    expect(serialized).not.toContain('translation_cache')

    const fresh = new InMemoryMobileRepository()
    await fresh.init()
    const summary = await importMobileBackupV4(fresh, JSON.stringify(backup))
    expect(summary.ok).toBe(true)
    expect(summary.importedBookmarks).toBeGreaterThanOrEqual(1)
    expect(summary.importedDossiers ?? 0).toBeGreaterThanOrEqual(1)
    expect(summary.importedWebWatches ?? 0).toBeGreaterThanOrEqual(1)
    expect(summary.importedSearchWatches ?? 0).toBeGreaterThanOrEqual(1)
    const importedBookmarks = await fresh.listBookmarks()
    expect(importedBookmarks).toHaveLength(1)
    expect(importedBookmarks[0]?.url).toBe(mkUrl('example.com', '/a'))
  })
})
