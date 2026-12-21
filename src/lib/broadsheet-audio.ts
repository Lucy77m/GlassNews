import type {
  BroadsheetTtsEngine,
  BroadsheetTtsSettings,
  TtsSynthesizeRequest,
  TtsSynthesizeResult,
} from '../../src/contracts/r20'
import { getR20Bridge } from '../platform/r20-bridge'
import { getR21Bridge } from '../platform/r21-bridge'

export interface BroadsheetAudioSegment {
  id: string
  text: string
  label?: string
  href?: string
}

export type BroadsheetAudioState = 'idle' | 'playing' | 'paused' | 'stopped'

/** 睡眠定时：关闭 / 15 / 30 / 60 分钟 / 本篇结束。 */
export type BroadsheetSleepMode = 'off' | '15' | '30' | '60' | 'end'
export const BROADSHEET_SLEEP_MODES: readonly BroadsheetSleepMode[] = ['off', '15', '30', '60', 'end']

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
  /** R21：`tts` 为正文/晨报语音合成队列；`podcast` 为 RSS 播客音频直通流。 */
  kind: 'tts' | 'podcast'
  audioUrl?: string
  positionSec: number
  durationSec: number
  sleepTimerMode?: BroadsheetSleepMode
  /** 定时到点的本地时间戳（毫秒）；`off` 与 `end` 为 `null`。 */
  sleepTimerEndsAt?: number | null
}

export interface PodcastPlaybackHandlers {
  onTime: (positionSec: number, durationSec: number) => void
  onEnd: () => void
  onError: (message: string) => void
}

