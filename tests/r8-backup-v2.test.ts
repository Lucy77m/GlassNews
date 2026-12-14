import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'

let currentTempDir = ''

vi.mock('electron', () => ({
  app: {
    getPath: () => currentTempDir,
    getVersion: () => '0.1.0-r8-test',
  },
  dialog: {
    showSaveDialog: vi.fn(),
    showOpenDialog: vi.fn(),
  },
  safeStorage: {
    isEncryptionAvailable: () => false,
  },
}))

import { closeDatabase, migrateDatabase } from '../electron/backend/database'
import { querySearchIndex } from '../electron/backend/search-index'
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  buildFullWorkspaceBackup,
  exportFullWorkspaceBackupToFile,
  restoreFullWorkspaceBackupFromFile,
  restoreFullWorkspaceBackupPayload,
  validateBackupPayload,
} from '../electron/backup-service'

function setupUserData(prefix: string): { dir: string; dbPath: string; db: DatabaseSync } {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  currentTempDir = dir
  const dbPath = join(dir, 'glassnews.db')
  const db = new DatabaseSync(dbPath)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
  db.function('gn_casefold', { deterministic: true, directOnly: true }, (value) =>
    String(value).toLowerCase(),
  )
  migrateDatabase(db)
  return { dir, dbPath, db }
}

