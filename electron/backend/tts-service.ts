import { randomUUID } from 'node:crypto'
import type {
  BroadsheetTtsEngine,
  BroadsheetTtsSettings,
  TtsSynthesizeRequest,
  TtsSynthesizeResult,
  TtsTestRequest,
  TtsTestResult,
} from '../../src/contracts/r20'
import type { FetchLike } from './net-client'
import { assertSafeHttpsPublicUrl, isPrivateOrReservedHost } from './watch-net'

export const TTS_TIMEOUT_MS = 15_000
export const TTS_MAX_AUDIO_BYTES = 15 * 1024 * 1024
export const TTS_MAX_INPUT_CHARS = 4000
const DEFAULT_CLOUD_BASE_URL = 'https://api.openai.com/v1'
const EDGE_TRUSTED_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4'

export interface TtsServiceOptions {
  settings?: BroadsheetTtsSettings
  fetchImpl?: FetchLike
  localApiKey?: string | null
  cloudApiKey?: string | null
  webSocketFactory?: (url: string) => EdgeWebSocketLike
  now?: () => number
}

interface EdgeWebSocketLike {
  binaryType?: string
  onopen?: (() => void) | null
  onmessage?: ((event: { data: unknown }) => void) | null
  onerror?: ((event: unknown) => void) | null
  onclose?: (() => void) | null
  send: (data: string | Uint8Array) => void
  close: () => void
}

function isLoopbackHost(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, '')
  return host === 'localhost' || host === '::1' || host === '127.0.0.1' || /^127\./.test(host)
}

function isAlwaysBlockedHost(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, '')
  return (
    host === '0.0.0.0' ||
    host === '::' ||
    host === '169.254.169.254' ||
    host === 'metadata.google.internal' ||
    host.startsWith('169.254.') ||
    host.startsWith('fe80:')
  )
}

/**
 * 校验 TTS 端点：
 * - local-tts 默认仅放行本机回环；allowLanLocalTts 显式开启时才放行私有局域网；
 *   任何模式都硬拒绝 169.254.169.254 / 0.0.0.0 / 链路本地与云元数据地址。
 * - openai-tts 仅允许公网 https 地址。
 */
export function validateTtsBaseUrl(raw: string, mode: 'local' | 'cloud', allowLan = false): URL {
  const value = String(raw ?? '').trim()
  if (!value) throw new Error('TTS 服务地址为空')
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    throw new Error('TTS 服务地址格式无效')
  }
  if (parsed.username || parsed.password) throw new Error('TTS 服务地址不允许携带凭据')
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('TTS 服务仅支持 http/https 协议')
  }
  if (isAlwaysBlockedHost(parsed.hostname)) {
    throw new Error('为保护本机安全，禁止访问云元数据、链路本地或 0.0.0.0 地址')
  }
  if (mode === 'cloud') {
    if (parsed.protocol !== 'https:') throw new Error('云端 TTS 仅允许 https 地址')
    assertSafeHttpsPublicUrl(parsed.toString())
    return parsed
  }
  if (isLoopbackHost(parsed.hostname)) return parsed
  if (isPrivateOrReservedHost(parsed.hostname)) {
    if (!allowLan) {
      throw new Error('本地 TTS 默认仅允许本机回环地址（127.0.0.1 / localhost / [::1]）；如确需局域网地址请在设置中显式开启')
    }
    return parsed
  }
  throw new Error('本地 TTS 仅允许本机回环或已显式授权的局域网地址')
}

function buildSpeechEndpoint(baseUrl: string, mode: 'local' | 'cloud'): string {
  const parsed = new URL(baseUrl)
  const path = parsed.pathname.replace(/\/+$/, '')
  if (/\/audio\/speech$/i.test(path)) return parsed.toString()
  if (!path || path === '/') {
    parsed.pathname = mode === 'cloud' ? '/v1/audio/speech' : '/v1/audio/speech'
  } else {
    parsed.pathname = `${path}/audio/speech`
  }
  return parsed.toString()
}

function clampRate(raw: unknown): number {
  const numeric = Number(raw)
  if (!Number.isFinite(numeric)) return 1
  return Math.min(2, Math.max(0.8, Math.round(numeric * 10) / 10))
}

