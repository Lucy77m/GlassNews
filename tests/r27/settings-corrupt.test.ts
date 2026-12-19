import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'

const root = mkdtempSync(join(tmpdir(), 'gn-r27-settings-corrupt-'))
const shown = vi.hoisted(() => [] as Array<{ title: string; body: string }>)

vi.mock('electron', () => {
  class FakeNotification {
    static isSupported(): boolean { return true }
    constructor(options: { title: string; body: string }) { shown.push(options) }
    on(): void {}
    once(): void {}
    show(): void {}
    close(): void {}
  }
  return {
    app: { getPath: () => root },
    nativeTheme: { shouldUseDarkColors: false },
    safeStorage: { isEncryptionAvailable: () => false },
    Notification: FakeNotification,
  }
})

const { readStoredSettings, getSettingsPath } = await import('../../electron/settings-service')
const { closeDatabase, getDatabase } = await import('../../electron/backend/database')

afterAll(() => {
  closeDatabase()
  rmSync(root, { recursive: true, force: true })
})

describe('R27 W2 · C-01 设置损坏处理', () => {
  it('损坏文件→默认值+备份+stability 事件+仅通知一次，滚动只留最新 5 份', () => {
    const path = getSettingsPath()
    for (let round = 0; round < 6; round += 1) {
      writeFileSync(path, `{ broken json ${round}`, 'utf8')
      expect(readStoredSettings()).toBeNull()
    }
    const backups = readdirSync(root).filter((name) => name.startsWith('settings.json.bak.'))
    expect(backups).toHaveLength(5)
    expect(shown).toHaveLength(1)
    expect(shown[0]).toMatchObject({ body: expect.stringMatching(/\.bak/) })
    expect(shown[0]?.title).toMatch(/重置|reset|リセット|초기화/i)
    const db = getDatabase()
    const events = db.prepare("SELECT kind, severity FROM stability_events WHERE kind = 'settings-corrupt'").all() as Array<{ kind: string; severity: string }>
    expect(events.length).toBe(6)
    expect(events.every((event) => event.severity === 'error')).toBe(true)
  })
})
