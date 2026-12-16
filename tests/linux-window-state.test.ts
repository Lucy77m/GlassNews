import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { describe, it, expect, vi } from 'vitest'
import {
  attachWindowStateTracker, readRawWindowState, resolveSafeWindowState,
} from '../electron/window-state'

vi.mock('electron', () => ({ app: {}, screen: {} }))

describe('Linux: keep the toolbar and content inside the usable desktop', () => {
  const laptop = { workArea: { x: 0, y: 28, width: 1280, height: 692 } }
  const external = { workArea: { x: -1024, y: -32, width: 1024, height: 640 } }

  it('centers inside a 720p screen without covering the desktop panel', () => {
    expect(resolveSafeWindowState(null, [laptop], laptop, 'linux'))
      .toEqual({ ...laptop.workArea, isMaximized: false })
  })

  it('keeps a scaled second display with a negative origin as the target', () => {
    const saved = { x: -984, y: -10, width: 1250, height: 760, isMaximized: true }
    expect(resolveSafeWindowState(saved, [laptop, external], laptop, 'linux'))
      .toEqual({ ...external.workArea, isMaximized: true })
  })

  it('recovers a partially visible window after the desktop shrinks', () => {
    const saved = { x: 1140, y: 542, width: 1200, height: 780 }
    expect(resolveSafeWindowState(saved, [laptop], laptop, 'linux'))
      .toEqual({ x: 80, y: 28, width: 1200, height: 692, isMaximized: false })
  })

  it('keeps Windows and macOS placement and minimum sizes unchanged', () => {
    const saved = { x: 1140, y: 542, width: 1200, height: 780 }
    for (const platform of ['win32', 'darwin'] as const) {
      expect(resolveSafeWindowState(saved, [laptop], laptop, platform))
        .toEqual({ x: 1140, y: 542, width: 1200, height: 760, isMaximized: false })
    }
  })

  it.runIf(process.platform === 'linux')('persists user resizing within a smaller work area', () => {
    const dir = mkdtempSync(join(tmpdir(), 'glassnews-window-'))
    const file = join(dir, 'window-state.json')
    const bounds = { ...laptop.workArea, width: 1190, x: 42 }
    const win = Object.assign(new EventEmitter(), {
      isDestroyed: () => false, isMaximized: () => false, isFullScreen: () => false,
      isMinimized: () => false, getNormalBounds: () => bounds,
    })
    const tracker = attachWindowStateTracker(win as unknown as Electron.BrowserWindow,
      { ...laptop.workArea, isMaximized: false }, file)
    try {
      win.emit('resize')
      tracker.flushSync()
      expect(readRawWindowState(file)).toEqual({ ...bounds, isMaximized: false })
    } finally {
      tracker.dispose()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
