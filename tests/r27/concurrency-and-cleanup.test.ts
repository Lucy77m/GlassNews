import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { getPath: () => '' },
  session: { fromPartition: () => ({}) },
  nativeTheme: { shouldUseDarkColors: false },
  safeStorage: { isEncryptionAvailable: () => false },
  Notification: class { static isSupported() { return false } },
}))
import { migrateDatabase } from '../../electron/backend/database'
import { runDueScheduleSlots } from '../../electron/backend/schedule-engine'
import { reclusterRecentTopicsWithEmbedding } from '../../electron/backend/recluster'
import {
  isAnySyncLeaseInFlight,
  resetSyncCoordinatorForTests,
  runExclusiveSync,
  tryAcquireSyncLease,
} from '../../electron/sync-coordinator'
import { registerShutdownTask, resetShutdownTasksForTests, runShutdownTasks } from '../../electron/shutdown'

afterEach(() => {
  resetSyncCoordinatorForTests()
  resetShutdownTasksForTests()
})

const scheduleNow = new Date(2026, 11, 21, 8, 30, 0)
const slot = {
  id: 'morning',
  time: '08:30',
  enabled: true,
  kind: 'briefing' as const,
  days: [0, 1, 2, 3, 4, 5, 6],
  emailEnabled: true,
}

describe('R27 W2 · C-03/C-05/C-06 同步互斥与定时去重', () => {
  it('全量同步共用进程内互斥：进行中时并发调用被拒绝，结束后可再次获取', async () => {
    let release!: () => void
    const first = runExclusiveSync<{ busy: boolean; ran?: boolean }>(
      'full',
      () => ({ busy: true }),
      async () => {
        await new Promise<void>((resolve) => { release = resolve })
        return { busy: false, ran: true }
      },
    )
    const second = await runExclusiveSync<{ busy: boolean; ran?: boolean }>('full', () => ({ busy: true }), async () => ({ busy: false }))
    expect(second).toEqual({ busy: true })
    expect(isAnySyncLeaseInFlight()).toBe(true)
    release()
    await expect(first).resolves.toEqual({ busy: false, ran: true })
    expect(isAnySyncLeaseInFlight()).toBe(false)
    await expect(runExclusiveSync<{ busy: boolean; ran?: boolean }>('full', () => ({ busy: true }), async () => ({ busy: false })))
      .resolves.toEqual({ busy: false })
  })

  it('重聚类在 in-flight 期间拒绝重入并返回明确错误', async () => {
    const release = tryAcquireSyncLease('recluster')
    expect(release).toBeTruthy()
    const busy = await reclusterRecentTopicsWithEmbedding({ windowHours: 24 })
    expect(busy.ok).toBe(false)
    expect(busy.error).toContain('重算')
    release?.()
    const folderLease = tryAcquireSyncLease('local')
    expect(isAnySyncLeaseInFlight()).toBe(true)
    folderLease?.()
    expect(isAnySyncLeaseInFlight()).toBe(false)
  })

  it('定时晨报/周报先原子占位去重键：并发 tick 只生成与发信一次', async () => {
    const db = new DatabaseSync(':memory:')
    try {
      migrateDatabase(db)
      let generated = 0
      let emails = 0
      let release!: () => void
      const gate = new Promise<void>((resolve) => { release = resolve })
      const options = {
        slots: [slot],
        now: scheduleNow,
        generateBriefing: async () => {
          generated += 1
          await gate
        },
        sendEmail: async () => {
          emails += 1
          return { ok: true }
        },
      }
      const first = runDueScheduleSlots(db, options)
      const second = await runDueScheduleSlots(db, options)
      expect(second[0]).toMatchObject({ slotId: 'morning', skippedReason: 'duplicate' })
      release()
      const firstResult = await first
      expect(firstResult[0]).toMatchObject({ ok: true, executed: true })
      expect(generated).toBe(1)
      expect(emails).toBe(1)
    } finally {
      db.close()
    }
  })

  it('定时任务生成失败时释放去重占位，允许下次重试', async () => {
    const db = new DatabaseSync(':memory:')
    try {
      migrateDatabase(db)
      const failed = await runDueScheduleSlots(db, {
        slots: [slot],
        now: scheduleNow,
        generateBriefing: async () => { throw new Error('synthetic generation failure') },
        sendEmail: async () => ({ ok: true }),
      })
      expect(failed[0]).toMatchObject({ ok: false })
      const retried = await runDueScheduleSlots(db, {
        slots: [slot],
        now: scheduleNow,
        generateBriefing: async () => {},
        sendEmail: async () => ({ ok: true }),
      })
      expect(retried[0]).toMatchObject({ ok: true, executed: true })
    } finally {
      db.close()
    }
  })

  it('退出清理任务全部执行且单项失败不阻断其余任务', async () => {
    let secondRan = false
    registerShutdownTask(async () => { throw new Error('cleanup failed') })
    registerShutdownTask(() => { secondRan = true })
    await runShutdownTasks()
    expect(secondRan).toBe(true)
    await runShutdownTasks()
    expect(secondRan).toBe(true)
  })
})

describe('21-C2 · all sync operations share the same lease', () => {
  it.each(['full', 'local', 'recluster'] as const)('blocks every contender while %s is active', async kind => {
    const release = tryAcquireSyncLease(kind)
    expect(release).toBeTruthy()
    for (const other of ['full', 'local', 'recluster'] as const) {
      expect(tryAcquireSyncLease(other)).toBeNull()
    }
    release?.()
    await expect(runExclusiveSync(kind, () => false, async () => { throw new Error('cancel') })).rejects.toThrow('cancel')
    expect(isAnySyncLeaseInFlight()).toBe(false)
  })
})
