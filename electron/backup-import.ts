import { app } from 'electron'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  closeDatabase,
  getDatabase,
  getDatabasePath,
  invalidateDatabaseRevision,
  type DbRow,
} from './backend/database'
import { rebuildSearchIndex } from './backend/search-index'
import { getSettingsPath } from './settings-service'
import { getWorkspacePath } from './workspace-service'
import {
  conflicts,
  insertEvidence,
  manifest as inventory,
  orderRuns,
  validateEvidence,
  type Evidence,
} from './backend/backup-evidence'
import { remapBackup } from './backend/backup-remap'
import { describeDamagedTrack } from './backend/github-track-shape'
import type {
  BackupArticleHighlightRow,
  BackupDailyBriefingRow,
  BackupDebateRunRow,
  BackupDossiersBlock,
  BackupFeedRow,
  BackupGitHubRepoSnapshotRow,
  BackupGitHubTrackedRepoRow,
  BackupImportResult,
  BackupR20Block,
  BackupR21Block,
  BackupR23Block,
  BackupReadItemRow,
  BackupReadingProgressRow,
  BackupSwarmInterviewRow,
  BackupSwarmRunRow,
  GlassNewsBackupV4,
  RestoreOptions,
} from './backup-types'
import { summarizeBackupCounts } from './backup-types'
import { planDocRestore } from './backup-docs'
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  atomicWriteUtf8,
  isPlainObject,
  redactNullableSecretText,
  sanitizeBackupUrl,
  sanitizeSettingsForBackup,
  stripSecretsDeep,
} from './backup-sanitize'
import { redactSecretText, redactSecretTokens } from './secret-text'
import {
  parseArticleHighlights,
  parseDailyBriefings,
  parseDossiersBlock,
  parseR20Block,
  parseReadingProgress,
  parseSwarmInterviews,
  parseSwarmRuns,
  restoreDossiers,
  restoreR20Block,
  restoreR8Tables,
  restoreSwarmRuns,
  type ParseResult,
} from './backup-import-r16-r20'
import {
  parseR21Block,
  parseR23Block,
  restoreR21Block,
  restoreR23Block,
} from './backup-import-r21-r23'

/**
 * 工作台备份校验与恢复门面：支持 v1–v4，恢复前创建回滚快照、失败自动回滚并清理残留日志。
 * 各域校验/恢复拆分为 backup-import-r16-r20.ts 与 backup-import-r21-r23.ts，保留全部既有导出。
 */

