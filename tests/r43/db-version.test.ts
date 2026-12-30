import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const mocks = vi.hoisted(() => ({ root: '', choice: vi.fn(() => 0) }))
vi.mock('electron', () => ({
  app: { getPath: () => mocks.root, getLocale: () => 'zh-CN', getVersion: () => '0.1.2' },
  dialog: { showMessageBoxSync: mocks.choice, showErrorBox: vi.fn(), showOpenDialogSync: () => undefined },
  safeStorage: { isEncryptionAvailable: () => false },
}))

import { closeDatabase, getDatabase, getDatabasePath, migrateDatabase } from '../../electron/backend/database'
import { prepareDatabase } from '../../electron/stability/recovery'
import { dumpTables, openWorkbench } from './fixtures'

const TRIGGER = 'queue_topics_INSERT'
const hasTrigger = (db: DatabaseSync) => Boolean(db.prepare('SELECT 1 FROM sqlite_master WHERE name = ?').get(TRIGGER))

beforeEach(() => { mocks.root = mkdtempSync(join(tmpdir(), 'gn-r43-version-')); mocks.choice.mockClear() })
afterEach(() => { closeDatabase(); rmSync(mocks.root, { recursive: true, force: true }) })

describe('R43-15 unknown schema versions are left alone', () => {
  it.each(['26', '99', 'abc', '', '-1', '24.5'])('refuses version %j without writing', (version) => {
    const db = openWorkbench()
    db.exec(`DROP TRIGGER ${TRIGGER}`)
    db.prepare("UPDATE schema_meta SET value = ? WHERE key = 'version'").run(version)
    const before = dumpTables(db)
    expect(() => migrateDatabase(db)).toThrow(/SCHEMA_(NEWER_THAN_SUPPORTED|VERSION_INVALID)/)
    expect(dumpTables(db)).toEqual(before)
    expect(hasTrigger(db)).toBe(false)
    db.close()
  })

  it('still opens a new, a current and an older workbench', () => {
    const db = openWorkbench()
    db.exec(`DROP TRIGGER ${TRIGGER}`)
    migrateDatabase(db)
    expect(hasTrigger(db)).toBe(true)
    db.exec("UPDATE schema_meta SET value = '24' WHERE key = 'version'")
    migrateDatabase(db)
    expect(db.prepare("SELECT value FROM schema_meta WHERE key = 'version'").get()?.value).toBe('25')
    db.close()
  })

  it.each(['26', 'abc'])('explains version %j at startup and never offers to overwrite it', (version) => {
    getDatabase().prepare("UPDATE schema_meta SET value = ? WHERE key = 'version'").run(version)
    closeDatabase()
    const backups = join(mocks.root, 'auto-backups')
    mkdirSync(backups)
    writeFileSync(join(backups, 'glassnews-auto-2026.json'), '{}')
    const bytes = readFileSync(getDatabasePath())
    // Reading a WAL file creates its empty side files. Nothing else may appear.
    const files = () => readdirSync(mocks.root).filter((name) => !/-(wal|shm)$/.test(name)).sort()
    const before = files()
    expect(prepareDatabase()).toBe(false)
    expect(mocks.choice).toHaveBeenCalledTimes(1)
    const [options] = mocks.choice.mock.calls[0] as unknown as [{ buttons: string[]; message: string }]
    expect(options.buttons).toHaveLength(2)
    expect(options.message).toContain('版本')
    expect(readFileSync(getDatabasePath()).equals(bytes)).toBe(true)
    expect(files()).toEqual(before)
    expect(existsSync(join(mocks.root, 'db-snapshots'))).toBe(false)
  })
})