function readBoundedAudio(response: Response, maxBytes: number): Promise<Uint8Array> {
  const lenHeader = response.headers.get('content-length')
  if (lenHeader && Number(lenHeader) > maxBytes) {
    return Promise.reject(new Error(`音频响应超过 ${Math.round(maxBytes / (1024 * 1024))} MB 限制`))
  }
  if (!response.body) {
    return response.arrayBuffer().then((buffer) => {
      if (buffer.byteLength > maxBytes) throw new Error(`音频响应超过 ${Math.round(maxBytes / (1024 * 1024))} MB 限制`)
      return new Uint8Array(buffer)
    })
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  return (async () => {
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (!value) continue
        total += value.byteLength
        if (total > maxBytes) {
          await reader.cancel().catch(() => {})
          throw new Error(`音频响应超过 ${Math.round(maxBytes / (1024 * 1024))} MB 限制`)
        }
        chunks.push(value)
      }
    } finally {
      reader.releaseLock()
    }
    const merged = new Uint8Array(total)
    let offset = 0
    for (const chunk of chunks) {
      merged.set(chunk, offset)
      offset += chunk.byteLength
    }
    return merged
  })()
}

function redactError(message: string): string {
  return message
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer ••••')
    .replace(/\b(?:sk|tvly|BSA)[-_A-Za-z0-9]{6,}\b/g, '••••')
    .slice(0, 300)
}

async function synthesizeHttp(
  engine: 'local-tts' | 'openai-tts',
  request: TtsSynthesizeRequest,
  options: TtsServiceOptions,
  startedAt: number,
): Promise<TtsSynthesizeResult> {
  const settings = options.settings ?? {}
  const text = String(request.text ?? '').trim()
  if (!text) return { ok: false, engine, error: '朗读文本为空' }
  const truncated = text.length > TTS_MAX_INPUT_CHARS
  const input = truncated ? text.slice(0, TTS_MAX_INPUT_CHARS) : text
  const rate = clampRate(request.rate ?? settings.rate)
  const mode = engine === 'local-tts' ? 'local' : 'cloud'

  let baseUrl: string
  let apiKey: string | null = null
  if (mode === 'local') {
    baseUrl = String(settings.localBaseUrl ?? '').trim()
    apiKey = options.localApiKey ?? null
  } else {
    baseUrl = String(settings.cloudBaseUrl ?? '').trim() || DEFAULT_CLOUD_BASE_URL
    apiKey = options.cloudApiKey ?? null
  }

  let endpoint: string
  try {
    const validated = validateTtsBaseUrl(baseUrl, mode, settings.allowLanLocalTts === true)
    endpoint = buildSpeechEndpoint(validated.toString(), mode)
  } catch (error) {
    return { ok: false, engine, error: error instanceof Error ? error.message : 'TTS 端点无效' }
  }
  if (mode === 'cloud' && !apiKey?.trim()) {
    return { ok: false, engine, error: '云端 TTS 尚未配置 API Key（仅存本机 safeStorage）' }
  }

  const model =
    String(request.model ?? '').trim() ||
    (mode === 'local' ? String(settings.localModel ?? '').trim() || 'kokoro' : String(settings.cloudModel ?? '').trim() || 'gpt-4o-mini-tts')
  const voice =
    String(request.voice ?? '').trim() ||
    (mode === 'local' ? String(settings.localVoice ?? '').trim() || 'af_heart' : String(settings.cloudVoice ?? '').trim() || 'alloy')

  let fetchImpl = options.fetchImpl
  if (!fetchImpl) {
    const net = await import('./net-client')
    fetchImpl = net.getBackendFetch(endpoint)
  }
  const headers: Record<string, string> = { 'Content-Type': 'application/json', accept: 'audio/mpeg, audio/*' }
  if (apiKey?.trim()) headers.Authorization = `Bearer ${apiKey.trim()}`

  try {
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model, input, voice, response_format: 'mp3', speed: rate }),
      redirect: 'error',
      signal: AbortSignal.timeout(TTS_TIMEOUT_MS),
    })
    if (!response.ok) {
      await response.body?.cancel().catch(() => {})
      return {
        ok: false,
        engine,
        error: response.status === 401 || response.status === 403 ? 'TTS 服务鉴权失败，请检查 API Key' : `TTS 服务返回状态 ${response.status}`,
        latencyMs: (options.now?.() ?? Date.now()) - startedAt,
      }
    }
    const bytes = await readBoundedAudio(response, TTS_MAX_AUDIO_BYTES)
    if (bytes.byteLength === 0) return { ok: false, engine, error: 'TTS 服务返回了空音频' }
    const mimeType = (response.headers.get('content-type') ?? '').split(';')[0].trim() || 'audio/mpeg'
    return {
      ok: true,
      engine,
      audioBase64: Buffer.from(bytes).toString('base64'),
      mimeType,
      ...(truncated ? { truncated: true } : {}),
      latencyMs: (options.now?.() ?? Date.now()) - startedAt,
    }
  } catch (error) {
    return {
      ok: false,
      engine,
      error: redactError(error instanceof Error ? error.message : String(error)),
      latencyMs: (options.now?.() ?? Date.now()) - startedAt,
    }
  }
}

