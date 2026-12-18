import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'

/**
 * Stage A3 D7 — Zero-third-party Android foreground media service bridge.
 * Uses native `MediaSession` + `Notification.MediaStyle` on Android; graceful no-op on Web preview.
 * The native side only runs while TTS/podcast playback is active and stops itself immediately on
 * stop/finish (`stopForeground(STOP_FOREGROUND_REMOVE)` + `stopSelf()`), never resident in background.
 */

export type MobileMediaActionKind = 'play' | 'pause' | 'prev' | 'next' | 'stop'

export interface MobileMediaPlaybackState {
  title: string
  /** Album / subtitle shown on the lock screen notification. */
  subtitle?: string
  playing: boolean
  positionSec: number
  durationSec: number
  rate: number
  /** TTS vs podcast (affects Prev/Next button labeling only). */
  kind: 'article' | 'podcast'
}

export interface GlassNewsMediaPluginInterface {
  updateState(state: MobileMediaPlaybackState): Promise<void>
  stop(): Promise<void>
  addListener(
    eventName: 'mediaAction',
    listenerFunc: (event: { action: MobileMediaActionKind }) => void,
  ): Promise<PluginListenerHandle>
}

const GlassNewsMedia = registerPlugin<GlassNewsMediaPluginInterface>('GlassNewsMedia')

export type MobileMediaServiceBackend = 'android-media' | 'web' | 'unavailable'

export interface MobileMediaServiceBridge {
  readonly backend: MobileMediaServiceBackend
  updateState(state: MobileMediaPlaybackState): Promise<void>
  stop(): Promise<void>
  subscribe(listener: (action: MobileMediaActionKind) => void): () => void
}

export interface CreateMobileMediaServiceOptions {
  isNative?: boolean
  plugin?: GlassNewsMediaPluginInterface
}

function isMediaActionKind(value: unknown): value is MobileMediaActionKind {
  return value === 'play' || value === 'pause' || value === 'prev' || value === 'next' || value === 'stop'
}

/**
 * Create the media-service bridge. Native Android path drives the foreground MediaSession;
 * Web preview delegates honestly to `navigator.mediaSession` when present, else remains a no-op.
 */
export function createMobileMediaServiceBridge(
  options: CreateMobileMediaServiceOptions = {},
): MobileMediaServiceBridge {
  const native = options.isNative ?? Capacitor.isNativePlatform()
  const useNative = native && (options.plugin !== undefined || Capacitor.isPluginAvailable('GlassNewsMedia'))
  const plugin = options.plugin ?? GlassNewsMedia

  if (useNative) {
    return {
      backend: 'android-media',
      async updateState(state: MobileMediaPlaybackState): Promise<void> {
        try {
          await plugin.updateState(state)
        } catch {
          // Ignore transient foreground service failures; audio playback continues in-app.
        }
      },
      async stop(): Promise<void> {
        try {
          await plugin.stop()
        } catch {
          // no-op
        }
      },
      subscribe(listener: (action: MobileMediaActionKind) => void): () => void {
        let disposed = false
        let removeFn: (() => Promise<void>) | null = null
        void plugin
          .addListener('mediaAction', (event) => {
            if (event && isMediaActionKind(event.action)) listener(event.action)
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

  const hasMediaSession =
    typeof navigator !== 'undefined' && 'mediaSession' in navigator && Boolean(navigator.mediaSession)

  if (!hasMediaSession) {
    return {
      backend: 'unavailable',
      async updateState(): Promise<void> {
        // no-op
      },
      async stop(): Promise<void> {
        // no-op
      },
      subscribe(): () => void {
        return () => {}
      },
    }
  }

  return {
    backend: 'web',
    async updateState(state: MobileMediaPlaybackState): Promise<void> {
      try {
        navigator.mediaSession.playbackState = state.playing ? 'playing' : 'paused'
        if (typeof MediaMetadata !== 'undefined' && state.title) {
          navigator.mediaSession.metadata = new MediaMetadata({
            title: state.title,
            album: state.subtitle ?? (state.kind === 'podcast' ? 'GlassNews Podcast' : 'GlassNews TTS'),
          })
        }
      } catch {
        // Ignore mediaSession limitation
      }
    },
    async stop(): Promise<void> {
      try {
        navigator.mediaSession.playbackState = 'none'
      } catch {
        // no-op
      }
    },
    subscribe(): () => void {
      // Web preview action handlers are managed by the audio controller directly.
      return () => {}
    },
  }
}
