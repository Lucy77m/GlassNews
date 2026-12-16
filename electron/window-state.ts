import { app, screen, type BrowserWindow, type Rectangle } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { writeAtomicFile } from './atomic-file'

export interface PersistedWindowState {
  x?: number
  y?: number
  width: number
  height: number
  isMaximized: boolean
}

export interface DisplayWorkAreaLike {
  workArea: Rectangle
}

export const MIN_WINDOW_WIDTH = 1180
export const MIN_WINDOW_HEIGHT = 760
export const DEFAULT_WINDOW_WIDTH = 1520
export const DEFAULT_WINDOW_HEIGHT = 980

const SAVE_DEBOUNCE_MS = 300

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function intersectionArea(a: Rectangle, b: Rectangle): number {
  const xOverlap = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x))
  const yOverlap = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
  return xOverlap * yOverlap
}

export function resolveSafeWindowState(
  saved: Partial<PersistedWindowState> | null | undefined,
  displays: DisplayWorkAreaLike[],
  primaryDisplay?: DisplayWorkAreaLike,
  platform: NodeJS.Platform = process.platform,
): PersistedWindowState {
  const fallbackDisplay = primaryDisplay ?? displays[0] ?? {
    workArea: { x: 0, y: 0, width: 1920, height: 1080 },
  }
  const primaryArea = fallbackDisplay.workArea

  const rawWidth = isFiniteNumber(saved?.width) ? Math.round(saved.width) : DEFAULT_WINDOW_WIDTH
  const rawHeight = isFiniteNumber(saved?.height) ? Math.round(saved.height) : DEFAULT_WINDOW_HEIGHT
  const isMaximized = Boolean(saved?.isMaximized)
  // Electron uses logical pixels. On a scaled Linux desktop, or a 720p
  // laptop with a panel, the normal minimum can exceed the whole work area.
  const fit = (value: number, minimum: number, available: number) => {
    const lower = platform === 'linux' && available > 0 ? Math.min(available, minimum) : minimum
    return Math.max(lower, Math.min(value, available))
  }

  if (isFiniteNumber(saved?.x) && isFiniteNumber(saved?.y) && displays.length > 0) {
    const rawCandidate: Rectangle = {
      x: Math.round(saved.x),
      y: Math.round(saved.y),
      width: Math.max(MIN_WINDOW_WIDTH, rawWidth),
      height: Math.max(MIN_WINDOW_HEIGHT, rawHeight),
    }

    let bestDisplay: DisplayWorkAreaLike | null = null
    let bestOverlap = 0
    for (const display of displays) {
      const overlap = intersectionArea(rawCandidate, display.workArea)
      const topBarVisible =
        rawCandidate.y >= display.workArea.y - 16 &&
        rawCandidate.y < display.workArea.y + display.workArea.height - 48
      if (overlap >= 120 * 80 && topBarVisible && overlap > bestOverlap) {
        bestOverlap = overlap
        bestDisplay = display
      }
    }

    if (bestDisplay) {
      const targetArea = bestDisplay.workArea
      const width = fit(rawWidth, MIN_WINDOW_WIDTH, targetArea.width)
      const height = fit(rawHeight, MIN_WINDOW_HEIGHT, targetArea.height)
      const position = (value: number, start: number, end: number) =>
        platform === 'linux' ? Math.max(start, Math.min(value, end)) : value
      return {
        x: position(rawCandidate.x, targetArea.x, targetArea.x + targetArea.width - width),
        y: position(rawCandidate.y, targetArea.y, targetArea.y + targetArea.height - height),
        width,
        height,
        isMaximized,
      }
    }
  }

  // Safe centered fallback on primary display
  const width = fit(rawWidth, MIN_WINDOW_WIDTH, primaryArea.width)
  const height = fit(rawHeight, MIN_WINDOW_HEIGHT, primaryArea.height)
  const centeredX = Math.round(primaryArea.x + Math.max(0, (primaryArea.width - width) / 2))
  const centeredY = Math.round(primaryArea.y + Math.max(0, (primaryArea.height - height) / 2))

  return {
    x: centeredX,
    y: centeredY,
    width,
    height,
    isMaximized,
  }
}

