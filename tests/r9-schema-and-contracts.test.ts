import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { migrateDatabase } from '../electron/backend/database'
import { BACKUP_SCHEMA_VERSION } from '../electron/backup-service'

vi.mock('electron', () => ({ app: {}, dialog: {}, safeStorage: {} }))

let db: DatabaseSync

beforeEach(() => {
  db = new DatabaseSync(':memory:')
})

afterEach(() => db.close())

it('migrates v10 source state in place and tolerates repeated startup', () => {
  const telemetry = ['last_latency_ms', 'avg_latency_ms', 'last_http_status', 'error_kind', 'cooldown_until']
  const feedOnly = ['last_success_at', 'consecutive_failures', 'etag', 'last_modified']
  migrateDatabase(db)
  for (const column of telemetry) {
    db.exec(`ALTER TABLE source_adapters_state DROP COLUMN ${column}`)
  }
  for (const column of [...telemetry, ...feedOnly]) {
    db.exec(`ALTER TABLE feeds DROP COLUMN ${column}`)
  }
  db.exec(`
    DROP INDEX idx_topics_updated_at;
    UPDATE schema_meta SET value = '10' WHERE key = 'version';
    INSERT INTO feeds (id, url, enabled) VALUES ('legacy', 'https://example.org/rss', 0);
    INSERT INTO source_adapters_state (adapter_id, consecutive_failures) VALUES ('weibo', 2);
  `)

  migrateDatabase(db)
  db.exec("UPDATE feeds SET etag = 'first-etag' WHERE id = 'legacy'")
  migrateDatabase(db)

  expect(db.prepare("SELECT value FROM schema_meta WHERE key = 'version'").get()).toEqual({ value: '16' })
  for (const [table, expected] of [
    ['source_adapters_state', telemetry],
    ['feeds', [...telemetry, ...feedOnly]],
  ] as const) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all().map((row) => row.name)
    expect(columns).toEqual(expect.arrayContaining([...expected]))
  }
  expect(db.prepare('SELECT enabled, consecutive_failures, etag FROM feeds').get()).toEqual({
    enabled: 0,
    consecutive_failures: 0,
    etag: 'first-etag',
  })
  expect(db.prepare('SELECT consecutive_failures FROM source_adapters_state').get()).toEqual({
    consecutive_failures: 2,
  })
  expect(db.prepare("PRAGMA index_info('idx_topics_updated_at')").get()).toMatchObject({ name: 'updated_at' })
  expect(BACKUP_SCHEMA_VERSION).toBe(4)
})