describe('R8 Wave 6: Backup v2 export/restore & v1 backward compatibility', () => {
  const dirsToCleanup: string[] = []

  afterEach(() => {
    closeDatabase()
    while (dirsToCleanup.length > 0) {
      const dir = dirsToCleanup.pop()
      if (dir) {
        try {
          rmSync(dir, { recursive: true, force: true })
        } catch {
          // ignore cleanup timing
        }
      }
    }
  })

  it('exports v2 with highlights, reading progress, and briefings while excluding secrets and offline-media binaries', () => {
    const src = setupUserData('glassnews-r8-v2-src-')
    dirsToCleanup.push(src.dir)

    // Create sensitive / binary files that must never enter JSON backup
    writeFileSync(join(src.dir, 'credentials.enc'), 'ENCRYPTED_VAULT_SECRET_DATA', 'utf8')
    mkdirSync(join(src.dir, 'offline-media'), { recursive: true })
    writeFileSync(join(src.dir, 'offline-media', 'img-1.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]))

    const nowIso = '2026-12-14T10:00:00.000Z'
    src.db
      .prepare(
        `INSERT INTO article_highlights (
          id, article_url, normalized_url, article_title, platform, source_label,
          block_index, start_offset, end_offset, quote_text, prefix_text, suffix_text,
          color, note, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 1, 0, 20, ?, '', '', 'amber', ?, ?, ?)`,
      )
      .run(
        'hl-v2-1',
        'https://example.com/article?token=secret999&id=42',
        'https://example.com/article?id=42',
        '开源推理框架演进报告',
        'hn',
        'Hacker News',
        '端侧推理性能同比提升三倍',
        '重点跟踪，附 sk-live1234567890abcd 测试脱敏',
        nowIso,
        nowIso,
      )

    src.db
      .prepare(
        `INSERT INTO reading_progress (normalized_url, article_url, scroll_ratio, block_index, scroll_top, updated_at)
         VALUES (?, ?, 0.65, 4, 820, ?)`,
      )
      .run('https://example.com/article?id=42', 'https://example.com/article?id=42', nowIso)

    src.db
      .prepare(
        `INSERT INTO daily_briefings (id, date_key, generated_at, since_at, payload_json, ai_lead)
         VALUES ('br-2026-12-14', '2026-12-14', ?, NULL, '{"dateKey":"2026-12-14","topTopics":[]}', '今日导语 Bearer topsecret123456')`,
      )
      .run(nowIso)

    const backup = buildFullWorkspaceBackup(src.db)
    const serialized = JSON.stringify(backup)

    expect(backup.schemaVersion).toBe(BACKUP_SCHEMA_VERSION)
    expect(backup.schemaVersion).toBe(3)
    expect(backup.data.articleHighlights).toHaveLength(1)
    expect(backup.data.readingProgress).toHaveLength(1)
    expect(backup.data.dailyBriefings).toHaveLength(1)

    // Verify redaction and exclusion of binary/secret files
    expect(serialized).not.toContain('ENCRYPTED_VAULT_SECRET_DATA')
    expect(serialized).not.toContain('secret999')
    expect(serialized).not.toContain('sk-live1234567890abcd')
    expect(serialized).not.toContain('topsecret123456')
    expect(backup.data.articleHighlights[0]?.article_url).toBe('https://example.com/article?id=42')

    const backupPath = join(src.dir, 'backup-v2.json')
    const exportRes = exportFullWorkspaceBackupToFile(backupPath, src.db)
    expect(exportRes.ok).toBe(true)
    expect(exportRes.counts?.articleHighlights).toBe(1)
    expect(exportRes.counts?.readingProgress).toBe(1)
    expect(exportRes.counts?.dailyBriefings).toBe(1)
    src.db.close()

    // Restore into clean target DB and verify R8 tables + FTS5 auto-rebuild
    const dst = setupUserData('glassnews-r8-v2-dst-')
    dirsToCleanup.push(dst.dir)
    const importRes = restoreFullWorkspaceBackupFromFile(backupPath, { dbInstance: dst.db })
    expect(importRes.ok).toBe(true)
    expect(importRes.counts?.articleHighlights).toBe(1)
    expect(importRes.counts?.readingProgress).toBe(1)
    expect(importRes.counts?.dailyBriefings).toBe(1)

    const restoredHighlights = dst.db.prepare('SELECT id, quote_text FROM article_highlights').all()
    expect(restoredHighlights).toEqual([{ id: 'hl-v2-1', quote_text: '端侧推理性能同比提升三倍' }])

    const restoredProgress = dst.db.prepare('SELECT normalized_url, scroll_ratio FROM reading_progress').all()
    expect(restoredProgress).toEqual([{ normalized_url: 'https://example.com/article?id=42', scroll_ratio: 0.65 }])

    const restoredBriefings = dst.db.prepare('SELECT date_key FROM daily_briefings').all()
    expect(restoredBriefings).toEqual([{ date_key: '2026-12-14' }])

    // FTS5 index must be automatically rebuilt after restore
    const searchRes = querySearchIndex({ query: '端侧推理性能', scope: 'highlights' }, dst.db)
    expect(searchRes.mode).toBe('fts5')
    expect(searchRes.hits).toHaveLength(1)
    expect(searchRes.hits[0]?.entityId).toBe('hl-v2-1')

    dst.db.close()
  })

  it('remains backward-compatible when validating and restoring legacy v1 backups', () => {
    const dst = setupUserData('glassnews-r8-v1-compat-')
    dirsToCleanup.push(dst.dir)

    const legacyV1Payload = {
      format: BACKUP_FORMAT,
      schemaVersion: 1,
      exportedAt: '2026-12-10T08:00:00.000Z',
      appVersion: '0.1.0',
      secretFree: true,
      data: {
        settings: { version: 1, appearance: { paperTheme: 'ivory-carbon' } },
        workspace: { version: 1, savedArticles: [] },
        feeds: [
          {
            id: 'legacy-feed-1',
            url: 'https://legacy.example.com/rss.xml',
            title: 'Legacy RSS',
            enabled: 1,
            last_synced_at: null,
            last_error: null,
          },
        ],
        debateRuns: [],
        githubTrackedRepos: [],
        githubRepoSnapshots: [],
        readItems: [
          { item_key: 'url:https://legacy.example.com/1', kind: 'url', read_at: '2026-12-10T08:00:00.000Z' },
        ],
      },
    }

    const validated = validateBackupPayload(legacyV1Payload)
    expect(validated.ok).toBe(true)
    if (validated.ok) {
      expect(validated.sourceSchemaVersion).toBe(1)
      expect(validated.backup.schemaVersion).toBe(3)
      expect(validated.backup.data.articleHighlights).toEqual([])
      expect(validated.backup.data.readingProgress).toEqual([])
      expect(validated.backup.data.dailyBriefings).toEqual([])
    }

    const restoreRes = restoreFullWorkspaceBackupPayload(legacyV1Payload, { dbInstance: dst.db })
    expect(restoreRes.ok).toBe(true)
    expect(restoreRes.backupDir && existsSync(restoreRes.backupDir)).toBe(true)
    expect(dst.db.prepare('SELECT id FROM feeds').all()).toEqual([{ id: 'legacy-feed-1' }])
    expect(dst.db.prepare('SELECT item_key FROM read_items').all()).toEqual([
      { item_key: 'url:https://legacy.example.com/1' },
    ])

    dst.db.close()
  })

  it('redacts secrets inside daily_briefings.payload_json and handles duplicate normalized_url collisions on restore', () => {
    const src = setupUserData('glassnews-r8-v2-redact-src-')
    dirsToCleanup.push(src.dir)
    const nowIso = '2026-12-14T11:00:00.000Z'

    // Two reading_progress rows that collide on normalized_url once sensitive query params are stripped
    src.db
      .prepare(
        `INSERT INTO reading_progress (normalized_url, article_url, scroll_ratio, block_index, scroll_top, updated_at)
         VALUES (?, ?, 0.25, 1, 200, ?)`,
      )
      .run('https://example.com/post?token=secretA', 'https://example.com/post?token=secretA', nowIso)
    src.db
      .prepare(
        `INSERT INTO reading_progress (normalized_url, article_url, scroll_ratio, block_index, scroll_top, updated_at)
         VALUES (?, ?, 0.85, 6, 980, ?)`,
      )
      .run('https://example.com/post?token=secretB', 'https://example.com/post?token=secretB', nowIso)

    // daily_briefings with secrets inside payload_json
    const briefingPayload = {
      id: 'briefing:2026-12-14',
      dateKey: '2026-12-14',
      leadSummary: '导语含 Bearer leak_lead_987654321',
      aiPolishedLead: '润色导语含 sk-briefing1234567890abcd',
      topTopics: [{ topicId: 't-1', headline: '话题', leadUrl: 'https://example.com/top?api_key=leakTop999&id=1' }],
      keywordHits: [{ keyword: 'AI', title: '新闻', url: 'https://example.com/kw?token=leakKw888' }],
      githubReleases: [{ repoName: 'org/repo', releaseTitle: 'v1', url: 'https://github.com/org/repo/releases?access_token=leakGh777' }],
    }
    src.db
      .prepare(
        `INSERT INTO daily_briefings (id, date_key, generated_at, since_at, payload_json, ai_lead)
         VALUES ('br-redact', '2026-12-14', ?, NULL, ?, NULL)`,
      )
      .run(nowIso, JSON.stringify(briefingPayload))

    const backupPath = join(src.dir, 'backup-v2-redact.json')
    const exportRes = exportFullWorkspaceBackupToFile(backupPath, src.db)
    expect(exportRes.ok).toBe(true)

    const backup = buildFullWorkspaceBackup(src.db)
    const serialized = JSON.stringify(backup)
    expect(serialized).not.toContain('secretA')
    expect(serialized).not.toContain('secretB')
    expect(serialized).not.toContain('leak_lead_987654321')
    expect(serialized).not.toContain('sk-briefing1234567890abcd')
    expect(serialized).not.toContain('leakTop999')
    expect(serialized).not.toContain('leakKw888')
    expect(serialized).not.toContain('leakGh777')
    src.db.close()

    const dst = setupUserData('glassnews-r8-v2-redact-dst-')
    dirsToCleanup.push(dst.dir)
    const restoreRes = restoreFullWorkspaceBackupFromFile(backupPath, { dbInstance: dst.db })
    expect(restoreRes.ok).toBe(true)

    const rows = dst.db.prepare('SELECT normalized_url, scroll_ratio FROM reading_progress').all() as Array<{
      normalized_url: string
      scroll_ratio: number
    }>
    expect(rows).toHaveLength(1)
    expect(rows[0]?.normalized_url).toBe('https://example.com/post')
    expect(rows[0]?.scroll_ratio).toBe(0.85)

    dst.db.close()
  })
})