// Use the same minimum for the BrowserWindow and its persistence guard.
export function windowMinimum(state: PersistedWindowState) {
  return {
    minWidth: Math.min(MIN_WINDOW_WIDTH, state.width),
    minHeight: Math.min(MIN_WINDOW_HEIGHT, state.height),
  }
}

export function getWindowStatePath(): string {
  return join(app.getPath('userData'), 'window-state.json')
}

export function readRawWindowState(filePath = getWindowStatePath()): Partial<PersistedWindowState> | null {
  try {
    if (!existsSync(filePath)) return null
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    return parsed as Partial<PersistedWindowState>
  } catch {
    return null
  }
}

export function loadWindowState(filePath = getWindowStatePath()): PersistedWindowState {
  const saved = readRawWindowState(filePath)
  const displays = screen.getAllDisplays()
  const primary = screen.getPrimaryDisplay()
  return resolveSafeWindowState(saved, displays, primary)
}

export interface WindowStateTracker {
  flushSync(): void
  dispose(): void
}

export function attachWindowStateTracker(
  win: BrowserWindow,
  initialState: PersistedWindowState,
  filePath = getWindowStatePath(),
): WindowStateTracker {
  const { minWidth, minHeight } = windowMinimum(initialState)
  let latestState: PersistedWindowState = { ...initialState }
  let debounceTimer: ReturnType<typeof setTimeout> | null = null
  let disposed = false

  const captureCurrentBounds = () => {
    if (win.isDestroyed()) return
    const maximized = win.isMaximized() || win.isFullScreen()
    if (!maximized && !win.isMinimized()) {
      const bounds = win.getNormalBounds()
      if (bounds.width >= minWidth && bounds.height >= minHeight) {
        latestState = {
          x: bounds.x,
          y: bounds.y,
          width: bounds.width,
          height: bounds.height,
          isMaximized: false,
        }
        return
      }
    }
    latestState = {
      ...latestState,
      isMaximized: maximized,
    }
  }

  const scheduleSave = () => {
    if (disposed) return
    captureCurrentBounds()
    if (debounceTimer) clearTimeout(debounceTimer)
    debounceTimer = setTimeout(() => {
      debounceTimer = null
      void writeAtomicFile(filePath, () => JSON.stringify(latestState, null, 2)).catch(() => {
        // Ignore transient write errors
      })
    }, SAVE_DEBOUNCE_MS)
  }

  const flushSync = () => {
    if (debounceTimer) {
      clearTimeout(debounceTimer)
      debounceTimer = null
    }
    captureCurrentBounds()
    const tempPath = `${filePath}.tmp.${process.pid}.${Date.now()}`
    try {
      mkdirSync(dirname(filePath), { recursive: true })
      writeFileSync(tempPath, JSON.stringify(latestState, null, 2), 'utf8')
      renameSync(tempPath, filePath)
    } catch {
      try {
        rmSync(tempPath, { force: true })
      } catch {
        // Ignore temp cleanup failure
      }
    }
  }

  win.on('resize', scheduleSave)
  win.on('move', scheduleSave)
  win.on('maximize', scheduleSave)
  win.on('unmaximize', scheduleSave)
  win.on('close', flushSync)

  return {
    flushSync,
    dispose() {
      disposed = true
      if (debounceTimer) {
        clearTimeout(debounceTimer)
        debounceTimer = null
      }
      if (!win.isDestroyed()) {
        win.off('resize', scheduleSave)
        win.off('move', scheduleSave)
        win.off('maximize', scheduleSave)
        win.off('unmaximize', scheduleSave)
        win.off('close', flushSync)
      }
    },
  }
}
