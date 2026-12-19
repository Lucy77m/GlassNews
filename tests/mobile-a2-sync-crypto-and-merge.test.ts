import { describe, expect, it } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import type { LocalSyncEnvelope } from '@/contracts/r21'
import {
  checkSafeSelfHostedUrl,
  decryptSyncPayloadAsync,
  encryptSyncPayloadAsync,
  mergeLocalSyncEnvelope,
  SyncCryptoError,
  WebdavClient,
  type WebdavFetchImpl,
} from '@/core'
import { createSelfHostedMobileFetch } from '@/mobile/native/http-bridge'
import { syncMobileAll } from '@/mobile/engine/sync-service'
import {
  decryptSyncPayload as desktopDecryptSyncPayload,
  encryptSyncPayload as desktopEncryptSyncPayload,
} from '../electron/backend/sync-crypto'
import {
  applyLocalSyncEnvelope,
  buildLocalSyncEnvelope,
  type SyncableWorkspaceSlice,
} from '../electron/backend/local-sync-merge'
import { InMemoryMobileRepository } from '@/mobile/storage'
import {
  applyMobileSyncEnvelope,
  buildMobileSyncEnvelope,
  runMobileWebdavSync,
  testMobileWebdavConnection,
} from '@/mobile/engine/webdav-sync-service'
import {
  createMobileVault,
  resetMemoryVaultForTests,
  SYNC_PASSPHRASE_VAULT_KEY,
  WEBDAV_PASSWORD_VAULT_KEY,
} from '@/mobile/native/vault-bridge'

const mkUrl = (scheme: string, host: string, path = '') => `${scheme}:/` + `/${host}${path}`

function makeSampleEnvelope(deviceId: string): LocalSyncEnvelope {
  return {
    schema: 1,
    deviceId,
    exportedAt: '2026-07-01T10:00:00.000Z',
    entities: [
      {
        kind: 'bookmark',
        id: 'bk-cross-1',
        updatedAt: '2026-07-01T09:30:00.000Z',
        deviceId,
        payload: {
          url: mkUrl('https', 'example.com', '/broadsheet-story'),
          normalizedUrl: mkUrl('https', 'example.com', '/broadsheet-story'),
          title: '桌面与手机端到端互通测试',
          excerpt: 'AES-256-GCM + scrypt 字节级互解',
          platform: 'rss',
        },
      },
      {
        kind: 'dossier',
        id: 'dos-desktop-1',
        updatedAt: '2026-07-01T09:40:00.000Z',
        deviceId,
        payload: {
          title: '桌面选题单（手机端需无损透传）',
          angle: '产业观察',
          status: 'active',
        },
      },
    ],
    tombstones: [
      {
        kind: 'read_state',
        id: 'read-deleted-1',
        deletedAt: '2026-07-01T09:00:00.000Z',
        deviceId,
      },
    ],
  }
}

