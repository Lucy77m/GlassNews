import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import type { SQLiteDBConnection } from '@capacitor-community/sqlite'
import { Capacitor } from '@capacitor/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CapacitorSqliteMobileRepository,
  createMobileRepository,
  MOBILE_SCHEMA_V1_STATEMENTS,
  resetMobileRepositoryForTests,
} from '@/mobile/storage'

function transactionalPluginAdapter(db: DatabaseSync, allowJournalModeChange = true): SQLiteDBConnection {
  const journalModeSetter = /^\s*PRAGMA\s+journal_mode\s*=/i
  return {
    execute: async (sql: string, transaction = true) => {
      // Android's Capacitor SQLite execute() uses execSQL, which cannot consume returned rows.
      if (journalModeSetter.test(sql)) throw new Error('Use query for the rows returned by the journal mode PRAGMA')
      if (transaction) db.exec('BEGIN')
      try {
        db.exec(sql)
        if (transaction) db.exec('COMMIT')
      } catch (error) {
        if (transaction) db.exec('ROLLBACK')
        throw error
      }
    },
    query: async (sql: string, values: SQLInputValue[] = []) => ({
      values: db.prepare(!allowJournalModeChange && journalModeSetter.test(sql) ? 'PRAGMA journal_mode' : sql).all(...values),
    }),
    run: async (sql: string, values: SQLInputValue[] = []) => db.prepare(sql).run(...values),
  } as unknown as SQLiteDBConnection
}

afterEach(() => {
  resetMobileRepositoryForTests()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('A5 B03 native storage startup', () => {
  it.each([true, false])('starts and verifies WAL/FK on a non-WAL database (old library = %s)', async (legacy) => {
    const directory = mkdtempSync(join(tmpdir(), 'glassnews-b03-'))
    const db = new DatabaseSync(join(directory, 'isolated-library.sqlite'))
    try {
      db.exec('PRAGMA journal_mode = DELETE; PRAGMA foreign_keys = OFF;')
      if (legacy) {
        for (const ddl of MOBILE_SCHEMA_V1_STATEMENTS) db.exec(ddl)
        db.prepare('INSERT INTO feeds (id, url, title, created_at) VALUES (?, ?, ?, ?)')
          .run('legacy-one', 'https://example.org/feed', 'Retained local feed', '2026-01-01T00:00:00.000Z')
      }
      const repo = new CapacitorSqliteMobileRepository(transactionalPluginAdapter(db))
      await repo.init()
      expect(await repo.getSchemaVersion()).toBe(4)
      expect(db.prepare('PRAGMA journal_mode').get()?.journal_mode).toBe('wal')
      expect(db.prepare('PRAGMA foreign_keys').get()?.foreign_keys).toBe(1)
      expect((await repo.listFeeds()).map((row) => row.id)).toEqual(legacy ? ['legacy-one'] : [])
    } finally {
      db.close()
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('rejects a connection that still reports non-WAL before writing schema', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'glassnews-b03-rejected-'))
    const db = new DatabaseSync(join(directory, 'isolated-library.sqlite'))
    try {
      db.exec('PRAGMA journal_mode = DELETE;')
      const repo = new CapacitorSqliteMobileRepository(transactionalPluginAdapter(db, false))
      await expect(repo.init()).rejects.toThrow('Native database journaling could not be initialized safely.')
      expect(db.prepare('PRAGMA journal_mode').get()?.journal_mode).toBe('delete')
      expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()).toEqual([])
    } finally {
      db.close()
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('never switches libraries when the registered native repository fails', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true)
    vi.spyOn(Capacitor, 'isPluginAvailable').mockReturnValue(true)
    vi.spyOn(CapacitorSqliteMobileRepository.prototype, 'init').mockRejectedValueOnce(new Error('synthetic-init-error'))
    vi.stubGlobal('indexedDB', undefined)
    await expect(createMobileRepository()).rejects.toThrow('synthetic-init-error')
  })

  it('uses the explicit memory driver only when native storage is absent and browser storage is unavailable', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true)
    vi.spyOn(Capacitor, 'isPluginAvailable').mockReturnValue(false)
    const native = vi.spyOn(CapacitorSqliteMobileRepository.prototype, 'init').mockRejectedValue(new Error('not-registered'))
    vi.stubGlobal('indexedDB', undefined)
    const repo = await createMobileRepository()
    expect(native).not.toHaveBeenCalled()
    expect(repo.driverName).toBe('memory')
  })
})
