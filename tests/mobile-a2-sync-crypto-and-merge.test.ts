import { describe, expect, it } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import type { LocalSyncEnvelope } from '@/contracts/r21'
import {
  decryptSyncPayloadAsync,
  encryptSyncPayloadAsync,
  mergeLocalSyncEnvelope,
  SyncCryptoError,
  type WebdavFetchImpl,
} from '@/core'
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

    // All 5 desktop-only kinds are stored losslessly in sync_passthrough_entities
    const passthroughs = await repo.listSyncPassthroughEntities()
    expect(passthroughs.map((p) => p.entity_kind).sort()).toEqual([
      'dossier',
      'dossier_draft',
      'dossier_item',
      'search_watch',
      'web_watch',
    ])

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
})
