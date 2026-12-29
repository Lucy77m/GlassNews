import { isPrivateOrReservedHost } from '@/core/url-safety'
import {
  CLIP_INTENTS,
  CLIP_MAX_FEEDS,
  CLIP_TITLE_MAX_LENGTH,
  CLIPPER_BRIDGE_MAX_SNAPSHOT_BYTES,
  type ClipIntent,
} from '@/contracts/r37'

const CONTROL_OR_SPACE = /[\s\u0000-\u001f\u007f]/
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g
const MAX_CLIP_PUBLIC_URL_LENGTH = 2048

export type ClipPublicUrlError =
  | 'missing'
  | 'too_long'
  | 'scheme'
  | 'chars'
  | 'invalid'
  | 'credentials'
  | 'port'
  | 'ipv6'
  | 'host'
  | 'private'

export type ClipPublicUrlCheck =
  | { ok: true; url: string }
  | { ok: false; error: ClipPublicUrlError }

export function isClipIntent(value: unknown): value is ClipIntent {
  return typeof value === 'string' && (CLIP_INTENTS as readonly string[]).includes(value)
}

/** 单行归一：折叠空白、清除控制字符，按上限截断且不拆分代理对。 */
export function sanitizeClipText(raw: unknown, maxLength: number): string {
  if (typeof raw !== 'string') return ''
  const collapsed = raw.replace(CONTROL_CHARS, ' ').replace(/\s+/g, ' ').trim()
  if (collapsed.length <= maxLength) return collapsed
  let end = maxLength
  const last = collapsed.charCodeAt(end - 1)
  if (last >= 0xd800 && last <= 0xdbff) end -= 1
  return collapsed.slice(0, end).trim()
}

/** 受控输入编辑：保留用户正在输入的空格，仅清控制字符并按上限截断。 */
export function clipInputText(raw: unknown, maxLength: number): string {
  if (typeof raw !== 'string') return ''
  return raw.replace(CONTROL_CHARS, ' ').slice(0, maxLength)
}

/** 与主进程 `validatePublicArticleUrl` 同口径的公网 SSRF 白名单（渲染进程侧复校）。 */
export function validateClipPublicUrl(rawUrl: unknown): ClipPublicUrlCheck {
  const raw = typeof rawUrl === 'string' ? rawUrl.trim() : ''
  if (!raw) return { ok: false, error: 'missing' }
  if (raw.length > MAX_CLIP_PUBLIC_URL_LENGTH) return { ok: false, error: 'too_long' }
  if (!/^https?:\/\//i.test(raw)) return { ok: false, error: 'scheme' }
  if (CONTROL_OR_SPACE.test(raw) || raw.includes('\\')) return { ok: false, error: 'chars' }
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    return { ok: false, error: 'invalid' }
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return { ok: false, error: 'scheme' }
  if (parsed.username || parsed.password || parsed.host.includes('@')) {
    return { ok: false, error: 'credentials' }
  }
  if (parsed.port !== '' && parsed.port !== '80' && parsed.port !== '443') {
    return { ok: false, error: 'port' }
  }
  if (parsed.protocol === 'http:' && parsed.port === '443') return { ok: false, error: 'port' }
  if (parsed.protocol === 'https:' && parsed.port === '80') return { ok: false, error: 'port' }
  const host = parsed.hostname.toLowerCase()
  if (!host) return { ok: false, error: 'host' }
  if (host.includes('[') || host.includes(']') || host.includes(':')) return { ok: false, error: 'ipv6' }
  if (host.endsWith('.')) return { ok: false, error: 'host' }
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return { ok: false, error: 'private' }
  }
  if (!host.includes('.')) return { ok: false, error: 'host' }
  if (isPrivateOrReservedHost(host)) return { ok: false, error: 'private' }
  return { ok: true, url: parsed.toString() }
}

export function normalizeClipFeeds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const feeds: string[] = []
  for (const item of raw) {
    if (feeds.length >= CLIP_MAX_FEEDS) break
    const checked = validateClipPublicUrl(item)
    if (!checked.ok || seen.has(checked.url)) continue
    seen.add(checked.url)
    feeds.push(checked.url)
  }
  return feeds
}

export function clipSnapshotByteLength(html: string): number {
  return new TextEncoder().encode(html).length
}

export function normalizeClipSnapshotHtml(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw) return undefined
  if (raw.includes('\u0000')) return undefined
  if (clipSnapshotByteLength(raw) > CLIPPER_BRIDGE_MAX_SNAPSHOT_BYTES) return undefined
  return raw
}

export function escapeClipHtmlText(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** 在快照片段前补充受转义的 `<title>`，让本地文档导入器继承可编辑标题。 */
export function buildClipSnapshotHtml(snapshotHtml: string, title: string): string {
  const cleanTitle = sanitizeClipText(title, CLIP_TITLE_MAX_LENGTH)
  if (!cleanTitle) return snapshotHtml
  return `<title>${escapeClipHtmlText(cleanTitle)}</title>\n${snapshotHtml}`
}

export function buildClipSnapshotFileName(title: string, sourceUrl: string): string {
  const cleanTitle = sanitizeClipText(title, CLIP_TITLE_MAX_LENGTH)
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
  let host = 'clip'
  try {
    host = new URL(sourceUrl).hostname || host
  } catch {
    // 保留安全回退名
  }
  const base = (cleanTitle || host || 'clip').replace(/\.(html?|md|txt)$/i, '').trim() || 'clip'
  return `${base}.html`
}
