import { validatePodcastAudio } from '@/core'
import { createMobileTtsBridge, type MobileTtsBridge } from '@/mobile/native/tts-bridge'
import {
  createMobileMediaServiceBridge,
  type MobileMediaServiceBridge,
} from '@/mobile/native/media-service-bridge'
import type { MobileRepository } from '@/mobile/storage'

export type MobileAudioMode = 'idle' | 'tts' | 'podcast'
export type MobileAudioPlaybackStatus = 'idle' | 'playing' | 'paused' | 'error'

export interface MobileAudioStateSnapshot {
  mode: MobileAudioMode
  status: MobileAudioPlaybackStatus
  title: string
  articleUrl: string | null
  audioUrl: string | null
  /** TTS mode: active paragraph index and total count */
  paragraphIndex: number
  paragraphCount: number
  /** Podcast mode: current position and duration in seconds */
  positionSec: number
  durationSec: number
  rate: number
  ttsBackend: MobileTtsBridge['backend']
  errorMessage: string | null
  /** Wall-clock expiry (ms since epoch) of the active sleep timer, or null when inactive. */
  sleepTimerEndsAtMs: number | null
}

export interface StartTtsInput {
  articleUrl: string
  title: string
  paragraphs: string[]
  startIndex?: number
  lang?: string
  rate?: number
}

export interface StartPodcastInput {
  audioUrl: string
  audioMime?: string
  audioDurationSec?: number
  title: string
  articleUrl?: string
  rate?: number
}

export interface MobileAudioPlayerAdapter {
  src: string
  currentTime: number
  duration: number
  playbackRate: number
  play(): Promise<void>
  pause(): void
  addEventListener(event: string, listener: () => void): void
  removeEventListener(event: string, listener: () => void): void
}

export interface MobileAudioControllerOptions {
  repo?: MobileRepository
  ttsBridge?: MobileTtsBridge
  createAudioElement?: () => MobileAudioPlayerAdapter
  mediaBridge?: MobileMediaServiceBridge
  /** Invoked once when the current TTS article or podcast episode finishes naturally. */
  onPlaybackComplete?: () => void | Promise<void>
}

function clampRate(rate: number): number {
  if (!Number.isFinite(rate)) return 1
  return Math.min(2.0, Math.max(0.8, Math.round(rate * 10) / 10))
}

/**
 * Unified mobile audio controller supporting:
 * 1) Native Android TTS (with Web SpeechSynthesis fallback) paragraph-by-paragraph reading
 *    with audio-focus auto-pause and active paragraph tracking.
 * 2) Validated RSS podcast playback (`-15s/+30s`, `0.8x–2.0x`) with persistent resume position
 *    stored in `audio_playback_state` (synced with desktop R21).
 * 3) `navigator.mediaSession` integration for lock-screen / notification transport controls.
 */
export class MobileAudioController {
  private repo: MobileRepository | null
  private tts: MobileTtsBridge
  private media: MobileMediaServiceBridge
  private createAudioElement: (() => MobileAudioPlayerAdapter) | null
  private audioEl: MobileAudioPlayerAdapter | null = null
  private listeners = new Set<(state: MobileAudioStateSnapshot) => void>()
  private unsubTts: (() => void) | null = null
  private unsubMedia: (() => void) | null = null

  private paragraphs: string[] = []
  private ttsLang = 'zh-CN'
  private currentUtteranceId: string | null = null
  private lastPersistAtMs = 0
  private lastNativeUpdateMs = Number.NEGATIVE_INFINITY
  private lastNativePosition: number | null = null
  private mediaSessionWithHandlers: MediaSession | null = null
  private playbackCompleteHandler: (() => void | Promise<void>) | null = null
  private sleepTimerHandle: ReturnType<typeof setTimeout> | null = null
  private sleepTimerEndsAtMs: number | null = null
  private sleepFadeHandle: ReturnType<typeof setTimeout> | null = null

  private state: MobileAudioStateSnapshot