export interface PodcastPlaybackPort {
  play(url: string, rate: number, startSec: number, handlers: PodcastPlaybackHandlers): () => void
  pause(): void
  resume(): void
  seek(sec: number): void
  setRate(rate: number): void
  stop(): void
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
  /** R29：播放前预检是否存在可用系统声线；缺省视为未提供预检能力。 */
  hasVoice?(text: string): boolean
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
  podcast?: PodcastPlaybackPort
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

function pickSpeechVoice<T extends { lang?: string }>(voices: readonly T[], text: string): T | undefined {
  const lang = detectSpeechLang(text)
  const prefix = lang.split('-')[0].toLowerCase()
  return voices.find((v) => v.lang?.toLowerCase() === lang.toLowerCase()) ??
    voices.find((v) => v.lang?.toLowerCase().startsWith(prefix))
}

function createBrowserSpeechPort(): SpeechPort {
  const readVoices = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return []
    try {
      return window.speechSynthesis.getVoices?.() ?? []
    } catch {
      return []
    }
  }
  return {
    hasVoice(text) {
      return Boolean(pickSpeechVoice(readVoices(), text))
    },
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
        const voice = pickSpeechVoice(voices, segment.text)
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

import { inSafeMode } from '@/platform/stability'
export class BroadsheetAudioController {
  private readonly speech: SpeechPort
  private readonly playback: AudioPlaybackPort
  private readonly synthesize: BroadsheetSynthesizePort
  private readonly podcast: PodcastPlaybackPort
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
    kind: 'tts',
    positionSec: 0,
    durationSec: 0,
  }
  private cancelCurrent: (() => void) | null = null
  private token = 0
  private lastPodcastSaveAt = 0
  private sleepHandle: ReturnType<typeof setTimeout> | null = null

  constructor(ports: BroadsheetAudioPorts = {}) {
    this.speech = ports.speech ?? createBrowserSpeechPort()
    this.playback = ports.playback ?? createBrowserAudioPort()
    this.synthesize = ports.synthesize ?? createDefaultSynthesizePort()
    this.podcast = ports.podcast ?? createBrowserPodcastPort()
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
    if (this.snapshot.kind === 'podcast') this.podcast.setRate(rate)
    this.emit({ rate })
  }

  setEngine(engine: BroadsheetTtsEngine): void {
    this.emit({ engine })
  }

  private clearSleepHandle(): void {
    if (this.sleepHandle !== null) {
      clearTimeout(this.sleepHandle)
      this.sleepHandle = null
    }
  }

  /** 设置睡眠定时；定时到点暂停播放并复位为关闭，句柄始终可清理。 */
  setSleepTimer(mode: BroadsheetSleepMode): void {
    const next = (BROADSHEET_SLEEP_MODES as readonly string[]).includes(mode) ? mode : 'off'
    this.clearSleepHandle()
    if (next === 'off') {
      this.emit({ sleepTimerMode: 'off', sleepTimerEndsAt: null })
      return
    }
    if (next === 'end') {
      this.emit({ sleepTimerMode: 'end', sleepTimerEndsAt: null })
      return
    }
    const minutes = Number(next)
    const endsAt = Date.now() + minutes * 60_000
    this.sleepHandle = setTimeout(() => {
      this.sleepHandle = null
      this.emit({ sleepTimerMode: 'off', sleepTimerEndsAt: null })
      if (this.snapshot.active && this.snapshot.state === 'playing') this.pause()
    }, minutes * 60_000)
    this.emit({ sleepTimerMode: next, sleepTimerEndsAt: endsAt })
  }

  /** 待播队列：上下移动某段，当前播放段保持不变。 */
  moveSegment(index: number, direction: -1 | 1): boolean {
    if (this.snapshot.kind !== 'tts' || !this.snapshot.active) return false
    const { segments, currentIndex } = this.snapshot
    const target = index + direction
    if (!Number.isInteger(index) || index < 0 || index >= segments.length) return false
    if (target < 0 || target >= segments.length) return false
    const next = [...segments]
    const [moved] = next.splice(index, 1)
    next.splice(target, 0, moved)
    let nextIndex = currentIndex
    if (currentIndex === index) nextIndex = target
    else if (currentIndex === target) nextIndex = index
    this.emit({ segments: next, currentIndex: nextIndex })
    return true
  }

  /** 待播队列：移除某段；移除当前段时继续/保持下一段，清空后停止。 */
  removeSegment(index: number): boolean {
    if (this.snapshot.kind !== 'tts' || !this.snapshot.active) return false
    const { segments, currentIndex, state } = this.snapshot
    if (!Number.isInteger(index) || index < 0 || index >= segments.length) return false
    const next = segments.filter((_, i) => i !== index)
    if (next.length === 0) {
      this.stop()
      return true
    }
    let nextIndex = currentIndex
    if (index < currentIndex) nextIndex = currentIndex - 1
    else if (index === currentIndex) nextIndex = Math.min(currentIndex, next.length - 1)
    const removedCurrent = index === currentIndex
    this.emit({ segments: next, total: next.length, currentIndex: nextIndex })
    if (removedCurrent && state === 'playing') this.startCurrent()
    return true
  }

  /** 待播队列：追加新段落到当前 TTS 队列尾部（不打断正在播放的段落）。 */
  enqueueSegments(segments: BroadsheetAudioSegment[]): boolean {
    if (this.snapshot.kind !== 'tts' || !this.snapshot.active) return false
    const clean = segments.filter((segment) => Boolean(segment.text?.trim()))
    if (clean.length === 0) return false
    const next = [...this.snapshot.segments, ...clean]
    this.emit({ segments: next, total: next.length })
    return true
  }

  /** 清空当前待播队列并停止播放。 */
  clearQueue(): boolean {
    if (!this.snapshot.active) return false
    this.stop()
    return true
  }

  /** 释放全部计时器与播放资源（测试/窗口销毁时调用，避免定时器泄漏）。 */
  dispose(): void {
    this.clearSleepHandle()
    this.stop()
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
    const nextEngine = patch.engine ?? this.snapshot.engine
    const firstSegment = clean[index]
    if (nextEngine === 'system' && firstSegment && this.speech.hasVoice && !this.speech.hasVoice(firstSegment.text)) {
      this.emit({
        ...patch,
        state: 'paused',
        error: 'no_system_voice',
        notice: 'system-voice-unavailable',
      })
      return
    }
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
    if (this.snapshot.kind === 'podcast') this.podcast.stop()
  }

  private savePodcastState(force = false): void {
    if (this.snapshot.kind !== 'podcast' || !this.snapshot.audioUrl) return
    const now = Date.now()
    if (!force && now - this.lastPodcastSaveAt < 4500) return
    this.lastPodcastSaveAt = now
    if (typeof window === 'undefined') return
    const bridge = getR21Bridge()
    if (!bridge?.audio?.saveState) return
    void bridge.audio
      .saveState({
        audioUrl: this.snapshot.audioUrl,
        kind: 'podcast',
        positionSec: Math.max(0, Math.round(this.snapshot.positionSec)),
        durationSec: Math.max(0, Math.round(this.snapshot.durationSec)),
        rate: this.snapshot.rate,
      })
      .catch(() => {})
  }

  /** R21：直通播客音频流（RSS enclosure），支持断点续播、倍速与 -15s/+30s 快进退。 */
  playPodcast(
    audioUrl: string,
    title: string,
    options: { startPositionSec?: number; durationSec?: number; rate?: number } = {},
  ): void {
    if (!audioUrl) return
    const myToken = ++this.token
    this.cancelPlayback()
    const rate = options.rate !== undefined ? clampAudioRate(options.rate) : this.snapshot.rate
    this.emit({
      active: true,
      state: 'playing',
      kind: 'podcast',
      queueTitle: title || audioUrl,
      segments: [],
      total: 0,
      currentIndex: -1,
      audioUrl,
      positionSec: Math.max(0, options.startPositionSec ?? 0),
      durationSec: Math.max(0, options.durationSec ?? 0),
      rate,
      notice: undefined,
      error: undefined,
    })
    const begin = (startSec: number) => {
      if (myToken !== this.token) return
      this.cancelCurrent = this.podcast.play(audioUrl, rate, startSec, {
        onTime: (positionSec, durationSec) => {
          if (myToken !== this.token) return
          this.emit({ positionSec, durationSec: durationSec > 0 ? durationSec : this.snapshot.durationSec })
          this.savePodcastState(false)
        },
        onEnd: () => {
          if (myToken !== this.token) return
          this.savePodcastState(true)
          this.emit({ active: false, state: 'stopped', positionSec: 0 })
        },
        onError: (message) => {
          if (myToken !== this.token) return
          this.emit({ state: 'paused', error: message })
        },
      })
    }
    if (options.startPositionSec !== undefined || typeof window === 'undefined') {
      begin(options.startPositionSec ?? 0)
      return
    }
    const bridge = getR21Bridge()
    if (bridge?.audio?.getState) {
      void bridge.audio
        .getState(audioUrl)
        .then((saved) => {
          if (myToken !== this.token) return
          const resumeAt =
            saved && Number.isFinite(saved.positionSec) && saved.positionSec > 5
              ? saved.positionSec
              : options.startPositionSec ?? 0
          if (saved?.durationSec && !this.snapshot.durationSec) this.emit({ durationSec: saved.durationSec })
          begin(resumeAt)
        })
        .catch(() => begin(options.startPositionSec ?? 0))
    } else {
      begin(options.startPositionSec ?? 0)
    }
  }

  seekPodcast(positionSec: number): void {
    if (this.snapshot.kind !== 'podcast' || !this.snapshot.active) return
    const max = this.snapshot.durationSec > 0 ? this.snapshot.durationSec : Number.MAX_SAFE_INTEGER
    const target = Math.min(max, Math.max(0, positionSec))
    this.podcast.seek(target)
    this.emit({ positionSec: target })
    this.savePodcastState(true)
  }

  skipPodcast(deltaSec: number): void {
    if (this.snapshot.kind !== 'podcast' || !this.snapshot.active) return
    this.seekPodcast(this.snapshot.positionSec + deltaSec)
  }

  private startCurrent(): void {
    if (inSafeMode) { this.stop(); return }
    const myToken = ++this.token
    this.cancelPlayback()
    const { segments, currentIndex, engine, rate } = this.snapshot
    const segment = segments[currentIndex]
    if (!segment) {
      this.finish()
      return
    }
    if (engine === 'system') {
      if (this.speech.hasVoice && !this.speech.hasVoice(segment.text)) {
        this.emit({
          state: 'paused',
          error: 'no_system_voice',
          notice: 'system-voice-unavailable',
        })
        return
      }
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
    if (this.speech.hasVoice && !this.speech.hasVoice(segment.text)) {
      this.emit({
        state: 'paused',
        error: 'no_system_voice',
        notice: fallback ? this.snapshot.notice : 'system-voice-unavailable',
      })
      return
    }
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
    this.clearSleepHandle()
    this.cancelPlayback()
    this.emit({
      active: false,
      state: 'stopped',
      currentIndex: -1,
      sleepTimerMode: 'off',
      sleepTimerEndsAt: null,
    })
  }

  pause(): void {
    if (!this.snapshot.active || this.snapshot.state !== 'playing') return
    if (this.snapshot.kind === 'podcast') {
      this.podcast.pause()
      this.emit({ state: 'paused' })
      this.savePodcastState(true)
      return
    }
    this.token += 1
    this.cancelCurrent?.()
    this.cancelCurrent = null
    this.emit({ state: 'paused' })
  }

  resume(): void {
    if (inSafeMode) return
    if (!this.snapshot.active) return
    if (this.snapshot.state === 'playing') return
    if (this.snapshot.kind === 'podcast') {
      this.podcast.resume()
      this.emit({ state: 'playing', error: undefined })
      return
    }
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
    if (this.snapshot.kind === 'podcast') {
      this.savePodcastState(true)
      this.podcast.stop()
    }
    this.token += 1
    this.clearSleepHandle()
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
      kind: 'tts',
      audioUrl: undefined,
      positionSec: 0,
      durationSec: 0,
      sleepTimerMode: 'off',
      sleepTimerEndsAt: null,
    })
  }
}

