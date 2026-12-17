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
import { healInterruptedCopilotMessages, migrateR20Experience } from '../electron/backend/r20-schema'
import {
  clearAllCredentialsVault,
  deleteSearchApiKey,
  deleteTtsApiKey,
  listCredentialSummaries,
  readSearchApiKey,
  readTtsApiKey,
  saveCredential,
  saveSearchApiKey,
  saveTtsApiKey,
  SEARCH_API_KEY_PREFIX,
  TTS_API_KEY_PREFIX,
  isProtectedVaultKey,
} from '../electron/settings-service'
import { redactSensitivePayload, redactSensitiveText } from '../electron/mcp/redaction'
import {
  BACKUP_SCHEMA_VERSION,
  SUPPORTED_BACKUP_SCHEMA_VERSIONS,
  buildFullWorkspaceBackup,
  stripSecretsDeep,
  validateBackupPayload,
} from '../electron/backup-service'
import { getSettingsPath } from '../electron/settings-service'
import { manifest } from '../electron/backend/backup-evidence'

const nowIso = '2026-12-17T12:00:00.000Z'

beforeEach(() => {
  stub.root = mkdtempSync(join(tmpdir(), 'gn-r20-v19-'))
  stub.available = true
})

afterEach(() => {
  rmSync(stub.root, { recursive: true, force: true })
})

