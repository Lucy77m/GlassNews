import { afterEach, describe, expect, it, vi } from 'vitest'
import { consumeMobileBackgroundSyncInbox } from '@/mobile/engine/automation-rules-service'
import { CapacitorSqliteMobileRepository, InMemoryMobileRepository } from '@/mobile/storage'

import { mkdtempSync, rmSync } from 'node:fs'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { SQLiteDBConnection } from '@capacitor-community/sqlite'

const cleanup: Array<() => void> = []
afterEach(() => { for (const close of cleanup.splice(0)) close() })

// A real temporary SQLite file behind the production adapter (no emulator, no real library).
async function durableRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'glassnews-s11-'))
  const db = new DatabaseSync(join(dir, 'fixture.sqlite'))
  cleanup.push(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })
  function transaction<T>(exec: () => T, enabled: boolean): T {
    if (!enabled) return exec()
    db.exec('BEGIN')
    try { const result = exec(); db.exec('COMMIT'); return result }
    catch (err) { db.exec('ROLLBACK'); throw err }
  }
  const adapter = {
    execute: async (sql: string, tx = true) => transaction(() => db.exec(sql), tx),
    query: async (sql: string, values: SQLInputValue[] = []) => ({ values: db.prepare(sql).all(...values) }),
    run: async (sql: string, values: SQLInputValue[] = []) => db.prepare(sql).run(...values),
    executeSet: async (rows: Array<{ statement: string; values: SQLInputValue[] }>, tx = true) =>
      transaction(() => rows.forEach(({ statement, values }) => db.prepare(statement).run(...values)), tx),
  } as unknown as SQLiteDBConnection
  const repo = new CapacitorSqliteMobileRepository(adapter)
  await repo.init()
  return repo
}

function item(index: number) {
  return {
    id: 'bg-fixture-' + index,
    title: 'Article ' + index,
    summary: 'Synthetic text',
    url: 'https://example.com/article-' + index,
  }
}

function fixture(count: number) {
  let pending = Array.from({ length: count }, (_, i) => item(i + 1))
  const port = {
    backend: 'android-job-scheduler' as const,
    saveConfig: async () => true,
    ensureNotificationPermission: async () => false,
    consumeInbox: vi.fn(async () => JSON.stringify({ items: pending })),
    ackInbox: vi.fn(async (ids: string[]) => {
      const confirmed = new Set(ids)
      pending = pending.filter(({ id }) => !confirmed.has(id))
      return true
    }),
  }
  return {
    port,
    get pending() { return pending },
    append: (index: number) => pending.push(item(index)),
  }
}

describe('A5 native background inbox end-to-end with a synthetic bridge', () => {
  it('ingests all 100 retained entries and only then acknowledges each id', async () => {
    const repo = await durableRepo()
    const native = fixture(100)
    const ids = native.pending.map(({ id }) => id)
    const baseAck = native.port.ackInbox.getMockImplementation()!
    native.port.ackInbox.mockImplementation(async (batch) => {
      expect(await repo.listSources()).toHaveLength(100)
      return baseAck(batch)
    })

    expect(await consumeMobileBackgroundSyncInbox(repo, { bridge: native.port })).toMatchObject({
      consumed: 100,
      insertedSources: 100,
    })
    expect(native.port.ackInbox).toHaveBeenCalledExactlyOnceWith(ids)
    expect(native.pending).toHaveLength(0)
  })

  it('does not acknowledge a partial database write and safely retries the same snapshot', async () => {
    const repo = await durableRepo()
    const native = fixture(3)
    let writes = 0
    const originalUpsert = repo.upsertSources.bind(repo)
    vi.spyOn(repo, 'upsertSources').mockImplementation(async (rows) => {
      if (++writes === 2) throw new Error('synthetic database interruption')
      await originalUpsert(rows)
    })
    await expect(consumeMobileBackgroundSyncInbox(repo, { bridge: native.port }))
      .rejects.toThrow('synthetic database interruption')
    expect(native.port.ackInbox).not.toHaveBeenCalled()
    expect(native.pending).toHaveLength(3)
    expect(await repo.listSources()).toHaveLength(1)

    expect(await consumeMobileBackgroundSyncInbox(repo, { bridge: native.port })).toMatchObject({
      consumed: 3,
      insertedSources: 2,
      duplicateSources: 1,
    })
    expect(native.port.ackInbox).toHaveBeenCalledOnce()
    expect(await repo.listSources()).toHaveLength(3)
    expect(native.pending).toHaveLength(0)
  })

  it('acknowledges only the snapshot, not an entry appended by another probe', async () => {
    const repo = await durableRepo()
    const native = fixture(2)
    native.port.consumeInbox.mockImplementationOnce(async () => {
      const result = JSON.stringify({ items: native.pending })
      native.append(3)
      return result
    })
    await consumeMobileBackgroundSyncInbox(repo, { bridge: native.port })
    expect(native.pending.map(({ id }) => id)).toEqual(['bg-fixture-3'])
    expect(await repo.listSources()).toHaveLength(2)
  })

  it('does not confirm memory-only data or a row that fails validation', async () => {
    const memory = new InMemoryMobileRepository()
    await memory.init()
    const native = fixture(2)
    native.pending[1].title = ''
    expect(await consumeMobileBackgroundSyncInbox(memory, { bridge: native.port })).toMatchObject({ insertedSources: 1, skipped: 1 })
    expect(native.port.ackInbox).not.toHaveBeenCalled()
    const persisted = await durableRepo()
    expect(await consumeMobileBackgroundSyncInbox(persisted, { bridge: native.port })).toMatchObject({ insertedSources: 1, skipped: 1 })
    expect(native.pending.map(row => row.id)).toEqual(['bg-fixture-2'])
  })

  it('retries an acknowledgement failure without storing duplicates', async () => {
    const persisted = await durableRepo()
    const native = fixture(1)
    native.port.ackInbox.mockResolvedValueOnce(false)
    expect(await consumeMobileBackgroundSyncInbox(persisted, { bridge: native.port })).toMatchObject({ insertedSources: 1 })
    expect(native.pending).toHaveLength(1)
    expect(await consumeMobileBackgroundSyncInbox(persisted, { bridge: native.port })).toMatchObject({ insertedSources: 0, duplicateSources: 1 })
    expect(native.pending).toHaveLength(0)
  })
})
