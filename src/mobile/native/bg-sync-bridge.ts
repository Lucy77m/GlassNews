import { Capacitor, registerPlugin } from '@capacitor/core'

/**
 * Stage A4 — Native background sync probe bridge (API 26+ JobScheduler, no third-party runtime deps).
 * Only non-secret config JSON is handed to the native probe; inbox items are validated on the JS side.
 */

export interface MobileBgSyncConfigUpload {
  configJson: string
}

export interface GlassNewsBgSyncPluginInterface {
  saveConfig(options: MobileBgSyncConfigUpload): Promise<void>
  consumeInbox(): Promise<{ itemsJson: string }>
  ackInbox?(options: { ids: string[] }): Promise<void>
  ensureNotificationPermission(): Promise<{ granted: boolean }>
}

const GlassNewsBgSync = registerPlugin<GlassNewsBgSyncPluginInterface>('GlassNewsBgSync')

export type MobileBgSyncBackend = 'android-job-scheduler' | 'unavailable'

export interface MobileBgSyncBridge {
  readonly backend: MobileBgSyncBackend
  saveConfig(configJson: string): Promise<boolean>
  consumeInbox(): Promise<string>
  ackInbox?(ids: string[]): Promise<boolean>
  ensureNotificationPermission(): Promise<boolean>
}

export interface CreateMobileBgSyncBridgeOptions {
  isNative?: boolean
  plugin?: GlassNewsBgSyncPluginInterface
}

export function createMobileBgSyncBridge(options: CreateMobileBgSyncBridgeOptions = {}): MobileBgSyncBridge {
  const native = options.isNative ?? Capacitor.isNativePlatform()
  const useNative = native && (options.plugin !== undefined || Capacitor.isPluginAvailable('GlassNewsBgSync'))
  const plugin = options.plugin ?? GlassNewsBgSync

  if (!useNative) {
    return {
      backend: 'unavailable',
      async saveConfig(): Promise<boolean> {
        return false
      },
      async consumeInbox(): Promise<string> {
        return ''
      },
      async ensureNotificationPermission(): Promise<boolean> {
        return false
      },
    }
  }

  return {
    backend: 'android-job-scheduler',
    async saveConfig(configJson: string): Promise<boolean> {
      try {
        await plugin.saveConfig({ configJson })
        return true
      } catch {
        return false
      }
    },
    async consumeInbox(): Promise<string> {
      try {
        const res = await plugin.consumeInbox()
        return typeof res?.itemsJson === 'string' ? res.itemsJson : ''
      } catch {
        return ''
      }
    },
    async ackInbox(ids: string[]): Promise<boolean> {
      try {
        if (!plugin.ackInbox) return false
        await plugin.ackInbox({ ids })
        return true
      } catch {
        return false
      }
    },
    async ensureNotificationPermission(): Promise<boolean> {
      try {
        const res = await plugin.ensureNotificationPermission()
        return Boolean(res?.granted)
      } catch {
        return false
      }
    },
  }
}
