import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'

let currentTempDir = ''

vi.mock('electron', () => ({
  app: {
    getPath: () => currentTempDir,
  },
}))

import { migrateDatabase } from '../electron/backend/database'
import { getStorageStats, pruneExpiredData } from '../electron/backend/storage-maintenance'

function createTempDb(): { dir: string; dbPath: string; db: DatabaseSync } {
  const dir = mkdtempSync(join(tmpdir(), 'glassnews-r7-storage-'))
  currentTempDir = dir
  const dbPath = join(dir, 'glassnews.db')
  const db = new DatabaseSync(dbPath)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
  db.function('gn_casefold', { deterministic: true, directOnly: true }, (value) =>
    String(value).toLowerCase(),
  )
  return { dir, dbPath, db }
}

function insertSource(db: DatabaseSync, id: string, url: string, capturedAt: string) {
  db.prepare(
    `INSERT INTO sources (
      id, url, platform, region, detected_lang, title, excerpt,
      published_at, captured_at, engagement_score, sentiment, content_hash, raw_payload
    ) VALUES (?, ?, 'rss', 'cn', 'zh', ?, ?, ?, ?, 10, 'neutral', ?, '{}')`,
  ).run(id, url, `Title ${id}`, `Excerpt ${id}`, capturedAt, capturedAt, `hash-${id}`)
}

function insertTopic(db: DatabaseSync, id: string, updatedAt: string) {
  db.prepare(
    `INSERT INTO topics (
      id, headline, neutral_summary, domain_theme, tags_json,
      heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at
    ) VALUES (?, ?, ?, 'tech', '[]', 80, 10, 'balanced', '[]', ?)`,
  ).run(id, `Headline ${id}`, `Summary ${id}`, updatedAt)
}

