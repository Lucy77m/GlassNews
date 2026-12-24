import type { GlassNewsDesktopBridge } from './types'

let activeDesktopBridge: GlassNewsDesktopBridge | null = null

/**
 * Registers the active desktop bridge (used by `createTauriPlatformAdapter`).
 * Pass `null` to clear during adapter resets/tests.
 */
export function setActiveDesktopBridge(bridge: GlassNewsDesktopBridge | null): void {
  activeDesktopBridge = bridge
}

/**
 * Unified desktop bridge lookup across Tauri v2 and Electron.
 * Prefers the active registered desktop bridge, falling back to Electron's
 * `window.glassNewsDesktop` preload global unchanged.
 */
export function getDesktopBridge(): GlassNewsDesktopBridge | undefined {
  if (activeDesktopBridge) return activeDesktopBridge
  if (typeof window === 'undefined') return undefined
  return (window as Window & { glassNewsDesktop?: GlassNewsDesktopBridge }).glassNewsDesktop
}
