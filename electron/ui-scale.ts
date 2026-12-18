import type { BrowserWindow } from 'electron'
import {
  clampUiScaleForWidth,
  normalizeUiScale,
  uiScaleToZoomFactor,
} from '../src/lib/ui-scale'

const requestedScaleByWindow = new WeakMap<BrowserWindow, number>()
const wiredWindows = new WeakSet<BrowserWindow>()

function readScaleFromSettings(settings: unknown): number {
  if (!settings || typeof settings !== 'object') return normalizeUiScale(undefined)
  const appearance = (settings as { appearance?: unknown }).appearance
  if (!appearance || typeof appearance !== 'object') return normalizeUiScale(undefined)
  return normalizeUiScale((appearance as { uiScale?: unknown }).uiScale)
}

/**
 * 应用界面缩放到指定窗口：请求档位归一化后，按窗口内容宽度动态钳制，
 * 通过 webContents.setZoomFactor 生效（R24 W5）。
 */
export function applyUiScaleToWindow(
  win: BrowserWindow | null | undefined,
  requested: number,
): number {
  const normalized = normalizeUiScale(requested)
  if (!win || win.isDestroyed()) return normalized
  requestedScaleByWindow.set(win, normalized)
  let contentWidth = 0
  try {
    contentWidth = win.getContentBounds().width
  } catch {
    contentWidth = 0
  }
  const effective = clampUiScaleForWidth(normalized, contentWidth)
  try {
    win.webContents.setZoomFactor(uiScaleToZoomFactor(effective))
  } catch {
    // 窗口销毁或 webContents 不可用时忽略
  }
  return effective
}

/**
 * 主窗口创建时安装缩放：立即应用一次，并在加载完成与窗口尺寸变化时重新钳制，
 * 确保 1180×760 最小窗口下不出现横向溢出。
 */
export function installWindowUiScale(win: BrowserWindow, storedSettings: unknown): void {
  if (!win || win.isDestroyed()) return
  const initial = readScaleFromSettings(storedSettings)
  requestedScaleByWindow.set(win, initial)
  const reapply = () => {
    if (win.isDestroyed()) return
    const requested = requestedScaleByWindow.get(win) ?? initial
    applyUiScaleToWindow(win, requested)
  }
  applyUiScaleToWindow(win, initial)
  if (wiredWindows.has(win)) return
  wiredWindows.add(win)
  try {
    win.webContents.on('dom-ready', reapply)
    win.webContents.on('did-finish-load', reapply)
  } catch {
    // 忽略事件绑定失败
  }
  win.on('resize', reapply)
  win.on('maximize', reapply)
  win.on('unmaximize', reapply)
  win.on('enter-full-screen', reapply)
  win.on('leave-full-screen', reapply)
}

/** 设置变更时更新窗口缩放（保持当前窗口尺寸仍可用的最高档）。 */
export function updateWindowUiScale(
  win: BrowserWindow | null | undefined,
  requested: unknown,
): number {
  return applyUiScaleToWindow(win, normalizeUiScale(requested))
}
