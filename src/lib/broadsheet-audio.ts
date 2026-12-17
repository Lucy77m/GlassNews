import type {
  BroadsheetTtsEngine,
  BroadsheetTtsSettings,
  TtsSynthesizeRequest,
  TtsSynthesizeResult,
} from '../../src/contracts/r20'
import { getR20Bridge } from '../platform/r20-bridge'

export interface BroadsheetAudioSegment {
  id: string
  text: string
  label?: string
  href?: string
}

export type BroadsheetAudioState = 'idle' | 'playing' | 'paused' | 'stopped'

export interface BroadsheetAudioSnapshot {
  active: boolean
  state: BroadsheetAudioState
  engine: BroadsheetTtsEngine
  rate: number
  queueTitle: string
  segments: BroadsheetAudioSegment[]
  currentIndex: number
  total: number
  notice?: string
  error?: string
}

export interface SpeechHandlers {
  onStart?: () => void
  onEnd: () => void
  onError: (message: string) => void
}

export interface SpeechPort {
  speak(segment: BroadsheetAudioSegment, rate: number, handlers: SpeechHandlers): () => void
  cancel(): void
  pause?(): void
  resume?(): void
}

export interface AudioPlaybackHandlers {
  onEnd: () => void
  onError: (message: string) => void
}

export interface AudioPlaybackPort {
  play(audioBase64: string, mimeType: string, rate: number, handlers: AudioPlaybackHandlers): () => void
  stop(): void
  setRate?(rate: number): void
  pause?(): void
  resume?(): void
}

export type BroadsheetSynthesizePort = (request: TtsSynthesizeRequest) => Promise<TtsSynthesizeResult>

export interface BroadsheetAudioPorts {
  speech?: SpeechPort
  playback?: AudioPlaybackPort
  synthesize?: BroadsheetSynthesizePort
}

export const BROADSHEET_RATE_MIN = 0.8
export const BROADSHEET_RATE_MAX = 2

export function clampAudioRate(raw: unknown): number {
  const numeric = Number(raw)
  if (!Number.isFinite(numeric)) return 1
  return Math.min(BROADSHEET_RATE_MAX, Math.max(BROADSHEET_RATE_MIN, Math.round(numeric * 10) / 10))
}

export function detectSpeechLang(text: string): string {
  if (/[\u3040-\u30ff]/.test(text)) return 'ja-JP'
  if (/[\uac00-\ud7af]/.test(text)) return 'ko-KR'
  if (/[\u4e00-\u9fff]/.test(text)) return 'zh-CN'
  return 'en-US'
}

function createBrowserSpeechPort(): SpeechPort {
  return {
    speak(segment, rate, handlers) {
      try {
        if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
          handlers.onError('no_system_voice')
          return () => {}
        }
        const synth = window.speechSynthesis
        const voices = synth.getVoices?.() ?? []
        if (voices.length === 0) {
          handlers.onError('no_system_voice')
          return () => {}
        }
        const lang = detectSpeechLang(segment.text)
        const prefix = lang.split('-')[0].toLowerCase()
        const voice =
          voices.find((v) => v.lang?.toLowerCase() === lang.toLowerCase()) ??
          voices.find((v) => v.lang?.toLowerCase().startsWith(prefix))
        if (!voice) {
          handlers.onError('no_system_voice')
          return () => {}
        }
        const utterance = new SpeechSynthesisUtterance(segment.text)
        utterance.lang = voice.lang || lang
        utterance.voice = voice
        utterance.rate = clampAudioRate(rate)
        utterance.onstart = () => handlers.onStart?.()
        utterance.onend = () => handlers.onEnd()
        utterance.onerror = (event) => {
          const code = String((event as { error?: string })?.error ?? 'speech_error')
          handlers.onError(code === 'interrupted' || code === 'canceled' ? 'speech_canceled' : code)
        }
        synth.cancel()
        synth.speak(utterance)
        return () => {
          try {
            synth.cancel()
          } catch {
            // ignore cancel failure
          }
        }
      } catch {
        handlers.onError('no_system_voice')
        return () => {}
      }
    },
    cancel() {
      try {
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel()
      } catch {
        // ignore
      }
    },
    pause() {
      try {
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.pause()
      } catch {
        // ignore
      }
    },
    resume() {
      try {
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.resume()
      } catch {
        // ignore
      }
    },
  }
}