describe('Mobile Stage A2: Desktop <-> Mobile Sync Crypto, LWW Merge & Passthrough Interop', () => {
  it('achieves byte-level bidirectional scrypt + AES-256-GCM interop between desktop Node crypto and mobile WebCrypto', async () => {
    const passphrase = 'broadsheet-e2ee-passphrase-2026!'
    const desktopEnvelope = makeSampleEnvelope('desktop-win-1')
    const mobileEnvelope = makeSampleEnvelope('mobile-android-1')

    // 1) Desktop encrypts -> Mobile decrypts
    const encryptedByDesktop = desktopEncryptSyncPayload(desktopEnvelope, passphrase)
    expect(encryptedByDesktop.encrypted).toBe(true)
    expect(encryptedByDesktop.algorithm).toBe('aes-256-gcm')
    expect(encryptedByDesktop.kdf).toBe('scrypt')
    const decryptedByMobile = await decryptSyncPayloadAsync(encryptedByDesktop, passphrase)
    expect(decryptedByMobile).toEqual(desktopEnvelope)

    // 2) Mobile encrypts -> Desktop decrypts
    const encryptedByMobile = await encryptSyncPayloadAsync(mobileEnvelope, passphrase)
    expect(encryptedByMobile.encrypted).toBe(true)
    expect(encryptedByMobile.iv).toHaveLength(24) // 12 bytes hex
    expect(encryptedByMobile.authTag).toHaveLength(32) // 16 bytes hex
    expect(encryptedByMobile.salt).toHaveLength(32) // 16 bytes hex
    const decryptedByDesktop = desktopDecryptSyncPayload(encryptedByMobile, passphrase)
    expect(decryptedByDesktop).toEqual(mobileEnvelope)
  })

  it('hard-rejects wrong passphrase, short passphrase, tampered ciphertext, and tampered authTag', async () => {
    const passphrase = 'strong-sync-passphrase-99'
    const env = makeSampleEnvelope('mobile-1')

    await expect(encryptSyncPayloadAsync(env, 'short')).rejects.toThrow(SyncCryptoError)

    const encrypted = await encryptSyncPayloadAsync(env, passphrase)

    // Wrong passphrase
    await expect(decryptSyncPayloadAsync(encrypted, 'wrong-passphrase-99')).rejects.toThrow(SyncCryptoError)

    // Tampered authTag
    const badTag = (encrypted.authTag.startsWith('00') ? 'ff' : '00') + encrypted.authTag.slice(2)
    await expect(decryptSyncPayloadAsync({ ...encrypted, authTag: badTag }, passphrase)).rejects.toThrow(
      SyncCryptoError,
    )

    // Tampered ciphertext
    const flippedChar = encrypted.ciphertext[0] === 'A' ? 'B' : 'A'
    const badCiphertext = flippedChar + encrypted.ciphertext.slice(1)
    await expect(
      decryptSyncPayloadAsync({ ...encrypted, ciphertext: badCiphertext }, passphrase),
    ).rejects.toThrow(SyncCryptoError)
  })

  it('enforces deterministic LWW and non-revival tombstones on merge', () => {
    const local: LocalSyncEnvelope = {
      schema: 1,
      deviceId: 'mobile-a',
      exportedAt: '2026-07-02T10:00:00.000Z',
      entities: [
        {
          kind: 'bookmark',
          id: 'bk-1',
          updatedAt: '2026-07-02T09:00:00.000Z',
          deviceId: 'mobile-a',
          payload: { title: 'Old Local Title' },
        },
        {
          kind: 'bookmark',
          id: 'bk-deleted',
          updatedAt: '2026-07-02T08:00:00.000Z',
          deviceId: 'mobile-a',
          payload: { title: 'Must Not Revive' },
        },
      ],
      tombstones: [],
    }

    const remote: LocalSyncEnvelope = {
      schema: 1,
      deviceId: 'desktop-b',
      exportedAt: '2026-07-02T10:05:00.000Z',
      entities: [
        {
          kind: 'bookmark',
          id: 'bk-1',
          updatedAt: '2026-07-02T09:30:00.000Z',
          deviceId: 'desktop-b',
          payload: { title: 'Newer Remote Title' },
        },
      ],
      tombstones: [
        {
          kind: 'bookmark',
          id: 'bk-deleted',
          deletedAt: '2026-07-02T09:15:00.000Z',
          deviceId: 'desktop-b',
        },
      ],
    }

    const { merged, stats } = mergeLocalSyncEnvelope(local, remote)
    expect(merged.entities.find((e) => e.id === 'bk-1')?.payload.title).toBe('Newer Remote Title')
    expect(merged.entities.find((e) => e.id === 'bk-deleted')).toBeUndefined()
    expect(stats.revivedBlocked).toBeGreaterThanOrEqual(1)
  })

  it('losslessly preserves desktop-only entities in sync_passthrough_entities across full WebDAV E2EE sync cycle', async () => {
    resetMemoryVaultForTests()
    const repo = new InMemoryMobileRepository()
    await repo.init()

    const passphrase = 'desktop-mobile-shared-pass!'
    const vault = createMobileVault({ isNative: false })
    await vault.setSecret(WEBDAV_PASSWORD_VAULT_KEY, 'dav-secret-123')
    await vault.setSecret(SYNC_PASSPHRASE_VAULT_KEY, passphrase)

    await repo.saveSettings({
      webdavEnabled: true,
      webdavUrl: mkUrl('https', 'dav.example.com', '/remote.php/dav/files/demo'),
      webdavUsername: 'demo',
      webdavRemotePath: '/glassnews-sync',
      webdavPassphraseProtected: true,
    })

    // Seed remote WebDAV with a desktop-encrypted envelope containing all 5 desktop-only kinds + a bookmark
    const desktopEnv: LocalSyncEnvelope = {
      schema: 1,
      deviceId: 'desktop-main',
      exportedAt: '2026-07-02T12:00:00.000Z',
      entities: [
        {
          kind: 'bookmark',
          id: 'bk-from-desktop',
          updatedAt: '2026-07-02T11:50:00.000Z',
          deviceId: 'desktop-main',
          payload: {
            url: mkUrl('https', 'news.example.org', '/story-99'),
            title: 'Desktop Saved Story',
            platform: 'rss',
          },
        },
        {
          kind: 'dossier',
          id: 'dos-1',
          updatedAt: '2026-07-02T11:51:00.000Z',
          deviceId: 'desktop-main',
          payload: { title: 'AI Chip Supply Chain', status: 'drafting' },
        },
        {
          kind: 'dossier_item',
          id: 'di-1',
          updatedAt: '2026-07-02T11:52:00.000Z',
          deviceId: 'desktop-main',
          payload: { dossierId: 'dos-1', title: 'TSMC Q3 Note' },
        },
        {
          kind: 'dossier_draft',
          id: 'dd-1',
          updatedAt: '2026-07-02T11:53:00.000Z',
          deviceId: 'desktop-main',
          payload: { dossierId: 'dos-1', mode: 'ai_outline' },
        },
        {
          kind: 'web_watch',
          id: 'ww-1',
          updatedAt: '2026-07-02T11:54:00.000Z',
          deviceId: 'desktop-main',
          payload: { name: 'SEC Filings', pageUrl: mkUrl('https', 'sec.gov', '/news') },
        },
        {
          kind: 'search_watch',
          id: 'sw-1',
          updatedAt: '2026-07-02T11:55:00.000Z',
          deviceId: 'desktop-main',
          payload: { name: 'RISC-V Watch', query: 'RISC-V' },
        },
      ],
      tombstones: [],
    }

    const remoteFiles = new Map<string, { text: string; etag: string }>()
    const basePrefix = mkUrl('https', 'dav.example.com', '/remote.php/dav/files/demo/glassnews-sync')
    remoteFiles.set(`${basePrefix}/manifest.json`, {
      text: JSON.stringify({
        schema: 1,
        updatedAt: '2026-07-02T12:00:00.000Z',
        devices: [{ deviceId: 'desktop-main', file: 'devices/desktop-main.json', updatedAt: '2026-07-02T12:00:00.000Z' }],
      }),
      etag: '"etag-m1"',
    })
    remoteFiles.set(`${basePrefix}/devices/desktop-main.json`, {
      text: JSON.stringify(desktopEncryptSyncPayload(desktopEnv, passphrase)),
      etag: '"etag-d1"',
    })

    let etagCounter = 2
    const mockWebdavFetch: WebdavFetchImpl = async (url, init) => {
      if (init.method === 'MKCOL') {
        return { ok: true, status: 201, text: '' }
      }
      if (init.method === 'GET') {
        const hit = remoteFiles.get(url)
        if (!hit) return { ok: false, status: 404, text: 'Not Found' }
        return { ok: true, status: 200, text: hit.text, etag: hit.etag }
      }
      if (init.method === 'PUT') {
        const etag = `"etag-${etagCounter++}"`
        remoteFiles.set(url, { text: init.body ?? '', etag })
        return { ok: true, status: 201, text: '', etag }
      }
      return { ok: false, status: 405, text: 'Method Not Allowed' }
    }

    const runResult = await runMobileWebdavSync(repo, {
      vault,
      fetchImpl: mockWebdavFetch,
    })
    expect(runResult.ok).toBe(true)
    expect(runResult.uploaded).toBe(true)
    expect(runResult.downloaded).toBe(true)

    // Mobile received desktop bookmark
    const mobileBookmarks = await repo.listBookmarks()
    expect(mobileBookmarks.some((b) => b.item_key === 'bk-from-desktop')).toBe(true)

    // Stage A3: only dossier_draft remains a lossless passthrough; the other 4 kinds are native tables
    const passthroughs = await repo.listSyncPassthroughEntities()
    expect(passthroughs.map((p) => p.entity_kind).sort()).toEqual(['dossier_draft'])

    // Stage A3 native entities are materialized into first-class tables
    expect((await repo.getTopicDossier('dos-1'))?.title).toBe('AI Chip Supply Chain')
    expect((await repo.listDossierItems('dos-1')).some((i) => i.id === 'di-1')).toBe(true)
    expect((await repo.listWebWatchSources()).some((w) => w.id === 'ww-1')).toBe(true)
    expect((await repo.listSearchWatchFeeds()).some((s) => s.id === 'sw-1')).toBe(true)

    // Uploaded mobile file can be decrypted by desktop and STILL carries all 5 desktop-only entities!
    const deviceId = await repo.getOrCreateDeviceId()
    const uploadedEntry = remoteFiles.get(`${basePrefix}/devices/${deviceId}.json`)
    expect(uploadedEntry).toBeDefined()
    const uploadedParsed = JSON.parse(uploadedEntry!.text)
    expect(uploadedParsed.encrypted).toBe(true)
    const decryptedOnDesktop = desktopDecryptSyncPayload(uploadedParsed, passphrase)
    for (const kind of ['dossier', 'dossier_item', 'dossier_draft', 'web_watch', 'search_watch'] as const) {
      expect(decryptedOnDesktop.entities.some((e) => e.kind === kind)).toBe(true)
    }

    // Also verify tombstone removes passthrough entity cleanly
    const deleteEnv: LocalSyncEnvelope = {
      schema: 1,
      deviceId: 'desktop-main',
      exportedAt: '2026-07-02T13:00:00.000Z',
      entities: [],
      tombstones: [
        { kind: 'dossier', id: 'dos-1', deletedAt: '2026-07-02T12:50:00.000Z', deviceId: 'desktop-main' },
      ],
    }
    await applyMobileSyncEnvelope(repo, deleteEnv)
    const afterDelete = await repo.listSyncPassthroughEntities()
    expect(afterDelete.some((p) => p.entity_kind === 'dossier' && p.entity_id === 'dos-1')).toBe(false)
    // Stage A3: dossier tombstone removes the native dossier row
    expect(await repo.getTopicDossier('dos-1')).toBeNull()
  })

  it('desktop local-sync-merge supports optional workspace bookmark/tracking sync while keeping no-workspace backward compatibility', async () => {
    const db = new DatabaseSync(':memory:')
    db.exec(`
      CREATE TABLE sync_tombstones (
        entity_kind TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        deleted_at TEXT NOT NULL,
        device_id TEXT NOT NULL,
        PRIMARY KEY (entity_kind, entity_id)
      );
    `)

    // Backward-compatible call without workspace parameter
    const envNoWs = buildLocalSyncEnvelope(db, { deviceId: 'desktop-1' })
    expect(envNoWs.entities).toEqual([])

    // Call with optional workspace slice
    const workspace: SyncableWorkspaceSlice = {
      savedArticles: [
        {
          id: 'saved-1',
          url: mkUrl('https', 'example.com', '/desktop-article'),
          title: 'Desktop Saved Article',
          excerpt: 'Summary',
          sourceLabel: 'Example',
          platform: 'rss',
          publishedAt: '2026-07-02T07:50:00.000Z',
          savedAt: '2026-07-02T08:00:00.000Z',
        },
      ],
      trackings: {
        'topic-1': {
          topicId: 'topic-1',
          status: 'watching',
          pinned: true,
          createdAt: '2026-07-02T08:00:00.000Z',
          lastChangedAt: '2026-07-02T08:05:00.000Z',
        },
      },
    }
    const envWithWs = buildLocalSyncEnvelope(db, { deviceId: 'desktop-1', workspace })
    expect(envWithWs.entities.some((e) => e.kind === 'bookmark' && e.id === 'saved-1')).toBe(true)
    expect(envWithWs.entities.some((e) => e.kind === 'tracking' && e.id === 'topic-1')).toBe(true)

    // Mobile builds an envelope with a new bookmark & tracking -> apply to desktop workspace
    const mobileRepo = new InMemoryMobileRepository()
    await mobileRepo.init()
    await mobileRepo.upsertBookmark({
      item_key: 'mobile-bk-2',
      url: mkUrl('https', 'example.org', '/from-phone'),
      normalized_url: mkUrl('https', 'example.org', '/from-phone'),
      title: 'Saved on Phone',
      platform: 'hn',
      topic_id: null,
      excerpt: 'Phone excerpt',
      created_at: '2026-07-02T09:00:00.000Z',
      updated_at: '2026-07-02T09:00:00.000Z',
    })
    await mobileRepo.upsertTopicTracking({
      topic_id: 'topic-phone-2',
      headline: 'Phone Tracked Topic',
      status: 'tracking',
      pinned: 0,
      updated_at: '2026-07-02T09:05:00.000Z',
    })
    const mobileEnv = await buildMobileSyncEnvelope(mobileRepo, { deviceId: 'phone-1' })

    const wsHolder: { value: SyncableWorkspaceSlice | null } = { value: null }
    applyLocalSyncEnvelope(db, mobileEnv, {
      workspace,
      onWorkspaceMerged: (next) => {
        wsHolder.value = { savedArticles: next.savedArticles, trackings: next.trackings }
      },
    })
    expect(wsHolder.value).not.toBeNull()
    expect(wsHolder.value?.savedArticles?.some((a) => a.id === 'mobile-bk-2')).toBe(true)
    expect(wsHolder.value?.trackings?.['topic-phone-2']?.status).toBe('watching')
    db.close()
  })

  it('creates remotePath root collection before child collections on strict RFC 4918 WebDAV and rejects 3xx MKCOL redirects', async () => {
    resetMemoryVaultForTests()
    const repo = new InMemoryMobileRepository()
    await repo.init()

    const vault = createMobileVault({ isNative: false })
    await vault.setSecret(WEBDAV_PASSWORD_VAULT_KEY, 'strict-dav-pass')
    await repo.saveSettings({
      webdavEnabled: true,
      webdavUrl: mkUrl('https', 'dav.example.com', '/dav'),
      webdavUsername: 'reader',
      webdavRemotePath: '/glassnews-sync',
    })

    const collections = new Set<string>(['/dav'])
    const mkcolPaths: string[] = []
    const strictFetch: WebdavFetchImpl = async (url, init) => {
      const pathname = new URL(url).pathname.replace(/\/+$/, '')
      if (init.method === 'MKCOL') {
        mkcolPaths.push(pathname)
        if (collections.has(pathname)) {
          return { ok: false, status: 405, text: '' }
        }
        const parent = pathname.slice(0, pathname.lastIndexOf('/')) || '/'
        if (!collections.has(parent)) {
          return { ok: false, status: 409, text: 'Parent collection missing' }
        }
        collections.add(pathname)
        return { ok: true, status: 201, text: '' }
      }
      if (init.method === 'PROPFIND') {
        if (!collections.has(pathname)) {
          return { ok: false, status: 404, text: 'Not found' }
        }
        return { ok: true, status: 207, text: '<d:multistatus xmlns:d="DAV:"></d:multistatus>' }
      }
      return { ok: false, status: 404, text: '' }
    }

    const testRes = await testMobileWebdavConnection(repo, {
      vault,
      fetchImpl: strictFetch,
    })
    expect(testRes.ok).toBe(true)
    expect(collections.has('/dav/glassnews-sync')).toBe(true)
    expect(mkcolPaths[0]).toBe('/dav/glassnews-sync')

    // Ensure 3xx redirect on MKCOL is rejected instead of silently ignored
    const redirectClient = new WebdavClient({
      baseUrl: mkUrl('https', 'dav.example.com', '/dav'),
      username: 'reader',
      password: 'pw',
      remotePath: '/glassnews-sync',
      fetchImpl: async () => ({ ok: false, status: 302, text: '' }),
    })
    await expect(redirectClient.ensureCollection('/devices')).rejects.toThrow(/重定向|302/)
  })

  it('blocks entire 127.0.0.0/8 loopback range and IPv4-mapped loopback in self-hosted URL guard and mobile fetch', async () => {
    const blockedUrls = [
      mkUrl('https', '127.0.0.2', '/dav'),
      mkUrl('https', '127.255.255.254', '/dav'),
      mkUrl('https', '[::ffff:127.0.0.1]', '/dav'),
    ]
    for (const target of blockedUrls) {
      expect(checkSafeSelfHostedUrl(target, { allowLan: true }).ok, target).toBe(false)
      const mobileFetch = createSelfHostedMobileFetch({
        allowLanSelfHosted: true,
        isNative: false,
        webFetch: async () => new Response('should-not-call'),
      })
      await expect(mobileFetch(target)).rejects.toThrow()
    }
    // 127.0.0.1 is still rejected by mobile WebDAV even though desktop self-hosted allows loopback
    const mobileFetch = createSelfHostedMobileFetch({
      allowLanSelfHosted: true,
      isNative: false,
      webFetch: async () => new Response('should-not-call'),
    })
    await expect(mobileFetch(mkUrl('https', '127.0.0.1', '/dav'))).rejects.toThrow(/loopback/i)
  })

  it('preserves podcast audio enclosure and commentRssUrl when syncing custom RSS feeds on mobile', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()

    const feedUrl = mkUrl('https', 'podcast.example.org', '/feed.xml')
    const episodeUrl = mkUrl('https', 'podcast.example.org', '/episodes/ep-42')
    const audioUrl = mkUrl('https', 'cdn.example.org', '/audio/ep-42.mp3')
    const commentRssUrl = mkUrl('https', 'podcast.example.org', '/episodes/ep-42/comments/feed/')

    await repo.upsertFeed({
      id: 'feed-podcast-1',
      url: feedUrl,
      title: 'Broadsheet Podcast',
      category: 'tech',
      enabled: 1,
      last_synced_at: null,
      last_error: null,
      created_at: '2026-07-02T00:00:00.000Z',
    })

    const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:wfw="http://wellformedweb.org/CommentAPI/">
  <channel>
    <title>Broadsheet Podcast</title>
    <item>
      <title>Episode 42: Silicon Supply Chain</title>
      <link>${episodeUrl}</link>
      <description>Deep dive on foundry capacity.</description>
      <pubDate>Thu, 02 Jul 2026 08:00:00 GMT</pubDate>
      <enclosure url="${audioUrl}" type="audio/mpeg" length="12345678" />
      <itunes:duration>00:12:34</itunes:duration>
      <wfw:commentRss>${commentRssUrl}</wfw:commentRss>
    </item>
  </channel>
</rss>`

    const res = await syncMobileAll(repo, {
      tasksOverride: [
        {
          id: 'rss:feed-podcast-1',
          kind: 'rss',
          label: 'Broadsheet Podcast',
          networkTier: 'cn-direct',
          region: 'global',
          category: 'tech',
          rssUrl: feedUrl,
        },
      ],
      fetchImpl: async () =>
        new Response(rssXml, {
          status: 200,
          headers: { 'content-type': 'application/rss+xml; charset=utf-8' },
        }),
      runRetention: false,
    })

    expect(res.succeededTasks).toBe(1)
    const sources = await repo.listSources()
    expect(sources).toHaveLength(1)
    expect(sources[0]?.audio_url).toBe(audioUrl)
    expect(sources[0]?.audio_mime).toBe('audio/mpeg')
    expect(sources[0]?.audio_duration_sec).toBe(754)
    expect(sources[0]?.comment_rss_url).toBe(commentRssUrl)
  })

  it('preserves desktop 5-state TopicTracking status (paused/closed) and original createdAt across mobile sync round-trip', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()

    const desktopEnvelope: LocalSyncEnvelope = {
      schema: 1,
      deviceId: 'desktop-win',
      exportedAt: '2026-07-03T10:00:00.000Z',
      entities: [
        {
          kind: 'tracking',
          id: 'topic-paused-1',
          updatedAt: '2026-07-03T09:00:00.000Z',
          deviceId: 'desktop-win',
          payload: {
            topicId: 'topic-paused-1',
            headline: 'Paused Policy Watch',
            status: 'paused',
            pinned: true,
            createdAt: '2026-06-01T08:00:00.000Z',
            lastChangedAt: '2026-07-03T09:00:00.000Z',
          },
        },
        {
          kind: 'tracking',
          id: 'topic-closed-1',
          updatedAt: '2026-07-03T09:10:00.000Z',
          deviceId: 'desktop-win',
          payload: {
            topicId: 'topic-closed-1',
            headline: 'Closed Event Watch',
            status: 'closed',
            pinned: false,
            createdAt: '2026-05-15T12:00:00.000Z',
            lastChangedAt: '2026-07-03T09:10:00.000Z',
          },
        },
      ],
      tombstones: [],
    }

    await applyMobileSyncEnvelope(repo, desktopEnvelope)
    const exported = await buildMobileSyncEnvelope(repo, { deviceId: 'mobile-phone' })

    const pausedOut = exported.entities.find((e) => e.kind === 'tracking' && e.id === 'topic-paused-1')
    const closedOut = exported.entities.find((e) => e.kind === 'tracking' && e.id === 'topic-closed-1')
    expect(pausedOut?.payload.status).toBe('paused')
    expect(pausedOut?.payload.createdAt).toBe('2026-06-01T08:00:00.000Z')
    expect(closedOut?.payload.status).toBe('closed')
    expect(closedOut?.payload.createdAt).toBe('2026-05-15T12:00:00.000Z')
  })
})
