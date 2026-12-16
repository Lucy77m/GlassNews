import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const mockState = vi.hoisted(() => ({
  isPackaged: true,
  shortcutTargets: new Map<string, { target: string }>(),
}))

vi.mock('electron', () => ({
  app: {
    get isPackaged() { return mockState.isPackaged },
    setLoginItemSettings: vi.fn(),
  },
  shell: {
    readShortcutLink: (path: string) => {
      const found = mockState.shortcutTargets.get(path)
      if (!found) throw new Error('shortcut not found')
      return found
    },
  },
}))

import {
  applyWindowsWindowAppDetails,
  cleanupStaleTempStartMenuShortcut,
  resolveWindowsAppUserModelId,
} from '../electron/windows-shell'
import { applyLoginItemFromSettings, cleanupPortableLoginItem } from '../electron/desktop-settings'
import { app } from 'electron'

const ROOT = resolve(__dirname, '..')
const tempDirs: string[] = []

afterEach(() => {
  mockState.isPackaged = true
  mockState.shortcutTargets.clear()
  delete process.env.PORTABLE_EXECUTABLE_DIR
  delete process.env.PORTABLE_EXECUTABLE_FILE
  while (tempDirs.length) {
    const dir = tempDirs.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

describe('R12 Wave 1A: Windows AUMID identity, app details and stale shortcut cleanup', () => {
  it('isolates AppUserModelId across installed, portable and dev builds', () => {
    expect(resolveWindowsAppUserModelId({ isPackaged: true, isPortable: false })).toBe('com.glassnews.app')
    expect(resolveWindowsAppUserModelId({ isPackaged: true, isPortable: true })).toBe('com.glassnews.app.portable')
    expect(resolveWindowsAppUserModelId({ isPackaged: false, isPortable: false })).toBe('com.glassnews.app.dev')
  })

  it('applies portable setAppDetails only when PORTABLE_EXECUTABLE_FILE exists', () => {
    const setAppDetails = vi.fn()
    const missing = join(tmpdir(), `gn-missing-${Date.now()}.exe`)
    expect(
      applyWindowsWindowAppDetails({ setAppDetails }, {
        isPackaged: true,
        isPortable: true,
        env: { PORTABLE_EXECUTABLE_FILE: missing },
        platform: 'win32',
      }),
    ).toBe(false)
    expect(setAppDetails).not.toHaveBeenCalled()

    const portableDir = mkdtempSync(join(tmpdir(), 'gn-portable-'))
    tempDirs.push(portableDir)
    const portableExe = join(portableDir, 'GlassNews.exe')
    writeFileSync(portableExe, 'stub')
    expect(
      applyWindowsWindowAppDetails({ setAppDetails }, {
        isPackaged: true,
        isPortable: true,
        env: { PORTABLE_EXECUTABLE_FILE: portableExe },
        platform: 'win32',
      }),
    ).toBe(true)
    expect(setAppDetails).toHaveBeenCalledWith({
      appId: 'com.glassnews.app.portable',
      appIconPath: portableExe,
      appIconIndex: 0,
      relaunchCommand: `"${portableExe}"`,
      relaunchDisplayName: 'GlassNews',
    })
    setAppDetails.mockClear()
    expect(
      applyWindowsWindowAppDetails({ setAppDetails }, {
        isPackaged: false,
        isPortable: false,
        env: {},
        platform: 'linux',
      }),
    ).toBe(false)
    expect(setAppDetails).not.toHaveBeenCalled()
  })

  it('removes only stale temp-targeted shortcut and keeps healthy install shortcuts', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gn-shortcut-'))
    tempDirs.push(dir)
    const tempRoot = join(dir, 'Temp')
    const shortcut = join(dir, 'GlassNews.lnk')
    const missingTarget = join(tempRoot, 'dead-portable', 'GlassNews.exe')
    writeFileSync(shortcut, 'lnk')

    const info = vi.fn()
    const removed = cleanupStaleTempStartMenuShortcut({
      platform: 'win32',
      shortcutPath: shortcut,
      tempRoots: [tempRoot],
      readShortcutLink: () => ({ target: missingTarget }),
      logger: { info, warn: vi.fn() },
    })
    expect(removed).toEqual({ inspected: true, removed: true, reason: 'removed' })
    expect(info).toHaveBeenCalledTimes(1)
    expect(() => readFileSync(shortcut)).toThrow()

    const healthyShortcut = join(dir, 'Healthy.lnk')
    writeFileSync(healthyShortcut, 'lnk')
    const healthyTarget = String.raw`C:\Users\tester\AppData\Local\Programs\GlassNews\GlassNews.exe`
    const kept = cleanupStaleTempStartMenuShortcut({
      platform: 'win32',
      shortcutPath: healthyShortcut,
      tempRoots: [tempRoot],
      readShortcutLink: () => ({ target: healthyTarget }),
      exists: () => true,
      unlink: vi.fn(),
    })
    expect(kept.removed).toBe(false)
    expect(kept.reason).toBe('non-temp-target')

    const existingTempTarget = join(tempRoot, 'alive', 'GlassNews.exe')
    const keptExisting = cleanupStaleTempStartMenuShortcut({
      platform: 'win32',
      shortcutPath: healthyShortcut,
      tempRoots: [tempRoot],
      readShortcutLink: () => ({ target: existingTempTarget }),
      exists: () => true,
      unlink: vi.fn(),
    })
    expect(keptExisting.removed).toBe(false)
    expect(keptExisting.reason).toBe('target-exists')
  })

  it('blocks portable build from writing login item settings', () => {
    mockState.isPackaged = true
    process.env.PORTABLE_EXECUTABLE_DIR = join(tmpdir(), 'fake-portable')
    const result = applyLoginItemFromSettings({ desktop: { launchAtLogin: true } }, null)
    expect(result).toEqual({ applied: false, reason: '便携版不支持开机自启，请使用正式安装的桌面版' })
  })

  it('clears stale login items on portable startup without touching installed builds', () => {
    const info = vi.fn()
    const warn = vi.fn()
    const logger = { info, warn } as never
    const setLoginItem = vi.mocked(app.setLoginItemSettings)

    mockState.isPackaged = true
    process.env.PORTABLE_EXECUTABLE_DIR = join(tmpdir(), 'fake-portable')
    setLoginItem.mockClear()
    expect(cleanupPortableLoginItem(logger, 'win32')).toBe(true)
    expect(setLoginItem).toHaveBeenCalledWith({ openAtLogin: false, args: [] })
    expect(info).toHaveBeenCalledTimes(1)

    setLoginItem.mockClear()
    delete process.env.PORTABLE_EXECUTABLE_DIR
    expect(cleanupPortableLoginItem(logger, 'win32')).toBe(false)
    expect(setLoginItem).not.toHaveBeenCalled()

    mockState.isPackaged = false
    process.env.PORTABLE_EXECUTABLE_DIR = join(tmpdir(), 'fake-portable')
    expect(cleanupPortableLoginItem(logger, 'win32')).toBe(false)
    expect(setLoginItem).not.toHaveBeenCalled()
  })

  it('keeps build/icon.ico with 7 valid 32bpp DIB entries', () => {
    const buf = readFileSync(join(ROOT, 'build', 'icon.ico'))
    expect(buf.readUInt16LE(0)).toBe(0)
    expect(buf.readUInt16LE(2)).toBe(1)
    const count = buf.readUInt16LE(4)
    expect(count).toBe(7)
    const sizes: number[] = []
    for (let i = 0; i < count; i += 1) {
      const entry = 6 + i * 16
      const width = buf[entry] || 256
      const height = buf[entry + 1] || 256
      const bytes = buf.readUInt32LE(entry + 8)
      const offset = buf.readUInt32LE(entry + 12)
      expect(bytes).toBeGreaterThan(40)
      expect(offset + bytes).toBeLessThanOrEqual(buf.length)
      expect(buf.readUInt32LE(offset)).toBe(40)
      expect(buf.readInt32LE(offset + 4)).toBe(width)
      expect(buf.readInt32LE(offset + 8)).toBe(height * 2)
      expect(buf.readUInt16LE(offset + 12)).toBe(1)
      expect(buf.readUInt16LE(offset + 14)).toBe(32)
      expect(buf.readUInt32LE(offset + 16)).toBe(0)
      sizes.push(width)
    }
    expect(sizes).toEqual([16, 24, 32, 48, 64, 128, 256])
  })
})
