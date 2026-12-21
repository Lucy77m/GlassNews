import type { SourceItem, TopicCluster } from '../contracts/glassnews'

const TRACKING_PARAM_NAMES = new Set([
  'spm',
  'from',
  'ref',
  'source',
  'vd_source',
  'fbclid',
  'gclid',
  'yclid',
  'mc_cid',
  'mc_eid',
  'igshid',
  'share_token',
  'share_source',
  'isappinstalled',
  'wfr',
  's_trans',
  's_channel',
  'scene',
  'subscene',
  'clicktime',
  'enterid',
  'sessionid',
  'chksm',
  'mpshare',
])

export function isReadTrackingParam(name: string): boolean {
  const lower = name.toLowerCase()
  return lower.startsWith('utm_') || TRACKING_PARAM_NAMES.has(lower)
}

export function normalizeReadUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim()
  if (!trimmed) return ''
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return ''
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return ''
  }

  parsed.protocol = parsed.protocol.toLowerCase()
  parsed.hostname = parsed.hostname.toLowerCase()
  parsed.hash = ''

  if (
    (parsed.protocol === 'http:' && parsed.port === '80') ||
    (parsed.protocol === 'https:' && parsed.port === '443')
  ) {
    parsed.port = ''
  }

  const keptParams: Array<[string, string]> = []
  parsed.searchParams.forEach((value, key) => {
    if (isReadTrackingParam(key)) {
      return
    }
    keptParams.push([key, value])
  })
  keptParams.sort(([aKey, aVal], [bKey, bVal]) =>
    aKey === bKey ? aVal.localeCompare(bVal) : aKey.localeCompare(bKey),
  )

  const search = new URLSearchParams()
  for (const [key, value] of keptParams) {
    search.append(key, value)
  }
  const queryString = search.toString()

  let pathname = parsed.pathname.replace(/\/+$/, '')
  if (!pathname) pathname = ''

  const origin = `${parsed.protocol}//${parsed.host}`
  return `${origin}${pathname}${queryString ? `?${queryString}` : ''}`
}

export function toTopicReadKey(topicId: string): string {
  const trimmed = topicId.trim()
  return trimmed ? `topic:${trimmed}` : ''
}

export function toUrlReadKey(rawUrl: string): string {
  const normalized = normalizeReadUrl(rawUrl)
  return normalized ? `url:${normalized}` : ''
}

export function normalizeReadItemKey(rawKey: string): { key: string; kind: 'topic' | 'url' } | null {
  const trimmed = rawKey.trim()
  if (!trimmed) return null
  if (trimmed.startsWith('topic:')) {
    const id = trimmed.slice('topic:'.length).trim()
    return id ? { key: `topic:${id}`, kind: 'topic' } : null
  }
  if (trimmed.startsWith('url:')) {
    const normalized = normalizeReadUrl(trimmed.slice('url:'.length))
    return normalized ? { key: `url:${normalized}`, kind: 'url' } : null
  }
  if (/^https?:\/\//i.test(trimmed)) {
    const normalized = normalizeReadUrl(trimmed)
    return normalized ? { key: `url:${normalized}`, kind: 'url' } : null
  }
  return null
}

export function getClusterReadKeys(cluster: Pick<TopicCluster, 'id' | 'sources'>): string[] {
  const keys: string[] = []
  const topicKey = toTopicReadKey(cluster.id)
  if (topicKey) keys.push(topicKey)
  if (cluster.sources.length === 1 && cluster.sources[0]?.url) {
    const urlKey = toUrlReadKey(cluster.sources[0].url)
    if (urlKey) keys.push(urlKey)
  }
  return keys
}

export function isClusterReadInSet(
  cluster: Pick<TopicCluster, 'id' | 'sources'>,
  readKeys: ReadonlySet<string>,
): boolean {
  const topicKey = toTopicReadKey(cluster.id)
  if (topicKey && readKeys.has(topicKey)) return true
  if (cluster.sources.length === 1 && cluster.sources[0]?.url) {
    const urlKey = toUrlReadKey(cluster.sources[0].url)
    if (urlKey && readKeys.has(urlKey)) return true
  }
  return false
}

export function isSourceReadInSet(
  source: Pick<SourceItem, 'url'>,
  readKeys: ReadonlySet<string>,
): boolean {
  const urlKey = toUrlReadKey(source.url)
  return Boolean(urlKey && readKeys.has(urlKey))
}

/**
 * Filter a list for "仅看未读" mode while keeping the currently reading item
 * pinned in place so clicking or reading an item does not make it vanish mid-read.
 */
export function filterUnreadWithPinnedActive<T>(
  items: readonly T[],
  unreadOnly: boolean,
  isRead: (item: T) => boolean,
  getId: (item: T) => string,
  pinnedActiveId: string | null,
): T[] {
  if (!unreadOnly) return [...items]
  return items.filter((item) => !isRead(item) || (pinnedActiveId !== null && getId(item) === pinnedActiveId))
}
