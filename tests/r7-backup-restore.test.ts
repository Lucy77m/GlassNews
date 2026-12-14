import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'

let currentTempDir = ''

vi.mock('electron', () => ({
  app: {
    getPath: () => currentTempDir,
    getVersion: () => '0.1.0-test',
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
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  buildFullWorkspaceBackup,
  exportFullWorkspaceBackupToFile,
  restoreFullWorkspaceBackupFromFile,
  restoreFullWorkspaceBackupPayload,
  sanitizeBackupUrl,
  stripSecretsDeep,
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

describe('R7 Wave 5: secret-free full workspace backup & transactional .bak restore', () => {
  const dirsToCleanup: string[] = []

  afterEach(() => {
    closeDatabase()
    while (dirsToCleanup.length > 0) {
      const dir = dirsToCleanup.pop()
      if (dir) {
        try {
          rmSync(dir, { recursive: true, force: true })
        } catch {
          // Ignore Windows handle timing
        }
      }
    }
  })

  it('deep-strips secret keys and token values and never exports credentials.enc', () => {
    const { dir, db } = setupUserData('glassnews-r7-backup-secrets-')
    dirsToCleanup.push(dir)

    writeFileSync(join(dir, 'credentials.enc'), 'SUPER_SECRET_VAULT_BINARY_PAYLOAD', 'utf8')
    writeFileSync(
      join(dir, 'settings.json'),
      JSON.stringify({
        appearance: { paperTheme: 'ivory-carbon' },
        ai: {
          apiKey: 'sk-live-secret-1234567890123456',
          nested: { githubPat: 'ghp_12345678901234567890', note: 'Bearer abcdefgh12345678' },
        },
      }),
      'utf8',
    )

    const backup = buildFullWorkspaceBackup(db)
    const serialized = JSON.stringify(backup)

    expect(backup.format).toBe(BACKUP_FORMAT)
    expect(backup.schemaVersion).toBe(BACKUP_SCHEMA_VERSION)
    expect(backup.secretFree).toBe(true)
    expect(serialized).not.toContain('SUPER_SECRET_VAULT_BINARY_PAYLOAD')
    expect(serialized).not.toContain('sk-live-secret')
    expect(serialized).not.toContain('ghp_12345678901234567890')
    expect(serialized).not.toContain('Bearer abcdefgh12345678')
    expect((backup.data.settings?.appearance as Record<string, unknown>)?.paperTheme).toBe(
      'ivory-carbon',
    )

    const cleaned = stripSecretsDeep({
      okField: 'hello',
      access_token: 'secret',
      rawNote: 'sk-proj-abcdefghijklmnop',
      inlineNote: 'url=https://api.example.com?key=glpat-1234567890abcdef',
    })
    expect(cleaned).toEqual({ okField: 'hello', rawNote: '', inlineNote: '' })

    expect(
      sanitizeBackupUrl('https://alice:topsecret@rss.example.com/feed.xml?token=abc123&category=tech&api_key=xyz'),
    ).toBe('https://rss.example.com/feed.xml?category=tech')

    db.prepare(
      `INSERT INTO feeds (id, url, title, enabled, last_error)
       VALUES ('feed-sec', 'https://u:p@rss.example.com/private?token=secret999&lang=zh', 'Sec Feed', 1, 'HTTP 401 Bearer supersecret12345')`,
    ).run()
    db.prepare(
      `INSERT INTO topics (
         id, headline, neutral_summary, domain_theme, tags_json,
         heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at
       ) VALUES ('t-sec', 'Sec Topic', '', 'tech', '[]', 10, 0, 'balanced', '[]', '2026-12-14T10:00:00.000Z')`,
    ).run()
    db.prepare(
      `INSERT INTO debate_runs (
         id, topic_id, provider_id, provider_kind, model, status, started_at, error_message
       ) VALUES ('r-sec', 't-sec', 'p1', 'openai', 'gpt-4o', 'failed', '2026-12-14T10:00:00.000Z', 'Rejected key sk-live1234567890abcd')`,
    ).run()

    const backup2 = buildFullWorkspaceBackup(db)
    const serialized2 = JSON.stringify(backup2)
    expect(serialized2).not.toContain('topsecret')
    expect(serialized2).not.toContain('secret999')
    expect(serialized2).not.toContain('supersecret12345')
    expect(serialized2).not.toContain('sk-live1234567890abcd')
    expect(backup2.data.feeds[0]?.url).toBe('https://rss.example.com/private?lang=zh')

    db.close()
  })

  it('exports and restores settings, workspace, feeds, debate_runs, github tracking, and read_items', () => {
    // 1. Populate source userData
    const src = setupUserData('glassnews-r7-backup-src-')
    dirsToCleanup.push(src.dir)

    writeFileSync(
      join(src.dir, 'settings.json'),
      JSON.stringify({ version: 1, appearance: { paperTheme: 'stone-pine' } }),
      'utf8',
    )
    const workspacePayload = {
      version: 1,
      savedArticles: [{ id: 'saved-1', url: 'https://example.com/a', title: 'Saved A' }],
      trackings: { 'topic-1': { topicId: 'topic-1', status: 'watching', pinned: true } },
    }
    writeFileSync(join(src.dir, 'workspace.json'), JSON.stringify(workspacePayload), 'utf8')
    src.db
      .prepare('INSERT INTO workspace_state (id, payload, updated_at) VALUES (1, ?, ?)')
      .run(JSON.stringify(workspacePayload), '2026-12-14T10:00:00.000Z')
    src.db
      .prepare(
        `INSERT INTO feeds (id, url, title, enabled, last_synced_at, last_error)
         VALUES ('feed-1', 'https://example.com/rss.xml', 'Example RSS', 1, '2026-12-14T09:00:00.000Z', NULL)`,
      )
      .run()
    src.db
      .prepare(
        `INSERT INTO topics (
          id, headline, neutral_summary, domain_theme, tags_json,
          heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at
        ) VALUES ('topic-1', 'Headline 1', 'Summary 1', 'tech', '[]', 90, 12, 'balanced', '[]', '2026-12-14T10:00:00.000Z')`,
      )
      .run()
    src.db
      .prepare(
        `INSERT INTO debate_runs (
          id, topic_id, provider_id, provider_kind, model, status, started_at, completed_at, duration_ms, output_json
        ) VALUES ('run-1', 'topic-1', 'ollama', 'ollama', 'qwen2.5', 'succeeded', '2026-12-14T10:00:00.000Z', '2026-12-14T10:00:05.000Z', 5000, '{"summary":"ok"}')`,
      )
      .run()
    src.db
      .prepare(
        `INSERT INTO github_tracked_repos (key, repo_json, tags_json, note, release_ids_json, unread_json)
         VALUES ('owner/repo', '{"name":"owner/repo","stars":1234}', '["ai"]', 'watch', '["v1"]', '[]')`,
      )
      .run()
    src.db
      .prepare(
        `INSERT INTO github_repo_snapshots (repo_key, captured_at, stars)
         VALUES ('owner/repo', '2026-12-14T08:00:00.000Z', 1234)`,
      )
      .run()
    src.db
      .prepare(
        `INSERT INTO read_items (item_key, kind, read_at)
         VALUES ('url:https://example.com/read-1', 'url', '2026-12-14T10:05:00.000Z')`,
      )
      .run()

    const backupFile = join(src.dir, 'exported-backup.json')
    const exportRes = exportFullWorkspaceBackupToFile(backupFile, src.db)
    expect(exportRes.ok).toBe(true)
    expect(exportRes.counts).toEqual({
      feeds: 1,
      debateRuns: 1,
      githubTrackedRepos: 1,
      githubRepoSnapshots: 1,
      readItems: 1,
      articleHighlights: 0,
      readingProgress: 0,
      dailyBriefings: 0,
      swarmRuns: 0,
      swarmInterviews: 0,
      hasSettings: true,
      hasWorkspace: true,
    })
    src.db.close()

    // 2. Restore into a brand-new empty target userData (with pre-existing files to verify .bak snapshot)
    const dst = setupUserData('glassnews-r7-backup-dst-')
    dirsToCleanup.push(dst.dir)
    writeFileSync(join(dst.dir, 'settings.json'), JSON.stringify({ appearance: { paperTheme: 'studio-white' } }))
    writeFileSync(join(dst.dir, 'workspace.json'), JSON.stringify({ version: 1, savedArticles: [] }))

    const importRes = restoreFullWorkspaceBackupFromFile(backupFile, { dbInstance: dst.db })
    expect(importRes.ok).toBe(true)
    expect(importRes.backupDir).toBeTruthy()
    expect(existsSync(join(importRes.backupDir!, 'settings.json.bak'))).toBe(true)
    expect(existsSync(join(importRes.backupDir!, 'workspace.json.bak'))).toBe(true)
    expect(existsSync(join(importRes.backupDir!, 'glassnews.db.bak'))).toBe(true)

    const restoredSettings = JSON.parse(readFileSync(join(dst.dir, 'settings.json'), 'utf8'))
    expect(restoredSettings.appearance.paperTheme).toBe('stone-pine')

    const restoredFeeds = dst.db.prepare('SELECT id, url FROM feeds').all()
    expect(restoredFeeds).toEqual([{ id: 'feed-1', url: 'https://example.com/rss.xml' }])

    const restoredRuns = dst.db.prepare('SELECT id, topic_id, model FROM debate_runs').all()
    expect(restoredRuns).toEqual([{ id: 'run-1', topic_id: 'topic-1', model: 'qwen2.5' }])

    const restoredRepos = dst.db.prepare('SELECT key, note FROM github_tracked_repos').all()
    expect(restoredRepos).toEqual([{ key: 'owner/repo', note: 'watch' }])

    const restoredSnaps = dst.db.prepare('SELECT repo_key, stars FROM github_repo_snapshots').all()
    expect(restoredSnaps).toEqual([{ repo_key: 'owner/repo', stars: 1234 }])

    const restoredReads = dst.db.prepare('SELECT item_key FROM read_items').all()
    expect(restoredReads).toEqual([{ item_key: 'url:https://example.com/read-1' }])

    dst.db.close()
  })

  it('rejects invalid backup schema with zero writes', () => {
    const { dir, db } = setupUserData('glassnews-r7-backup-invalid-')
    dirsToCleanup.push(dir)

    writeFileSync(join(dir, 'settings.json'), '{"keep":true}', 'utf8')
    const validation = validateBackupPayload({ format: 'wrong', schemaVersion: 1, data: {} })
    expect(validation.ok).toBe(false)

    const res = restoreFullWorkspaceBackupPayload(
      { format: BACKUP_FORMAT, schemaVersion: 99, data: {} },
      { dbInstance: db },
    )
    expect(res.ok).toBe(false)
    expect(readFileSync(join(dir, 'settings.json'), 'utf8')).toBe('{"keep":true}')
    expect(existsSync(join(dir, 'backups'))).toBe(false)

    db.close()
  })

  it('rolls back settings, workspace, and SQLite from .bak snapshot when restore fails mid-flight', () => {
    const { dir, dbPath, db } = setupUserData('glassnews-r7-backup-rollback-')
    dirsToCleanup.push(dir)

    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ marker: 'original-settings' }), 'utf8')
    writeFileSync(join(dir, 'workspace.json'), JSON.stringify({ marker: 'original-workspace' }), 'utf8')
    db.prepare(
      `INSERT INTO feeds (id, url, title, enabled) VALUES ('orig-feed', 'https://orig.example/rss', 'Orig', 1)`,
    ).run()
    db.prepare(
      `INSERT INTO read_items (item_key, kind, read_at) VALUES ('topic:orig', 'topic', '2026-12-14T00:00:00.000Z')`,
    ).run()

    const incomingPayload = {
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: '2026-12-14T12:00:00.000Z',
      appVersion: '0.1.0',
      secretFree: true as const,
      data: {
        settings: { marker: 'new-settings' },
        workspace: { marker: 'new-workspace' },
        feeds: [
          {
            id: 'new-feed',
            url: 'https://new.example/rss',
            title: 'New',
            enabled: 1,
            last_synced_at: null,
            last_error: null,
          },
        ],
        debateRuns: [],
        githubTrackedRepos: [],
        githubRepoSnapshots: [],
        readItems: [
          { item_key: 'topic:new', kind: 'topic', read_at: '2026-12-14T12:00:00.000Z' },
        ],
      },
    }

    const res = restoreFullWorkspaceBackupPayload(incomingPayload, {
      dbInstance: db,
      failBeforeFileWrite: true,
    })

    expect(res.ok).toBe(false)
    expect(res.rolledBack).toBe(true)
    expect(JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8'))).toEqual({
      marker: 'original-settings',
    })
    expect(JSON.parse(readFileSync(join(dir, 'workspace.json'), 'utf8'))).toEqual({
      marker: 'original-workspace',
    })

    // Reopen glassnews.db from disk to verify SQLite was rolled back to the .bak snapshot
    const reopened = new DatabaseSync(dbPath)
    const feeds = reopened.prepare('SELECT id FROM feeds').all()
    const reads = reopened.prepare('SELECT item_key FROM read_items').all()
    expect(feeds).toEqual([{ id: 'orig-feed' }])
    expect(reads).toEqual([{ item_key: 'topic:orig' }])
    reopened.close()
  })
})
