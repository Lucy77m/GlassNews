import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    getPath: () => 'C:\\temp\\glassnews-test',
  },
}))

import { migrateDatabase } from '../electron/backend/database'
import {
  DEFAULT_SETTINGS,
  sanitizeSettings,
  validateSettingsImportJson,
} from '../src/settings/defaults'

describe('Stage R8 Wave 0 · SQLite v10 migration & settings compatibility', () => {
  it('migrates SQLite schema idempotently to v10 with R8 tables, columns and FTS5 trigram', () => {
    const db = new DatabaseSync(':memory:')
    db.exec('PRAGMA foreign_keys = ON;')
    db.function('gn_casefold', { deterministic: true, directOnly: true }, (value) =>
      String(value).toLowerCase(),
    )

    migrateDatabase(db)
    // Run a second time to verify idempotency
    migrateDatabase(db)

    const versionRow = db
      .prepare("SELECT value FROM schema_meta WHERE key = 'version'")
      .get() as { value: string } | undefined
    expect(Number(versionRow?.value)).toBe(10)

    const tables = (
      db
        .prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'virtual table')")
        .all() as Array<{ name: string }>
    ).map((row) => row.name)

    expect(tables).toContain('article_highlights')
    expect(tables).toContain('reading_progress')
    expect(tables).toContain('daily_briefings')
    expect(tables).toContain('search_index_docs')
    expect(tables).toContain('search_index_fts')

    const articleCacheCols = (
      db.prepare('PRAGMA table_info(article_cache)').all() as Array<{ name: string }>
    ).map((row) => row.name)
    expect(articleCacheCols).toContain('offline_pinned')
    expect(articleCacheCols).toContain('offline_media_json')

    // Smoke test FTS5 trigram insert & match (Chinese + English >= 3 chars)
    db.prepare(
      'INSERT INTO search_index_fts(doc_id, title, body, tags) VALUES (?, ?, ?, ?)',
    ).run('doc-1', '开源大语言模型推理优化', 'GlassNews local-first offline reader', 'LLM 推理')

    const zhHits = db
      .prepare("SELECT doc_id FROM search_index_fts WHERE search_index_fts MATCH '\"大语言\"'")
      .all() as Array<{ doc_id: string }>
    expect(zhHits.map((r) => r.doc_id)).toEqual(['doc-1'])

    const enHits = db
      .prepare("SELECT doc_id FROM search_index_fts WHERE search_index_fts MATCH '\"GlassNews\"'")
      .all() as Array<{ doc_id: string }>
    expect(enHits.map((r) => r.doc_id)).toEqual(['doc-1'])

    db.close()
  })

  it('fills R8 defaults cleanly when migrating legacy R7 settings.json', () => {
    const legacy = {
      version: 1,
      reminders: {
        inAppDueBanner: true,
        desktopNotifications: false,
        notifyOnStartup: false,
        onlyPinnedTopics: true,
        mutedUntil: '',
      },
      storage: {
        retentionDays: 14,
      },
    }

    const migrated = sanitizeSettings(legacy)
    expect(migrated.reminders.onlyPinnedTopics).toBe(true)
    expect(migrated.reminders.desktopNotifications).toBe(false)
    expect(migrated.reminders.boostKeywordAlerts).toBe(true)
    expect(migrated.reminders.watchedTopicAlerts).toBe(true)
    expect(migrated.reminders.githubReleaseAlerts).toBe(true)
    expect(migrated.reminders.dailyBriefingAlerts).toBe(true)
    expect(migrated.reminders.quietHoursEnabled).toBe(true)
    expect(migrated.reminders.quietHoursStart).toBe('22:00')
    expect(migrated.reminders.quietHoursEnd).toBe('08:00')

    expect(migrated.briefing).toEqual(DEFAULT_SETTINGS.briefing)
    expect(migrated.vault).toEqual(DEFAULT_SETTINGS.vault)
    expect(migrated.storage.retentionDays).toBe(14)
    expect(migrated.storage.offlineMediaLimitMb).toBe(200)
  })

  it('sanitizes invalid R8 settings values and preserves valid custom choices', () => {
    const dirty = sanitizeSettings({
      reminders: {
        quietHoursStart: '99:99',
        quietHoursEnd: '07:30',
        boostKeywordAlerts: false,
      },
      briefing: {
        scheduleTime: 'invalid',
        maxTopics: 99,
        autoOfflineOnGenerate: true,
      },
      vault: {
        directory: 'D:\\Notes\\GlassNews',
        layout: 'flat',
        articlesDir: '../bad:dir*',
        briefingsDir: 'Daily',
        conflictPolicy: 'suffix',
        includeBodyInExport: false,
      },
      storage: {
        retentionDays: 30,
        offlineMediaLimitMb: 500,
      },
    })

    expect(dirty.reminders.quietHoursStart).toBe('22:00')
    expect(dirty.reminders.quietHoursEnd).toBe('07:30')
    expect(dirty.reminders.boostKeywordAlerts).toBe(false)

    expect(dirty.briefing.scheduleTime).toBe('08:30')
    expect(dirty.briefing.maxTopics).toBe(16)
    expect(dirty.briefing.autoOfflineOnGenerate).toBe(true)

    expect(dirty.vault.directory).toBe('D:\\Notes\\GlassNews')
    expect(dirty.vault.layout).toBe('flat')
    expect(dirty.vault.articlesDir).toBe('baddir')
    expect(dirty.vault.briefingsDir).toBe('Daily')
    expect(dirty.vault.conflictPolicy).toBe('suffix')
    expect(dirty.vault.includeBodyInExport).toBe(false)
    expect(dirty.storage.offlineMediaLimitMb).toBe(500)
  })

  it('accepts R8-only partial JSON in validateSettingsImportJson', () => {
    const res = validateSettingsImportJson(
      JSON.stringify({
        vault: { directory: 'D:\\Vault', layout: 'subfolders' },
        briefing: { scheduleTime: '09:00' },
      }),
    )
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.settings.vault.directory).toBe('D:\\Vault')
      expect(res.settings.briefing.scheduleTime).toBe('09:00')
    }
  })
})
