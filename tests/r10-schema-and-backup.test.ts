import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'

let currentTempDir = ''

vi.mock('electron', () => ({
  app: {
    getPath: () => currentTempDir,
    getVersion: () => '0.1.0-r10-test',
  },
  dialog: { showSaveDialog: vi.fn(), showOpenDialog: vi.fn() },
  safeStorage: { isEncryptionAvailable: () => false },
}))

import { closeDatabase, migrateDatabase } from '../electron/backend/database'
import {
  BACKUP_SCHEMA_VERSION,
  buildFullWorkspaceBackup,
  exportFullWorkspaceBackupToFile,
  restoreFullWorkspaceBackupPayload,
  SUPPORTED_BACKUP_SCHEMA_VERSIONS,
  validateBackupPayload,
} from '../electron/backup-service'
import { getStorageStats } from '../electron/backend/storage-maintenance'
import { resolveStoredSwarmProvider } from '../electron/backend/swarm-provider'

function setupUserData(prefix: string): { dir: string; db: DatabaseSync } {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  currentTempDir = dir
  const db = new DatabaseSync(join(dir, 'glassnews.db'))
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
  db.function('gn_casefold', { deterministic: true, directOnly: true }, (value) =>
    String(value).toLowerCase(),
  )
  migrateDatabase(db)
  return { dir, db }
}

function insertSwarmRun(
  db: DatabaseSync,
  input: {
    id: string
    topicId?: string
    status?: string
    parentRunId?: string | null
    payload?: string
  },
): void {
  db.prepare(
    `INSERT INTO swarm_runs (
      id, topic_id, provider_id, provider_kind, model, status, depth, parent_run_id,
      shock_hour, token_budget, tokens_used, usage_estimated, started_at, completed_at, duration_ms, payload_json
    ) VALUES (?, ?, 'ollama-local', 'ollama', 'qwen4', ?, 'standard', ?, 12, 16000, 3200, 1, ?, ?, 1000, ?)`,
  ).run(
    input.id,
    input.topicId ?? 'topic-swarm',
    input.status ?? 'completed',
    input.parentRunId ?? null,
    '2026-12-15T00:00:00.000Z',
    '2026-12-15T00:05:00.000Z',
    input.payload ?? null,
  )
}

describe('R10 Wave 0 · SQLite v12 推演持久层', () => {
  const dirs: string[] = []

  afterEach(() => {
    closeDatabase()
    while (dirs.length > 0) {
      const dir = dirs.pop()
      if (!dir) continue
      try {
        rmSync(dir, { recursive: true, force: true })
      } catch {
        // ignore cleanup timing
      }
    }
  })

  it('creates swarm tables with indexes and reports schema version 13', () => {
    const { dir, db } = setupUserData('glassnews-r10-schema-')
    dirs.push(dir)
    expect(db.prepare("SELECT value FROM schema_meta WHERE key = 'version'").get()).toEqual({
      value: '13',
    })
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((row) => String((row as { name: string }).name))
    expect(tables).toEqual(expect.arrayContaining(['swarm_runs', 'swarm_interviews']))
    const indexes = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'index'")
      .all()
      .map((row) => String((row as { name: string }).name))
    expect(indexes).toEqual(
      expect.arrayContaining([
        'idx_swarm_runs_topic_started',
        'idx_swarm_runs_status',
        'idx_swarm_runs_parent',
        'idx_swarm_interviews_run',
      ]),
    )
    db.close()
  })

  it('self-heals orphan running rows to aborted and syncs topics.has_swarm', () => {
    const { dir, db } = setupUserData('glassnews-r10-heal-')
    dirs.push(dir)
    db.prepare(
      `INSERT INTO topics (id, headline, neutral_summary, tags_json, heat_index, temperature_gap_score,
        temperature_gap_label, sparkline_json, has_debate, has_swarm, updated_at)
       VALUES ('topic-swarm', '推演议题', '', '[]', 1, 0, '', '[]', 0, 0, '2026-12-15T00:00:00.000Z')`,
    ).run()
    insertSwarmRun(db, { id: 'run-orphan', status: 'running' })
    migrateDatabase(db)
    expect(
      db.prepare("SELECT status, error_code FROM swarm_runs WHERE id = 'run-orphan'").get(),
    ).toEqual({ status: 'aborted', error_code: 'aborted' })
    expect(db.prepare("SELECT has_swarm FROM topics WHERE id = 'topic-swarm'").get()).toEqual({
      has_swarm: 1,
    })
    const stats = getStorageStats()
    expect(stats.schemaVersion).toBe(13)
    expect(stats.counts.swarmRuns).toBe(1)
    expect(stats.counts.swarmInterviews).toBe(0)
    db.close()
  })

  it('protects topics referenced by swarm runs from retention pruning', async () => {
    const { dir, db } = setupUserData('glassnews-r10-protect-')
    dirs.push(dir)
    db.prepare(
      `INSERT INTO topics (id, headline, neutral_summary, tags_json, heat_index, temperature_gap_score,
        temperature_gap_label, sparkline_json, has_debate, has_swarm, updated_at)
       VALUES ('topic-swarm', '推演议题', '', '[]', 1, 0, '', '[]', 0, 1, '2020-01-01T00:00:00.000Z')`,
    ).run()
    insertSwarmRun(db, { id: 'run-protect' })
    const { collectProtectedEntities } = await import('../electron/backend/storage-maintenance')
    const protectedEntities = collectProtectedEntities(db, dir)
    expect(protectedEntities.topicIds.has('topic-swarm')).toBe(true)
    db.close()
  })
})