export function validateBackupPayload(
  raw: unknown,
): { ok: true; backup: GlassNewsBackupV4; sourceSchemaVersion: 1 | 2 | 3 | 4 } | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: '备份文件不是有效的 JSON 对象' }
  }
  if (raw.format !== BACKUP_FORMAT) {
    return { ok: false, error: '备份文件格式不匹配，仅支持 GlassNews 全量备份文件' }
  }
  if (
    raw.schemaVersion !== 1 &&
    raw.schemaVersion !== 2 &&
    raw.schemaVersion !== 3 && raw.schemaVersion !== BACKUP_SCHEMA_VERSION
  ) {
    return { ok: false, error: `不支持的备份架构版本：${String(raw.schemaVersion)}` }
  }
  const sourceSchemaVersion: 1 | 2 | 3 | 4 = raw.schemaVersion
  if (!isPlainObject(raw.data)) {
    return { ok: false, error: '备份文件缺少有效的数据区（data）' }
  }

  const data = raw.data
  if (sourceSchemaVersion >= 2 && ![data.articleHighlights, data.readingProgress, data.dailyBriefings].every(Array.isArray)) {
    return { ok: false, error: '缺少阅读或晨报数据区' }
  }
  if (sourceSchemaVersion >= 3 && ![data.swarmRuns, data.swarmInterviews].every(Array.isArray)) {
    return { ok: false, error: '缺少推演数据区' }
  }
  if (sourceSchemaVersion === 4) {
    try {
      const evidence = data.evidence as Evidence
      validateEvidence(evidence)
      const topics = new Set(evidence.topics.map((t) => t.id))
      for (const key of ['debateRuns', 'swarmRuns', 'swarmInterviews', 'feeds', 'articleHighlights']) {
        const ids = new Set<string>()
        const rows = data[key]
        if (!Array.isArray(rows)) throw Error('缺少数据区 ' + key)
        for (const row of rows) {
          if (!row || typeof row.id !== 'string' || !row.id.trim() || ids.has(row.id)) throw Error('重复或缺失 ID ' + key)
          ids.add(row.id)
          if ((key === 'debateRuns' || key === 'swarmRuns') && !topics.has(row.topic_id)) throw Error('缺少所属专题 ' + key)
        }
      }
      const feedIds = new Set((data.feeds as BackupFeedRow[]).map((f) => f.id))
      if (evidence.feed_sources.some((link) => !feedIds.has(String(link.feed_id)))) throw Error('缺少关联订阅')
      if (JSON.stringify(inventory(data)) !== JSON.stringify(raw.manifest)) throw Error('备份完整性校验失败')
    } catch (error) {
      return { ok: false, error: String(error) }
    }
  }
  if (data.settings !== null && !isPlainObject(data.settings)) {
    return { ok: false, error: '备份中的 settings 字段格式无效' }
  }
  if (data.workspace !== null && !isPlainObject(data.workspace)) {
    return { ok: false, error: '备份中的 workspace 字段格式无效' }
  }

  const arrayFields = ['feeds', 'debateRuns', 'githubTrackedRepos', 'githubRepoSnapshots', 'readItems'] as const
  for (const field of arrayFields) {
    if (!Array.isArray(data[field])) {
      return { ok: false, error: `备份中的 ${field} 字段必须为数组` }
    }
  }

  const feeds: BackupFeedRow[] = []
  for (const row of data.feeds as unknown[]) {
    if (!isPlainObject(row) || typeof row.id !== 'string' || typeof row.url !== 'string') {
      return { ok: false, error: '备份中的 feeds 记录缺少 id 或 url' }
    }
    feeds.push({
      id: row.id,
      url: sanitizeBackupUrl(row.url),
      title: typeof row.title === 'string' ? row.title : null,
      enabled: Number(row.enabled ?? 1) ? 1 : 0,
      last_synced_at: typeof row.last_synced_at === 'string' ? row.last_synced_at : null,
      last_error: typeof row.last_error === 'string' ? redactNullableSecretText(row.last_error) : null,
    })
  }

  const debateRuns: BackupDebateRunRow[] = []
  for (const row of data.debateRuns as unknown[]) {
    if (
      !isPlainObject(row) ||
      typeof row.id !== 'string' ||
      typeof row.topic_id !== 'string' ||
      typeof row.provider_id !== 'string' ||
      typeof row.provider_kind !== 'string' ||
      typeof row.model !== 'string' ||
      typeof row.status !== 'string' ||
      typeof row.started_at !== 'string'
    ) {
      return { ok: false, error: '备份中的 debateRuns 记录字段不完整' }
    }
    debateRuns.push({
      id: row.id,
      topic_id: row.topic_id,
      provider_id: row.provider_id,
      provider_kind: row.provider_kind,
      model: row.model,
      status: row.status,
      started_at: row.started_at,
      completed_at: typeof row.completed_at === 'string' ? row.completed_at : null,
      duration_ms: typeof row.duration_ms === 'number' ? row.duration_ms : null,
      output_json: typeof row.output_json === 'string' ? redactSecretTokens(row.output_json) : null,
      error_code: typeof row.error_code === 'string' ? row.error_code : null,
      error_message: typeof row.error_message === 'string' ? redactNullableSecretText(row.error_message) : null,
    })
  }

  const githubTrackedRepos: BackupGitHubTrackedRepoRow[] = []
  for (const row of data.githubTrackedRepos as unknown[]) {
    if (
      !isPlainObject(row) ||
      typeof row.key !== 'string' ||
      typeof row.repo_json !== 'string' ||
      typeof row.tags_json !== 'string' ||
      typeof row.note !== 'string' ||
      typeof row.unread_json !== 'string'
    ) {
      return { ok: false, error: '备份中的 githubTrackedRepos 记录字段不完整' }
    }
    githubTrackedRepos.push({
      key: row.key,
      repo_json: redactSecretTokens(row.repo_json),
      tags_json: redactSecretText(row.tags_json),
      note: redactSecretText(row.note),
      release_ids_json: typeof row.release_ids_json === 'string' ? row.release_ids_json : null,
      unread_json: redactSecretTokens(row.unread_json),
    })
  }
  const damagedTrack = describeDamagedTrack(githubTrackedRepos)
  if (damagedTrack) return { ok: false, error: damagedTrack }

  const githubRepoSnapshots: BackupGitHubRepoSnapshotRow[] = []
  for (const row of data.githubRepoSnapshots as unknown[]) {
    if (
      !isPlainObject(row) ||
      typeof row.repo_key !== 'string' ||
      typeof row.captured_at !== 'string' ||
      typeof row.stars !== 'number'
    ) {
      return { ok: false, error: '备份中的 githubRepoSnapshots 记录字段不完整' }
    }
    githubRepoSnapshots.push({
      id: typeof row.id === 'number' ? row.id : 0,
      repo_key: row.repo_key,
      captured_at: row.captured_at,
      stars: row.stars,
    })
  }

  const readItems: BackupReadItemRow[] = []
  for (const row of data.readItems as unknown[]) {
    if (!isPlainObject(row) || typeof row.item_key !== 'string' || typeof row.kind !== 'string' || typeof row.read_at !== 'string') {
      return { ok: false, error: '备份中的 readItems 记录字段不完整' }
    }
    readItems.push({ item_key: row.item_key, kind: row.kind, read_at: row.read_at })
  }

  const highlights = parseArticleHighlights(data.articleHighlights)
  if (!highlights.ok) return highlights
  const progress = parseReadingProgress(data.readingProgress)
  if (!progress.ok) return progress
  const briefings = parseDailyBriefings(data.dailyBriefings)
  if (!briefings.ok) return briefings
  const swarmRuns = parseSwarmRuns(data.swarmRuns)
  if (!swarmRuns.ok) return swarmRuns
  const swarmInterviews = parseSwarmInterviews(data.swarmInterviews)
  if (!swarmInterviews.ok) return swarmInterviews
  const dossiers = parseDossiersBlock(data.dossiers)
  if (!dossiers.ok) return dossiers
  const r20 = parseR20Block(data.r20)
  if (!r20.ok) return r20
  const r21 = parseR21Block(data.r21)
  if (!r21.ok) return r21
  const r23 = parseR23Block(data.r23)
  if (!r23.ok) return r23

  return {
    ok: true,
    sourceSchemaVersion,
    backup: {
      manifest: inventory(data),
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : new Date().toISOString(),
      appVersion: typeof raw.appVersion === 'string' ? raw.appVersion : '0.1.0',
      secretFree: true,
      data: {
        settings: data.settings ? sanitizeSettingsForBackup(data.settings) : null,
        workspace: data.workspace ? stripSecretsDeep(data.workspace) : null,
        feeds,
        debateRuns,
        githubTrackedRepos,
        githubRepoSnapshots,
        readItems,
        articleHighlights: highlights.value as BackupArticleHighlightRow[],
        readingProgress: progress.value as BackupReadingProgressRow[],
        dailyBriefings: briefings.value as BackupDailyBriefingRow[],
        swarmRuns: swarmRuns.value as BackupSwarmRunRow[],
        swarmInterviews: swarmInterviews.value as BackupSwarmInterviewRow[],
        evidence: sourceSchemaVersion === 4 ? (data.evidence as Evidence) : undefined,
        ...(dossiers.value ? { dossiers: dossiers.value as BackupDossiersBlock } : {}),
        ...(r20.value ? { r20: r20.value as BackupR20Block } : {}),
        ...(r21.value ? { r21: r21.value as BackupR21Block } : {}),
        ...(r23.value ? { r23: r23.value as BackupR23Block } : {}),
      },
    },
  }
}