describe('R7 SQLite v9 migration, retention pruning & storage stats', () => {
  const dirsToCleanup: string[] = []

  afterEach(() => {
    while (dirsToCleanup.length > 0) {
      const dir = dirsToCleanup.pop()
      if (dir) {
        try {
          rmSync(dir, { recursive: true, force: true })
        } catch {
          // Ignore Windows file-handle cleanup timing
        }
      }
    }
  })

  it('migrates v8 database to v9 idempotently with zero data loss', () => {
    const { dir, db } = createTempDb()
    dirsToCleanup.push(dir)

    // Bootstrap schema then simulate a pre-v9 (v8) database with existing rows
    migrateDatabase(db)
    db.exec('DROP TABLE IF EXISTS read_items;')
    db.prepare("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('version', '8')").run()

    const now = '2026-12-01T00:00:00.000Z'
    insertSource(db, 'src-v8', 'https://example.com/v8', now)
    insertTopic(db, 'topic-v8', now)
    db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('topic-v8', 'src-v8')
    db.prepare(
      `INSERT INTO github_tracked_repos(key, repo_json, tags_json, note, release_ids_json, unread_json)
       VALUES ('openai/codex', '{"name":"openai/codex"}', '[]', 'tracked', '[]', '[]')`,
    ).run()

    // Run migration twice to confirm idempotency
    migrateDatabase(db)
    migrateDatabase(db)

    const versionRow = db
      .prepare("SELECT value FROM schema_meta WHERE key = 'version'")
      .get() as { value: string }
    expect(versionRow.value).toBe('13')

    const tableRow = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='read_items'")
      .get() as { name?: string } | undefined
    expect(tableRow?.name).toBe('read_items')

    const indexRow = db
      .prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_read_items_read_at'")
      .get() as { name?: string } | undefined
    expect(indexRow?.name).toBe('idx_read_items_read_at')

    // Verify v8 data remained completely intact
    const srcCount = (db.prepare('SELECT COUNT(*) AS cnt FROM sources').get() as { cnt: number }).cnt
    const topicCount = (db.prepare('SELECT COUNT(*) AS cnt FROM topics').get() as { cnt: number }).cnt
    const ghCount = (
      db.prepare('SELECT COUNT(*) AS cnt FROM github_tracked_repos').get() as { cnt: number }
    ).cnt
    expect(srcCount).toBe(1)
    expect(topicCount).toBe(1)
    expect(ghCount).toBe(1)

    db.close()
  })

  it('prunes expired unprotected data while strictly preserving all protected entities', () => {
    const { dir, dbPath, db } = createTempDb()
    dirsToCleanup.push(dir)
    migrateDatabase(db)

    const nowMs = Date.parse('2026-12-14T12:00:00.000Z')
    const daysAgoIso = (days: number) => new Date(nowMs - days * 86_400_000).toISOString()
    const daysAgoMs = (days: number) => nowMs - days * 86_400_000

    const oldIso = daysAgoIso(120)
    const freshIso = daysAgoIso(3)

    // Protected topics & sources (all 120 days old)
    insertTopic(db, 'topic-watching', oldIso)
    insertSource(db, 'src-watching', 'https://example.com/watching', oldIso)
    db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run(
      'topic-watching',
      'src-watching',
    )

    insertTopic(db, 'topic-pinned', oldIso)
    insertTopic(db, 'topic-custom', oldIso)
    insertTopic(db, 'topic-capsule', oldIso)

    insertTopic(db, 'topic-debate', oldIso)
    insertSource(db, 'src-debate', 'https://example.com/debate', oldIso)
    db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run(
      'topic-debate',
      'src-debate',
    )
    db.prepare(
      `INSERT INTO debate_runs (
        id, topic_id, provider_id, provider_kind, model, status, started_at
      ) VALUES ('run-1', 'topic-debate', 'p1', 'openai-compatible', 'gpt', 'completed', ?)`,
    ).run(oldIso)

    insertSource(db, 'src-saved', 'https://example.com/saved-article', oldIso)

    // Workspace state protecting watching, pinned, customClusters, savedArticles, capsules
    const workspacePayload = {
      version: 1,
      updatedAt: oldIso,
      trackings: {
        'topic-watching': { topicId: 'topic-watching', status: 'watching', pinned: false, createdAt: oldIso },
        'topic-pinned': { topicId: 'topic-pinned', status: 'untracked', pinned: true, createdAt: oldIso },
        'topic-old-orphan': { topicId: 'topic-old-orphan', status: 'untracked', pinned: false, createdAt: oldIso },
      },
      customClusters: [{ id: 'topic-custom', sources: [] }],
      savedArticles: [{ id: 'src-saved', url: 'https://example.com/saved-article', title: 'Saved' }],
      capsules: [{ id: 'cap-1', topicId: 'topic-capsule' }],
    }
    db.prepare('INSERT INTO workspace_state(id, payload, updated_at) VALUES (1, ?, ?)').run(
      JSON.stringify(workspacePayload),
      oldIso,
    )

    // Unprotected expired records (120 days old)
    insertSource(db, 'src-old-unprotected', 'https://example.com/old-unprotected', oldIso)
    insertTopic(db, 'topic-old-orphan', oldIso)
    db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run(
      'topic-old-orphan',
      'src-old-unprotected',
    )

    // Unprotected fresh records (3 days old)
    insertSource(db, 'src-fresh', 'https://example.com/fresh', freshIso)
    insertTopic(db, 'topic-fresh', freshIso)
    db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run(
      'topic-fresh',
      'src-fresh',
    )

    // Article cache (protected vs expired unprotected)
    const insertCache = db.prepare(
      `INSERT INTO article_cache (url_hash, url, title, blocks_json, plain_text, status, fetched_at)
       VALUES (?, ?, 'T', '[]', 'body', 'ok', ?)`,
    )
    insertCache.run('h-saved', 'https://example.com/saved-article', oldIso)
    insertCache.run('h-debate', 'https://example.com/debate', oldIso)
    insertCache.run('h-old', 'https://example.com/old-article', oldIso)

    // GitHub tracked vs untracked cache
    db.prepare(
      `INSERT INTO github_tracked_repos(key, repo_json, tags_json, note, release_ids_json, unread_json)
       VALUES ('openai/codex', '{"name":"openai/codex"}', '[]', '', '[]', '[]')`,
    ).run()
    db.prepare(
      `INSERT INTO github_list_cache(key, payload, fetched_at, source) VALUES ('trending', '[]', ?, 'api')`,
    ).run(daysAgoMs(120))
    db.prepare(
      `INSERT INTO github_readme_cache(key, payload, fetched_at, source) VALUES ('openai/codex', '"ok"', ?, 'api')`,
    ).run(daysAgoMs(120))
    db.prepare(
      `INSERT INTO github_readme_cache(key, payload, fetched_at, source) VALUES ('foo/untracked', '"old"', ?, 'api')`,
    ).run(daysAgoMs(120))
    db.prepare(
      `INSERT INTO github_releases_cache(key, payload, fetched_at, source) VALUES ('openai/codex', '[]', ?, 'api')`,
    ).run(daysAgoMs(120))
    db.prepare(
      `INSERT INTO github_releases_cache(key, payload, fetched_at, source) VALUES ('foo/untracked', '[]', ?, 'api')`,
    ).run(daysAgoMs(120))

    // Read items: 100d (should prune), 40d (survives 90d floor even when retention=14), 2d (survives)
    db.prepare("INSERT INTO read_items(item_key, kind, read_at) VALUES ('old-100d', 'url', ?)").run(
      daysAgoIso(100),
    )
    db.prepare("INSERT INTO read_items(item_key, kind, read_at) VALUES ('mid-40d', 'url', ?)").run(
      daysAgoIso(40),
    )
    db.prepare("INSERT INTO read_items(item_key, kind, read_at) VALUES ('fresh-2d', 'topic', ?)").run(
      daysAgoIso(2),
    )

    // Run lightweight prune with 14-day retention
    const result = pruneExpiredData(14, { compact: false, nowMs, db, userDataDir: dir, dbPath })
    expect(result.skipped).toBe(false)
    expect(result.compacted).toBe(false)
    expect(result.deletedSources).toBe(1)
    expect(result.deletedTopics).toBe(1)
    expect(result.deletedArticleCache).toBe(1)
    expect(result.deletedGithubCache).toBe(3) // 1 list + 1 untracked readme + 1 untracked releases
    expect(result.deletedReadItems).toBe(1) // only old-100d

    // Confirm protected records survived
    const remainingTopics = (
      db.prepare('SELECT id FROM topics ORDER BY id').all() as Array<{ id: string }>
    ).map((r) => r.id)
    expect(remainingTopics).toEqual([
      'topic-capsule',
      'topic-custom',
      'topic-debate',
      'topic-fresh',
      'topic-pinned',
      'topic-watching',
    ])

    const remainingSources = (
      db.prepare('SELECT id FROM sources ORDER BY id').all() as Array<{ id: string }>
    ).map((r) => r.id)
    expect(remainingSources).toEqual(['src-debate', 'src-fresh', 'src-saved', 'src-watching'])

    const remainingCache = (
      db.prepare('SELECT url_hash FROM article_cache ORDER BY url_hash').all() as Array<{
        url_hash: string
      }>
    ).map((r) => r.url_hash)
    expect(remainingCache).toEqual(['h-debate', 'h-saved'])

    const remainingGhReadme = (
      db.prepare('SELECT key FROM github_readme_cache').all() as Array<{ key: string }>
    ).map((r) => r.key)
    expect(remainingGhReadme).toEqual(['openai/codex'])

    const remainingReads = (
      db.prepare('SELECT item_key FROM read_items ORDER BY item_key').all() as Array<{
        item_key: string
      }>
    ).map((r) => r.item_key)
    expect(remainingReads).toEqual(['fresh-2d', 'mid-40d'])

    // Manual compact succeeds and retention=0 skips deletion
    const compactRes = pruneExpiredData(14, { compact: true, nowMs, db, userDataDir: dir, dbPath })
    expect(compactRes.compacted).toBe(true)

    const foreverRes = pruneExpiredData(0, { compact: false, nowMs, db, userDataDir: dir, dbPath })
    expect(foreverRes.skipped).toBe(true)

    // Verify getStorageStats reports accurate counts & file sizes
    writeFileSync(join(dir, 'translations.json'), JSON.stringify({ entries: { a: 'b' } }), 'utf8')
    const stats = getStorageStats({ db, userDataDir: dir, dbPath })
    expect(stats.schemaVersion).toBe(13)
    expect(stats.dbBytes).toBeGreaterThan(0)
    expect(stats.translationCacheBytes).toBeGreaterThan(0)
    expect(stats.totalBytes).toBeGreaterThanOrEqual(stats.dbBytes + stats.translationCacheBytes)
    expect(stats.counts).toEqual({
      sources: 4,
      topics: 6,
      articleCache: 2,
      debateRuns: 1,
      githubTrackedRepos: 1,
      readItems: 2,
      swarmRuns: 0,
      swarmInterviews: 0,
    })

    db.close()
  })

  it('protects saved URLs even when tracking params or trailing slash differ from stored source/cache URLs', () => {
    const { dir, dbPath, db } = createTempDb()
    dirsToCleanup.push(dir)
    migrateDatabase(db)

    const nowMs = Date.parse('2026-12-14T12:00:00.000Z')
    const oldIso = new Date(nowMs - 45 * 86_400_000).toISOString()

    db.prepare(
      `INSERT INTO workspace_state (id, payload, updated_at) VALUES (1, ?, ?)`,
    ).run(
      JSON.stringify({
        savedArticles: [
          {
            id: 'saved-norm',
            url: 'https://Example.COM/story/777/?utm_source=weibo&spm=1.2#top',
            title: 'Saved Story',
          },
        ],
      }),
      oldIso,
    )

    db.prepare(
      `INSERT INTO sources (
        id, url, platform, region, detected_lang, title, excerpt,
        published_at, captured_at, engagement_score, sentiment, content_hash, raw_payload
      ) VALUES ('src-norm', 'https://example.com/story/777', 'cls', 'cn', 'zh', 'Story', 'e', ?, ?, 10, 'neutral', 'hash-norm', '{}')`,
    ).run(oldIso, oldIso)

    db.prepare(
      `INSERT INTO article_cache (url_hash, url, title, blocks_json, plain_text, status, fetched_at)
       VALUES ('h-norm', 'https://example.com/story/777/', 'Story', '[]', 'body', 'ok', ?)`,
    ).run(oldIso)

    const result = pruneExpiredData(14, { compact: false, nowMs, db, userDataDir: dir, dbPath })
    expect(result.deletedSources).toBe(0)
    expect(result.deletedArticleCache).toBe(0)

    db.close()
  })
})
