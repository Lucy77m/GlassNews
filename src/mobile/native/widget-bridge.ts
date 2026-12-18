import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'

/**
 * Stage A4 — Zero-permission front-page widget bridge.
 * Pushes the R17 front-page Top 3 snapshot to the native Android AppWidgetProvider and
 * consumes whitelisted topic-click launch intents (`widgetTopic`).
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
  consumePendingTopic?(): Promise<{ topicId: string | null }>
  addListener?(
    eventName: 'widgetTopic',
    listenerFunc: (event: { topicId: string | null }) => void,
  ): Promise<PluginListenerHandle>
}

const GlassNewsWidget = registerPlugin<GlassNewsWidgetPluginInterface>('GlassNewsWidget')

export type MobileWidgetBackend = 'android-widget' | 'unavailable'

export interface MobileWidgetBridge {
  readonly backend: MobileWidgetBackend
  updateSnapshot(snapshot: MobileWidgetSnapshot): Promise<boolean>
  consumePendingTopic(): Promise<string | null>
  subscribe(listener: (topicId: string) => void): () => void
}

const MOBILE_WIDGET_TOPIC_PATTERN = /^[A-Za-z0-9._:-]{1,120}$/

export function isMobileWidgetTopicId(value: unknown): value is string {
  return typeof value === 'string' && MOBILE_WIDGET_TOPIC_PATTERN.test(value.trim())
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
      async consumePendingTopic(): Promise<string | null> {
        return null
      },
      subscribe(): () => void {
        return () => {}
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
    async consumePendingTopic(): Promise<string | null> {
      if (typeof plugin.consumePendingTopic !== 'function') return null
      try {
        const res = await plugin.consumePendingTopic()
        return isMobileWidgetTopicId(res?.topicId) ? res.topicId.trim() : null
      } catch {
        return null
      }
    },
    subscribe(listener: (topicId: string) => void): () => void {
      if (typeof plugin.addListener !== 'function') return () => {}
      let disposed = false
      let removeFn: (() => Promise<void>) | null = null
      void plugin
        .addListener!('widgetTopic', (event) => {
          if (event && isMobileWidgetTopicId(event.topicId)) listener(event.topicId.trim())
        })
        .then((handle) => {
          if (disposed) void handle.remove()
          else removeFn = () => handle.remove()
        })
        .catch(() => {})
      return () => {
        disposed = true
        if (removeFn) void removeFn()
      }
    },
  }
}