function createBrowserAudioPort(): AudioPlaybackPort {
  let audio: HTMLAudioElement | null = null
  return {
    play(audioBase64, mimeType, rate, handlers) {
      try {
        if (typeof Audio === 'undefined') {
          handlers.onError('audio_unavailable')
          return () => {}
        }
        const element = new Audio(`data:${mimeType || 'audio/mpeg'};base64,${audioBase64}`)
        element.playbackRate = clampAudioRate(rate)
        element.onended = () => handlers.onEnd()
        element.onerror = () => handlers.onError('audio_playback_failed')
        audio = element
        void element.play().catch(() => handlers.onError('audio_playback_blocked'))
        return () => {
          try {
            element.pause()
            element.src = ''
          } catch {
            // ignore
          }
          if (audio === element) audio = null
        }
      } catch {
        handlers.onError('audio_playback_failed')
        return () => {}
      }
    },
    stop() {
      if (!audio) return
      try {
        audio.pause()
        audio.src = ''
      } catch {
        // ignore
      }
      audio = null
    },
    setRate(rate) {
      if (audio) {
        try {
          audio.playbackRate = clampAudioRate(rate)
        } catch {
          // ignore
        }
      }
    },
    pause() {
      try {
        audio?.pause()
      } catch {
        // ignore
      }
    },
    resume() {
      try {
        void audio?.play()
      } catch {
        // ignore
      }
    },
  }
}

function createDefaultSynthesizePort(): BroadsheetSynthesizePort {
  return async (request) => {
    const bridge = getR20Bridge()
    if (!bridge) {
      return {
        ok: false,
        engine: request.engine ?? 'system',
        fallbackEngine: 'system',
        fallbackReason: 'bridge_unavailable',
        error: '主进程听读服务不可用，已回退系统本机语音', // i18n-exempt: bridge error surface mapped to i18n key in UI bar
      }
    }
    try {
      return await bridge.tts.synthesize(request)
    } catch (error) {
      return {
        ok: false,
        engine: request.engine ?? 'system',
        fallbackEngine: 'system',
        fallbackReason: 'bridge_error',
        error: error instanceof Error ? error.message : '主进程听读服务调用失败', // i18n-exempt: bridge error surface mapped to i18n key in UI bar
      }
    }
  }
}

export class BroadsheetAudioController {
  private readonly speech: SpeechPort
  private readonly playback: AudioPlaybackPort
  private readonly synthesize: BroadsheetSynthesizePort
  private listeners = new Set<(snapshot: BroadsheetAudioSnapshot) => void>()
  private snapshot: BroadsheetAudioSnapshot = {
    active: false,
    state: 'idle',
    engine: 'system',
    rate: 1,
    queueTitle: '',
    segments: [],
    currentIndex: -1,
    total: 0,
  }
  private cancelCurrent: (() => void) | null = null
  private token = 0

  constructor(ports: BroadsheetAudioPorts = {}) {
    this.speech = ports.speech ?? createBrowserSpeechPort()
    this.playback = ports.playback ?? createBrowserAudioPort()
    this.synthesize = ports.synthesize ?? createDefaultSynthesizePort()
  }

  subscribe(listener: (snapshot: BroadsheetAudioSnapshot) => void): () => void {
    this.listeners.add(listener)
    listener(this.getSnapshot())
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot(): BroadsheetAudioSnapshot {
    return this.snapshot
  }

  private emit(patch: Partial<BroadsheetAudioSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch }
    const snapshot = this.getSnapshot()
    for (const listener of this.listeners) listener(snapshot)
  }

  configure(settings: BroadsheetTtsSettings): void {
    const engine = settings.engine ?? 'system'
    const rate = clampAudioRate(settings.rate)
    this.playback.setRate?.(rate)
    this.emit({ engine, rate })
  }

  setRate(rawRate: number): void {
    const rate = clampAudioRate(rawRate)
    this.playback.setRate?.(rate)
    this.emit({ rate })
  }

  setEngine(engine: BroadsheetTtsEngine): void {
    this.emit({ engine })
  }

  /** Play a queue of segments starting from startIndex. Cross-view persistent. */
  playQueue(
    queueTitle: string,
    segments: BroadsheetAudioSegment[],
    startIndex = 0,
    options: { engine?: BroadsheetTtsEngine; rate?: number } = {},
  ): void {
    const clean = segments.filter((segment) => Boolean(segment.text?.trim()))
    if (clean.length === 0) return
    const index = Math.min(clean.length - 1, Math.max(0, Math.floor(startIndex)))
    const patch: Partial<BroadsheetAudioSnapshot> = {
      active: true,
      state: 'playing',
      queueTitle,
      segments: clean,
      total: clean.length,
      currentIndex: index,
      notice: undefined,
      error: undefined,
    }
    if (options.engine) patch.engine = options.engine
    if (options.rate !== undefined) patch.rate = clampAudioRate(options.rate)
    this.emit(patch)
    this.startCurrent()
  }

  private cancelPlayback(): void {
    try {
      this.cancelCurrent?.()
    } catch {
      // ignore
    }
    this.cancelCurrent = null
    this.speech.cancel()
    this.playback.stop()
  }

