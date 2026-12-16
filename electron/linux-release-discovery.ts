import { getBackendFetch, type FetchLike } from './backend/net-client'

const RELEASES = 'https://github.com/Lucy77m/GlassNews/releases'
export const LINUX_RELEASE_API = 'https://api.github.com/repos/Lucy77m/GlassNews/releases?per_page=20'
const MAX_BYTES = 2 * 1024 * 1024

type Version = { value: string; base: number[]; pre: string[] }
type LinuxRelease = { version: string; newer: boolean; releasePage: string; releaseDate?: string }

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined

// Restrict discovery to canonical versioned package names. Build metadata and
// non-SemVer tags are not part of this release channel.
function parseVersion(value: string): Version | undefined {
  const match = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/.exec(value)
  if (value.length > 100 || !match || match[0] !== value) return
  const pre = match[4]?.split('.') ?? []
  if (pre.some(part => /^0\d+$/.test(part))) return
  return { value, base: match.slice(1, 4).map(Number), pre }
}

function compareVersion(a: Version, b: Version): number {
  for (let i = 0; i < a.base.length; i++) {
    if (a.base[i] !== b.base[i]) return a.base[i]! - b.base[i]!
  }
  if (!a.pre.length || !b.pre.length) return Number(!a.pre.length) - Number(!b.pre.length)
  for (let i = 0; i < Math.min(a.pre.length, b.pre.length); i++) {
    const x = a.pre[i]!
    const y = b.pre[i]!
    if (x === y) continue
    const xn = /^\d+$/.test(x)
    const yn = /^\d+$/.test(y)
    if (xn !== yn) return xn ? -1 : 1
    if (xn && x.length !== y.length) return x.length - y.length
    return x < y ? -1 : 1
  }
  return a.pre.length - b.pre.length
}

export function selectLinuxRelease(
  payload: unknown,
  currentVersion: string,
  format: 'deb' | 'AppImage',
  includePrerelease: boolean,
): LinuxRelease | null {
  if (!Array.isArray(payload)) throw Error('unexpected release response')
  const current = parseVersion(currentVersion)
  if (!current) throw Error('unsupported local version')
  let best: { version: Version; releasePage: string; releaseDate?: string } | undefined
  for (const value of payload.slice(0, 20)) {
    const raw = asRecord(value)
    if (typeof raw?.tag_name !== 'string' || typeof raw.draft !== 'boolean' ||
        typeof raw.prerelease !== 'boolean' || !Array.isArray(raw.assets)) throw Error('invalid release record')
    if (raw.draft || (raw.prerelease && !includePrerelease) || !raw.tag_name.startsWith('v')) continue
    const version = parseVersion(raw.tag_name.slice(1))
    if (!version || (version.pre.length && !includePrerelease)) continue
    const name = 'GlassNews-' + version.value + (format === 'deb' ? '-amd64.deb' : '-x86_64.AppImage')
    const download = RELEASES + '/download/' + raw.tag_name + '/' + name
    if (!raw.assets.some((asset: unknown) => {
      const entry = asRecord(asset)
      return entry?.name === name && entry.browser_download_url === download && entry.state === 'uploaded' &&
        typeof entry.size === 'number' && Number.isSafeInteger(entry.size) && entry.size > 0
    })) continue
    if (!best || compareVersion(version, best.version) > 0) {
      const releaseDate = typeof raw.published_at === 'string' && Number.isFinite(Date.parse(raw.published_at))
        ? new Date(raw.published_at).toISOString()
        : undefined
      best = { version, releasePage: RELEASES + '/tag/' + raw.tag_name, releaseDate }
    }
  }
  if (!best) return null
  return { ...best, version: best.version.value, newer: compareVersion(best.version, current) > 0 }
}

export async function checkLinuxRelease(options: {
  currentVersion: string
  format: 'deb' | 'AppImage'
  includePrerelease: boolean
  signal: AbortSignal
  fetchImpl?: FetchLike
}): Promise<LinuxRelease | null> {
  const signal = AbortSignal.any([options.signal, AbortSignal.timeout(10_000)])
  const fetcher = options.fetchImpl ?? getBackendFetch(LINUX_RELEASE_API)
  const response = await fetcher(LINUX_RELEASE_API, {
    method: 'GET',
    signal,
    credentials: 'omit',
    redirect: 'error',
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'GlassNews' },
  })
  if (!response.ok || (response.url && response.url !== LINUX_RELEASE_API) || !response.body) {
    void response.body?.cancel().catch(() => {})
    throw Error('release metadata unavailable')
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let size = 0
  let json = ''
  try {
    for (;;) {
      signal.throwIfAborted()
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > MAX_BYTES) throw Error('release metadata too large')
      json += decoder.decode(value, { stream: true })
    }
  } finally {
    void reader.cancel().catch(() => {})
    reader.releaseLock()
  }
  json += decoder.decode()
  signal.throwIfAborted()
  return selectLinuxRelease(JSON.parse(json), options.currentVersion, options.format, options.includePrerelease)
}
