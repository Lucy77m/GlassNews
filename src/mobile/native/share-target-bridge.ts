import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { assertSafePublicUrl } from '@/core/http-fetch'

export interface SharedIntentPayload {
  url: string
  title?: string
  rawText?: string
}

export interface GlassNewsShareTargetPluginInterface {
  consumePendingShare(): Promise<{ url?: string | null; title?: string | null; rawText?: string | null }>
  addListener(
    eventName: 'shareReceived',
    listenerFunc: (payload: { url?: string | null; title?: string | null; rawText?: string | null }) => void,
  ): Promise<PluginListenerHandle>
}

const GlassNewsShareTarget = registerPlugin<GlassNewsShareTargetPluginInterface>('GlassNewsShareTarget')

const URL_EXTRACT_REGEX = /https?:\/\/[^\s<>"'`\u3000\uff0c\u3002\uff1b\uff09\u3011\u300b]+/gi
const TRAILING_PUNCT_REGEX = /[),.;:!?'"\u3002\uff0c\uff1b\uff1a\uff01\uff1f\u300d\u300f\u3011\uff09]+$/

/**
 * Extract the first public HTTP(S) URL from Android ACTION_SEND text/plain payload
 * and enforce `assertSafePublicUrl` SSRF guard (rejects loopback, RFC1918, file://, etc.).
 */
export function extractSharedPublicUrl(rawText: string | null | undefined): string | null {
  const input = String(rawText ?? '').trim()
  if (!input) return null
  const matches = input.match(URL_EXTRACT_REGEX)
  if (!matches) return null
  for (const rawCandidate of matches) {
    const cleaned = rawCandidate.replace(TRAILING_PUNCT_REGEX, '').trim()
    if (!cleaned) continue
    try {
      const safe = assertSafePublicUrl(cleaned)
      return safe.toString()
    } catch {
      // Skip unsafe / private / malformed candidates and continue scanning
    }
  }
  return null
}

function normalizePluginPayload(raw: {
  url?: string | null
  title?: string | null
  rawText?: string | null
} | null | undefined): SharedIntentPayload | null {
  if (!raw) return null
  const candidate = raw.url || raw.rawText || ''
  const safeUrl = extractSharedPublicUrl(candidate)
  if (!safeUrl) return null
  const title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : undefined
  const rawText = typeof raw.rawText === 'string' && raw.rawText.trim() ? raw.rawText.trim() : undefined
  return {
    url: safeUrl,
    ...(title ? { title } : {}),
    ...(rawText ? { rawText } : {}),
  }
}

export interface ShareTargetBridgeOptions {
  isNative?: boolean
  plugin?: GlassNewsShareTargetPluginInterface
}

export async function consumePendingSharedTarget(
  options: ShareTargetBridgeOptions = {},
): Promise<SharedIntentPayload | null> {
  const native = options.isNative ?? Capacitor.isNativePlatform()
  if (!native) return null
  if (!options.plugin && !Capacitor.isPluginAvailable('GlassNewsShareTarget')) return null
  try {
    const plugin = options.plugin ?? GlassNewsShareTarget
    const raw = await plugin.consumePendingShare()
    return normalizePluginPayload(raw)
  } catch {
    return null
  }
}

export function subscribeSharedTarget(
  onShare: (payload: SharedIntentPayload) => void,
  options: ShareTargetBridgeOptions = {},
): () => void {
  const native = options.isNative ?? Capacitor.isNativePlatform()
  if (!native) return () => {}
  if (!options.plugin && !Capacitor.isPluginAvailable('GlassNewsShareTarget')) return () => {}

  const plugin = options.plugin ?? GlassNewsShareTarget
  let disposed = false
  let removeFn: (() => Promise<void>) | null = null

  void plugin
    .addListener('shareReceived', (raw) => {
      const normalized = normalizePluginPayload(raw)
      if (normalized) onShare(normalized)
    })
    .then((handle) => {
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
}