interface SnapshotManifest {
  backupDir: string
  hadSettings: boolean
  hadWorkspace: boolean
  hadDb: boolean
}

function createPreRestoreSnapshot(db: DatabaseSync): SnapshotManifest {
  const userDataDir = app.getPath('userData')
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const backupDir = join(userDataDir, 'backups', `pre-restore-${stamp}`)
  mkdirSync(backupDir, { recursive: true })

  // Flush WAL into main db file before snapshotting glassnews.db
  if (Number(db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get()?.busy)) throw Error('数据库忙，请稍后恢复')
  if (db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok') throw Error('当前数据库未通过完整性检查')

  const settingsPath = getSettingsPath()
  const workspacePath = getWorkspacePath()
  const dbPath = getDatabasePath()

  const hadSettings = existsSync(settingsPath)
  const hadWorkspace = existsSync(workspacePath)
  const hadDb = existsSync(dbPath)

  if (hadSettings) copyFileSync(settingsPath, join(backupDir, 'settings.json.bak'))
  if (hadWorkspace) copyFileSync(workspacePath, join(backupDir, 'workspace.json.bak'))
  if (hadDb) {
    const copy = join(backupDir, 'glassnews.db.bak')
    copyFileSync(dbPath, copy)
    const snapshot = new DatabaseSync(copy, { readOnly: true })
    try {
      if (snapshot.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok') throw Error('回滚副本校验失败')
    } finally {
      snapshot.close()
    }
  }

  return { backupDir, hadSettings, hadWorkspace, hadDb }
}

function rollbackFromSnapshot(manifest: SnapshotManifest, usesDefaultDb: boolean): boolean {
  const settingsPath = getSettingsPath()
  const workspacePath = getWorkspacePath()
  const dbPath = getDatabasePath()

  if (usesDefaultDb) {
    try {
      closeDatabase()
    } catch {
      // Ignore close error during rollback
    }
  }

  let allRestored = true

  try {
    if (manifest.hadSettings) {
      copyFileSync(join(manifest.backupDir, 'settings.json.bak'), settingsPath)
    } else if (existsSync(settingsPath)) {
      rmSync(settingsPath, { force: true })
    }
  } catch {
    allRestored = false
  }

  try {
    if (manifest.hadWorkspace) {
      copyFileSync(join(manifest.backupDir, 'workspace.json.bak'), workspacePath)
    } else if (existsSync(workspacePath)) {
      rmSync(workspacePath, { force: true })
    }
  } catch {
    allRestored = false
  }

  try {
    if (manifest.hadDb) {
      for (const suffix of ['-wal', '-shm']) {
        if (existsSync(`${dbPath}${suffix}`)) {
          rmSync(`${dbPath}${suffix}`, { force: true })
        }
      }
      copyFileSync(join(manifest.backupDir, 'glassnews.db.bak'), dbPath)
    }
  } catch {
    allRestored = false
  }

  return allRestored
}

const journalPath = () => join(app.getPath('userData'), 'restore-pending.json')
export function recoverPendingRestore() {
  if (!existsSync(journalPath())) return
  const pending = JSON.parse(readFileSync(journalPath(), 'utf8')) as SnapshotManifest
  if (dirname(pending.backupDir) !== join(app.getPath('userData'), 'backups') || !rollbackFromSnapshot(pending, true)) {
    throw Error('上次恢复未完成，请保留回滚快照')
  }
  rmSync(journalPath())
}

export function restoreFullWorkspaceBackupPayload(
  rawPayload: unknown,
  options: RestoreOptions = {},
): BackupImportResult {
  const validated = validateBackupPayload(rawPayload)
  if (!validated.ok) {
    return { ok: false, error: validated.error }
  }

  let backup = validated.backup
  const usesDefaultDb = !options.dbInstance
  const db = options.dbInstance ?? getDatabase()
  try {
    if (backup.data.evidence) {
      backup = remapBackup(backup, conflicts(db, backup.data.evidence))
      if (backup.data.evidence) validateEvidence(backup.data.evidence)
    }
    backup.data.swarmRuns = orderRuns(backup.data.swarmRuns)
    const runs = new Map(backup.data.swarmRuns.map((r) => [r.id, r.topic_id]))
    if (backup.data.swarmInterviews.some((iv) => runs.get(iv.run_id) !== iv.cluster_id)) throw Error('访谈缺少所属推演')
  } catch (error) {
    return { ok: false, error: String(error) }
  }
  let manifest: SnapshotManifest
  try {
    manifest = createPreRestoreSnapshot(db)
  } catch (error) {
    return { ok: false, error: '创建回滚副本失败 ' + String(error) }
  }
  const restoredAt = new Date().toISOString()
  const documents = planDocRestore(db, backup)

  let inTransaction = false
  try {
    if (usesDefaultDb) atomicWriteUtf8(journalPath(), JSON.stringify(manifest))
    db.exec('BEGIN')
    inTransaction = true
    db.exec('DELETE FROM progress_receipts; DELETE FROM evidence_exclusions; DELETE FROM topic_observations; DELETE FROM observation_runs; DELETE FROM trend_daily_cache')
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'report_revisions'").get()) {
      // R17：本机报道版本历史不随备份 v4 迁移，恢复时随本机观测一并清空。
      db.exec('DELETE FROM report_revisions; DELETE FROM report_revision_stats')
    }

    // v1–v3 omit corpus evidence. Preserve only recorded local links for the exact feed URL
    // when restoring those subscription lists. v4 evidence remains authoritative on its own.
    const preserveLocalFeedLinks = validated.sourceSchemaVersion < 4
    if (preserveLocalFeedLinks) {
      db.exec(`CREATE TEMP TABLE r30_restore_feed_links AS
        SELECT f.url AS feed_url, link.source_id FROM feed_sources link JOIN feeds f ON f.id = link.feed_id`)
    }
    // 1. feeds
    db.exec('DELETE FROM feeds')
    const insertFeed = db.prepare(
      `INSERT INTO feeds (id, url, title, enabled, last_synced_at, last_error)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    for (const feed of backup.data.feeds) {
      insertFeed.run(feed.id, feed.url, feed.title, feed.enabled, feed.last_synced_at, feed.last_error)
    }

    if (backup.data.evidence) insertEvidence(db, backup.data.evidence)
    if (preserveLocalFeedLinks) {
      db.exec(`INSERT OR IGNORE INTO feed_sources (feed_id, source_id)
        SELECT f.id, exact.source_id FROM r30_restore_feed_links exact
        JOIN feeds f ON f.url = exact.feed_url JOIN sources s ON s.id = exact.source_id;
        DROP TABLE temp.r30_restore_feed_links;`)
    }
    const articles = backup.data.workspace?.savedArticles
    if (Array.isArray(articles)) {
      for (const article of articles) {
        if (!db.prepare("SELECT 1 FROM article_cache WHERE url=? AND status='ok' AND offline_pinned=1").get(String(article.url))) {
          article.offlineStatus = 'none'
          delete article.offlineSavedAt
        }
      }
    }
    // 2. debate_runs (ensure referenced topic exists to satisfy FK)
    db.exec('DELETE FROM debate_runs')
    const hasTopicStmt = db.prepare('SELECT 1 FROM topics WHERE id = ?')
    const insertStubTopic = db.prepare(
      `INSERT INTO topics (
        id, headline, neutral_summary, domain_theme, tags_json,
        heat_index, temperature_gap_score, temperature_gap_label, sparkline_json,
        has_debate, has_swarm, updated_at
      ) VALUES (?, ?, '', 'general', '[]', 0, 0, 'balanced', '[]', 1, 0, ?)`,
    )
    const insertDebateRun = db.prepare(
      `INSERT INTO debate_runs (
        id, topic_id, provider_id, provider_kind, model, status, started_at,
        completed_at, duration_ms, output_json, error_code, error_message
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    for (const run of backup.data.debateRuns) {
      const topicRow = hasTopicStmt.get(run.topic_id)
      if (!topicRow) {
        insertStubTopic.run(run.topic_id, `历史研判议题 ${run.topic_id}`, run.started_at)
      }
      insertDebateRun.run(
        run.id,
        run.topic_id,
        run.provider_id,
        run.provider_kind,
        run.model,
        run.status,
        run.started_at,
        run.completed_at,
        run.duration_ms,
        run.output_json,
        run.error_code,
        run.error_message,
      )
    }

    // 3. github_tracked_repos & github_repo_snapshots
    db.exec('DELETE FROM github_repo_snapshots')
    db.exec('DELETE FROM github_tracked_repos')
    const insertTracked = db.prepare(
      `INSERT INTO github_tracked_repos (key, repo_json, tags_json, note, release_ids_json, unread_json)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    const trackedKeys = new Set<string>()
    for (const repo of backup.data.githubTrackedRepos) {
      trackedKeys.add(repo.key)
      insertTracked.run(repo.key, repo.repo_json, repo.tags_json, repo.note, repo.release_ids_json, repo.unread_json)
    }
    const insertSnapshot = db.prepare(
      `INSERT INTO github_repo_snapshots (repo_key, captured_at, stars)
       VALUES (?, ?, ?)`,
    )
    for (const snap of backup.data.githubRepoSnapshots) {
      if (!trackedKeys.has(snap.repo_key)) continue
      insertSnapshot.run(snap.repo_key, snap.captured_at, snap.stars)
    }

    // 4. read_items
    db.exec('DELETE FROM read_items')
    const insertRead = db.prepare('INSERT INTO read_items (item_key, kind, read_at) VALUES (?, ?, ?)')
    for (const item of backup.data.readItems) {
      insertRead.run(item.item_key, item.kind, item.read_at)
    }

    // 5. workspace_state
    db.exec('DELETE FROM workspace_state')
    if (backup.data.workspace !== null) {
      db.prepare(
        `INSERT INTO workspace_state (id, payload, updated_at)
         VALUES (1, ?, ?)
         ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
      ).run(JSON.stringify(backup.data.workspace), restoredAt)
    }

    // 6-7. R8 高亮/进度/晨报 与 R10 推演；R19 选题单；R20 监测/副驾驶；R21 生态；R23 检索与纠偏
    restoreR8Tables(db, backup)
    restoreSwarmRuns(db, backup)
    restoreDossiers(db, backup)
    restoreR20Block(db, backup)
    restoreR21Block(db, backup)
    restoreR23Block(db, backup)

    db.exec("UPDATE topics SET has_debate=EXISTS(SELECT 1 FROM debate_runs WHERE topic_id=topics.id AND status='completed')")
    rebuildSearchIndex(db)
    if (db.prepare('PRAGMA foreign_key_check').get()) throw Error('恢复数据关联校验失败')
    db.exec('COMMIT')
    inTransaction = false

    if (options.failBeforeFileWrite) {
      throw new Error('Simulated file write failure for rollback verification')
    }

    if (backup.data.settings !== null) {
      atomicWriteUtf8(getSettingsPath(), JSON.stringify(backup.data.settings, null, 2))
    }
    if (backup.data.workspace !== null) {
      atomicWriteUtf8(getWorkspacePath(), JSON.stringify(backup.data.workspace, null, 2))
    } else {
      atomicWriteUtf8(getWorkspacePath(), 'null')
    }

    if (usesDefaultDb) {
      rmSync(journalPath())
      invalidateDatabaseRevision()
    }
    return {
      ok: true,
      backupDir: manifest.backupDir,
      restoredAt,
      counts: summarizeBackupCounts(backup),
      documents,
    }
  } catch (error) {
    if (inTransaction) {
      try {
        db.exec('ROLLBACK')
      } catch {
        // Ignore rollback failure
      }
    }
    if (!usesDefaultDb) {
      // Close custom test DB before overwriting file on disk
      try {
        db.close()
      } catch {
        // Ignore close failure
      }
    }
    const rolledBack = rollbackFromSnapshot(manifest, usesDefaultDb)
    if (rolledBack && usesDefaultDb) rmSync(journalPath(), { force: true })
    return {
      ok: false,
      backupDir: manifest.backupDir,
      rolledBack,
      error: error instanceof Error ? error.message : '恢复备份时发生未知错误，已自动回滚',
    }
  }
}

export type { ParseResult }
export type { DbRow }