describe('R20 Wave W1 · SQLite v19 migration, self-heal, vault isolation, redaction & Backup v4', () => {
  it('migrates v13..v18 databases to v19 idempotently without losing existing data', () => {
    for (const legacyVersion of ['13', '14', '15', '16', '17', '18']) {
      const db = new DatabaseSync(':memory:')
      try {
        migrateDatabase(db)
        db.exec('DROP TABLE copilot_messages; DROP TABLE copilot_sessions; DROP TABLE search_watch_feeds; DROP TABLE web_watch_sources;')
        db.prepare("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('version', ?)").run(legacyVersion)
        db.prepare(`
          INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
          VALUES ('t-legacy', 'Legacy topic', 'summary', '[]', 'tech', 50, 0, '', '[]', ?)
        `).run(nowIso)

        migrateDatabase(db)
        const version = (db.prepare("SELECT value FROM schema_meta WHERE key = 'version'").get() as { value: string }).value
        expect(version, `legacy v${legacyVersion}`).toBe('19')
        const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map((r) => r.name)
        expect(tables).toEqual(expect.arrayContaining(['web_watch_sources', 'search_watch_feeds', 'copilot_sessions', 'copilot_messages']))
        const topic = db.prepare('SELECT headline FROM topics WHERE id = ?').get('t-legacy') as { headline: string }
        expect(topic.headline).toBe('Legacy topic')

        // Idempotent re-run
        migrateDatabase(db)
        migrateR20Experience(db)
        expect((db.prepare("SELECT value FROM schema_meta WHERE key = 'version'").get() as { value: string }).value).toBe('19')
      } finally {
        db.close()
      }
    }
  })

  it('creates the r20 tables, indexes and cascades copilot messages with sessions', () => {
    const db = new DatabaseSync(':memory:')
    try {
      migrateDatabase(db)
      const indexes = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all() as Array<{ name: string }>).map((r) => r.name)
      expect(indexes).toEqual(expect.arrayContaining([
        'idx_web_watch_sources_enabled',
        'idx_search_watch_feeds_enabled',
        'idx_copilot_sessions_updated',
        'idx_copilot_messages_session_created',
      ]))
      db.prepare('INSERT INTO copilot_sessions(id, title, scope_kind, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
        .run('sess-1', '测试会话', 'query', nowIso, nowIso)
      db.prepare(`
        INSERT INTO copilot_messages(id, session_id, role, mode, content, status, created_at)
        VALUES ('msg-1', 'sess-1', 'assistant', 'local_evidence', '证据...', 'completed', ?)
      `).run(nowIso)
      db.prepare('DELETE FROM copilot_sessions WHERE id = ?').run('sess-1')
      const remaining = db.prepare('SELECT COUNT(*) AS n FROM copilot_messages').get() as { n: number }
      expect(Number(remaining.n)).toBe(0)
    } finally {
      db.close()
    }
  })

  it('self-heals stale running copilot messages to aborted and is idempotent', () => {
    const db = new DatabaseSync(':memory:')
    try {
      migrateDatabase(db)
      db.prepare('INSERT INTO copilot_sessions(id, title, scope_kind, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
        .run('sess-1', '会话', 'query', nowIso, nowIso)
      db.prepare(`
        INSERT INTO copilot_messages(id, session_id, role, mode, content, status, created_at)
        VALUES ('msg-running', 'sess-1', 'assistant', 'byok_grounded', '', 'running', ?)
      `).run(nowIso)
      db.prepare(`
        INSERT INTO copilot_messages(id, session_id, role, mode, content, status, created_at)
        VALUES ('msg-done', 'sess-1', 'assistant', 'local_evidence', 'ok', 'completed', ?)
      `).run(nowIso)

      healInterruptedCopilotMessages(db)
      healInterruptedCopilotMessages(db)
      const rows = db.prepare('SELECT id, status, error_code FROM copilot_messages ORDER BY id').all() as Array<{ id: string; status: string; error_code: string | null }>
      expect(rows).toEqual([
        { id: 'msg-done', status: 'completed', error_code: null },
        { id: 'msg-running', status: 'aborted', error_code: 'aborted' },
      ])
    } finally {
      db.close()
    }
  })

  it('isolates tts-api-key and search-api-key in the safeStorage vault', () => {
    expect(isProtectedVaultKey(`${TTS_API_KEY_PREFIX}cloud`)).toBe(true)
    expect(isProtectedVaultKey(`${SEARCH_API_KEY_PREFIX}tavily`)).toBe(true)

    expect(saveCredential('openai', 'sk-fixture-model-key-123456').ok).toBe(true)
    expect(saveTtsApiKey('cloud', 'sk-fixture-cloud-tts-key-123456').ok).toBe(true)
    expect(saveTtsApiKey('local', 'local-tts-token-fixture').ok).toBe(true)
    expect(saveSearchApiKey('tavily', 'tvly-fixture-search-key-123456').ok).toBe(true)
    expect(saveSearchApiKey('brave', 'BSAfixturebravekey123456').ok).toBe(true)

    const summaries = listCredentialSummaries()
    expect(Object.keys(summaries)).toEqual(['openai'])

    expect(readTtsApiKey('cloud')).toBe('sk-fixture-cloud-tts-key-123456')
    expect(readSearchApiKey('tavily')).toBe('tvly-fixture-search-key-123456')

    expect(clearAllCredentialsVault().ok).toBe(true)
    expect(Object.keys(listCredentialSummaries())).toEqual([])
    expect(readTtsApiKey('cloud')).toBe('sk-fixture-cloud-tts-key-123456')
    expect(readTtsApiKey('local')).toBe('local-tts-token-fixture')
    expect(readSearchApiKey('tavily')).toBe('tvly-fixture-search-key-123456')
    expect(readSearchApiKey('brave')).toBe('BSAfixturebravekey123456')

    expect(deleteTtsApiKey('local').ok).toBe(true)
    expect(readTtsApiKey('local')).toBeNull()
    expect(deleteSearchApiKey('brave').ok).toBe(true)
    expect(readSearchApiKey('brave')).toBeNull()
    // 无效 provider / scope 不落库
    expect(saveSearchApiKey('bing-news-rss' as never, 'x').ok).toBe(false)
    expect(saveTtsApiKey('edge' as never, 'x').ok).toBe(false)
  })

  it('redacts tts/search keys and provider token shapes while keeping safe metric flags', () => {
    const raw = 'tts-api-key:cloud search-api-key:tavily tvly-abcdef123456 BSAabcdef1234567890'
    const redacted = redactSensitiveText(raw)
    expect(redacted).not.toContain('abcdef123456')
    expect(redacted).not.toContain('tvly-abcdef')
    expect(redacted).not.toContain('BSAabcdef')
    expect(redacted).toContain('tts-api-key:••••')
    expect(redacted).toContain('search-api-key:••••')

    const payload = redactSensitivePayload({
      hasCloudKeyConfigured: true,
      hasLocalKeyConfigured: true,
      hasApiKeyConfigured: true,
      apiKey: 'should-hide',
      note: 'token=secret',
    }) as Record<string, unknown>
    expect(payload.hasCloudKeyConfigured).toBe(true)
    expect(payload.hasLocalKeyConfigured).toBe(true)
    expect(payload.hasApiKeyConfigured).toBe(true)
    expect(payload.apiKey).toBe('••••')
  })

  it('keeps Backup v4 compatible, exports data.r20, strips key flags and normalizes running messages', () => {
    expect(BACKUP_SCHEMA_VERSION).toBe(4)
    expect(SUPPORTED_BACKUP_SCHEMA_VERSIONS).toEqual([1, 2, 3, 4])

    writeFileSync(getSettingsPath(), JSON.stringify({
      version: 1,
      reading: { tts: { engine: 'openai-tts', hasCloudKeyConfigured: true, hasLocalKeyConfigured: true, apiKey: 'leak' } },
      sources: { searchProviders: { defaultProvider: 'tavily', apiKey: 'leak-search' } },
    }), 'utf8')

    const db = new DatabaseSync(join(stub.root, 'glassnews.db'))
    try {
      migrateDatabase(db)
      db.prepare(`
        INSERT INTO web_watch_sources (id, name, page_url, item_selector, title_selector, link_selector, created_at, updated_at)
        VALUES ('w-1', '示例监测', ?, '.item', '.title', 'a', ?, ?)
      `).run(['https:', '', 'example.com', 'news'].join('/'), nowIso, nowIso)
      db.prepare(`
        INSERT INTO search_watch_feeds (id, name, query, provider, created_at, updated_at)
        VALUES ('sf-1', 'AI 追踪', 'OpenAI', 'bing-news-rss', ?, ?)
      `).run(nowIso, nowIso)
      db.prepare('INSERT INTO copilot_sessions(id, title, scope_kind, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
        .run('cs-1', '副驾驶会话', 'query', nowIso, nowIso)
      db.prepare(`
        INSERT INTO copilot_messages(id, session_id, role, mode, content, status, created_at)
        VALUES ('cm-1', 'cs-1', 'assistant', 'byok_grounded', '回答', 'running', ?)
      `).run(nowIso)

      const backup = buildFullWorkspaceBackup(db)
      expect(backup.schemaVersion).toBe(4)
      expect(backup.data.r20?.webWatchSources).toHaveLength(1)
      expect(backup.data.r20?.searchWatchFeeds).toHaveLength(1)
      expect(backup.data.r20?.copilotSessions).toHaveLength(1)
      expect(backup.data.r20?.copilotMessages).toHaveLength(1)
      const exportedSettings = backup.data.settings as Record<string, unknown>
      const exportedText = JSON.stringify(exportedSettings)
      expect(exportedText).not.toContain('leak')
      expect(exportedText).not.toContain('hasCloudKeyConfigured":true')
      expect(exportedText).not.toContain('hasLocalKeyConfigured":true')

      const validated = validateBackupPayload(backup)
      expect(validated.ok).toBe(true)
      if (validated.ok) {
        const msg = validated.backup.data.r20?.copilotMessages[0]
        expect(msg?.status).toBe('aborted')
        expect(msg?.error_code).toBe('aborted')
        expect(validated.backup.data.r20?.webWatchSources[0].id).toBe('w-1')
      }

      // A backup without r20 must still be accepted (old v1-v4 files)
      const legacy = JSON.parse(JSON.stringify(backup)) as { data: Record<string, unknown>; manifest: unknown }
      delete legacy.data.r20
      legacy.manifest = manifest(legacy.data)
      expect(validateBackupPayload(legacy).ok).toBe(true)
    } finally {
      db.close()
    }

    const stripped = stripSecretsDeep({
      reading: { tts: { hasCloudKeyConfigured: true, hasLocalKeyConfigured: true, apiKey: 'x' } },
    }) as { reading?: { tts?: Record<string, unknown> } }
    expect(stripped.reading?.tts?.hasCloudKeyConfigured).toBe(false)
    expect(stripped.reading?.tts?.hasLocalKeyConfigured).toBe(false)
    expect(existsSync(join(stub.root, 'credentials.enc'))).toBe(false)
    expect(readFileSync(getSettingsPath(), 'utf8')).toContain('reading')
  })
})
