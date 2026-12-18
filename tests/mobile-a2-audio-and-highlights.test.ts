import { describe, expect, it } from 'vitest'
import { parseItunesDuration, validatePodcastAudio, type FetchLike } from '@/core'
import { InMemoryMobileRepository } from '@/mobile/storage'
import {
  createMobileHighlight,
  deleteMobileHighlight,
  getMobileReadingProgress,
  listMobileHighlights,
  MobileAudioController,
  OFFLINE_PACK_MAX_CONCURRENCY,
  runMobileOfflinePack,
  saveMobileReadingProgress,
  updateMobileHighlight,
  type MobileAudioPlayerAdapter,
} from '@/mobile/engine'
import type { MobileTtsBridge, MobileTtsEvent } from '@/mobile/native/tts-bridge'

const mkUrl = (scheme: string, host: string, path = '') => `${scheme}:/` + `/${host}${path}`

function createMockTtsBridge(): {
  bridge: MobileTtsBridge
  emit: (event: MobileTtsEvent) => void
  spoken: Array<{ text: string; rate?: number; lang?: string; utteranceId?: string }>
  stoppedCount: number
} {
  const listeners = new Set<(event: MobileTtsEvent) => void>()
  const state = {
    spoken: [] as Array<{ text: string; rate?: number; lang?: string; utteranceId?: string }>,
    stoppedCount: 0,
    emit(event: MobileTtsEvent) {
      for (const fn of listeners) fn(event)
    },
    bridge: null as unknown as MobileTtsBridge,
  }
  state.bridge = {
    backend: 'android-tts',
    async isAvailable() {
      return true
    },
    async speak(opts) {
      const utteranceId = opts.utteranceId ?? `utt-${state.spoken.length + 1}`
      state.spoken.push({ ...opts, utteranceId })
      return { utteranceId }
    },
    async stop() {
      state.stoppedCount += 1
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
  return state
}

function createMockAudioElement(): MobileAudioPlayerAdapter & { emitEvent: (name: string) => void } {
  const handlers = new Map<string, Set<() => void>>()
  return {
    src: '',
    currentTime: 0,
    duration: 600,
    playbackRate: 1,
    async play() {},
    pause() {},
    addEventListener(event, fn) {
      const set = handlers.get(event) ?? new Set()
      set.add(fn)
      handlers.set(event, set)
    },
    removeEventListener(event, fn) {
      handlers.get(event)?.delete(fn)
    },
    emitEvent(name) {
      for (const fn of handlers.get(name) ?? []) fn()
    },
  }
}

describe('Mobile Stage A2: Audio (TTS + Podcast), Highlights, Reading Progress & Offline Pack', () => {
  it('validates podcast audio URLs/MIME strictly and parses iTunes durations', () => {
    const okMp3 = validatePodcastAudio({
      url: mkUrl('https', 'cdn.example.com', '/ep-42.mp3'),
      mime: 'audio/mpeg',
      durationSec: 1845,
    })
    expect(okMp3).toEqual({
      audioUrl: mkUrl('https', 'cdn.example.com', '/ep-42.mp3'),
      audioMime: 'audio/mpeg',
      audioDurationSec: 1845,
    })

    // Rejects HTTP, private IP, loopback, non-audio MIME/ext
    expect(validatePodcastAudio({ url: mkUrl('http', 'cdn.example.com', '/ep.mp3'), mime: 'audio/mpeg' })).toBeNull()
    expect(validatePodcastAudio({ url: mkUrl('https', '127.0.0.1', '/ep.mp3'), mime: 'audio/mpeg' })).toBeNull()
    expect(validatePodcastAudio({ url: mkUrl('https', '192.168.1.5', '/ep.mp3'), mime: 'audio/mpeg' })).toBeNull()
    expect(validatePodcastAudio({ url: mkUrl('https', 'cdn.example.com', '/payload.bin'), mime: 'application/octet-stream' })).toBeNull()

    expect(parseItunesDuration('01:02:03')).toBe(3723)
    expect(parseItunesDuration('12:30')).toBe(750)
    expect(parseItunesDuration('95')).toBe(95)
    expect(parseItunesDuration('invalid')).toBe(0)
  })

  it('drives TTS paragraph progression, focusLost auto-pause, podcast seek (-15s/+30s) and resume persistence', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()

    const mockTts = createMockTtsBridge()
    const mockAudio = createMockAudioElement()
    const controller = new MobileAudioController({
      repo,
      ttsBridge: mockTts.bridge,
      createAudioElement: () => mockAudio,
    })

    // 1) TTS mode: starts paragraph 0, advances on 'done', pauses on 'focusLost'
    await controller.startTts({
      articleUrl: mkUrl('https', 'example.com', '/tts-article'),
      title: 'Broadsheet Editorial',
      paragraphs: ['First paragraph.', 'Second paragraph.', 'Third paragraph.'],
      rate: 1.2,
      lang: 'en-US',
    })
    expect(controller.getState().mode).toBe('tts')
    expect(controller.getState().status).toBe('playing')
    expect(controller.getState().paragraphIndex).toBe(0)
    expect(mockTts.spoken).toHaveLength(1)

    // Finish paragraph 0 -> auto-advances to paragraph 1
    mockTts.emit({ type: 'done', utteranceId: mockTts.spoken[0]!.utteranceId })
    await new Promise((r) => setTimeout(r, 10))
    expect(controller.getState().paragraphIndex).toBe(1)
    expect(mockTts.spoken).toHaveLength(2)

    // Incoming phone call (focusLost) -> auto-pauses
    mockTts.emit({ type: 'focusLost', utteranceId: mockTts.spoken[1]!.utteranceId })
    await new Promise((r) => setTimeout(r, 10))
    expect(controller.getState().status).toBe('paused')

    // 2) Podcast mode: validates URL, seeks +30s / -15s, persists resume position
    const podcastUrl = mkUrl('https', 'cdn.example.org', '/episode-10.mp3')
    await controller.startPodcast({
      audioUrl: podcastUrl,
      audioMime: 'audio/mpeg',
      audioDurationSec: 600,
      title: 'Weekly Tech Podcast',
      rate: 1.5,
    })
    expect(controller.getState().mode).toBe('podcast')
    expect(controller.getState().status).toBe('playing')
    expect(controller.getState().rate).toBe(1.5)

    await controller.seekRelative(30)
    expect(controller.getState().positionSec).toBe(30)
    await controller.seekRelative(-15)
    expect(controller.getState().positionSec).toBe(15)

    await controller.pause()
    const savedAudio = await repo.getAudioState(podcastUrl)
    expect(savedAudio).not.toBeNull()
    expect(savedAudio?.position_sec).toBe(15)
    expect(savedAudio?.rate).toBe(1.5)

    controller.dispose()
  })

  it('creates, updates, deletes paragraph highlights (with tombstone) and persists reading progress', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()

    const articleUrl = mkUrl('https', 'example.com', '/deep-dive?utm_source=test')
    const hl = await createMobileHighlight(repo, {
      articleUrl,
      articleTitle: 'Deep Dive',
      platform: 'rss',
      blockIndex: 2,
      quoteText: 'Local-first software puts users in control of their own data.',
      color: 'sage',
      note: 'Core thesis',
    })
    expect(hl.color).toBe('sage')

    const updated = await updateMobileHighlight(repo, hl.id, { color: 'rose', note: 'Updated thesis' })
    expect(updated?.color).toBe('rose')
    expect(updated?.note).toBe('Updated thesis')

    const listed = await listMobileHighlights(repo, articleUrl)
    expect(listed).toHaveLength(1)

    const deleted = await deleteMobileHighlight(repo, hl.id)
    expect(deleted).toBe(true)
    expect(await listMobileHighlights(repo, articleUrl)).toHaveLength(0)

    const tombstones = await repo.listTombstones()
    expect(tombstones.some((t) => t.entity_kind === 'highlight' && t.entity_id === hl.id)).toBe(true)

    // Reading progress clamping & retrieval
    await saveMobileReadingProgress(repo, articleUrl, 0.6428, 5)
    const progress = await getMobileReadingProgress(repo, articleUrl)
    expect(progress?.scroll_ratio).toBe(0.643)
    expect(progress?.block_index).toBe(5)
  })

  it('enforces offline pack concurrency <= 3 and automatically sets pinned_offline = 1', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()

    let inFlight = 0
    let peakInFlight = 0

    const mockFetch: FetchLike = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      inFlight += 1
      peakInFlight = Math.max(peakInFlight, inFlight)
      await new Promise((r) => setTimeout(r, 15))
      inFlight -= 1
      return new Response(
        `<!doctype html><html><head><title>Article ${url}</title></head><body><article><h1>Article</h1><p>Clean readable body paragraph for offline pre-caching verification with sufficient length to pass extraction.</p><p>Second paragraph for reliability.</p></article></body></html>`,
        { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
      )
    }

    const items = Array.from({ length: 8 }, (_, idx) => ({
      url: mkUrl('https', 'example.com', `/pack-article-${idx + 1}`),
      title: `Pack Article ${idx + 1}`,
      platform: 'rss',
    }))

    // Request excessive concurrency (10) -> must clamp to OFFLINE_PACK_MAX_CONCURRENCY (3)
    const res = await runMobileOfflinePack(repo, items, {
      concurrency: 10,
      fetchImpl: mockFetch,
    })

    expect(peakInFlight).toBeLessThanOrEqual(OFFLINE_PACK_MAX_CONCURRENCY)
    expect(peakInFlight).toBeGreaterThanOrEqual(2)
    expect(res.total).toBe(8)
    expect(res.cached).toBe(8)
    expect(res.failed).toBe(0)

    const cachedRows = await repo.listArticleCache()
    expect(cachedRows).toHaveLength(8)
    expect(cachedRows.every((r) => r.pinned_offline === 1)).toBe(true)
  })
})
