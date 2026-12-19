import { createBrowserPlatformAdapter } from './browser-adapter'
import { createElectronPlatformAdapter } from './electron-adapter'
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
export { createBrowserPlatformAdapter, type BrowserPlatformOptions } from './browser-adapter'
export { createElectronPlatformAdapter } from './electron-adapter'

let activeAdapter: PlatformAdapter | null = null

export function getPlatformAdapter(): PlatformAdapter {
  if (activeAdapter) return activeAdapter
  const desktopApi =
    typeof window !== 'undefined'
      ? (window as Window & { glassNewsDesktop?: GlassNewsDesktopBridge }).glassNewsDesktop
      : undefined
  const resolved = desktopApi
    ? createElectronPlatformAdapter(desktopApi)
    : createBrowserPlatformAdapter()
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
}

export function getDesktopLanTransferBridge(): LanTransferBridge | undefined {
  if (typeof window === 'undefined') return undefined
  return (window as Window & { glassNewsDesktop?: { lanTransfer?: LanTransferBridge } }).glassNewsDesktop?.lanTransfer
}