  private startCurrent(): void {
    const myToken = ++this.token
    this.cancelPlayback()
    const { segments, currentIndex, engine, rate } = this.snapshot
    const segment = segments[currentIndex]
    if (!segment) {
      this.finish()
      return
    }
    if (engine === 'system') {
      this.speakWithSystem(segment, rate, myToken, false)
      return
    }
    void this.synthesize({ text: segment.text, engine, rate })
      .then((result) => {
        if (myToken !== this.token) return
        if (result.ok && result.audioBase64) {
          this.cancelCurrent = this.playback.play(result.audioBase64, result.mimeType || 'audio/mpeg', rate, {
            onEnd: () => {
              if (myToken !== this.token) return
              this.advance(myToken)
            },
            onError: (message) => {
              if (myToken !== this.token) return
              this.emit({ state: 'paused', error: message })
            },
          })
          return
        }
        // 主进程明确降级标识 → 无缝回退系统本机语音并提示
        if (result.fallbackEngine === 'system' || result.fallbackReason || !result.ok) {
          const reason = result.fallbackReason || result.error || 'tts_unavailable'
          this.emit({ notice: `tts-fallback:${reason}`, error: result.ok ? undefined : result.error })
          this.speakWithSystem(segment, rate, myToken, true)
        }
      })
      .catch((error: unknown) => {
        if (myToken !== this.token) return
        const message = error instanceof Error ? error.message : 'tts_failed'
        this.emit({ notice: 'tts-fallback:error', error: message })
        this.speakWithSystem(segment, rate, myToken, true)
      })
  }

  private speakWithSystem(segment: BroadsheetAudioSegment, rate: number, myToken: number, fallback: boolean): void {
    this.cancelCurrent = this.speech.speak(segment, rate, {
      onEnd: () => {
        if (myToken !== this.token) return
        this.advance(myToken)
      },
      onError: (message) => {
        if (myToken !== this.token) return
        if (message === 'speech_canceled') return
        if (message === 'no_system_voice') {
          this.emit({
            state: 'paused',
            error: 'no_system_voice',
            notice: fallback ? this.snapshot.notice : 'system-voice-unavailable',
          })
          return
        }
        this.emit({ state: 'paused', error: message })
      },
    })
    if (fallback) {
      // keep existing notice; nothing else to do
    }
  }

  private advance(myToken: number): void {
    if (myToken !== this.token) return
    const nextIndex = this.snapshot.currentIndex + 1
    if (nextIndex >= this.snapshot.segments.length) {
      this.finish()
      return
    }
    this.emit({ currentIndex: nextIndex, state: 'playing' })
    this.startCurrent()
  }

  private finish(): void {
    this.token += 1
    this.cancelPlayback()
    this.emit({ active: false, state: 'stopped', currentIndex: -1 })
  }

  pause(): void {
    if (!this.snapshot.active || this.snapshot.state !== 'playing') return
    this.token += 1
    this.cancelCurrent?.()
    this.cancelCurrent = null
    this.emit({ state: 'paused' })
  }

  resume(): void {
    if (!this.snapshot.active) return
    if (this.snapshot.state === 'playing') return
    this.emit({ state: 'playing', error: undefined })
    this.startCurrent()
  }

  toggle(): void {
    if (!this.snapshot.active) return
    if (this.snapshot.state === 'playing') this.pause()
    else this.resume()
  }

  next(): void {
    if (!this.snapshot.active) return
    const nextIndex = Math.min(this.snapshot.segments.length - 1, this.snapshot.currentIndex + 1)
    this.emit({ currentIndex: nextIndex, state: 'playing' })
    this.startCurrent()
  }

  previous(): void {
    if (!this.snapshot.active) return
    const prevIndex = Math.max(0, this.snapshot.currentIndex - 1)
    this.emit({ currentIndex: prevIndex, state: 'playing' })
    this.startCurrent()
  }

  jumpTo(index: number): void {
    if (!this.snapshot.active) return
    const target = Math.min(this.snapshot.segments.length - 1, Math.max(0, Math.floor(index)))
    this.emit({ currentIndex: target, state: 'playing' })
    this.startCurrent()
  }

  stop(): void {
    this.token += 1
    this.cancelPlayback()
    this.emit({
      active: false,
      state: 'idle',
      queueTitle: '',
      segments: [],
      total: 0,
      currentIndex: -1,
      notice: undefined,
      error: undefined,
    })
  }
}

let sharedController: BroadsheetAudioController | null = null

export function getBroadsheetAudio(): BroadsheetAudioController {
  if (!sharedController) sharedController = new BroadsheetAudioController()
  return sharedController
}

export function resetBroadsheetAudioForTests(): void {
  sharedController?.stop()
  sharedController = null
}

/** 从正文 blocks 生成可朗读段落队列（跳过图片）。 */
export function segmentsFromArticleBlocks(
  blocks: Array<{ type: string; text?: string; items?: string[] }>,
  prefix = 'block',
): BroadsheetAudioSegment[] {
  const segments: BroadsheetAudioSegment[] = []
  blocks.forEach((block, index) => {
    if (block.type === 'image') return
    if (block.type === 'list' && Array.isArray(block.items)) {
      for (const [itemIndex, item] of block.items.entries()) {
        const text = String(item ?? '').trim()
        if (text) segments.push({ id: `${prefix}-${index}-${itemIndex}`, text })
      }
      return
    }
    const text = String(block.text ?? '').trim()
    if (text) segments.push({ id: `${prefix}-${index}`, text })
  })
  return segments
}