function binaryToUint8(data: unknown): Uint8Array | null {
  if (data instanceof Uint8Array) return data
  if (typeof Buffer !== 'undefined' && Buffer.isBuffer(data)) return new Uint8Array(data)
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  return null
}

function extractEdgeAudioFrame(frame: Uint8Array): Uint8Array | null {
  const head = Buffer.from(frame.subarray(0, Math.min(frame.byteLength, 400))).toString('utf8')
  if (!head.includes('Path:audio')) return null
  const marker = Buffer.from(frame).indexOf(Buffer.from('\r\n\r\n', 'utf8'))
  if (marker < 0) return null
  return frame.subarray(marker + 4)
}

async function synthesizeEdgeOnline(
  request: TtsSynthesizeRequest,
  options: TtsServiceOptions,
  startedAt: number,
): Promise<TtsSynthesizeResult> {
  const settings = options.settings ?? {}
  if (settings.edgeOnlineEnabled !== true) {
    return {
      ok: false,
      engine: 'edge-online',
      fallbackEngine: 'system',
      fallbackReason: 'edge_disabled',
      error: 'Edge 在线语音默认关闭，可在听读设置中显式开启；已回退系统本机语音',
      latencyMs: (options.now?.() ?? Date.now()) - startedAt,
    }
  }
  const text = String(request.text ?? '').trim()
  if (!text) return { ok: false, engine: 'edge-online', fallbackEngine: 'system', fallbackReason: 'empty_text', error: '朗读文本为空' }
  const truncated = text.length > TTS_MAX_INPUT_CHARS
  const input = truncated ? text.slice(0, TTS_MAX_INPUT_CHARS) : text
  const rate = clampRate(request.rate ?? settings.rate)
  const wsFactory:
    | ((url: string) => EdgeWebSocketLike)
    | null =
    options.webSocketFactory ??
    ((globalThis as unknown as { WebSocket?: new (url: string) => EdgeWebSocketLike }).WebSocket as
      | ((url: string) => EdgeWebSocketLike)
      | undefined) ??
    null
  if (!wsFactory) {
    return {
      ok: false,
      engine: 'edge-online',
      fallbackEngine: 'system',
      fallbackReason: 'edge_ws_unavailable',
      error: '当前运行环境不支持 WebSocket，已回退系统本机语音',
    }
  }
  const voice = String(settings.edgeVoice ?? '').trim() || 'zh-CN-XiaoxiaoNeural'
  const ratePercent = Math.round((rate - 1) * 100)
  const rateText = `${ratePercent >= 0 ? '+' : ''}${ratePercent}%`
  const connectionId = randomUUID().replace(/-/g, '')
  const url = `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=${EDGE_TRUSTED_TOKEN}&ConnectionId=${connectionId}`
  const escaped = input.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const ssml = `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='zh-CN'><voice name='${voice}'><prosody pitch='+0Hz' rate='${rateText}' volume='+0%'>${escaped}</prosody></voice></speak>`

  return new Promise<TtsSynthesizeResult>((resolve) => {
    let settled = false
    const chunks: Uint8Array[] = []
    let total = 0
    let socket: EdgeWebSocketLike | null = null
    const finish = (result: TtsSynthesizeResult) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try {
        socket?.close()
      } catch {
        // ignore close failure
      }
      resolve(result)
    }
    const fallback = (reason: string, error: string) =>
      finish({
        ok: false,
        engine: 'edge-online',
        fallbackEngine: 'system',
        fallbackReason: reason,
        error,
        latencyMs: (options.now?.() ?? Date.now()) - startedAt,
      })
    const timer = setTimeout(() => fallback('edge_timeout', 'Edge 在线语音超时，已回退系统本机语音'), 8000)
    try {
      const ws = wsFactory(url)
      socket = ws
      ws.binaryType = 'arraybuffer'
      ws.onopen = () => {
        try {
          const ts = new Date().toUTCString()
          ws.send(
            `X-Timestamp:${ts}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}`,
          )
          ws.send(
            `X-RequestId:${connectionId}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${ts}Z\r\nPath:ssml\r\n\r\n${ssml}`,
          )
        } catch {
          fallback('edge_send_failed', 'Edge 在线语音发送失败，已回退系统本机语音')
        }
      }
      ws.onmessage = (event) => {
        const binary = binaryToUint8(event.data)
        if (binary) {
          const audio = extractEdgeAudioFrame(binary)
          if (audio && audio.byteLength > 0) {
            total += audio.byteLength
            if (total > TTS_MAX_AUDIO_BYTES) {
              fallback('edge_too_large', 'Edge 在线语音响应超过大小限制，已回退系统本机语音')
              return
            }
            chunks.push(audio)
          }
          return
        }
        if (typeof event.data === 'string' && event.data.includes('Path:turn.end')) {
          if (total === 0) {
            fallback('edge_empty', 'Edge 在线语音未返回音频，已回退系统本机语音')
            return
          }
          const merged = new Uint8Array(total)
          let offset = 0
          for (const chunk of chunks) {
            merged.set(chunk, offset)
            offset += chunk.byteLength
          }
          finish({
            ok: true,
            engine: 'edge-online',
            audioBase64: Buffer.from(merged).toString('base64'),
            mimeType: 'audio/mpeg',
            ...(truncated ? { truncated: true } : {}),
            latencyMs: (options.now?.() ?? Date.now()) - startedAt,
          })
        }
      }
      ws.onerror = () => fallback('edge_unavailable', 'Edge 在线语音连接失败，已回退系统本机语音')
      ws.onclose = () => {
        if (total > 0) return
        fallback('edge_closed', 'Edge 在线语音连接已关闭，已回退系统本机语音')
      }
    } catch {
      fallback('edge_unavailable', 'Edge 在线语音不可用，已回退系统本机语音')
    }
  })
}

