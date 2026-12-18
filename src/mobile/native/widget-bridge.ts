import { Capacitor, registerPlugin } from '@capacitor/core'

/**
 * Stage A4 — Zero-permission front-page widget bridge.
 * Pushes the R17 front-page Top 3 snapshot to the native Android AppWidgetProvider.
 */

export interface MobileWidgetStory {
  topicId: string
  headline: string
  category?: string
  heatIndex?: number
  sourceCount?: number
}

export interface MobileWidgetSnapshot {
  generatedAt: string
  stories: MobileWidgetStory[]
}

export interface GlassNewsWidgetPluginInterface {
  updateSnapshot(options: { snapshotJson: string }): Promise<void>
}

const GlassNewsWidget = registerPlugin<GlassNewsWidgetPluginInterface>('GlassNewsWidget')

export type MobileWidgetBackend = 'android-widget' | 'unavailable'

export interface MobileWidgetBridge {
  readonly backend: MobileWidgetBackend
  updateSnapshot(snapshot: MobileWidgetSnapshot): Promise<boolean>
}

export interface CreateMobileWidgetBridgeOptions {
  isNative?: boolean
  plugin?: GlassNewsWidgetPluginInterface
}

export function createMobileWidgetBridge(options: CreateMobileWidgetBridgeOptions = {}): MobileWidgetBridge {
  const native = options.isNative ?? Capacitor.isNativePlatform()
  const useNative = native && (options.plugin !== undefined || Capacitor.isPluginAvailable('GlassNewsWidget'))
  const plugin = options.plugin ?? GlassNewsWidget

  if (!useNative) {
    return {
      backend: 'unavailable',
      async updateSnapshot(): Promise<boolean> {
        return false
      },
    }
  }

  return {
    backend: 'android-widget',
    async updateSnapshot(snapshot: MobileWidgetSnapshot): Promise<boolean> {
      try {
        await plugin.updateSnapshot({ snapshotJson: JSON.stringify(snapshot) })
        return true
      } catch {
        return false
      }
    },
  }
}
