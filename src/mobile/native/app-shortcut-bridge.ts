import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'

/**
 * Stage A3 D7 — Zero-permission Android App Shortcuts bridge.
 * Consumes cold/warm launch shortcut intents (`front-page` / `rumor-desk` / `search` / `library`).
 * Strictly whitelisted internal action IDs — no arbitrary external URL injection surface.
 */

export type MobileShortcutActionId = 'front-page' | 'rumor-desk' | 'search' | 'library'

export const MOBILE_SHORTCUT_ACTIONS: readonly MobileShortcutActionId[] = [
  'front-page',
  'rumor-desk',
  'search',
  'library',
]

export type MobileFeedbackStatus = 'opened' | 'copy_failed' | 'open_failed'

export interface GlassNewsAppShortcutsPluginInterface {
  /** Copies fixed safe metadata, then asks Android for a browser. No arguments. */
  reportFeedback?(): Promise<{ status: MobileFeedbackStatus }>
  /** Android 15+ only: paint the top status inset and set matching system glyphs. */
  setPaperStatusBar?(options: { color: string }): Promise<{ applied: boolean }>
  feedback?(options: { kind: string }): Promise<void>
  /** Returns and clears the pending shortcut action (cold-start consumed once). */
  consumePendingAction(): Promise<{ action: string | null }>
  addListener(
    eventName: 'shortcutAction',
    listenerFunc: (event: { action: string | null }) => void,
  ): Promise<PluginListenerHandle>
}

export const GlassNewsAppShortcuts = registerPlugin<GlassNewsAppShortcutsPluginInterface>('GlassNewsAppShortcuts')

export type MobileAppShortcutBackend = 'android-shortcuts' | 'unavailable'

export interface MobileAppShortcutBridge {
  readonly backend: MobileAppShortcutBackend
  /** Consume any pending (cold-start) shortcut action, validating against the whitelist. */
  consumePendingAction(): Promise<MobileShortcutActionId | null>
  subscribe(listener: (action: MobileShortcutActionId) => void): () => void
}

export function isMobileShortcutActionId(value: unknown): value is MobileShortcutActionId {
  return typeof value === 'string' && (MOBILE_SHORTCUT_ACTIONS as readonly string[]).includes(value)
}

export interface CreateMobileAppShortcutOptions {
  isNative?: boolean
  plugin?: GlassNewsAppShortcutsPluginInterface
}

export function createMobileAppShortcutBridge(
  options: CreateMobileAppShortcutOptions = {},
): MobileAppShortcutBridge {
  const native = options.isNative ?? Capacitor.isNativePlatform()
  const useNative =
    native && (options.plugin !== undefined || Capacitor.isPluginAvailable('GlassNewsAppShortcuts'))
  const plugin = options.plugin ?? GlassNewsAppShortcuts

  if (!useNative) {
    return {
      backend: 'unavailable',
      async consumePendingAction(): Promise<MobileShortcutActionId | null> {
        return null
      },
      subscribe(): () => void {
        return () => {}
      },
    }
  }

  return {
    backend: 'android-shortcuts',
    async consumePendingAction(): Promise<MobileShortcutActionId | null> {
      try {
        const res = await plugin.consumePendingAction()
        return isMobileShortcutActionId(res?.action) ? res.action : null
      } catch {
        return null
      }
    },
    subscribe(listener: (action: MobileShortcutActionId) => void): () => void {
      let disposed = false
      let removeFn: (() => Promise<void>) | null = null
      void plugin
        .addListener('shortcutAction', (event) => {
          if (event && isMobileShortcutActionId(event.action)) listener(event.action)
        })
        .then((handle) => {
          if (disposed) void handle.remove()
          else removeFn = () => handle.remove()
        })
      return () => {
        disposed = true
        if (removeFn) void removeFn()
      }
    },
  }
}