  constructor(options: MobileAudioControllerOptions = {}) {
    this.repo = options.repo ?? null
    this.tts = options.ttsBridge ?? createMobileTtsBridge()
    this.media = options.mediaBridge ?? createMobileMediaServiceBridge()
    this.createAudioElement =
      options.createAudioElement ??
      (typeof Audio !== 'undefined' ? () => new Audio() as unknown as MobileAudioPlayerAdapter : null)
    this.playbackCompleteHandler = options.onPlaybackComplete ?? null

    this.state = {
      mode: 'idle',
      status: 'idle',
      title: '',
      articleUrl: null,
      audioUrl: null,
      paragraphIndex: 0,
      paragraphCount: 0,
      positionSec: 0,
      durationSec: 0,
      rate: 1.0,
      ttsBackend: this.tts.backend,
      errorMessage: null,
      sleepTimerEndsAtMs: null,
    }

    this.unsubTts = this.tts.subscribe((ev) => {
      if (this.state.mode !== 'tts') return
      if (ev.utteranceId && this.currentUtteranceId && ev.utteranceId !== this.currentUtteranceId) {
        return
      }
      if (ev.type === 'focusLost') {
        void this.pause()
        return
      }
      if (ev.type === 'done') {
        if (this.state.status !== 'playing') return
        const nextIdx = this.state.paragraphIndex + 1
        if (nextIdx < this.paragraphs.length) {
          void this.speakParagraph(nextIdx)
        } else {
          this.setState({ status: 'paused', paragraphIndex: Math.max(0, this.paragraphs.length - 1) })
          void this.tts.stop().catch(() => {})
          // Final paragraph done: immediately stop the native foreground media service.
          void this.media.stop()
          void this.persistCurrentState(true)
          this.notifyPlaybackComplete()
        }
      } else if (ev.type === 'error') {
        this.setState({
          status: 'error',
          errorMessage: ev.message || 'TTS playback error',
        })
      }
    })

    this.unsubMedia = this.media.subscribe((action, positionSec) => {
      if (action === 'seekTo') {
        if (positionSec !== undefined) void this.seekTo(positionSec)
      } else if (action === 'play') void this.resume()
      else if (action === 'pause') void this.pause()
      else if (action === 'prev') {
        if (this.state.mode === 'podcast') void this.seekRelative(-15)
        else void this.stepParagraph(-1)
      } else if (action === 'next') {
        if (this.state.mode === 'podcast') void this.seekRelative(30)
        else void this.stepParagraph(1)
      } else if (action === 'stop') void this.stop()
    })
  }

  getState(): MobileAudioStateSnapshot {
    return { ...this.state }
  }