export async function synthesizeSpeech(
  request: TtsSynthesizeRequest,
  options: TtsServiceOptions = {},
): Promise<TtsSynthesizeResult> {
  const startedAt = options.now?.() ?? Date.now()
  const engine: BroadsheetTtsEngine = request.engine ?? options.settings?.engine ?? 'system'
  if (engine === 'system') {
    return { ok: false, engine: 'system', error: '系统语音由渲染进程 Web Speech API 直接播放，无需主进程合成' }
  }
  if (engine === 'local-tts' || engine === 'openai-tts') {
    return synthesizeHttp(engine, request, options, startedAt)
  }
  if (engine === 'edge-online') {
    return synthesizeEdgeOnline(request, options, startedAt)
  }
  return { ok: false, engine, error: '未知的听读引擎' }
}

export async function testTtsConnection(
  request: TtsTestRequest = {},
  options: TtsServiceOptions = {},
): Promise<TtsTestResult> {
  const startedAt = options.now?.() ?? Date.now()
  const engine: BroadsheetTtsEngine = request.engine ?? options.settings?.engine ?? 'system'
  if (engine === 'system') {
    return { ok: true, engine, latencyMs: 0 }
  }
  if (engine === 'edge-online') {
    const result = await synthesizeEdgeOnline({ text: '测试', engine, rate: 1 }, options, startedAt)
    if (result.ok) return { ok: true, engine: 'edge-online', latencyMs: result.latencyMs ?? 0 }
    return {
      ok: false,
      engine: 'edge-online',
      latencyMs: result.latencyMs ?? 0,
      ...(result.fallbackEngine ? { fallbackEngine: result.fallbackEngine } : {}),
      error: result.error,
    }
  }
  const synth = await synthesizeHttp(
    engine as 'local-tts' | 'openai-tts',
    { text: '测试朗读连接', engine, rate: 1 },
    options,
    startedAt,
  )
  if (synth.ok) return { ok: true, engine, latencyMs: synth.latencyMs ?? 0 }
  return {
    ok: false,
    engine,
    latencyMs: synth.latencyMs ?? 0,
    ...(synth.fallbackEngine ? { fallbackEngine: synth.fallbackEngine } : {}),
    error: synth.error,
  }
}
