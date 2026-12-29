import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const stub = vi.hoisted(() => ({
  root: '',
  available: true,
}))
vi.mock('electron', () => ({
  app: { getPath: () => stub.root, getVersion: () => '0.1.1' },
  safeStorage: {
    isEncryptionAvailable: () => stub.available,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString: (value: string) => Buffer.from(value, 'utf8'),
    decryptString: (data: Buffer) => data.toString('utf8'),
  },
}))

import { migrateDatabase } from '../electron/backend/database'
import { healInterruptedR21Jobs } from '../electron/backend/migrations/r21-schema'
import { migrateR22Discussions } from '../electron/backend/migrations/r22-schema'
import { migrateR23PolishAndCuration } from '../electron/backend/migrations/r23-schema'
import {
  clearAllCredentialsVault,
  deleteFeedSyncSecret,
  deleteSmtpSecret,
  deleteSyncPassphrase,
  deleteWebdavSyncSecret,
  isProtectedVaultKey,
  listCredentialSummaries,
  readFeedSyncSecret,
  readSmtpSecret,
  readSyncPassphrase,
  readWebdavSyncSecret,
  saveCredential,
  saveFeedSyncSecret,
  saveSmtpSecret,
  saveSyncPassphrase,
  saveWebdavSyncSecret,
  FEED_SYNC_SECRET_PREFIX,
  WEBDAV_SYNC_SECRET_PREFIX,
  SMTP_SECRET_KEY,
  SYNC_PASSPHRASE_KEY,
  getSettingsPath,
} from '../electron/settings-service'
import { redactSensitivePayload, redactSensitiveText } from '../electron/mcp/redaction'
import {
  BACKUP_SCHEMA_VERSION,
  SUPPORTED_BACKUP_SCHEMA_VERSIONS,
  buildFullWorkspaceBackup,
  stripSecretsDeep,
  validateBackupPayload,
} from '../electron/backup-service'
import { manifest } from '../electron/backend/backup-evidence'
import { sanitizeSettings } from '../src/settings/defaults'
import { pruneExpiredData } from '../electron/backend/storage-maintenance'

const nowIso = '2026-12-17T12:00:00.000Z'

beforeEach(() => {
  stub.root = mkdtempSync(join(tmpdir(), 'gn-r21-v20-'))
  stub.available = true
})

afterEach(() => {
  rmSync(stub.root, { recursive: true, force: true })
})

const R21_TABLES = [
  'feed_groups',
  'feed_group_members',
  'feed_sync_accounts',
  'feed_sync_item_map',
  'feed_sync_outbox',
  'audio_playback_state',
  'weekly_reviews',
  'local_sync_tombstones',
  'local_sync_runs',
  'text_embeddings_cache',
]

