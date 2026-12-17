import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { migrateDatabase } from '../electron/backend/database'
import { decryptSyncPayload, encryptSyncPayload, isEncryptedSyncEnvelope, SyncCryptoError } from '../electron/backend/sync-crypto'
import {
  applyLocalSyncEnvelope,
  buildLocalSyncEnvelope,
  decodeRemoteSyncFile,
  mergeLocalSyncEnvelope,
  recordLocalSyncTombstone,
} from '../electron/backend/local-sync-merge'
import {
  listLocalSyncRuns,
  syncLocalFolderSync,
  syncLocalWebdav,
} from '../electron/backend/local-sync-engine'
import type { WebdavFetchImpl } from '../electron/backend/webdav-client'
import type { LocalSyncEnvelope } from '../src/contracts/r21'

const NOW = new Date('2026-12-17T12:00:00.000Z')
let tempDir = ''

beforeEach(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'gn-r21-localsync-'))
})

afterEach(() => {
  rmSync(tempDir, { recursive: true, force: true })
})

function openDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  migrateDatabase(db)
  return db
}

function insertHighlight(db: DatabaseSync, id: string, note: string, updatedAt: string, url = 'https://news.example.com/a'): void {
  db.prepare(
    `INSERT INTO article_highlights (
       id, article_url, normalized_url, article_title, platform, source_label, block_index,
       start_offset, end_offset, quote_text, prefix_text, suffix_text, color, note, created_at, updated_at
     ) VALUES (?, ?, ?, '文章标题', 'rss', '示例源', 0, 0, 5, '引用片段', '', '', 'amber', ?, ?, ?)`,
  ).run(id, url, url, note, updatedAt, updatedAt)
}

