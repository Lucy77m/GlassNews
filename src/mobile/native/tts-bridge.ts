import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'

export type MobileTtsEventKind = 'start' | 'done' | 'error' | 'focusLost'

export interface MobileTtsEvent {
  type: MobileTtsEventKind
  utteranceId?: string
  message?: string
}

export interface MobileTtsSpeakOptions {
  text: string
  rate?: number
  lang?: string
  utteranceId?: string
}

export interface GlassNewsTtsPluginInterface {
  isAvailable(): Promise<{ available: boolean }>
  speak(options: MobileTtsSpeakOptions): Promise<{ utteranceId: string }>
  stop(): Promise<void>
  addListener(
    eventName: 'ttsEvent',
    listenerFunc: (event: MobileTtsEvent) => void,
  ): Promise<PluginListenerHandle>
}

const GlassNewsTts = registerPlugin<GlassNewsTtsPluginInterface>('GlassNewsTts')

export type MobileTtsBackend = 'android-tts' | 'web-speech' | 'unavailable'

export interface MobileTtsBridge {
  readonly backend: MobileTtsBackend
  isAvailable(): Promise<boolean>
  speak(options: MobileTtsSpeakOptions): Promise<{ utteranceId: string }>
  stop(): Promise<void>
  subscribe(listener: (event: MobileTtsEvent) => void): () => void
}

function clampTtsRate(rate?: number): number {
  const n = Number(rate ?? 1)
  if (!Number.isFinite(n)) return 1
  return Math.min(2.0, Math.max(0.8, Math.round(n * 100) / 100))
}

function createUtteranceId(): string {
  return `utt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

export interface CreateMobileTtsBridgeOptions {
  isNative?: boolean
  plugin?: GlassNewsTtsPluginInterface
}

/**
 * Native Android TTS (TextToSpeech + AudioManager audio focus) with Web SpeechSynthesis fallback.
 * Honestly reports `unavailable` when neither Android TTS nor browser SpeechSynthesis is available.
 */
export function createMobileTtsBridge(options: CreateMobileTtsBridgeOptions = {}): MobileTtsBridge {
  const native = options.isNative ?? Capacitor.isNativePlatform()
  const useNative = native && (options.plugin !== undefined || Capacitor.isPluginAvailable('GlassNewsTts'))
  const plugin = options.plugin ?? GlassNewsTts

  if (useNative) {
    return {
      backend: 'android-tts',
      async isAvailable(): Promise<boolean> {
        try {
          const res = await plugin.isAvailable()
          return Boolean(res?.available)
        } catch {
          return false
        }
      },
      async speak(opts: MobileTtsSpeakOptions): Promise<{ utteranceId: string }> {
        const utteranceId = opts.utteranceId || createUtteranceId()
        const res = await plugin.speak({
          text: opts.text,
          rate: clampTtsRate(opts.rate),
          lang: opts.lang || 'zh-CN',
          utteranceId,
        })
        return { utteranceId: res?.utteranceId || utteranceId }
      },
      async stop(): Promise<void> {
        await plugin.stop()
      },
      subscribe(listener: (event: MobileTtsEvent) => void): () => void {
        let disposed = false
        let removeFn: (() => Promise<void>) | null = null
        void plugin.addListener('ttsEvent', listener).then((handle) => {
          if (disposed) {
            void handle.remove()
          } else {
            removeFn = () => handle.remove()
          }
        })
        return () => {
          disposed = true
          if (removeFn) void removeFn()
        }
      },
    }
  }

  const hasWebSpeech =
    typeof window !== 'undefined' &&
    typeof window.speechSynthesis !== 'undefined' &&
    typeof window.SpeechSynthesisUtterance === 'function'

  if (!hasWebSpeech) {
    return {
      backend: 'unavailable',
      async isAvailable(): Promise<boolean> {
        return false
      },
      async speak(): Promise<{ utteranceId: string }> {
        throw new Error('Text-to-speech (TTS) is not supported in this environment')
      },
      async stop(): Promise<void> {
        // no-op
      },
      subscribe(): () => void {
        return () => {}
      },
    }
  }

  const listeners = new Set<(event: MobileTtsEvent) => void>()
  const emit = (event: MobileTtsEvent) => {
    for (const fn of listeners) {
      try {
        fn(event)
      } catch {
        // Isolate listener failures
      }
    }
  }

  return {
    backend: 'web-speech',
    async isAvailable(): Promise<boolean> {
      return true
    },
    async speak(opts: MobileTtsSpeakOptions): Promise<{ utteranceId: string }> {
      const utteranceId = opts.utteranceId || createUtteranceId()
      window.speechSynthesis.cancel()
      const utt = new window.SpeechSynthesisUtterance(opts.text)
      utt.rate = clampTtsRate(opts.rate)
      utt.lang = opts.lang || 'zh-CN'
      utt.onstart = () => emit({ type: 'start', utteranceId })
      utt.onend = () => emit({ type: 'done', utteranceId })
      utt.onerror = (ev) =>
        emit({
          type: 'error',
          utteranceId,
          message: typeof ev.error === 'string' ? ev.error : 'Speech synthesis error',
        })
      window.speechSynthesis.speak(utt)
      return { utteranceId }
    },
    async stop(): Promise<void> {
      window.speechSynthesis.cancel()
    },
    subscribe(listener: (event: MobileTtsEvent) => void): () => void {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