  subscribe(listener: (state: MobileAudioStateSnapshot) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private setState(patch: Partial<MobileAudioStateSnapshot>, positionTick = false): void {
    const previous = this.state
    this.state = { ...previous, ...patch }
    const changed = previous.mode !== this.state.mode || previous.status !== this.state.status ||
      previous.title !== this.state.title || previous.audioUrl !== this.state.audioUrl ||
      previous.articleUrl !== this.state.articleUrl || previous.rate !== this.state.rate ||
      previous.paragraphCount !== this.state.paragraphCount || previous.durationSec !== this.state.durationSec
    const position = this.state.mode === 'tts' ? this.state.paragraphIndex : this.state.positionSec
    const now = Date.now()
    if (changed || (position !== this.lastNativePosition && (!positionTick || now < this.lastNativeUpdateMs || now - this.lastNativeUpdateMs >= 5_000))) {
      this.lastNativeUpdateMs = now
      this.lastNativePosition = position
      this.updateMediaSession(previous)
      // Web MediaSession is already updated here. Only native has a separate foreground service.
      if (this.media.backend !== 'web') this.syncMediaService()
    }
    const snapshot = this.getState()
    for (const fn of this.listeners) {
      try {
        fn(snapshot)
      } catch {
        // Isolate subscriber errors
      }
    }
  }

  private updateMediaSession(previous: MobileAudioStateSnapshot): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !navigator.mediaSession) {
      return
    }
    try {
      const ms = navigator.mediaSession
      if (this.state.mode === 'idle') {
        ms.playbackState = 'none'
        ms.metadata = null
        return
      }
      const newSession = this.mediaSessionWithHandlers !== ms
      if (newSession || previous.status !== this.state.status || previous.mode !== this.state.mode) {
        ms.playbackState = this.state.status === 'playing' ? 'playing' : 'paused'
      }
      if ((newSession || previous.title !== this.state.title || previous.mode !== this.state.mode) && typeof MediaMetadata !== 'undefined' && this.state.title) {
        ms.metadata = new MediaMetadata({
          title: this.state.title,
          artist: this.state.mode === 'podcast' ? 'GlassNews Podcast' : 'GlassNews TTS',
        })
      }
      if (this.state.mode === 'podcast' && Number.isFinite(this.state.durationSec) && this.state.durationSec > 0) {
        try { ms.setPositionState?.({ duration: this.state.durationSec, playbackRate: this.state.rate,
          position: Math.max(0, Math.min(this.state.durationSec, this.state.positionSec)) }) } catch { /* unsupported */ }
      }
      if (!newSession) return
      this.mediaSessionWithHandlers = ms
      ms.setActionHandler('play', () => {
        void this.resume()
      })
      ms.setActionHandler('pause', () => {
        void this.pause()
      })
      ms.setActionHandler('seekbackward', () => {
        void this.seekRelative(-15)
      })
      ms.setActionHandler('seekforward', () => {
        void this.seekRelative(30)
      })
      ms.setActionHandler('previoustrack', () => {
        void this.stepParagraph(-1)
      })
      ms.setActionHandler('nexttrack', () => {
        void this.stepParagraph(1)
      })
    } catch {
      // Ignore MediaSession unsupported action errors
    }
  }

  private syncMediaService(): void {
    if (this.state.mode === 'idle') {
      void this.media.stop()
      return
    }
    void this.media.updateState({
      title: this.state.title,
      subtitle: this.state.mode === 'podcast' ? 'GlassNews Podcast' : 'GlassNews TTS',
      playing: this.state.status === 'playing',
      positionSec: this.state.mode === 'tts' ? this.state.paragraphIndex : this.state.positionSec,
      durationSec: this.state.mode === 'tts' ? this.state.paragraphCount : this.state.durationSec,
      rate: this.state.rate,
      kind: this.state.mode === 'podcast' ? 'podcast' : 'article',
    })
  }

  private async persistCurrentState(force = false): Promise<void> {
    if (!this.repo) return
    const keyUrl = this.state.audioUrl || this.state.articleUrl
    if (!keyUrl || this.state.mode === 'idle') return
    const now = Date.now()
    if (!force && now - this.lastPersistAtMs < 3_000) return
    this.lastPersistAtMs = now

    const positionSec = this.state.mode === 'tts' ? this.state.paragraphIndex : Math.round(this.state.positionSec)
    const durationSec = this.state.mode === 'tts' ? this.state.paragraphCount : Math.round(this.state.durationSec)

    await this.repo.upsertAudioState({
      audio_url: keyUrl,
      kind: this.state.mode === 'podcast' ? 'podcast' : 'article',
      title: this.state.title,
      position_sec: positionSec,
      duration_sec: durationSec,
      rate: this.state.rate,
      updated_at: new Date(now).toISOString(),
    })
  }

  private teardownPodcastAudio(): void {
    if (this.audioEl) {
      try {
        this.audioEl.pause()
      } catch {
        // ignore
      }
      this.audioEl = null
    }
  }

  private async speakParagraph(index: number): Promise<void> {
    const clamped = Math.max(0, Math.min(index, this.paragraphs.length - 1))
    const text = this.paragraphs[clamped]?.trim() ?? ''
    if (!text) {
      if (clamped + 1 < this.paragraphs.length) {
        await this.speakParagraph(clamped + 1)
      }
      return
    }
    this.setState({
      status: 'playing',
      paragraphIndex: clamped,
      errorMessage: null,
    })
    try {
      const { utteranceId } = await this.tts.speak({
        text,
        rate: this.state.rate,
        lang: this.ttsLang,
      })
      this.currentUtteranceId = utteranceId
      await this.persistCurrentState(true)
    } catch (error) {
      this.setState({
        status: 'error',
        errorMessage: error instanceof Error ? error.message : 'TTS is not supported on this device',
      })
    }
  }

  async startTts(input: StartTtsInput): Promise<boolean> {
    const cleanParagraphs = input.paragraphs.map((p) => p.trim()).filter(Boolean)
    if (cleanParagraphs.length === 0) {
      this.setState({ status: 'error', errorMessage: 'No readable paragraphs available' })
      return false
    }

    this.teardownPodcastAudio()
    await this.tts.stop().catch(() => {})

    const available = await this.tts.isAvailable()
    if (!available) {
      this.setState({
        mode: 'tts',
        status: 'error',
        title: input.title,
        articleUrl: input.articleUrl,
        audioUrl: null,
        paragraphIndex: 0,
        paragraphCount: cleanParagraphs.length,
        errorMessage: 'System TTS is not available in this environment',
      })
      return false
    }

    let startIndex = input.startIndex
    if (startIndex === undefined && this.repo) {
      const saved = await this.repo.getAudioState(input.articleUrl)
      if (saved && saved.kind === 'article' && saved.position_sec >= 0 && saved.position_sec < cleanParagraphs.length) {
        startIndex = Math.floor(saved.position_sec)
      }
    }

    this.paragraphs = cleanParagraphs
    this.ttsLang = input.lang || 'zh-CN'
    const rate = clampRate(input.rate ?? this.state.rate)

    this.setState({
      mode: 'tts',
      status: 'playing',
      title: input.title,
      articleUrl: input.articleUrl,
      audioUrl: null,
      paragraphIndex: Math.max(0, Math.min(startIndex ?? 0, cleanParagraphs.length - 1)),
      paragraphCount: cleanParagraphs.length,
      positionSec: 0,
      durationSec: 0,
      rate,
      errorMessage: null,
    })

    await this.speakParagraph(this.state.paragraphIndex)
    return this.state.status === 'playing'
  }

  async startPodcast(input: StartPodcastInput): Promise<boolean> {
    const validated = validatePodcastAudio({
      url: input.audioUrl,
      mime: input.audioMime,
      durationSec: input.audioDurationSec,
    })
    if (!validated) {
      this.setState({
        mode: 'podcast',
        status: 'error',
        title: input.title,
        audioUrl: null,
        errorMessage: 'Podcast audio URL failed safety and MIME allowlist validation',
      })
      return false
    }

    await this.tts.stop().catch(() => {})
    this.teardownPodcastAudio()

    let resumeSec = 0
    let savedRate = input.rate ?? this.state.rate
    if (this.repo) {
      const saved = await this.repo.getAudioState(validated.audioUrl)
      if (saved && saved.kind === 'podcast') {
        resumeSec = Math.max(0, saved.position_sec)
        if (input.rate === undefined) savedRate = saved.rate
      }
    }

    const rate = clampRate(savedRate)
    this.setState({
      mode: 'podcast',
      status: 'playing',
      title: input.title,
      articleUrl: input.articleUrl ?? null,
      audioUrl: validated.audioUrl,
      paragraphIndex: 0,
      paragraphCount: 0,
      positionSec: resumeSec,
      durationSec: validated.audioDurationSec,
      rate,
      errorMessage: null,
    })

    if (!this.createAudioElement) {
      this.setState({ status: 'error', errorMessage: 'Audio player is not available in this environment' })
      return false
    }

    const audio = this.createAudioElement()
    this.audioEl = audio
    audio.src = validated.audioUrl
    audio.playbackRate = rate
    if (resumeSec > 0) {
      try {
        audio.currentTime = resumeSec
      } catch {
        // Seek after loadedmetadata if needed
      }
    }

    audio.addEventListener('loadedmetadata', () => {
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : validated.audioDurationSec
      if (resumeSec > 0 && resumeSec < dur) {
        try {
          audio.currentTime = resumeSec
        } catch {
          // ignore
        }
      }
      this.setState({ durationSec: dur })
    })
    audio.addEventListener('timeupdate', () => {
      if (this.audioEl !== audio) return
      this.setState({
        positionSec: Number.isFinite(audio.currentTime) ? audio.currentTime : this.state.positionSec,
        durationSec:
          Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : this.state.durationSec,
      }, true)
      void this.persistCurrentState(false)
    })
    audio.addEventListener('ended', () => {
      this.setState({ status: 'paused', positionSec: this.state.durationSec })
      void this.media.stop()
      void this.persistCurrentState(true)
      this.notifyPlaybackComplete()
    })
    audio.addEventListener('error', () => {
      this.setState({ status: 'error', errorMessage: 'Podcast audio failed to load or play' })
    })

    try {
      await audio.play()
      await this.persistCurrentState(true)
      return true
    } catch (error) {
      this.setState({
        status: 'error',
        errorMessage: error instanceof Error ? error.message : 'Failed to start podcast playback',
      })
      return false
    }
  }

  async pause(): Promise<void> {
    if (this.state.mode === 'tts') {
      this.currentUtteranceId = null
      await this.tts.stop().catch(() => {})
      this.setState({ status: 'paused' })
      await this.persistCurrentState(true)
    } else if (this.state.mode === 'podcast') {
      this.audioEl?.pause()
      this.setState({ status: 'paused' })
      await this.persistCurrentState(true)
    }
  }

  async resume(): Promise<void> {
    if (this.state.mode === 'tts') {
      if (this.paragraphs.length === 0) return
      await this.speakParagraph(this.state.paragraphIndex)
    } else if (this.state.mode === 'podcast' && this.audioEl) {
      try {
        await this.audioEl.play()
        this.setState({ status: 'playing', errorMessage: null })
      } catch (error) {
        this.setState({
          status: 'error',
          errorMessage: error instanceof Error ? error.message : 'Failed to resume podcast playback',
        })
      }
    }
  }

  async togglePlayPause(): Promise<void> {
    if (this.state.status === 'playing') {
      await this.pause()
    } else if (this.state.status === 'paused') {
      await this.resume()
    }
  }

  async setRate(nextRate: number): Promise<void> {
    const rate = clampRate(nextRate)
    this.setState({ rate })
    if (this.state.mode === 'podcast' && this.audioEl) {
      this.audioEl.playbackRate = rate
    } else if (this.state.mode === 'tts' && this.state.status === 'playing') {
      await this.tts.stop().catch(() => {})
      await this.speakParagraph(this.state.paragraphIndex)
    }
    await this.persistCurrentState(true)
  }

  async seekRelative(deltaSec: number): Promise<void> {
    if (this.state.mode !== 'podcast') return
    await this.seekTo(this.state.positionSec + deltaSec)
  }

  /** Lock-screen seek handler (podcast seconds; TTS paragraph index). */
  async seekTo(seconds: number): Promise<void> {
    if (!Number.isFinite(seconds) || seconds < 0) return
    if (this.state.mode === 'podcast') {
      const maxDur = this.state.durationSec > 0 ? this.state.durationSec : Number.MAX_SAFE_INTEGER
      const nextPos = Math.max(0, Math.min(maxDur, seconds))
      if (this.audioEl) this.audioEl.currentTime = nextPos
      this.setState({ positionSec: nextPos })
      await this.persistCurrentState(true)
    } else if (this.state.mode === 'tts' && this.paragraphs.length > 0) {
      const idx = Math.max(0, Math.min(this.paragraphs.length - 1, Math.floor(seconds)))
      await this.tts.stop().catch(() => {})
      if (this.state.status === 'playing') {
        await this.speakParagraph(idx)
      } else {
        this.setState({ paragraphIndex: idx })
        await this.persistCurrentState(true)
      }
    }
  }

  async stepParagraph(delta: number): Promise<void> {
    if (this.state.mode !== 'tts' || this.paragraphs.length === 0) return
    const nextIdx = Math.max(0, Math.min(this.paragraphs.length - 1, this.state.paragraphIndex + delta))
    await this.tts.stop().catch(() => {})
    if (this.state.status === 'playing') {
      await this.speakParagraph(nextIdx)
    } else {
      this.setState({ paragraphIndex: nextIdx })
      await this.persistCurrentState(true)
    }
  }

  async stop(): Promise<void> {
    await this.persistCurrentState(true)
    this.currentUtteranceId = null
    await this.tts.stop().catch(() => {})
    this.teardownPodcastAudio()
    this.paragraphs = []
    this.setState({
      mode: 'idle',
      status: 'idle',
      title: '',
      articleUrl: null,
      audioUrl: null,
      paragraphIndex: 0,
      paragraphCount: 0,
      positionSec: 0,
      durationSec: 0,
      errorMessage: null,
    })
  }

  /** Replace the natural-completion handler (used by the mixed TTS/podcast play queue). */
  setPlaybackCompleteHandler(handler: (() => void | Promise<void>) | null): void {
    this.playbackCompleteHandler = handler
  }

  private notifyPlaybackComplete(): void {
    const handler = this.playbackCompleteHandler
    if (!handler) return
    try {
      void Promise.resolve(handler()).catch(() => {})
    } catch {
      // Isolate subscriber completion handlers
    }
  }

  getSleepTimerRemainingMs(nowMs: number = Date.now()): number | null {
    if (this.sleepTimerEndsAtMs === null) return null
    return Math.max(0, this.sleepTimerEndsAtMs - nowMs)
  }

  /**
   * Arm a 15/30/45/60-minute sleep timer. On expiry the controller gently fades (when supported)
   * and pauses playback, then stops the native foreground media service.
   */
  setSleepTimer(minutes: number, options: { persist?: boolean; nowMs?: number } = {}): { endsAtMs: number | null } {
    const clean = Number.isFinite(Number(minutes)) ? Math.max(0, Math.min(180, Math.round(Number(minutes)))) : 0
    this.clearSleepTimerHandle()
    if (clean <= 0) {
      this.sleepTimerEndsAtMs = null
      this.setState({ sleepTimerEndsAtMs: null })
      if (options.persist !== false) void this.persistSleepTimerPreference(0)
      return { endsAtMs: null }
    }
    const nowMs = options.nowMs ?? Date.now()
    const endsAtMs = nowMs + clean * 60_000
    this.sleepTimerEndsAtMs = endsAtMs
    this.setState({ sleepTimerEndsAtMs: endsAtMs })
    this.sleepTimerHandle = setTimeout(() => {
      this.sleepTimerHandle = null
      this.sleepTimerEndsAtMs = null
      void this.handleSleepTimerExpired()
    }, clean * 60_000)
    if (options.persist !== false) void this.persistSleepTimerPreference(clean)
    return { endsAtMs }
  }

  cancelSleepTimer(options: { persist?: boolean } = {}): void {
    this.clearSleepTimerHandle()
    this.sleepTimerEndsAtMs = null
    this.setState({ sleepTimerEndsAtMs: null })
    if (options.persist !== false) void this.persistSleepTimerPreference(0)
  }

  private clearSleepTimerHandle(): void {
    if (this.sleepTimerHandle !== null) {
      clearTimeout(this.sleepTimerHandle)
      this.sleepTimerHandle = null
    }
    if (this.sleepFadeHandle !== null) {
      clearTimeout(this.sleepFadeHandle)
      this.sleepFadeHandle = null
    }
  }

  private async handleSleepTimerExpired(): Promise<void> {
    // Gentle volume fade for podcast elements that expose a writable volume property.
    const el = this.audioEl as (MobileAudioPlayerAdapter & { volume?: number }) | null
    if (this.state.mode === 'podcast' && el && this.state.status === 'playing' && typeof el.volume === 'number') {
      try {
        el.volume = 0.5
        await new Promise<void>((resolve) => {
          this.sleepFadeHandle = setTimeout(() => {
            this.sleepFadeHandle = null
            resolve()
          }, 150)
        })
        el.volume = 0.2
        await new Promise<void>((resolve) => {
          this.sleepFadeHandle = setTimeout(() => {
            this.sleepFadeHandle = null
            resolve()
          }, 150)
        })
        el.volume = 1
      } catch {
        // ignore unsupported volume control
      }
    }
    if (this.state.status === 'playing') {
      await this.pause().catch(() => {})
    }
    await this.tts.stop().catch(() => {})
    await this.media.stop().catch(() => {})
    this.setState({ sleepTimerEndsAtMs: null })
  }

  private async persistSleepTimerPreference(minutes: number): Promise<void> {
    if (!this.repo) return
    try {
      await this.repo.saveSettings({ sleepTimerMinutes: minutes })
    } catch {
      // ignore non-fatal preference persistence errors
    }
  }

  dispose(): void {
    this.clearSleepTimerHandle()
    this.unsubTts?.()
    this.unsubTts = null
    this.unsubMedia?.()
    this.unsubMedia = null
    void this.media.stop()
    this.teardownPodcastAudio()
    this.listeners.clear()
  }
}
