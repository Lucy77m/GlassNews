import { describe, expect, it, vi } from 'vitest'
import { hashUrl, normalizeArticleUrl } from '@/core'
import {
  InMemoryMobileRepository,
  type MobileArticleCacheRow,
  type MobileRepository,
} from '@/mobile/storage'
import type { MobileMediaActionKind, MobileMediaServiceBridge } from '@/mobile/native/media-service-bridge'
import type { MobileTtsBridge, MobileTtsEvent } from '@/mobile/native/tts-bridge'
import {
  advanceMobileAudioQueue,
  clearMobileAudioQueue,
  enqueueMobileArticleInQueue,
  enqueueMobileAudioItem,
  enqueueMobilePodcastInQueue,
  extractParagraphsFromArticle,
  listMobileAudioQueue,
  markMobileAudioQueueCurrent,
  MobileAudioController,
  moveMobileAudioQueueItem,
  removeMobileAudioQueueItem,
  reorderMobileAudioQueue,
  startMobileAudioQueue,
  updateMobileAudioQueuePosition,
  type MobileAudioPlayerAdapter,
} from '@/mobile/engine'

const mkUrl = (host: string, path: string) => `https:/` + `/${host}${path}`

async function flushAsync(): Promise<void> {
  for (let i = 0; i < 4; i += 1) await Promise.resolve()
  await new Promise((resolveWait) => setTimeout(resolveWait, 0))
}

