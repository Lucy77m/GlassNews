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
): PersistedWindowState {
  const fallbackDisplay = primaryDisplay ?? displays[0] ?? {
    workArea: { x: 0, y: 0, width: 1920, height: 1080 },
  }
  const primaryArea = fallbackDisplay.workArea

  const rawWidth = isFiniteNumber(saved?.width) ? Math.round(saved.width) : DEFAULT_WINDOW_WIDTH
  const rawHeight = isFiniteNumber(saved?.height) ? Math.round(saved.height) : DEFAULT_WINDOW_HEIGHT
  const isMaximized = Boolean(saved?.isMaximized)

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
      const maxW = Math.max(MIN_WINDOW_WIDTH, targetArea.width)
      const maxH = Math.max(MIN_WINDOW_HEIGHT, targetArea.height)
      return {
        x: rawCandidate.x,
        y: rawCandidate.y,
        width: Math.max(MIN_WINDOW_WIDTH, Math.min(rawWidth, maxW)),
        height: Math.max(MIN_WINDOW_HEIGHT, Math.min(rawHeight, maxH)),
        isMaximized,
      }
    }
  }

  // Safe centered fallback on primary display
  const maxW = Math.max(MIN_WINDOW_WIDTH, primaryArea.width)
  const maxH = Math.max(MIN_WINDOW_HEIGHT, primaryArea.height)
  const width = Math.max(MIN_WINDOW_WIDTH, Math.min(rawWidth, maxW))
  const height = Math.max(MIN_WINDOW_HEIGHT, Math.min(rawHeight, maxH))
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
  let latestState: PersistedWindowState = { ...initialState }
  let debounceTimer: ReturnType<typeof setTimeout> | null = null
  let disposed = false

  const captureCurrentBounds = () => {
    if (win.isDestroyed()) return
    const maximized = win.isMaximized() || win.isFullScreen()
    if (!maximized && !win.isMinimized()) {
      const bounds = win.getNormalBounds()
      if (bounds.width >= MIN_WINDOW_WIDTH && bounds.height >= MIN_WINDOW_HEIGHT) {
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
