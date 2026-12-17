import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

import {
  synthesizeSpeech,
  testTtsConnection,
  validateTtsBaseUrl,
} from '../electron/backend/tts-service'
import {
  BroadsheetAudioController,
  clampAudioRate,
  detectSpeechLang,
  segmentsFromArticleBlocks,
  type AudioPlaybackHandlers,
  type AudioPlaybackPort,
  type BroadsheetAudioSegment,
  type BroadsheetAudioSnapshot,
  type SpeechHandlers,
  type SpeechPort,
} from '../src/lib/broadsheet-audio'
import {
  DEFAULT_KEYMAP,
  SHORTCUT_ACTION_DEFINITIONS,
  assignKeymapAccelerator,
  detectKeymapConflicts,
  findShortcutActionForEvent,
  normalizeAccelerator,
  resetAllKeymap,
  resetKeymapAccelerator,
  resolveKeymap,
} from '../src/lib/keymap'

const audioBytes = new Uint8Array([0x49, 0x44, 0x33, 0x01, 0x02, 0x03])

describe('R20 Wave W4 · TTS service guards/fallback and broadsheet audio queue', () => {
  it('validates local TTS loopback/LAN/metadata guards and cloud https-only endpoints', () => {
    expect(validateTtsBaseUrl('http://127.0.0.1:8880/v1', 'local').toString()).toBe('http://127.0.0.1:8880/v1')
    expect(validateTtsBaseUrl('http://localhost:8880', 'local').toString()).toBe('http://localhost:8880/')
    expect(validateTtsBaseUrl('http://[::1]:8880/v1', 'local').toString()).toBe('http://[::1]:8880/v1')
    // Private LAN blocked by default, allowed only with explicit allowLan
    expect(() => validateTtsBaseUrl('http://192.168.1.10:8880/v1', 'local', false)).toThrow()
    expect(validateTtsBaseUrl('http://192.168.1.10:8880/v1', 'local', true).toString()).toBe('http://192.168.1.10:8880/v1')
    // Always blocked even with allowLan
    for (const blocked of replacedHosts()) {
      expect(() => validateTtsBaseUrl(blocked, 'local', true), blocked).toThrow()
    }
    // Local mode rejects arbitrary public hosts
    expect(() => validateTtsBaseUrl('https://example.com/v1', 'local', true)).toThrow()
    // Cloud requires https public host and no credentials
    expect(() => validateTtsBaseUrl('http://api.openai.com/v1', 'cloud')).toThrow()
    expect(() => validateTtsBaseUrl('https://127.0.0.1/v1', 'cloud')).toThrow()
    expect(() => validateTtsBaseUrl('https://user:pass@api.openai.com/v1', 'cloud')).toThrow()
    expect(validateTtsBaseUrl('https://api.openai.com/v1', 'cloud').toString()).toBe('https://api.openai.com/v1')
    expect(() => validateTtsBaseUrl('file:///etc/passwd', 'local')).toThrow()
  })

  it('synthesizes local and cloud TTS via strict POST with redirect:error, bounded text and key isolation', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = []
    const fetchImpl = async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), init })
      return new Response(audioBytes, { status: 200, headers: { 'content-type': 'audio/mpeg' } })
    }

    const local = await synthesizeSpeech(
      { text: '你好，世界', engine: 'local-tts', rate: 1.5, voice: 'af_heart' },
      {
        settings: { localBaseUrl: 'http://127.0.0.1:8880/v1', localModel: 'kokoro', allowLanLocalTts: false },
        localApiKey: 'local-secret-token',
        fetchImpl,
      },
    )
    expect(local.ok).toBe(true)
    expect(local.audioBase64).toBe(Buffer.from(audioBytes).toString('base64'))
    expect(local.mimeType).toBe('audio/mpeg')
    expect(calls[0].url).toBe('http://127.0.0.1:8880/v1/audio/speech')
    expect(calls[0].init?.method).toBe('POST')
    expect(calls[0].init?.redirect).toBe('error')
    const localHeaders = new Headers(calls[0].init?.headers as HeadersInit)
    expect(localHeaders.get('authorization')).toBe('Bearer local-secret-token')
    const localBody = JSON.parse(String(calls[0].init?.body))
    expect(localBody).toMatchObject({ model: 'kokoro', input: '你好，世界', voice: 'af_heart', speed: 1.5, response_format: 'mp3' })

    // Metadata/private endpoints are blocked before any network call
    let fetchCalled = false
    const blocked = await synthesizeSpeech(
      { text: 'test', engine: 'local-tts' },
      {
        settings: { localBaseUrl: 'http://169.254.169.254/v1', allowLanLocalTts: true },
        fetchImpl: async () => {
          fetchCalled = true
          return new Response(audioBytes)
        },
      },
    )
    expect(blocked.ok).toBe(false)
    expect(fetchCalled).toBe(false)

    // Cloud requires key and defaults to OpenAI-compatible endpoint
    const missingKey = await synthesizeSpeech(
      { text: 'hello', engine: 'openai-tts' },
      { settings: { cloudBaseUrl: 'https://api.openai.com/v1' }, fetchImpl },
    )
    expect(missingKey.ok).toBe(false)
    expect(missingKey.error).toContain('API Key')

    const cloud = await synthesizeSpeech(
      { text: 'hello cloud', engine: 'openai-tts', rate: 2.5 },
      {
        settings: { cloudBaseUrl: 'https://api.openai.com/v1' },
        cloudApiKey: 'sk-cloud-fixture-123456',
        fetchImpl,
      },
    )
    expect(cloud.ok).toBe(true)
    expect(calls[calls.length - 1].url).toBe('https://api.openai.com/v1/audio/speech')
    const cloudHeaders = new Headers(calls[calls.length - 1].init?.headers as HeadersInit)
    expect(cloudHeaders.get('authorization')).toBe('Bearer sk-cloud-fixture-123456')
    const cloudBody = JSON.parse(String(calls[calls.length - 1].init?.body))
    expect(cloudBody.speed).toBe(2) // clamped

    // Overlong input truncated
    const long = await synthesizeSpeech(
      { text: '字'.repeat(4500), engine: 'local-tts' },
      { settings: { localBaseUrl: 'http://127.0.0.1:8880/v1' }, fetchImpl },
    )
    expect(long.ok).toBe(true)
    expect(long.truncated).toBe(true)
    const trimmed = JSON.parse(String(calls[calls.length - 1].init?.body))
    expect(trimmed.input.length).toBe(4000)

    // Empty text and auth errors are honest
    const empty = await synthesizeSpeech({ text: '   ', engine: 'local-tts' }, { settings: { localBaseUrl: 'http://127.0.0.1:8880/v1' }, fetchImpl })
    expect(empty.ok).toBe(false)
    const denied = await synthesizeSpeech(
      { text: 'hi', engine: 'openai-tts' },
      {
        settings: { cloudBaseUrl: 'https://api.openai.com/v1' },
        cloudApiKey: 'sk-bad-key-123456',
        fetchImpl: async () => new Response('denied', { status: 401 }),
      },
    )
    expect(denied.ok).toBe(false)
    expect(denied.error).toContain('鉴权失败')
  })

  it('keeps edge-online disabled by default and falls back to system voice with explicit marker', async () => {
    const disabled = await synthesizeSpeech(
      { text: 'edge test', engine: 'edge-online' },
      { settings: { edgeOnlineEnabled: false } },
    )
    expect(disabled.ok).toBe(false)
    expect(disabled.fallbackEngine).toBe('system')
    expect(disabled.fallbackReason).toBe('edge_disabled')

    // Enabled but socket fails => explicit fallback marker
    const failed = await synthesizeSpeech(
      { text: 'edge test', engine: 'edge-online' },
      {
        settings: { edgeOnlineEnabled: true },
        webSocketFactory: () => {
          const ws = {
            onopen: null as null | (() => void),
            onmessage: null as null | ((event: { data: unknown }) => void),
            onerror: null as null | ((event: unknown) => void),
            onclose: null as null | (() => void),
            send: () => {},
            close: () => {},
          }
          setTimeout(() => ws.onerror?.(new Error('blocked')), 0)
          return ws
        },
      },
    )
    expect(failed.ok).toBe(false)
    expect(failed.fallbackEngine).toBe('system')
    expect(failed.fallbackReason).toBe('edge_unavailable')

    const systemTest = await testTtsConnection({ engine: 'system' })
    expect(systemTest.ok).toBe(true)
    const edgeTest = await testTtsConnection({ engine: 'edge-online' }, { settings: { edgeOnlineEnabled: false } })
    expect(edgeTest.ok).toBe(false)
    expect(edgeTest.fallbackEngine).toBe('system')
  })
})

