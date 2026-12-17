/**
 * R23 导出回跳链纯函数：只在导出内容尾部追加 `glassnews://topic/<id>` 或
 * `glassnews://dossier/<id>`，不触碰任何凭据或网络；公众号安全 HTML 绝不使用本模块。
 */
export const GLASSNEWS_PROTOCOL = 'glassnews'
export const DEEPLINK_EXPORT_MARKER = 'GlassNews 回跳'

const SAFE_DEEP_LINK_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/

export function isSafeDeepLinkId(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false
  const trimmed = raw.trim()
  return trimmed.length > 0 && trimmed.length <= 128 && SAFE_DEEP_LINK_ID.test(trimmed)
}

export function buildTopicDeepLink(topicId: unknown): string | undefined {
  if (!isSafeDeepLinkId(topicId)) return undefined
  return `${GLASSNEWS_PROTOCOL}://topic/${encodeURIComponent(String(topicId).trim())}`
}

export function buildDossierDeepLink(dossierId: unknown): string | undefined {
  if (!isSafeDeepLinkId(dossierId)) return undefined
  return `${GLASSNEWS_PROTOCOL}://dossier/${encodeURIComponent(String(dossierId).trim())}`
}

export function buildArticleDeepLink(articleUrl: unknown): string | undefined {
  const raw = typeof articleUrl === 'string' ? articleUrl.trim() : ''
  if (!/^https?:\/\//i.test(raw) || raw.length > 2048) return undefined
  return `${GLASSNEWS_PROTOCOL}://article?url=${encodeURIComponent(raw)}`
}

/**
 * 由 `glassnewsId`（`dossier:<id>` / `topic:<id>`）或导出 kind 推导回跳链；
 * 仅产出 topic / dossier 两种白名单路由，其余类型返回 undefined。
 */
export function buildExportDeepLink(input: {
  kind?: string
  glassnewsId?: string | null
}): string | undefined {
  const rawId = typeof input.glassnewsId === 'string' ? input.glassnewsId.trim() : ''
  const lower = rawId.toLowerCase()
  if (lower.startsWith('dossier:')) return buildDossierDeepLink(rawId.slice('dossier:'.length))
  if (lower.startsWith('topic:')) return buildTopicDeepLink(rawId.slice('topic:'.length))
  if (input.kind === 'dossier' && rawId) return buildDossierDeepLink(rawId)
  if (input.kind === 'topic' && rawId) return buildTopicDeepLink(rawId)
  return undefined
}

/** 幂等在 Markdown 尾部追加回跳链；已含同一链接或禁用时原样返回。 */
export function appendDeepLinkToMarkdown(markdown: string, deepLink?: string | null): string {
  const link = typeof deepLink === 'string' ? deepLink.trim() : ''
  const body = typeof markdown === 'string' ? markdown : ''
  if (!link || !link.startsWith(`${GLASSNEWS_PROTOCOL}://`)) return body
  if (body.includes(link)) return body
  const trimmed = body.replace(/\s+$/, '')
  const prefix = trimmed ? `${trimmed}\n\n---\n\n` : ''
  return `${prefix}${DEEPLINK_EXPORT_MARKER}：${link}\n`
}

/** 读取 `reading.includeDeepLinkInExports`（默认 true，仅显式 false 时关闭）。 */
export function isExportDeepLinkEnabled(rawSettings: unknown): boolean {
  if (!rawSettings || typeof rawSettings !== 'object') return true
  const reading = (rawSettings as Record<string, unknown>).reading
  if (!reading || typeof reading !== 'object') return true
  return (reading as Record<string, unknown>).includeDeepLinkInExports !== false
}