function createBrowserPodcastPort(): PodcastPlaybackPort {
  let audio: HTMLAudioElement | null = null
  const ensure = () => {
    if (typeof Audio === 'undefined') return null
    if (!audio) audio = new Audio()
    return audio
  }
  return {
    play(url, rate, startSec, handlers) {
      const element = ensure()
      if (!element) {
        handlers.onError('podcast_playback_unavailable')
        return () => {}
      }
      element.pause()
      element.src = url
      element.preload = 'metadata'
      element.playbackRate = clampAudioRate(rate)
      const applyStart = () => {
        try {
          if (startSec > 0) element.currentTime = startSec
        } catch {
          // ignore seek failure
        }
      }
      element.onloadedmetadata = applyStart
      element.ontimeupdate = () => {
        handlers.onTime(element.currentTime || 0, Number.isFinite(element.duration) ? element.duration : 0)
      }
      element.onended = () => handlers.onEnd()
      element.onerror = () => handlers.onError('podcast_playback_failed')
      void element.play().catch(() => {
        applyStart()
        void element.play().catch(() => handlers.onError('podcast_playback_blocked'))
      })
      return () => {
        element.pause()
        element.onloadedmetadata = null
        element.ontimeupdate = null
        element.onended = null
        element.onerror = null
      }
    },
    pause() {
      audio?.pause()
    },
    resume() {
      if (audio) void audio.play().catch(() => {})
    },
    seek(sec) {
      if (audio) {
        try {
          audio.currentTime = sec
        } catch {
          // ignore
        }
      }
    },
    setRate(rate) {
      if (audio) audio.playbackRate = clampAudioRate(rate)
    },
    stop() {
      if (audio) {
        audio.pause()
        audio.removeAttribute('src')
        audio.load?.()
      }
    },
  }
}

let sharedController: BroadsheetAudioController | null = null

export function getBroadsheetAudio(): BroadsheetAudioController {
  if (!sharedController) sharedController = new BroadsheetAudioController()
  return sharedController
}

export function resetBroadsheetAudioForTests(): void {
  sharedController?.dispose()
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
