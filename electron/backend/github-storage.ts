import type { DatabaseSync } from 'node:sqlite'
import type { GitHubRelease, GitHubRepo, GitHubTrack } from '../../src/contracts/github'
import { readTrack, type StoredTrackColumns } from './github-track-shape'

export function migrateGitHub(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS github_list_cache (
      key TEXT PRIMARY KEY, payload TEXT NOT NULL, fetched_at INTEGER NOT NULL, source TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS github_readme_cache (
      key TEXT PRIMARY KEY, payload TEXT NOT NULL, fetched_at INTEGER NOT NULL,
      source TEXT NOT NULL, ai_brief_json TEXT
    );
    CREATE TABLE IF NOT EXISTS github_releases_cache (
      key TEXT PRIMARY KEY, payload TEXT NOT NULL, fetched_at INTEGER NOT NULL, source TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS github_tracked_repos (
      key TEXT PRIMARY KEY, repo_json TEXT NOT NULL, tags_json TEXT NOT NULL, note TEXT NOT NULL,
      release_ids_json TEXT, unread_json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS github_repo_snapshots (
      id INTEGER PRIMARY KEY,
      repo_key TEXT NOT NULL REFERENCES github_tracked_repos(key) ON DELETE CASCADE,
      captured_at TEXT NOT NULL, stars INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_github_repo_snapshots ON github_repo_snapshots(repo_key, captured_at DESC, id DESC);
    INSERT OR REPLACE INTO schema_meta(key,value) VALUES ('version','8');
  `)
}

const cacheTables = ['github_list_cache', 'github_readme_cache', 'github_releases_cache'] as const
export type GitHubCache = typeof cacheTables[number]

export function assertCacheTable(table: GitHubCache): void {
  if (!cacheTables.includes(table)) throw new Error('Unknown GitHub cache table')
}

export type CacheRow = { payload: string; fetched_at: number; source: string; ai_brief_json?: string }

export function readGitHubCache(db: DatabaseSync, table: GitHubCache, key: string) {
  assertCacheTable(table)
  return db.prepare(`SELECT * FROM ${table} WHERE key = ?`).get(key) as CacheRow | undefined
}

export function writeGitHubCache(db: DatabaseSync, table: GitHubCache, key: string, data: unknown, source: string, now: number) {
  assertCacheTable(table)
  const payload = JSON.stringify(data)
  const invalidateBrief = table === 'github_readme_cache'
    ? ', ai_brief_json = CASE WHEN payload = excluded.payload THEN ai_brief_json ELSE NULL END'
    : ''
  db.prepare(`
    INSERT INTO ${table} (key, payload, fetched_at, source) VALUES (?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET payload = excluded.payload, fetched_at = excluded.fetched_at,
      source = excluded.source${invalidateBrief}
  `).run(key, payload, now, source)
}

type TrackRow = StoredTrackColumns & { note: string }

function storedTrack(db: DatabaseSync, name: string) {
  return db.prepare('SELECT * FROM github_tracked_repos WHERE key = ?').get(name.toLowerCase()) as TrackRow | undefined
}

function trackFromRow(db: DatabaseSync, row: TrackRow): GitHubTrack {
  const points = db.prepare(`
    SELECT captured_at AS date, stars AS count FROM github_repo_snapshots WHERE repo_key = ?
    ORDER BY captured_at DESC, id DESC LIMIT 90
  `).all(row.key) as GitHubTrack['stars']
  const { repo, tags, unread, damaged } = readTrack(row)
  return { repo, tags, note: row.note, stars: points.reverse(), unread, ...(damaged.length ? { damaged: true } : {}) }
}

export function listGitHubTracks(db: DatabaseSync): GitHubTrack[] {
  return (db.prepare('SELECT * FROM github_tracked_repos ORDER BY key').all() as unknown as TrackRow[])
    .map((row) => trackFromRow(db, row))
}

export function getGitHubTrack(db: DatabaseSync, name: string): GitHubTrack | null {
  const row = storedTrack(db, name)
  return row ? trackFromRow(db, row) : null
}

export function saveGitHubTrack(db: DatabaseSync, repo: GitHubRepo, tags?: string[], note?: string) {
  const key = repo.name.toLowerCase()
  db.exec('SAVEPOINT github_track')
  try {
    const current = storedTrack(db, key)
    if (current) {
      // Unreadable tags show as none. Saving that view back must not wipe the stored text.
      const keepTags = tags === undefined || (tags.length === 0 && readTrack(current).damaged.includes('tags_json'))
      db.prepare('UPDATE github_tracked_repos SET tags_json = ?, note = ? WHERE key = ?')
        .run(keepTags ? current.tags_json : JSON.stringify(tags), note ?? current.note, key)
    } else {
      const releases = readGitHubCache(db, 'github_releases_cache', key)
      const ids = releases ? JSON.stringify((JSON.parse(releases.payload) as GitHubRelease[]).map((release) => release.id)) : null
      db.prepare('INSERT INTO github_tracked_repos VALUES (?, ?, ?, ?, ?, ?)')
        .run(key, JSON.stringify(repo), JSON.stringify(tags ?? []), note ?? '', ids, '[]')
      snapshot(db, key, repo.stars)
    }
    db.exec('RELEASE github_track')
  } catch (error) {
    db.exec('ROLLBACK TO github_track; RELEASE github_track;')
    throw error
  }
  return getGitHubTrack(db, key)
}

function snapshot(db: DatabaseSync, key: string, stars: number) {
  db.prepare('INSERT INTO github_repo_snapshots (repo_key, captured_at, stars) VALUES (?, ?, ?)')
    .run(key, new Date().toISOString(), stars)
  db.prepare(`
    DELETE FROM github_repo_snapshots WHERE repo_key = ? AND id NOT IN (
      SELECT id FROM github_repo_snapshots WHERE repo_key = ? ORDER BY captured_at DESC, id DESC LIMIT 90
    )
  `).run(key, key)
}

export function recordGitHubRefresh(db: DatabaseSync, name: string, repo?: GitHubRepo, releases?: GitHubRelease[]) {
  const row = storedTrack(db, name)
  if (!row) return
  db.exec('SAVEPOINT github_refresh')
  try {
    if (repo) {
      db.prepare('UPDATE github_tracked_repos SET repo_json = ? WHERE key = ?').run(JSON.stringify(repo), row.key)
      snapshot(db, row.key, repo.stars)
    }
    const stored = readTrack(row)
    if (releases && !stored.damaged.includes('release_ids_json') && !stored.damaged.includes('unread_json')) {
      const known = new Set(stored.releaseIds)
      const { unread } = stored
      if (stored.releaseIds !== null) {
        unread.unshift(...releases.filter((release) => !known.has(release.id)))
      }
      for (const release of releases) known.add(release.id)
      db.prepare('UPDATE github_tracked_repos SET release_ids_json = ?, unread_json = ? WHERE key = ?')
        .run(JSON.stringify([...known]), JSON.stringify(unread.slice(0, 100)), row.key)
    }
    db.exec('RELEASE github_refresh')
  } catch (error) {
    db.exec('ROLLBACK TO github_refresh; RELEASE github_refresh;')
    throw error
  }
}