describe('R21 Wave W1 · SQLite v20 migration, self-heal, vault isolation, redaction & Backup v4', () => {
  it('migrates v13..v19 databases to v20 idempotently without losing existing data', () => {
    for (const legacyVersion of ['13', '14', '15', '16', '17', '18', '19']) {
      const db = new DatabaseSync(':memory:')
      try {
        migrateDatabase(db)
        db.exec('DROP TABLE IF EXISTS text_embeddings_cache; DROP TABLE IF EXISTS local_sync_runs; DROP TABLE IF EXISTS local_sync_tombstones; DROP TABLE IF EXISTS weekly_reviews; DROP TABLE IF EXISTS audio_playback_state; DROP TABLE IF EXISTS feed_sync_outbox; DROP TABLE IF EXISTS feed_sync_item_map; DROP TABLE IF EXISTS feed_sync_accounts; DROP TABLE IF EXISTS feed_group_members; DROP TABLE IF EXISTS feed_groups;')
        db.prepare("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('version', ?)").run(legacyVersion)
        db.prepare(`
          INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
          VALUES ('t-legacy', 'Legacy topic', 'summary', '[]', 'tech', 50, 0, '', '[]', ?)
        `).run(nowIso)

        migrateDatabase(db)
        const version = (db.prepare("SELECT value FROM schema_meta WHERE key = 'version'").get() as { value: string }).value
        expect(version, `legacy v${legacyVersion}`).toBe('25')
        const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map((r) => r.name)
        expect(tables).toEqual(expect.arrayContaining(R21_TABLES))
        const sourceColumns = (db.prepare('PRAGMA table_info(sources)').all() as Array<{ name: string }>).map((r) => r.name)
        expect(sourceColumns).toEqual(expect.arrayContaining(['audio_url', 'audio_mime', 'audio_duration_sec']))
        const topic = db.prepare('SELECT headline FROM topics WHERE id = ?').get('t-legacy') as { headline: string }
        expect(topic.headline).toBe('Legacy topic')

        // Idempotent re-run
        migrateDatabase(db)
        migrateR22Discussions(db)
        migrateR23PolishAndCuration(db)
        migrateDatabase(db)
        expect((db.prepare("SELECT value FROM schema_meta WHERE key = 'version'").get() as { value: string }).value).toBe('25')
      } finally {
        db.close()
      }
    }
  })

  it('creates the r21 indexes and cascades account children', () => {
    const db = new DatabaseSync(':memory:')
    try {
      migrateDatabase(db)
      const indexes = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all() as Array<{ name: string }>).map((r) => r.name)
      expect(indexes).toEqual(expect.arrayContaining([
        'idx_feed_groups_parent',
        'idx_feed_group_members_url',
        'idx_feed_sync_accounts_enabled',
        'idx_feed_sync_item_map_local',
        'idx_feed_sync_outbox_account_created',
        'idx_audio_playback_state_updated',
        'idx_weekly_reviews_generated',
        'idx_local_sync_tombstones_deleted',
        'idx_local_sync_runs_started',
        'idx_text_embeddings_cache_lru',
      ]))
      db.prepare(`
        INSERT INTO feed_sync_accounts (id, provider, name, base_url, created_at, updated_at)
        VALUES ('acc-1', 'freshrss', '自建 FreshRSS', ?, ?, ?)
      `).run(['https:', '', 'rss.example.com'].join('/'), nowIso, nowIso)
      db.prepare(`INSERT INTO feed_sync_item_map (account_id, remote_id, local_source_id, synced_at) VALUES ('acc-1', 'r-1', 's-1', ?)`).run(nowIso)
      db.prepare(`INSERT INTO feed_sync_outbox (id, account_id, remote_id, action, created_at) VALUES ('o-1', 'acc-1', 'r-1', 'mark_read', ?)`).run(nowIso)
      db.prepare('DELETE FROM feed_sync_accounts WHERE id = ?').run('acc-1')
      expect(Number((db.prepare('SELECT COUNT(*) AS n FROM feed_sync_item_map').get() as { n: number }).n)).toBe(0)
      expect(Number((db.prepare('SELECT COUNT(*) AS n FROM feed_sync_outbox').get() as { n: number }).n)).toBe(0)
    } finally {
      db.close()
    }
  })

  it('self-heals stale running local_sync_runs to aborted and is idempotent', () => {
    const db = new DatabaseSync(':memory:')
    try {
      migrateDatabase(db)
      db.prepare(`INSERT INTO local_sync_runs (id, mode, status, started_at) VALUES ('run-running', 'folder', 'running', ?)`).run(nowIso)
      db.prepare(`INSERT INTO local_sync_runs (id, mode, status, started_at, completed_at) VALUES ('run-done', 'webdav', 'completed', ?, ?)`).run(nowIso, nowIso)
      healInterruptedR21Jobs(db)
      healInterruptedR21Jobs(db)
      const rows = db.prepare('SELECT id, status, error_message FROM local_sync_runs ORDER BY id').all() as Array<{ id: string; status: string; error_message: string | null }>
      expect(rows).toEqual([
        { id: 'run-done', status: 'completed', error_message: null },
        { id: 'run-running', status: 'aborted', error_message: 'aborted' },
      ])
    } finally {
      db.close()
    }
  })

  it('isolates feed-sync/webdav/smtp/passphrase secrets in the safeStorage vault', () => {
    expect(isProtectedVaultKey(`${FEED_SYNC_SECRET_PREFIX}acc-1`)).toBe(true)
    expect(isProtectedVaultKey(`${WEBDAV_SYNC_SECRET_PREFIX}default`)).toBe(true)
    expect(isProtectedVaultKey(SMTP_SECRET_KEY)).toBe(true)
    expect(isProtectedVaultKey(SYNC_PASSPHRASE_KEY)).toBe(true)

    expect(saveCredential('openai', 'sk-fixture-model-key-123456').ok).toBe(true)
    expect(saveFeedSyncSecret('acc-1', { password: 'freshrss-password-fixture' }).ok).toBe(true)
    expect(saveWebdavSyncSecret('webdav-secret-fixture').ok).toBe(true)
    expect(saveSmtpSecret('smtp-password-fixture').ok).toBe(true)
    expect(saveSyncPassphrase('correct horse battery staple').ok).toBe(true)
    expect(saveSyncPassphrase('short').ok).toBe(false)

    const summaries = listCredentialSummaries()
    expect(Object.keys(summaries)).toEqual(['openai'])

    expect(readFeedSyncSecret('acc-1')).toContain('freshrss-password-fixture')
    expect(readWebdavSyncSecret()).toBe('webdav-secret-fixture')
    expect(readSmtpSecret()).toBe('smtp-password-fixture')
    expect(readSyncPassphrase()).toBe('correct horse battery staple')

    expect(clearAllCredentialsVault().ok).toBe(true)
    expect(Object.keys(listCredentialSummaries())).toEqual([])
    expect(readFeedSyncSecret('acc-1')).toContain('freshrss-password-fixture')
    expect(readWebdavSyncSecret()).toBe('webdav-secret-fixture')
    expect(readSmtpSecret()).toBe('smtp-password-fixture')
    expect(readSyncPassphrase()).toBe('correct horse battery staple')

    expect(deleteFeedSyncSecret('acc-1').ok).toBe(true)
    expect(readFeedSyncSecret('acc-1')).toBeNull()
    expect(deleteWebdavSyncSecret().ok).toBe(true)
    expect(readWebdavSyncSecret()).toBeNull()
    expect(deleteSmtpSecret().ok).toBe(true)
    expect(readSmtpSecret()).toBeNull()
    expect(deleteSyncPassphrase().ok).toBe(true)
    expect(readSyncPassphrase()).toBeNull()
    expect(saveFeedSyncSecret('../bad', 'x').ok).toBe(false)
  })

  it('redacts r21 vault keys and auth header shapes while keeping safe boolean flags', () => {
    const raw = 'feed-sync-secret:acc-1 webdav-sync-secret:default smtp-secret:default sync-passphrase:default Basic dXNlcjpwYXNz GoogleLogin auth=abcDEF123456 X-Auth-Token: miniflux-token-123456'
    const redacted = redactSensitiveText(raw)
    expect(redacted).not.toContain('dXNlcjpwYXNz')
    expect(redacted).not.toContain('abcDEF123456')
    expect(redacted).not.toContain('miniflux-token-123456')
    expect(redacted).toContain('feed-sync-secret:••••')
    expect(redacted).toContain('webdav-sync-secret:••••')
    expect(redacted).toContain('smtp-secret:••••')
    expect(redacted).toContain('sync-passphrase:••••')
    expect(redacted).toContain('Basic ••••')
    expect(redacted).toContain('GoogleLogin auth=••••')
    expect(redacted).toContain('X-Auth-Token: ••••')

    const payload = redactSensitivePayload({
      hasPasswordConfigured: true,
      hasPassphraseConfigured: true,
      hasFeedSyncSecretConfigured: true,
      hasWebdavSecretConfigured: true,
      hasSmtpSecretConfigured: true,
      passphraseProtected: true,
      password: 'hide-me',
      passphrase: 'hide-me-too',
    }) as Record<string, unknown>
    expect(payload.hasPasswordConfigured).toBe(true)
    expect(payload.hasPassphraseConfigured).toBe(true)
    expect(payload.hasFeedSyncSecretConfigured).toBe(true)
    expect(payload.hasWebdavSecretConfigured).toBe(true)
    expect(payload.hasSmtpSecretConfigured).toBe(true)
    expect(payload.passphraseProtected).toBe(true)
    expect(payload.password).toBe('••••')
    expect(payload.passphrase).toBe('••••')
  })

  it('keeps Backup v4 compatible, exports data.r21, strips secrets/outbox/embeddings and normalizes running runs', () => {
    expect(BACKUP_SCHEMA_VERSION).toBe(4)
    expect(SUPPORTED_BACKUP_SCHEMA_VERSIONS).toEqual([1, 2, 3, 4])

    writeFileSync(getSettingsPath(), JSON.stringify({
      version: 1,
      briefing: { smtp: { enabled: true, host: 'smtp.example.com', password: 'leak-smtp', hasPasswordConfigured: true } },
      sync: {
        enabled: true,
        mode: 'webdav',
        passphraseProtected: true,
        hasPassphraseConfigured: true,
        webdav: { url: 'https://dav.example.com', username: 'u', hasSecretConfigured: true, password: 'leak-webdav' },
      },
    }), 'utf8')

    const db = new DatabaseSync(join(stub.root, 'glassnews.db'))
    try {
      migrateDatabase(db)
      db.prepare(`INSERT INTO feed_groups (id, name, parent_id, sort_order, source, created_at, updated_at) VALUES ('g-1', '技术', NULL, 0, 'opml', ?, ?)`).run(nowIso, nowIso)
      db.prepare(`INSERT INTO feed_group_members (group_id, feed_url, feed_title, created_at) VALUES ('g-1', ?, '示例源', ?)`).run('https://feeds.example.com/rss', nowIso)
      db.prepare(`INSERT INTO feed_sync_accounts (id, provider, name, base_url, username, created_at, updated_at) VALUES ('acc-1', 'miniflux', '自建 Miniflux', ?, 'user', ?, ?)`).run('https://reader.example.com', nowIso, nowIso)
      db.prepare(`INSERT INTO feed_sync_outbox (id, account_id, remote_id, action, created_at) VALUES ('o-1', 'acc-1', 'r-1', 'mark_read', ?)`).run(nowIso)
      db.prepare(`INSERT INTO audio_playback_state (audio_url, kind, position_sec, duration_sec, rate, updated_at) VALUES (?, 'podcast', 42, 3600, 1.5, ?)`).run('https://cdn.example.com/ep1.mp3', nowIso)
      db.prepare(`INSERT INTO weekly_reviews (id, week_key, range_start, range_end, generated_at, payload_json, topic_ids_json) VALUES ('w-1', '2026-W51', ?, ?, ?, '{"headline":"周报"}', '["t-1"]')`).run('2026-12-14T00:00:00.000Z', '2026-12-20T23:59:59.000Z', nowIso)
      db.prepare(`INSERT INTO local_sync_tombstones (entity_kind, entity_id, deleted_at, device_id) VALUES ('highlight', 'h-1', ?, 'dev-a')`).run(nowIso)
      db.prepare(`INSERT INTO local_sync_runs (id, mode, status, started_at) VALUES ('run-1', 'folder', 'running', ?)`).run(nowIso)
      db.prepare(`INSERT INTO text_embeddings_cache (text_hash, model, vector_json, dimensions, created_at, last_used_at) VALUES ('hash-1', 'embed-small', '[0.1,0.2]', 2, ?, ?)`).run(nowIso, nowIso)

      const backup = buildFullWorkspaceBackup(db)
      expect(backup.schemaVersion).toBe(4)
      expect(backup.data.r21?.feedGroups).toHaveLength(1)
      expect(backup.data.r21?.feedGroupMembers).toHaveLength(1)
      expect(backup.data.r21?.feedSyncAccounts).toHaveLength(1)
      expect(backup.data.r21?.audioPlaybackState).toHaveLength(1)
      expect(backup.data.r21?.weeklyReviews).toHaveLength(1)
      expect(backup.data.r21?.localSyncTombstones).toHaveLength(1)
      expect(backup.data.r21?.localSyncRuns).toHaveLength(1)
      const exportedJson = JSON.stringify(backup)
      expect(exportedJson).not.toContain('leak-smtp')
      expect(exportedJson).not.toContain('leak-webdav')
      expect(exportedJson).not.toContain('text_embeddings_cache')
      expect(exportedJson).not.toContain('hash-1')
      expect(exportedJson).not.toContain('feed_sync_outbox')
      const exportedSettings = backup.data.settings as Record<string, unknown>
      const exportedSettingsText = JSON.stringify(exportedSettings)
      expect(exportedSettingsText).not.toContain('hasPasswordConfigured":true')
      expect(exportedSettingsText).not.toContain('hasPassphraseConfigured":true')
      expect(exportedSettingsText).not.toContain('hasSecretConfigured":true')

      const validated = validateBackupPayload(backup)
      expect(validated.ok).toBe(true)
      if (validated.ok) {
        expect(validated.backup.data.r21?.localSyncRuns[0]?.status).toBe('aborted')
        expect(validated.backup.data.r21?.localSyncRuns[0]?.error_message).toBe('aborted')
        expect(validated.backup.data.r21?.feedGroups[0]?.id).toBe('g-1')
      }

      // A backup without r21 must still be accepted (old v1-v4 files)
      const legacy = JSON.parse(JSON.stringify(backup)) as { data: Record<string, unknown>; manifest: unknown }
      delete legacy.data.r21
      legacy.manifest = manifest(legacy.data)
      expect(validateBackupPayload(legacy).ok).toBe(true)
    } finally {
      db.close()
    }

    const stripped = stripSecretsDeep({
      briefing: { smtp: { hasPasswordConfigured: true, password: 'x' } },
      sync: { hasPassphraseConfigured: true, webdav: { hasSecretConfigured: true, password: 'y' } },
    }) as { briefing?: { smtp?: Record<string, unknown> }; sync?: Record<string, unknown> }
    expect(stripped.briefing?.smtp?.hasPasswordConfigured).toBe(false)
    expect(stripped.sync?.hasPassphraseConfigured).toBe(false)
    expect((stripped.sync?.webdav as Record<string, unknown>)?.hasSecretConfigured).toBe(false)
    expect(existsSync(join(stub.root, 'credentials.enc'))).toBe(false)
    expect(readFileSync(getSettingsPath(), 'utf8')).toContain('briefing')
  })

  it('sanitizes new SettingsV1 optional fields with defaults and keeps legacy settings readable', () => {
    const legacy = sanitizeSettings({ version: 1, briefing: { enabled: true, scheduleTime: '08:30', maxTopics: 8, autoOfflineOnGenerate: false } })
    expect(legacy.briefing.scheduleSlots).toEqual([])
    expect(legacy.briefing.smtp?.enabled).toBe(false)
    expect(legacy.briefing.smtp?.port).toBe(587)
    expect(legacy.sync?.enabled).toBe(false)
    expect(legacy.sync?.mode).toBe('folder')
    expect(legacy.byok.embeddingRerank?.enabled).toBe(false)
    expect(legacy.byok.embeddingRerank?.timeoutMs).toBe(8000)

    const next = sanitizeSettings({
      version: 1,
      briefing: {
        scheduleSlots: [
          { id: 'morning', time: '08:00', enabled: true, kind: 'briefing', days: [1, 2, 3], emailEnabled: true },
          { id: 'bad', time: '99:99', enabled: true, kind: 'briefing', days: [0] },
          { id: 'weekly', time: '18:30', enabled: false, kind: 'weekly', days: [5], emailEnabled: false },
        ],
        smtp: { enabled: true, host: 'smtp.example.com', port: 465, security: 'tls', username: 'u', from: 'a@example.com', to: ['b@example.com', 'bad'], subjectPrefix: 'GN', hasPasswordConfigured: true },
      },
      sync: { enabled: true, mode: 'webdav', folderPath: '  /tmp/sync  ', webdav: { url: 'https://dav.example.com', username: 'u', remotePath: '/gn', allowLanSelfHosted: false, hasSecretConfigured: true }, passphraseProtected: true, hasPassphraseConfigured: true, deviceName: ' laptop ' },
      byok: { embeddingRerank: { enabled: true, provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'text-embedding-3-small', allowLan: false, timeoutMs: 999999 } },
    })
    expect(next.briefing.scheduleSlots).toHaveLength(2)
    expect(next.briefing.scheduleSlots?.[0]).toMatchObject({ id: 'morning', time: '08:00', kind: 'briefing', emailEnabled: true })
    expect(next.briefing.smtp).toMatchObject({ enabled: true, port: 465, to: ['b@example.com'], hasPasswordConfigured: true })
    expect(next.sync).toMatchObject({ enabled: true, mode: 'webdav', folderPath: '/tmp/sync', deviceName: 'laptop' })
    expect(next.byok.embeddingRerank).toMatchObject({ enabled: true, provider: 'openai', timeoutMs: 30000 })
  })

  it('enforces r21 retention caps and protects weekly review topics during pruning', () => {
    const db = new DatabaseSync(':memory:')
    try {
      migrateDatabase(db)
      db.prepare(`
        INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
        VALUES ('t-old', '旧议题', '摘要', '[]', 'tech', 10, 0, '', '[]', ?)
      `).run('2020-01-01T00:00:00.000Z')
      db.prepare(`
        INSERT INTO weekly_reviews (id, week_key, range_start, range_end, generated_at, payload_json, topic_ids_json)
        VALUES ('w-keep', '2026-W01', ?, ?, ?, '{}', '["t-old"]')
      `).run('2026-01-01T00:00:00.000Z', '2026-01-07T00:00:00.000Z', '2026-01-07T00:00:00.000Z')
      db.prepare(`
        INSERT INTO local_sync_tombstones (entity_kind, entity_id, deleted_at, device_id)
        VALUES ('highlight', 'h-old', '2020-01-01T00:00:00.000Z', 'dev-a'), ('highlight', 'h-new', ?, 'dev-a')
      `).run(nowIso)
      const insertEmbedding = db.prepare('INSERT INTO text_embeddings_cache (text_hash, model, vector_json, dimensions, created_at, last_used_at) VALUES (?, ?, ?, 2, ?, ?)')
      for (let i = 0; i < 20050; i += 1) {
        const ts = new Date(Date.UTC(2026, 0, 1) + i * 1000).toISOString()
        insertEmbedding.run(`hash-${i}`, 'm', '[0.1,0.2]', ts, ts)
      }
      const insertRun = db.prepare('INSERT INTO local_sync_runs (id, mode, status, started_at) VALUES (?, ?, ?, ?)')
      for (let i = 0; i < 120; i += 1) {
        insertRun.run(`run-${i}`, 'folder', 'completed', new Date(Date.UTC(2026, 0, 1) + i * 1000).toISOString())
      }

      const result = pruneExpiredData(30, { db, nowMs: Date.parse(nowIso) })
      expect(result.deletedLocalSyncTombstones).toBe(1)
      expect(result.deletedLocalSyncRuns).toBe(20)
      expect(result.deletedTextEmbeddings).toBe(50)
      expect(Number((db.prepare('SELECT COUNT(*) AS n FROM text_embeddings_cache').get() as { n: number }).n)).toBe(20000)
      expect(Number((db.prepare('SELECT COUNT(*) AS n FROM local_sync_runs').get() as { n: number }).n)).toBe(100)
      expect(Number((db.prepare('SELECT COUNT(*) AS n FROM local_sync_tombstones').get() as { n: number }).n)).toBe(1)
      expect(Number((db.prepare("SELECT COUNT(*) AS n FROM topics WHERE id = 't-old'").get() as { n: number }).n)).toBe(1)
    } finally {
      db.close()
    }
  })
})