function makeTtsBridge() {
  const listeners = new Set<(event: MobileTtsEvent) => void>()
  let seq = 0
  const stop = vi.fn(async () => {})
  const speak = vi.fn(async () => {
    seq += 1
    return { utteranceId: `utt-${seq}` }
  })
  const bridge: MobileTtsBridge = {
    backend: 'web-speech',
    isAvailable: async () => true,
    speak,
    stop,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
  return {
    bridge,
    speak,
    stop,
    emit: (event: MobileTtsEvent) => {
      for (const listener of listeners) listener(event)
    },
  }
}

function makeMediaBridge() {
  let listener: ((action: MobileMediaActionKind, positionSec?: number) => void) | null = null
  const stop = vi.fn(async () => {})
  const updateState = vi.fn(async () => {})
  const bridge: MobileMediaServiceBridge = {
    backend: 'android-media',
    updateState,
    stop,
    subscribe: (fn) => {
      listener = fn
      return () => {
        listener = null
      }
    },
  }
  return {
    bridge,
    stop,
    updateState,
    emit: (action: MobileMediaActionKind, positionSec?: number) => {
      listener?.(action, positionSec)
    },
  }
}

function makeAudioAdapter() {
  const listeners = new Map<string, Set<() => void>>()
  const play = vi.fn(async () => {})
  const pause = vi.fn()
  const adapter = {
    src: '',
    currentTime: 0,
    duration: 120,
    playbackRate: 1,
    play,
    pause,
    addEventListener: (event: string, fn: () => void) => {
      let set = listeners.get(event)
      if (!set) {
        set = new Set()
        listeners.set(event, set)
      }
      set.add(fn)
    },
    removeEventListener: (event: string, fn: () => void) => {
      listeners.get(event)?.delete(fn)
    },
  }
  return {
    adapter: adapter as unknown as MobileAudioPlayerAdapter,
    play,
    pause,
    emit: (event: string) => {
      for (const fn of listeners.get(event) ?? []) fn()
    },
  }
}

function makeQueueController() {
  let completeHandler: (() => void | Promise<void>) | null = null
  const startPodcast = vi.fn(async (_input: unknown) => true)
  const startTts = vi.fn(
    async (_input: { articleUrl?: string; title?: string; paragraphs?: string[]; startIndex?: number }) => true
  )
  const controller = {
    setPlaybackCompleteHandler: (handler: (() => void | Promise<void>) | null) => {
      completeHandler = handler
    },
    startPodcast,
    startTts,
  } as unknown as MobileAudioController
  return {
    controller,
    startPodcast,
    startTts,
    completeHandler: () => completeHandler,
  }
}

function makeArticleRow(url: string, blocksJson: string, plainText: string): MobileArticleCacheRow {
  const normalized = normalizeArticleUrl(url)
  return {
    url_hash: hashUrl(normalized),
    url,
    normalized_url: normalized,
    title: 'Queued Article',
    byline: '',
    site_name: 'Example',
    published_at: null,
    blocks_json: blocksJson,
    plain_text: plainText,
    excerpt: '',
    content_source: 'readability',
    status: 'ready',
    error_message: null,
    fetched_at: '2026-06-20T00:00:00.000Z',
    pinned_offline: 0,
  }
}

describe('Mobile Stage A4 W7 — Mixed TTS/podcast play queue and sleep timer', () => {
  it('validates and reorders mixed TTS/podcast queue entries', async () => {
    const repo: MobileRepository = new InMemoryMobileRepository()
    await repo.init()
    expect((await enqueueMobileAudioItem(repo, { kind: 'article', title: '', sourceUrl: mkUrl('example.com', '/a') })).ok).toBe(false)
    expect((await enqueueMobileAudioItem(repo, { kind: 'bogus' as never, title: 'X', sourceUrl: mkUrl('example.com', '/a') })).ok).toBe(false)
    expect((await enqueueMobileAudioItem(repo, { kind: 'article', title: 'Bad URL', sourceUrl: 'ftp://example.com/a' })).ok).toBe(false)
    expect((await enqueueMobilePodcastInQueue(repo, { audioUrl: 'http://cdn.example.com/a.mp3', title: 'HTTP podcast' })).ok).toBe(false)
    expect((await enqueueMobilePodcastInQueue(repo, { audioUrl: mkUrl('cdn.example.com', '/a.txt'), title: 'Not audio' })).ok).toBe(false)

    const articleA = await enqueueMobileArticleInQueue(repo, { articleUrl: mkUrl('example.com', '/a'), title: 'Article A' })
    const podcast = await enqueueMobilePodcastInQueue(repo, {
      audioUrl: mkUrl('cdn.example.com', '/ep1.mp3'),
      title: 'Podcast One',
      articleUrl: mkUrl('example.com', '/ep1'),
      durationSec: 90,
    })
    const articleB = await enqueueMobileArticleInQueue(repo, { articleUrl: mkUrl('example.com', '/b'), title: 'Article B' })
    expect(articleA.ok && podcast.ok && articleB.ok).toBe(true)
    expect(podcast.item?.audioUrl).toBe(mkUrl('cdn.example.com', '/ep1.mp3'))
    expect(podcast.item?.durationSec).toBe(90)
    let queue = await listMobileAudioQueue(repo)
    expect(queue.map((item) => item.title)).toEqual(['Article A', 'Podcast One', 'Article B'])
    expect(queue.map((item) => item.sortOrder)).toEqual([0, 1, 2])

    queue = await moveMobileAudioQueueItem(repo, articleB.item!.id, -1)
    expect(queue.map((item) => item.title)).toEqual(['Article A', 'Article B', 'Podcast One'])
    queue = await moveMobileAudioQueueItem(repo, articleB.item!.id, 99)
    expect(queue.map((item) => item.title)).toEqual(['Article A', 'Podcast One', 'Article B'])
    queue = await reorderMobileAudioQueue(repo, [articleB.item!.id, 'missing', articleA.item!.id, articleB.item!.id])
    expect(queue.map((item) => item.title)).toEqual(['Article B', 'Article A', 'Podcast One'])
    expect(queue.map((item) => item.sortOrder)).toEqual([0, 1, 2])

    await removeMobileAudioQueueItem(repo, articleA.item!.id)
    queue = await listMobileAudioQueue(repo)
    expect(queue.map((item) => item.title)).toEqual(['Article B', 'Podcast One'])
    expect(queue.map((item) => item.sortOrder)).toEqual([0, 1])

    await markMobileAudioQueueCurrent(repo, podcast.item!.id)
    queue = await listMobileAudioQueue(repo)
    expect(queue.find((item) => item.id === podcast.item!.id)?.isCurrent).toBe(true)
    expect(queue.find((item) => item.id === articleB.item!.id)?.isCurrent).toBe(false)
    await updateMobileAudioQueuePosition(repo, podcast.item!.id, 42.5)
    expect((await listMobileAudioQueue(repo)).find((item) => item.id === podcast.item!.id)?.positionSec).toBe(42.5)

    await clearMobileAudioQueue(repo)
    expect(await listMobileAudioQueue(repo)).toHaveLength(0)
    expect(extractParagraphsFromArticle([{ type: 'paragraph', text: 'One' }, { type: 'heading', level: 2, text: 'Two' }, { type: 'list', ordered: false, items: ['a', 'b'] }], '')).toEqual(['One', 'Two', 'a b'])
    expect(extractParagraphsFromArticle([], 'First\n\nSecond')).toEqual(['First', 'Second'])
  })

  it('auto-advances from podcast to cached TTS article to the next podcast and finishes cleanly', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    const articleUrl = mkUrl('example.com', '/queued-article')
    const articleBlocks = JSON.stringify([
      { type: 'paragraph', text: 'Queued paragraph one.' },
      { type: 'paragraph', text: 'Queued paragraph two.' },
    ])
    await repo.upsertArticleCache(makeArticleRow(articleUrl, articleBlocks, 'Queued paragraph one. Queued paragraph two.'))

    const p1 = await enqueueMobilePodcastInQueue(repo, { audioUrl: mkUrl('cdn.example.com', '/p1.mp3'), title: 'Podcast 1' })
    const a1 = await enqueueMobileArticleInQueue(repo, { articleUrl, title: 'Article 1' })
    const p2 = await enqueueMobilePodcastInQueue(repo, { audioUrl: mkUrl('cdn.example.com', '/p2.mp3'), title: 'Podcast 2' })
    expect(p1.ok && a1.ok && p2.ok).toBe(true)

    const { controller, startPodcast, startTts, completeHandler } = makeQueueController()
    const started = await startMobileAudioQueue(repo, controller)
    expect(started).toEqual({ ok: true, startedId: p1.item!.id })
    expect(startPodcast).toHaveBeenCalledTimes(1)
    expect((await listMobileAudioQueue(repo)).find((item) => item.id === p1.item!.id)?.isCurrent).toBe(true)
    const handler = completeHandler()
    expect(handler).toBeTruthy()

    await handler!()
    expect(startTts).toHaveBeenCalledTimes(1)
    expect(startTts.mock.calls[0]?.[0]).toMatchObject({
      articleUrl,
      title: 'Article 1',
      paragraphs: ['Queued paragraph one.', 'Queued paragraph two.'],
      startIndex: 0,
    })
    expect((await listMobileAudioQueue(repo)).find((item) => item.id === a1.item!.id)?.isCurrent).toBe(true)

    await handler!()
    expect(startPodcast).toHaveBeenCalledTimes(2)
    expect((await listMobileAudioQueue(repo)).find((item) => item.id === p2.item!.id)?.isCurrent).toBe(true)

    await handler!()
    const finalQueue = await listMobileAudioQueue(repo)
    expect(finalQueue.every((item) => !item.isCurrent)).toBe(true)

    // Missing article cache fails unless skipFailed is enabled; empty queue is honest
    const repo2 = new InMemoryMobileRepository()
    await repo2.init()
    await enqueueMobileArticleInQueue(repo2, { articleUrl: mkUrl('example.com', '/missing'), title: 'Missing article' })
    const missingPodcast = await enqueueMobilePodcastInQueue(repo2, { audioUrl: mkUrl('cdn.example.com', '/ok.mp3'), title: 'Playable' })
    const q2 = makeQueueController()
    const strict = await startMobileAudioQueue(repo2, q2.controller)
    expect(strict.ok).toBe(false)
    const skipped = await startMobileAudioQueue(repo2, q2.controller, { skipFailed: true })
    expect(skipped).toEqual({ ok: true, startedId: missingPodcast.item!.id })
    const empty = await advanceMobileAudioQueue(repo2, q2.controller)
    expect(empty.ok).toBe(false)
    const repoEmpty = new InMemoryMobileRepository()
    await repoEmpty.init()
    expect((await startMobileAudioQueue(repoEmpty, q2.controller)).ok).toBe(false)
  })

  it('stops the media service on natural TTS/podcast completion and handles lock-screen seek actions', async () => {
    const tts = makeTtsBridge()
    const media = makeMediaBridge()
    const audio = makeAudioAdapter()
    const onComplete = vi.fn()
    const controller = new MobileAudioController({
      ttsBridge: tts.bridge,
      mediaBridge: media.bridge,
      createAudioElement: () => audio.adapter,
      onPlaybackComplete: onComplete,
    })

    const ttsStarted = await controller.startTts({
      articleUrl: mkUrl('example.com', '/tts-2'),
      title: 'Two paragraph article',
      paragraphs: ['Paragraph one', 'Paragraph two'],
    })
    expect(ttsStarted).toBe(true)
    expect(tts.speak).toHaveBeenCalledTimes(1)
    tts.emit({ type: 'done', utteranceId: 'utt-1' })
    await flushAsync()
    expect(controller.getState().paragraphIndex).toBe(1)
    expect(tts.speak).toHaveBeenCalledTimes(2)
    media.stop.mockClear()
    tts.emit({ type: 'done', utteranceId: 'utt-2' })
    await flushAsync()
    expect(controller.getState().status).toBe('paused')
    expect(media.stop).toHaveBeenCalled()
    expect(onComplete).toHaveBeenCalledTimes(1)

    const podStarted = await controller.startPodcast({
      audioUrl: mkUrl('cdn.example.com', '/episode.mp3'),
      audioMime: 'audio/mpeg',
      audioDurationSec: 120,
      title: 'Episode',
      articleUrl: mkUrl('example.com', '/episode'),
    })
    expect(podStarted).toBe(true)
    expect(audio.play).toHaveBeenCalled()
    media.emit('next')
    await flushAsync()
    expect(controller.getState().positionSec).toBe(30)
    expect(audio.adapter.currentTime).toBe(30)
    media.emit('prev')
    await flushAsync()
    expect(controller.getState().positionSec).toBe(15)
    media.emit('seekTo', 50)
    await flushAsync()
    expect(controller.getState().positionSec).toBe(50)
    expect(audio.adapter.currentTime).toBe(50)
    media.emit('pause')
    await flushAsync()
    expect(controller.getState().status).toBe('paused')
    media.emit('play')
    await flushAsync()
    expect(controller.getState().status).toBe('playing')
    media.stop.mockClear()
    onComplete.mockClear()
    audio.emit('ended')
    await flushAsync()
    expect(controller.getState().status).toBe('paused')
    expect(media.stop).toHaveBeenCalled()
    expect(onComplete).toHaveBeenCalledTimes(1)
    controller.dispose()
  })

  it('arms 15/30/45/60-minute sleep timers, persists preference and pauses playback on expiry', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    const tts = makeTtsBridge()
    const media = makeMediaBridge()
    const audio = makeAudioAdapter()
    const controller = new MobileAudioController({
      repo,
      ttsBridge: tts.bridge,
      mediaBridge: media.bridge,
      createAudioElement: () => audio.adapter,
    })
    vi.useFakeTimers()
    try {
      const armed = controller.setSleepTimer(15, { nowMs: 1_000 })
      expect(armed.endsAtMs).toBe(1_000 + 15 * 60_000)
      expect(controller.getState().sleepTimerEndsAtMs).toBe(1_000 + 15 * 60_000)
      expect(controller.getSleepTimerRemainingMs(61_000)).toBe(14 * 60_000)
      await vi.advanceTimersByTimeAsync(0)
      expect((await repo.getSettings()).sleepTimerMinutes).toBe(15)

      controller.cancelSleepTimer()
      expect(controller.getState().sleepTimerEndsAtMs).toBeNull()
      await vi.advanceTimersByTimeAsync(0)
      expect((await repo.getSettings()).sleepTimerMinutes).toBe(0)

      expect(controller.setSleepTimer(0, { nowMs: 1_000 }).endsAtMs).toBeNull()

      const started = await controller.startPodcast({
        audioUrl: mkUrl('cdn.example.com', '/sleep.mp3'),
        audioMime: 'audio/mpeg',
        audioDurationSec: 300,
        title: 'Sleep episode',
      })
      expect(started).toBe(true)
      expect(controller.getState().status).toBe('playing')
      controller.setSleepTimer(1, { persist: false, nowMs: 1_000 })
      expect(controller.getState().sleepTimerEndsAtMs).toBe(61_000)
      await vi.advanceTimersByTimeAsync(60_000)
      expect(controller.getState().status).toBe('paused')
      expect(controller.getState().sleepTimerEndsAtMs).toBeNull()
      expect(audio.pause).toHaveBeenCalled()
      expect(media.stop).toHaveBeenCalled()
      controller.dispose()
    } finally {
      vi.useRealTimers()
    }
  })
})