describe('R21 Wave W3 · Local-First sync crypto, deterministic merge, folder sync & WebDAV optimistic locking', () => {
  it('encrypts and decrypts with scrypt + AES-256-GCM and rejects wrong passphrase or tampering', () => {
    const envelope: LocalSyncEnvelope = {
      schema: 1,
      deviceId: 'dev-a',
      exportedAt: NOW.toISOString(),
      entities: [
        {
          kind: 'highlight',
          id: 'h-1',
          updatedAt: NOW.toISOString(),
          deviceId: 'dev-a',
          payload: { note: 'private note', quoteText: 'secret quote' },
        },
      ],
      tombstones: [],
    }
    const encrypted = encryptSyncPayload(envelope, 'correct horse battery staple')
    expect(encrypted.encrypted).toBe(true)
    expect(encrypted.algorithm).toBe('aes-256-gcm')
    expect(isEncryptedSyncEnvelope(encrypted)).toBe(true)
    const wire = JSON.stringify(encrypted)
    expect(wire).not.toContain('private note')
    expect(wire).not.toContain('secret quote')

    const decrypted = decryptSyncPayload(encrypted, 'correct horse battery staple')
    expect(decrypted).toEqual(envelope)

    expect(() => decryptSyncPayload(encrypted, 'wrong passphrase value')).toThrow(SyncCryptoError)

    const tamperedCipher = { ...encrypted, ciphertext: Buffer.from('tampered').toString('base64') }
    expect(() => decryptSyncPayload(tamperedCipher, 'correct horse battery staple')).toThrow(SyncCryptoError)

    const tamperedTag = { ...encrypted, authTag: '00'.repeat(16) }
    expect(() => decryptSyncPayload(tamperedTag, 'correct horse battery staple')).toThrow(SyncCryptoError)
    expect(() => encryptSyncPayload(envelope, 'short')).toThrow(SyncCryptoError)
  })

  it('merges deterministically with field-level LWW, deviceId tie-break and irreversible tombstones', () => {
    const local: LocalSyncEnvelope = {
      schema: 1,
      deviceId: 'dev-a',
      exportedAt: '2026-12-17T10:00:00.000Z',
      entities: [
        { kind: 'highlight', id: 'h1', updatedAt: '2026-12-17T10:00:00.000Z', deviceId: 'dev-a', payload: { note: 'old', color: 'amber' } },
        { kind: 'highlight', id: 'h2', updatedAt: '2026-12-17T10:00:00.000Z', deviceId: 'dev-a', payload: { note: 'from-a' } },
        { kind: 'read_state', id: 'url:https://news.example.com/deleted', updatedAt: '2026-12-17T12:00:00.000Z', deviceId: 'dev-a', payload: { kind: 'url' } },
        { kind: 'settings_subset', id: 'default', updatedAt: '2026-12-17T10:00:00.000Z', deviceId: 'dev-a', payload: { mutedKeywords: ['x'], apiKey: 'leak', authToken: 'leak2', password: 'leak3' } },
      ],
      tombstones: [
        { kind: 'read_state', id: 'url:https://news.example.com/deleted', deletedAt: '2026-12-17T11:00:00.000Z', deviceId: 'dev-a' },
      ],
    }
    const remote: LocalSyncEnvelope = {
      schema: 1,
      deviceId: 'dev-b',
      exportedAt: '2026-12-17T11:00:00.000Z',
      entities: [
        { kind: 'highlight', id: 'h1', updatedAt: '2026-12-17T11:00:00.000Z', deviceId: 'dev-b', payload: { note: 'new' } },
        { kind: 'highlight', id: 'h2', updatedAt: '2026-12-17T10:00:00.000Z', deviceId: 'dev-b', payload: { note: 'from-b' } },
        { kind: 'audio_state', id: 'https://cdn.example.com/ep1.mp3', updatedAt: '2026-12-17T09:00:00.000Z', deviceId: 'dev-b', payload: { positionSec: 42 } },
      ],
      tombstones: [],
    }

    const forward = mergeLocalSyncEnvelope(local, remote)
    expect(forward.stats.localEntities).toBe(4)
    expect(forward.stats.remoteEntities).toBe(3)
    expect(forward.stats.revivedBlocked).toBe(1)
    const byKey = new Map(forward.merged.entities.map((e) => [`${e.kind}:${e.id}`, e]))
    expect(byKey.get('highlight:h1')?.payload).toEqual({ note: 'new', color: 'amber' })
    // 同时间戳按 deviceId 确定性决胜（dev-b > dev-a）
    expect(byKey.get('highlight:h2')?.payload.note).toBe('from-b')
    expect(byKey.get('read_state:url:https://news.example.com/deleted')).toBeUndefined()
    expect(byKey.get('audio_state:https://cdn.example.com/ep1.mp3')?.payload.positionSec).toBe(42)
    expect(forward.merged.tombstones).toHaveLength(1)
    // 敏感字段在构建/合并载荷时被剥离
    const settings = byKey.get('settings_subset:default')
    expect(settings?.payload.mutedKeywords).toEqual(['x'])
    expect(settings?.payload.apiKey).toBeUndefined()
    expect(settings?.payload.authToken).toBeUndefined()
    expect(settings?.payload.password).toBeUndefined()

    // 对称确定性：反向合并得到相同实体与墓碑集合
    const backward = mergeLocalSyncEnvelope(remote, local)
    expect(backward.merged.entities).toEqual(forward.merged.entities)
    expect(backward.merged.tombstones).toEqual(forward.merged.tombstones)
  })

  it('syncs two devices through a local folder atomically with tombstones, encryption and zero secret leaks', () => {
    const folder = join(tempDir, 'shared-folder')
    const dbA = openDb()
    const dbB = openDb()
    try {
      insertHighlight(dbA, 'h-a', 'from A', '2026-12-17T09:00:00.000Z', 'https://news.example.com/a')
      dbA.prepare(`INSERT INTO audio_playback_state (audio_url, kind, position_sec, duration_sec, rate, updated_at) VALUES ('https://cdn.example.com/ep.mp3', 'podcast', 120, 3600, 1.5, ?)`).run('2026-12-17T09:00:00.000Z')

      const first = syncLocalFolderSync(dbA, {
        folderPath: folder,
        deviceId: 'device-a',
        now: NOW,
        settingsSubset: { mutedKeywords: ['广告'], apiKey: 'should-not-leak', smtpPassword: 'nope' },
      })
      expect(first.ok).toBe(true)
      expect(first.uploaded).toBe(true)
      expect(first.downloaded).toBe(false)
      const syncRoot = join(folder, 'glassnews-sync')
      expect(readdirSync(join(syncRoot, 'devices'))).toEqual(['device-a.json'])
      const manifest = JSON.parse(readFileSync(join(syncRoot, 'manifest.json'), 'utf8')) as { schema: number; devices: Array<{ file: string }> }
      expect(manifest.schema).toBe(1)
      expect(manifest.devices[0]?.file).toBe('devices/device-a.json')
      const deviceAFile = readFileSync(join(syncRoot, 'devices', 'device-a.json'), 'utf8')
      expect(deviceAFile).not.toContain('should-not-leak')
      expect(deviceAFile).not.toContain('smtpPassword')

      // Device B joins: pulls A's highlight & audio state, adds its own read state
      const second = syncLocalFolderSync(dbB, { folderPath: folder, deviceId: 'device-b', now: NOW })
      expect(second.ok).toBe(true)
      expect(second.downloaded).toBe(true)
      expect(second.stats?.remoteEntities).toBeGreaterThanOrEqual(2)
      expect((dbB.prepare("SELECT note FROM article_highlights WHERE id = 'h-a'").get() as { note: string } | undefined)?.note).toBe('from A')
      expect((dbB.prepare("SELECT position_sec FROM audio_playback_state WHERE audio_url = 'https://cdn.example.com/ep.mp3'").get() as { position_sec: number } | undefined)?.position_sec).toBe(120)

      dbB.prepare(`INSERT INTO read_items (item_key, kind, read_at) VALUES ('url:https://news.example.com/b', 'url', ?)`).run('2026-12-17T10:00:00.000Z')
      recordLocalSyncTombstone(dbB, 'audio_state', 'https://cdn.example.com/ep.mp3', 'device-b', '2026-12-17T11:00:00.000Z')
      dbB.prepare("DELETE FROM audio_playback_state WHERE audio_url = 'https://cdn.example.com/ep.mp3'").run()
      const third = syncLocalFolderSync(dbB, { folderPath: folder, deviceId: 'device-b', now: NOW })
      expect(third.ok).toBe(true)

      // Device A syncs again: receives B's read state and tombstone; deleted audio cannot revive
      recordLocalSyncTombstone(dbA, 'highlight', 'h-a', 'device-a', '2026-12-17T12:30:00.000Z')
      dbA.prepare("DELETE FROM article_highlights WHERE id = 'h-a'").run()
      insertHighlight(dbA, 'h-a', 'resurrect attempt', '2026-12-17T13:00:00.000Z', 'https://news.example.com/a')
      const fourth = syncLocalFolderSync(dbA, { folderPath: folder, deviceId: 'device-a', now: NOW })
      expect(fourth.ok).toBe(true)
      expect(fourth.stats?.revivedBlocked).toBeGreaterThanOrEqual(1)
      expect(dbA.prepare("SELECT 1 AS x FROM read_items WHERE item_key = 'url:https://news.example.com/b'").get()).toBeTruthy()
      expect(dbA.prepare("SELECT 1 AS x FROM audio_playback_state WHERE audio_url = 'https://cdn.example.com/ep.mp3'").get()).toBeUndefined()
      expect(dbA.prepare("SELECT 1 AS x FROM local_sync_tombstones WHERE entity_kind = 'audio_state' AND entity_id = 'https://cdn.example.com/ep.mp3'").get()).toBeTruthy()
      // 墓碑不可复活：合并后 h-a 被删除
      expect(dbA.prepare("SELECT 1 AS x FROM article_highlights WHERE id = 'h-a'").get()).toBeUndefined()

      const runs = listLocalSyncRuns(dbA)
      expect(runs.length).toBeGreaterThanOrEqual(2)
      expect(runs.every((r) => r.status === 'completed')).toBe(true)

      // Encryption roundtrip: device C with passphrase writes encrypted file; device D without passphrase fails cleanly
      const dbC = openDb()
      const dbD = openDb()
      try {
        insertHighlight(dbC, 'h-c', 'encrypted note', '2026-12-17T12:00:00.000Z')
        const encFolder = join(tempDir, 'encrypted-folder')
        const encWrite = syncLocalFolderSync(dbC, { folderPath: encFolder, deviceId: 'device-c', passphrase: 'strong-passphrase-123', now: NOW })
        expect(encWrite.ok).toBe(true)
        const rawFile = readFileSync(join(encFolder, 'glassnews-sync', 'devices', 'device-c.json'), 'utf8')
        expect(rawFile).toContain('"encrypted": true')
        expect(rawFile).not.toContain('encrypted note')
        expect(decodeRemoteSyncFile(rawFile, null)).toMatchObject({ ok: false, needsPassphrase: true })

        const noPass = syncLocalFolderSync(dbD, { folderPath: encFolder, deviceId: 'device-d', now: NOW })
        expect(noPass.ok).toBe(false)
        expect(noPass.skippedReason).toBe('no_passphrase')
        const wrongPass = syncLocalFolderSync(dbD, { folderPath: encFolder, deviceId: 'device-d', passphrase: 'wrong-passphrase-123', now: NOW })
        expect(wrongPass.ok).toBe(false)
        expect(wrongPass.error).toContain('解密失败')
        const withPass = syncLocalFolderSync(dbD, { folderPath: encFolder, deviceId: 'device-d', passphrase: 'strong-passphrase-123', now: NOW })
        expect(withPass.ok).toBe(true)
        expect((dbD.prepare("SELECT note FROM article_highlights WHERE id = 'h-c'").get() as { note: string } | undefined)?.note).toBe('encrypted note')
      } finally {
        dbC.close()
        dbD.close()
      }

      expect(syncLocalFolderSync(dbA, { folderPath: '', deviceId: 'device-a' })).toMatchObject({ ok: false, skippedReason: 'not_configured' })
    } finally {
      dbA.close()
      dbB.close()
    }
  })

  it('syncs over mock WebDAV with Basic auth, ETag If-Match optimistic locking and explicit conflict', async () => {
    const db1 = openDb()
    const db2 = openDb()
    try {
      insertHighlight(db1, 'h-w1', 'webdav note', '2026-12-17T09:00:00.000Z', 'https://news.example.com/w1')
      const files = new Map<string, { body: string; etag: string }>()
      let etagSeq = 0
      let forceConflictOnPut = false
      const requests: Array<{ url: string; method: string; headers: Record<string, string> }> = []

      const fetchImpl: WebdavFetchImpl = async (url, init) => {
        requests.push({ url, method: init.method, headers: init.headers })
        expect(init.redirect).toBe('error')
        expect(init.headers.Authorization).toBe(`Basic ${Buffer.from('davuser:davpass').toString('base64')}`)
        const parsed = new URL(url)
        const path = parsed.pathname
        if (init.method === 'MKCOL') {
          const exists = Array.from(files.keys()).some((k) => k === path || k.startsWith(`${path}/`))
          return { ok: !exists, status: exists ? 405 : 201, text: '' }
        }
        if (init.method === 'GET') {
          const file = files.get(path)
          if (!file) return { ok: false, status: 404, text: '', etag: null }
          return { ok: true, status: 200, text: file.body, etag: file.etag }
        }
        if (init.method === 'PUT') {
          if (forceConflictOnPut) {
            return { ok: false, status: 412, text: '', etag: null }
          }
          const current = files.get(path)
          const ifMatch = init.headers['If-Match']
          if (ifMatch && (!current || current.etag !== ifMatch)) {
            return { ok: false, status: 412, text: '', etag: null }
          }
          etagSeq += 1
          const etag = `"etag-${etagSeq}"`
          files.set(path, { body: init.body ?? '', etag })
          return { ok: true, status: current ? 200 : 201, text: '', etag }
        }
        return { ok: false, status: 405, text: '' }
      }

      const first = await syncLocalWebdav(db1, {
        webdav: { url: 'https://dav.example.com', username: 'davuser', password: 'davpass', remotePath: '/glassnews-sync' },
        deviceId: 'device-w1',
        now: NOW,
        fetchImpl,
      })
      expect(first.ok).toBe(true)
      expect(first.uploaded).toBe(true)
      expect(first.downloaded).toBe(false)
      expect(first.etag).toBeTruthy()
      expect(Array.from(files.keys()).sort()).toEqual([
        '/glassnews-sync/devices/device-w1.json',
        '/glassnews-sync/manifest.json',
      ])
      // First PUT has no If-Match (create); second sync sends If-Match
      expect(requests.filter((r) => r.method === 'PUT')[0]?.headers['If-Match']).toBeUndefined()

      // Device 2 pulls device 1's highlight
      const second = await syncLocalWebdav(db2, {
        webdav: { url: 'https://dav.example.com', username: 'davuser', password: 'davpass', remotePath: '/glassnews-sync' },
        deviceId: 'device-w2',
        now: NOW,
        fetchImpl,
      })
      expect(second.ok).toBe(true)
      expect(second.downloaded).toBe(true)
      expect((db2.prepare("SELECT note FROM article_highlights WHERE id = 'h-w1'").get() as { note: string } | undefined)?.note).toBe('webdav note')

      requests.length = 0
      const third = await syncLocalWebdav(db1, {
        webdav: { url: 'https://dav.example.com', username: 'davuser', password: 'davpass', remotePath: '/glassnews-sync' },
        deviceId: 'device-w1',
        now: NOW,
        fetchImpl,
      })
      expect(third.ok).toBe(true)
      const ownPut = requests.find((r) => r.method === 'PUT' && r.url.endsWith('/devices/device-w1.json'))
      expect(ownPut?.headers['If-Match']).toBeTruthy()

      // Concurrent modification → 412 conflict is surfaced, never silently overwritten
      forceConflictOnPut = true
      const conflict = await syncLocalWebdav(db1, {
        webdav: { url: 'https://dav.example.com', username: 'davuser', password: 'davpass', remotePath: '/glassnews-sync' },
        deviceId: 'device-w1',
        now: NOW,
        fetchImpl,
      })
      expect(conflict.ok).toBe(false)
      expect(conflict.skippedReason).toBe('conflict')
      expect(conflict.error).toContain('ETag 冲突')

      // SSRF guard rejects metadata address and non-https public host
      const blocked = await syncLocalWebdav(db1, {
        webdav: { url: 'https://169.254.169.254', username: 'u', password: 'p' },
        deviceId: 'device-w1',
        fetchImpl,
      })
      expect(blocked.ok).toBe(false)
      const insecure = await syncLocalWebdav(db1, {
        webdav: { url: 'http://dav.example.com', username: 'u', password: 'p' },
        deviceId: 'device-w1',
        fetchImpl,
      })
      expect(insecure.ok).toBe(false)

      const runs = listLocalSyncRuns(db1)
      expect(runs.some((r) => r.status === 'completed')).toBe(true)
      expect(runs.some((r) => r.status === 'failed')).toBe(true)
    } finally {
      db1.close()
      db2.close()
    }
  })
})
