import { app } from 'electron'
import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { getDatabase, getDatabasePath, type DbRow } from './database'

export interface StorageTableCounts {
  sources: number
  topics: number
  articleCache: number
  debateRuns: number
  githubTrackedRepos: number
  readItems: number
  swarmRuns?: number
  swarmInterviews?: number
}

export interface StorageStats {
  dbBytes: number
  walBytes: number
  shmBytes: number
  translationCacheBytes: number
  totalBytes: number
  schemaVersion: number
  counts: StorageTableCounts
  lastPrunedAt?: string
}

export interface StoragePruneResult {
  retentionDays: number
  skipped: boolean
  compacted: boolean
  deletedSources: number
  deletedTopics: number
  deletedArticleCache: number
  deletedGithubCache: number
  deletedReadItems: number
  deletedDailyBriefings?: number
  deletedReadingProgress?: number
  deletedRankHistory?: number
  deletedRuleMatches?: number
  deletedWebhookDeliveries?: number
  deletedTextEmbeddings?: number
  deletedLocalSyncRuns?: number
  deletedLocalSyncTombstones?: number
  deletedExternalCommentCache?: number
  deletedReadingHistory?: number
  freedBytes: number
  executedAt: string
}

let lastPrunedAtMemo: string | undefined

function safeFileSize(filePath: string): number {
  try {
    if (!existsSync(filePath)) return 0
    return statSync(filePath).size
  } catch {
    return 0
  }
}

const countTables = new Set([
  'sources',
  'topics',
  'article_cache',
  'debate_runs',
  'github_tracked_repos',
  'read_items',
  'swarm_runs',
  'swarm_interviews',
])

function safeTableCount(db: DatabaseSync, table: string): number {
  if (!countTables.has(table)) throw new Error('Unknown count table')
  try {
    const row = db.prepare(`SELECT COUNT(*) AS cnt FROM ${table}`).get() as DbRow | undefined
    return Number(row?.cnt ?? 0)
  } catch {
    return 0
  }
}

export function getDbFileBytes(dbPath: string): number {
  return (
    safeFileSize(dbPath) +
    safeFileSize(`${dbPath}-wal`) +
    safeFileSize(`${dbPath}-shm`)
  )
}

export function getStorageStats(options?: {
  db?: DatabaseSync
  userDataDir?: string
  dbPath?: string
}): StorageStats {
  const db = options?.db ?? getDatabase()
  const resolvedUserData = options?.userDataDir ?? app.getPath('userData')
  const dbPath = options?.dbPath ?? (options?.userDataDir ? join(options.userDataDir, 'glassnews.db') : getDatabasePath())

  const dbBytes = safeFileSize(dbPath)
  const walBytes = safeFileSize(`${dbPath}-wal`)
  const shmBytes = safeFileSize(`${dbPath}-shm`)
  const translationCacheBytes = safeFileSize(join(resolvedUserData, 'translations.json'))

  let schemaVersion = 0
  try {
    const row = db
      .prepare("SELECT value FROM schema_meta WHERE key = 'version'")
      .get() as DbRow | undefined
    schemaVersion = Number(row?.value ?? 0)
  } catch {
    schemaVersion = 0
  }

  return {
    dbBytes,
    walBytes,
    shmBytes,
    translationCacheBytes,
    totalBytes: dbBytes + walBytes + shmBytes + translationCacheBytes,
    schemaVersion,
    counts: {
      sources: safeTableCount(db, 'sources'),
      topics: safeTableCount(db, 'topics'),
      articleCache: safeTableCount(db, 'article_cache'),
      debateRuns: safeTableCount(db, 'debate_runs'),
      githubTrackedRepos: safeTableCount(db, 'github_tracked_repos'),
      readItems: safeTableCount(db, 'read_items'),
      swarmRuns: safeTableCount(db, 'swarm_runs'),
      swarmInterviews: safeTableCount(db, 'swarm_interviews'),
    },
    lastPrunedAt: lastPrunedAtMemo,
  }
}
export function recordPrune(time: string) { lastPrunedAtMemo = time }
