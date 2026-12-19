import { Capacitor } from '@capacitor/core'
import { GLASSNEWS_LATEST_RELEASE_API } from '@/contracts/release-repository'
import type { FetchLike } from '@/core/http-fetch'
import { createMobileFetch } from '@/mobile/native/http-bridge'

export type MobileReleaseCheckResult =
  | { kind: 'available' | 'same_version' | 'older_release'; currentVersion: string; latestVersion: string }
  | { kind: 'not_published' | 'rate_limited' | 'unreachable' | 'unverified' | 'preview_unavailable' | 'unknown_version' | 'cancelled' }

const MAX_RESPONSE_BYTES = 512 * 1024
const TIMEOUT_MS = 10_000

/** Only stable numeric tags can be compared. Build metadata is not a newer version. */
function stableVersion(value: unknown) {
  if (typeof value !== 'string' || value.length > 96) return null
  const match = /^v?((0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8}))(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(value.trim())
  if (!match) return null
  return { text: match[1]!, numbers: [Number(match[2]), Number(match[3]), Number(match[4])] as const }
}

async function readBoundedObject(response: Response): Promise<Record<string, unknown> | null> {
  if (Number(response.headers.get('content-length')) > MAX_RESPONSE_BYTES) return null
  const body = await response.text()
  if (new TextEncoder().encode(body).length > MAX_RESPONSE_BYTES) return null
  try {
    const obj: unknown = JSON.parse(body)
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj as Record<string, unknown> : null
  } catch {
    return null
  }
}

/** One public GET per explicit action. No assets, downloads, persistence or automatic retries. */
export async function checkMobileRelease(
  currentVersion: string | null,
  options: { signal?: AbortSignal; fetchImpl?: FetchLike } = {},
): Promise<MobileReleaseCheckResult> {
  if (options.signal?.aborted) return { kind: 'cancelled' }
  // Keep the browser's existing static CSP and never use a development proxy
  // that might independently follow upstream redirects.
  if (!options.fetchImpl && !Capacitor.isNativePlatform()) return { kind: 'preview_unavailable' }
  const local = stableVersion(currentVersion)
  if (!local) return { kind: 'unknown_version' }
  const fetchImpl = options.fetchImpl ?? createMobileFetch({
    requireHttps: true, maxRedirects: 0, maxBytes: MAX_RESPONSE_BYTES, timeoutMs: TIMEOUT_MS, devProxyEnabled: false,
  })

  try {
    const response = await fetchImpl(GLASSNEWS_LATEST_RELEASE_API, {
      method: 'GET',
      credentials: 'omit',
      redirect: 'error',
      headers: { Accept: 'application/vnd.github+json' },
      signal: options.signal,
    })
    if (options.signal?.aborted) return { kind: 'cancelled' }
    if (response.redirected || (response.url && response.url !== GLASSNEWS_LATEST_RELEASE_API) ||
      (response.status >= 300 && response.status < 400)) return { kind: 'unverified' }
    if (response.status === 404) return { kind: 'not_published' }
    if (response.status === 429) return { kind: 'rate_limited' }
    if (response.status === 403) {
      const headers = response.headers
      if (headers.get('x-ratelimit-remaining')?.trim() === '0' || headers.has('retry-after')) return { kind: 'rate_limited' }
      const error = await readBoundedObject(response)
      if (typeof error?.message === 'string' && /\brate limit\b.*\bexceeded\b|\bexceeded\b.*\brate limit\b/i.test(error.message)) return { kind: 'rate_limited' }
    }
    if (!response.ok) return { kind: 'unreachable' }

    const release = await readBoundedObject(response)
    if (options.signal?.aborted) return { kind: 'cancelled' }
    const latest = stableVersion(release?.tag_name)
    if (!latest || release?.draft !== false || release?.prerelease !== false) return { kind: 'unverified' }
    const order = latest.numbers[0] - local.numbers[0] || latest.numbers[1] - local.numbers[1] ||
      latest.numbers[2] - local.numbers[2]
    return {
      kind: order > 0 ? 'available' : order < 0 ? 'older_release' : 'same_version',
      currentVersion: local.text,
      latestVersion: latest.text,
    }
  } catch {
    // Raw adapter/server details are not verification evidence or suitable UI text.
    return { kind: options.signal?.aborted ? 'cancelled' : 'unreachable' }
  }
}