describe('R10 Wave 0 · Backup v3', () => {
  const dirs: string[] = []

  afterEach(() => {
    closeDatabase()
    while (dirs.length > 0) {
      const dir = dirs.pop()
      if (!dir) continue
      try {
        rmSync(dir, { recursive: true, force: true })
      } catch {
        // ignore cleanup timing
      }
    }
  })

  it('refuses to export an orphaned run as a complete v4 backup',()=>{
    const {dir,db}=setupUserData('glassnews-r11-orphan-')
    dirs.push(dir)
    try{
      insertSwarmRun(db,{id:'orphan'})
      expect(()=>buildFullWorkspaceBackup(db)).toThrow('缺少所属专题')
    }finally{db.close()}
  })

  it('exports schemaVersion 4 with swarm runs and interviews while staying secret-free', () => {
    const { dir, db } = setupUserData('glassnews-r10-backup-src-')
    dirs.push(dir)
    writeFileSync(join(dir, 'credentials.enc'), 'ENCRYPTED_SECRET', 'utf8')
    db.exec("INSERT INTO topics(id,headline,neutral_summary,tags_json,heat_index,temperature_gap_score,temperature_gap_label,sparkline_json,updated_at) VALUES('topic-swarm','专题证据','','[]',0,0,'','[]','2026-12-15T00:00:00.000Z')")
    insertSwarmRun(db, { id: 'run-base' })
    insertSwarmRun(db, { id: 'run-fork', parentRunId: 'run-base' })
    db.prepare('UPDATE swarm_runs SET payload_json = ? WHERE id = ?').run(
      JSON.stringify({ brief: '推演稿含密钥 sk-leak12345678 需要脱敏', timeline: [], steps: [], predictions: [] }),
      'run-base',
    )
    db.prepare(
      `INSERT INTO swarm_interviews (
        id, run_id, cohort_id, cluster_id, question, answer, cited_source_ids_json,
        step_hour, model, created_at
      ) VALUES ('iv-1', 'run-base', 'c1', 'topic-swarm', '担心什么 sk-leak12345678', '担心补丁滞后', '["src-1"]', 24, 'qwen4', '2026-12-15T00:06:00.000Z')`,
    ).run()

    const backup = buildFullWorkspaceBackup(db)
    expect(backup.schemaVersion).toBe(4)
    expect(BACKUP_SCHEMA_VERSION).toBe(4)
    expect(SUPPORTED_BACKUP_SCHEMA_VERSIONS).toEqual([1, 2, 3, 4])
    expect(backup.data.swarmRuns).toHaveLength(2)
    expect(backup.data.swarmInterviews).toHaveLength(1)
    expect(backup.secretFree).toBe(true)
    const exportedJson = JSON.stringify(backup)
    expect(exportedJson).not.toContain('ENCRYPTED_SECRET')
    expect(exportedJson).not.toContain('sk-leak12345678')
    expect(exportedJson).toContain('sk-[REDACTED]')

    const file = join(dir, 'backup.json')
    const exported = exportFullWorkspaceBackupToFile(file, db)
    expect(exported.ok).toBe(true)
    expect(exported.counts?.swarmRuns).toBe(2)
    expect(exported.counts?.swarmInterviews).toBe(1)
    expect(existsSync(file)).toBe(true)

    const target = setupUserData('glassnews-r10-backup-dst-')
    dirs.push(target.dir)
    target.db
      .prepare(
        `INSERT INTO topics (id, headline, neutral_summary, tags_json, heat_index, temperature_gap_score,
          temperature_gap_label, sparkline_json, has_debate, has_swarm, updated_at)
         VALUES ('topic-stale', '旧专题', '', '[]', 1, 0, '', '[]', 0, 1, '2026-12-15T00:00:00.000Z')`,
      )
      .run()
    const restored = restoreFullWorkspaceBackupPayload(JSON.parse(readFileSync(file, 'utf8')), {
      dbInstance: target.db,
    })
    expect(restored.ok,restored.error).toBe(true)
    const rows = target.db
      .prepare('SELECT id, parent_run_id, status FROM swarm_runs ORDER BY id ASC')
      .all()
    expect(rows).toEqual([
      { id: 'run-base', parent_run_id: null, status: 'completed' },
      { id: 'run-fork', parent_run_id: 'run-base', status: 'completed' },
    ])
    expect(
      target.db.prepare('SELECT run_id, cohort_id FROM swarm_interviews').all(),
    ).toEqual([{ run_id: 'run-base', cohort_id: 'c1' }])
    expect(
      target.db.prepare("SELECT question FROM swarm_interviews WHERE id = 'iv-1'").get(),
    ).toEqual({ question: '担心什么 sk-[REDACTED]' })
    const restoredPayload = JSON.parse(
      String(
        (target.db.prepare("SELECT payload_json FROM swarm_runs WHERE id = 'run-base'").get() as {
          payload_json: string
        }).payload_json,
      ),
    ) as { brief?: string }
    expect(restoredPayload.brief).toContain('sk-[REDACTED]')
    expect(
      target.db.prepare("SELECT has_swarm FROM topics WHERE id = 'topic-swarm'").get(),
    ).toEqual({ has_swarm: 1 })
    expect(
      target.db.prepare("SELECT has_swarm FROM topics WHERE id = 'topic-stale'").get(),
    ).toEqual({ has_swarm: 0 })
    target.db.close()
    db.close()
  })

  it('still accepts legacy v1 and v2 backups without swarm sections', () => {
    const legacyV2 = {
      format: 'glassnews-backup',
      schemaVersion: 2,
      exportedAt: '2026-12-14T00:00:00.000Z',
      appVersion: '0.1.0',
      secretFree: true,
      data: {
        settings: null,
        workspace: null,
        feeds: [],
        debateRuns: [],
        githubTrackedRepos: [],
        githubRepoSnapshots: [],
        readItems: [],
        articleHighlights: [],
        readingProgress: [],
        dailyBriefings: [],
      },
    }
    const validated = validateBackupPayload(legacyV2)
    expect(validated.ok).toBe(true)
    if (!validated.ok) return
    expect(validated.sourceSchemaVersion).toBe(2)
    expect(validated.backup.data.swarmRuns).toEqual([])
    expect(validated.backup.data.swarmInterviews).toEqual([])

    const legacyV1 = {
      format: 'glassnews-backup',
      schemaVersion: 1,
      exportedAt: '2026-12-13T00:00:00.000Z',
      appVersion: '0.1.0',
      secretFree: true,
      data: {
        settings: null,
        workspace: null,
        feeds: [],
        debateRuns: [],
        githubTrackedRepos: [],
        githubRepoSnapshots: [],
        readItems: [],
      },
    }
    const v1 = validateBackupPayload(legacyV1)
    expect(v1.ok).toBe(true)
    if (!v1.ok) return
    expect(v1.sourceSchemaVersion).toBe(1)
    expect(v1.backup.schemaVersion).toBe(4)

    expect(validateBackupPayload({ ...legacyV2, schemaVersion: 9 })).toEqual({
      ok: false,
      error: '不支持的备份架构版本：9',
    })
  })
})

describe('R10 Phase 2 · 主进程模型服务解析', () => {
  const settings = {
    byok: {
      providers: [
        { id: 'cloud', kind: 'openai-compatible', baseUrl: 'https://api.example.com/v1', enabled: true },
        { id: 'disabled', kind: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', enabled: false },
        { id: 'bad', kind: 'ollama', baseUrl: 'file:///etc/passwd', enabled: true },
      ],
    },
  }

  it('resolves baseUrl and kind only from enabled stored providers', () => {
    expect(resolveStoredSwarmProvider(settings, 'cloud')).toEqual({
      id: 'cloud',
      kind: 'openai-compatible',
      baseUrl: 'https://api.example.com/v1',
    })
    expect(resolveStoredSwarmProvider(settings, 'missing')).toBeNull()
    expect(resolveStoredSwarmProvider(settings, 'disabled')).toBeNull()
    expect(resolveStoredSwarmProvider(settings, 'bad')).toBeNull()
  })
})