function replacedHosts(): string[] {
  return [
    'http://169.254.169.254/latest/meta-data/',
    'http://0.0.0.0:8880/v1',
    'http://metadata.google.internal/v1',
    'http://169.254.1.2/v1',
  ]
}

describe('R20 Wave W4 · broadsheet audio scheduler queue & keymap', () => {
  it('advances system speech segments and finishes cleanly', async () => {
    const spoken: BroadsheetAudioSegment[] = []
    let handlers: SpeechHandlers | null = null
    const speech: SpeechPort = {
      speak(segment, _rate, h) {
        spoken.push(segment)
        handlers = h
        return () => {}
      },
      cancel() {},
    }
    const controller = new BroadsheetAudioController({ speech })
    const snapshots: BroadsheetAudioSnapshot[] = []
    controller.subscribe((snap) => snapshots.push(snap))
    expect(segmentsFromArticleBlocks([
      { type: 'heading', text: '标题' },
      { type: 'paragraph', text: '第一段' },
      { type: 'image', text: '' },
      { type: 'list', items: ['条目一', '条目二'] },
    ])).toHaveLength(4)

    controller.playQueue('测试播报', [
      { id: 'a', text: '第一段' },
      { id: 'b', text: '第二段' },
      { id: 'c', text: '第三段' },
    ])
    expect(spoken.map((s) => s.id)).toEqual(['a'])
    expect(controller.getSnapshot()).toMatchObject({ active: true, state: 'playing', currentIndex: 0, total: 3 })

    handlers!.onEnd()
    expect(spoken.map((s) => s.id)).toEqual(['a', 'b'])
    expect(controller.getSnapshot().currentIndex).toBe(1)

    handlers!.onEnd()
    expect(controller.getSnapshot().currentIndex).toBe(2)
    handlers!.onEnd()
    expect(controller.getSnapshot()).toMatchObject({ active: false, state: 'stopped', currentIndex: -1 })

    expect(clampAudioRate(0.1)).toBe(0.8)
    expect(clampAudioRate(9)).toBe(2)
    expect(detectSpeechLang('Hello world')).toBe('en-US')
    expect(detectSpeechLang('こんにちは')).toBe('ja-JP')
    expect(detectSpeechLang('안녕하세요')).toBe('ko-KR')
    expect(detectSpeechLang('你好世界')).toBe('zh-CN')
  })

  it('plays synthesized audio, supports rate clamp/pause/resume/next/prev and falls back to system speech', async () => {
    const spoken: BroadsheetAudioSegment[] = []
    let speechHandlers: SpeechHandlers | null = null
    const speech: SpeechPort = {
      speak(segment, _rate, h) {
        spoken.push(segment)
        speechHandlers = h
        return () => {}
      },
      cancel() {},
    }
    let playbackHandlers: AudioPlaybackHandlers | null = null
    const played: string[] = []
    const playback: AudioPlaybackPort = {
      play(base64, _mime, _rate, h) {
        played.push(base64)
        playbackHandlers = h
        return () => {}
      },
      stop() {},
    }
    let failNext = false
    const controller = new BroadsheetAudioController({
      speech,
      playback,
      synthesize: async (request) => {
        if (failNext) {
          return { ok: false, engine: request.engine ?? 'openai-tts', fallbackEngine: 'system', fallbackReason: 'edge_unavailable', error: 'fail' }
        }
        return { ok: true, engine: request.engine ?? 'openai-tts', audioBase64: 'QUJD', mimeType: 'audio/mpeg' }
      },
    })
    controller.configure({ engine: 'openai-tts', rate: 1.2 })
    controller.playQueue('云端播报', [
      { id: 'a', text: '一' },
      { id: 'b', text: '二' },
    ])
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(played).toEqual(['QUJD'])
    expect(controller.getSnapshot()).toMatchObject({ state: 'playing', currentIndex: 0, engine: 'openai-tts', rate: 1.2 })
    playbackHandlers!.onEnd()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(controller.getSnapshot().currentIndex).toBe(1)
    expect(played).toEqual(['QUJD', 'QUJD'])

    controller.setRate(5)
    expect(controller.getSnapshot().rate).toBe(2)
    controller.pause()
    expect(controller.getSnapshot().state).toBe('paused')
    controller.resume()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(controller.getSnapshot().state).toBe('playing')
    controller.previous()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(controller.getSnapshot().currentIndex).toBe(0)
    controller.next()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(controller.getSnapshot().currentIndex).toBe(1)

    // Fallback to system speech with explicit notice when provider fails
    failNext = true
    controller.playQueue('回退播报', [{ id: 'f', text: '回退测试' }], 0, { engine: 'edge-online' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(spoken.map((s) => s.id)).toContain('f')
    expect(controller.getSnapshot().notice).toBe('tts-fallback:edge_unavailable')
    speechHandlers!.onError('no_system_voice')
    expect(controller.getSnapshot().error).toBe('no_system_voice')
    expect(controller.getSnapshot().state).toBe('paused')
    controller.stop()
    expect(controller.getSnapshot().active).toBe(false)
    controller.stop()
  })

  it('supports 9 customizable shortcuts with conflict detection and reset', () => {
    expect(SHORTCUT_ACTION_DEFINITIONS).toHaveLength(9)
    expect(Object.keys(DEFAULT_KEYMAP)).toHaveLength(9)
    for (const def of SHORTCUT_ACTION_DEFINITIONS) {
      expect(resolveKeymap(undefined)[def.id]).toBe(def.defaultAccelerator)
    }
    expect(detectKeymapConflicts({})).toEqual([])
    expect(new Set(Object.values(DEFAULT_KEYMAP)).size).toBe(9)

    // Assign conflicting accelerator rejected
    const conflict = assignKeymapAccelerator({}, 'toggleTts', DEFAULT_KEYMAP.openCopilot)
    expect(conflict.ok).toBe(false)
    if (!conflict.ok) expect(conflict.error).toContain('conflict:openCopilot')

    // Invalid accelerator rejected
    const invalid = assignKeymapAccelerator({}, 'toggleTts', 'Shift')
    expect(invalid.ok).toBe(false)

    // Valid override accepted and conflict-free
    const assigned = assignKeymapAccelerator({}, 'toggleTts', 'CommandOrControl+Shift+Y')
    expect(assigned.ok).toBe(true)
    if (assigned.ok) {
      expect(resolveKeymap(assigned.keymap).toggleTts).toBe('CommandOrControl+Shift+Y')
      expect(assigned.conflicts).toEqual([])
    }

    // Reset single and all
    if (assigned.ok) {
      const reset = resetKeymapAccelerator(assigned.keymap, 'toggleTts')
      expect(resolveKeymap(reset).toggleTts).toBe(DEFAULT_KEYMAP.toggleTts)
    }
    expect(resetAllKeymap()).toEqual({})
    expect(detectKeymapConflicts({ closeTab: 'CommandOrControl+W', toggleFind: 'CommandOrControl+W' })).toEqual([
      { accelerator: 'CommandOrControl+W', actions: ['closeTab', 'toggleFind'] },
    ])

    expect(normalizeAccelerator('Ctrl+Shift+A')).toBe(normalizeAccelerator('Shift+Ctrl+A'))
    expect(findShortcutActionForEvent(
      { key: 'a', code: 'KeyA', ctrlKey: true, metaKey: false, altKey: false, shiftKey: true },
      undefined,
    )).toBe('openCopilot')
    expect(findShortcutActionForEvent(
      { key: 'w', code: 'KeyW', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false },
      undefined,
    )).toBe('closeTab')
    expect(findShortcutActionForEvent(
      { key: 'z', code: 'KeyZ', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false },
      undefined,
    )).toBeNull()
  })
})
