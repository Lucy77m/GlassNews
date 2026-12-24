import { createBrowserPlatformAdapter } from './browser-adapter'
import { getDesktopBridge, setActiveDesktopBridge } from './desktop-bridge'
import { createElectronPlatformAdapter } from './electron-adapter'
import { createTauriPlatformAdapter } from './tauri-adapter'
import type { GlassNewsDesktopBridge, PlatformAdapter } from './types'
import type { LanTransferBridge } from '@/contracts/lan-transfer'

export type {
  GlassNewsDesktopBridge,
  PlatformAdapter,
  PlatformCapabilities,
  PlatformCredentialSummary,
  PlatformRuntime,
  PlatformStorageBackend,
} from './types'
export { isDesktopRuntime, isNativeDesktopStorage } from './types'
export { createBrowserPlatformAdapter, type BrowserPlatformOptions } from './browser-adapter'
export { createElectronPlatformAdapter } from './electron-adapter'
export { createTauriPlatformAdapter } from './tauri-adapter'
export { getDesktopBridge, setActiveDesktopBridge } from './desktop-bridge'

let activeAdapter: PlatformAdapter | null = null

function isTauriEnvironment(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

export function getPlatformAdapter(): PlatformAdapter {
  if (activeAdapter) return activeAdapter
  const resolved: PlatformAdapter = isTauriEnvironment()
    ? createTauriPlatformAdapter()
    : (() => {
        const desktopApi =
          typeof window !== 'undefined'
            ? (window as Window & { glassNewsDesktop?: GlassNewsDesktopBridge }).glassNewsDesktop
            : undefined
        return desktopApi
          ? createElectronPlatformAdapter(desktopApi)
          : createBrowserPlatformAdapter()
      })()
  if (typeof window !== 'undefined') {
    activeAdapter = resolved
  }
  return resolved
}

export function setPlatformAdapter(adapter: PlatformAdapter): void {
  activeAdapter = adapter
}

export function resetPlatformAdapter(): void {
  activeAdapter = null
  setActiveDesktopBridge(null)
}

export function getDesktopLanTransferBridge(): LanTransferBridge | undefined {
  return getDesktopBridge()?.lanTransfer
}
