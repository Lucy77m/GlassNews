import { createHash } from 'node:crypto'
import { parseHTML } from 'linkedom'
import type {
  ArticleBlock,
  ArticleContentSource,
  ArticleRichMeta,
} from '../../src/contracts/backend'
import type {
  AiEntityTag,
  NetworkMode,
  Platform,
  RegionTag,
  SentimentPolarity,
  SourceItem,
} from '../../src/contracts/glassnews'
import type { SourceCategory } from './sources/types'
import type { getDatabase, DbRow } from './database'
import { safeImageUrl } from './image-proxy'
import {
  blocksToPlainText,
  cleanInlineText,
  htmlFragmentToBlocks,
  type ExtractedArticlePayload,
} from './article-blocks'

/**
 * 文章元数据与本地抽取策略：富媒体卡片信息、相关本地来源、快路径解析与 JSON-LD / __NEXT_DATA__ 兜底。
 */

export const ARTICLE_CACHE_TTL_MS = 24 * 60 * 60 * 1000

export const FULLTEXT_PLATFORMS = new Set<string>([
  'cls',
  'thepaper',
  'ithome',
  'sspai',
  'juejin',
  'qbitai',
  'aibase',
  'wallstreetcn',
  'qqnews',
  'netease',
  'kr36',
  'jin10',
  'gelonghui',
  'eastmoney',
  'ifeng',
  'chinanews',
  'v2ex',
  'geekpark',
  'hupu',
  'smzdm',
  'rss',
  'hn',
  'anthropic',
])

const ENGLISH_STOPWORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'that',
  'this',
  'are',
  'was',
  'were',
  'new',
  'how',
  'why',
  'what',
  'when',
  'about',
  'into',
  'over',
  'after',
  'more',
])

const LOGIN_WALL_HOSTS = new Set([
  'weibo.com',
  'www.weibo.com',
  's.weibo.com',
  'm.weibo.cn',
  'x.com',
  'www.x.com',
  'twitter.com',
  'www.twitter.com',
  'douyin.com',
  'www.douyin.com',
  'reddit.com',
  'www.reddit.com',
  'old.reddit.com',
])

export function hashUrl(url: string): string {
  return createHash('sha256').update(url).digest('hex').slice(0, 24)
}

export function normalizeArticleUrl(rawUrl: string): string {
  const parsed = safeImageUrl(rawUrl.trim())
  parsed.hash = ''
  parsed.hostname = parsed.hostname.toLowerCase()
  return parsed.toString()
}

export function isLoginWallHost(hostname: string): boolean {
  const host = hostname.toLowerCase()
  if (LOGIN_WALL_HOSTS.has(host)) return true
  return host.endsWith('.weibo.com') || host.endsWith('.weibo.cn') || host.endsWith('.x.com')
}


export function isRedirectedToLoginOrVerify(finalUrl: string): boolean {
  const lower = finalUrl.toLowerCase()
  return (
    lower.includes('passport.') ||
    lower.includes('/login') ||
    lower.includes('/signin') ||
    lower.includes('captcha') ||
    lower.includes('/verify')
  )
}

export function isWafChallengeHtml(html: string): boolean {
  const lower = html.slice(0, 6000).toLowerCase()
  const titleMatch = lower.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
  const title = titleMatch?.[1]?.trim() ?? ''
  if (
    title.includes('访问验证') ||
    title.includes('安全验证') ||
    title.includes('just a moment') ||
    title.includes('access denied') ||
    title.includes('请登录')
  ) {
    return true
  }
  if (
    (lower.includes('aliyun') && lower.includes('waf')) ||
    lower.includes('renderwaf') ||
    lower.includes('__waf')
  ) {
    return true
  }
  const textOnly = cleanInlineText(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
  return (
    textOnly.length < 300 &&
    (lower.includes('waf') ||
      lower.includes('captcha') ||
      lower.includes('访问验证') ||
      lower.includes('安全验证') ||
      lower.includes('请先登录'))
  )
}


export function parseRawPayload(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== 'string' || !raw.trim()) return null
  try {
    const parsed = JSON.parse(raw) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

function normalizeHttpOrProtocolRelativeUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  const withScheme = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed
  try {
    return safeImageUrl(withScheme).toString()
  } catch {
    return undefined
  }
}

function formatCompactCountZh(value: unknown): string {
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) return ''
  if (num >= 10_000) return `${(num / 10_000).toFixed(1)} 万`
  return String(Math.round(num))
}

function safeParseJsonArrayStrings(raw: unknown): AiEntityTag[] {
  if (typeof raw !== 'string' || !raw.trim()) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? (parsed.filter((item) => typeof item === 'string') as AiEntityTag[]) : []
  } catch {
    return []
  }
}

function sourceItemFromDbRow(row: DbRow): SourceItem {
  const aiTags = safeParseJsonArrayStrings(row.ai_tags_json)
  return {
    id: String(row.id),
    platform: String(row.platform) as Platform,
    sourceLabel: row.source_label ? String(row.source_label) : undefined,
    region: String(row.region) as RegionTag,
    detectedLang: row.detected_lang ? String(row.detected_lang) : undefined,
    title: String(row.title),
    excerpt: String(row.excerpt),
    url: String(row.url),
    authorHandle: row.author_handle ? String(row.author_handle) : undefined,
    publishedAt: String(row.published_at),
    capturedAt: String(row.captured_at),
    engagementScore: Number(row.engagement_score ?? 0),
    sentiment: String(row.sentiment) as SentimentPolarity,
    category: row.category ? (String(row.category) as SourceCategory) : undefined,
    isAiRelated: Boolean(row.is_ai_related) || row.category === 'ai',
    ...(aiTags.length > 0 ? { aiTags } : {}),
    sourceRank: row.source_rank == null ? undefined : Number(row.source_rank),
    heatRaw: row.heat_raw ? String(row.heat_raw) : undefined,
    networkTier: row.network_tier ? (String(row.network_tier) as NetworkMode) : undefined,
    articleCached: Boolean(row.article_cached),
  }
}

export function lookupSourceRowByUrl(
  database: ReturnType<typeof getDatabase>,
  canonicalUrl: string,
  rawUrl: string,
): DbRow | undefined {
  return database
    .prepare('SELECT * FROM sources WHERE url = ? OR url = ? ORDER BY captured_at DESC LIMIT 1')
    .get(canonicalUrl, rawUrl.trim()) as DbRow | undefined
}

export function extractRichMetaFromPayload(
  platform: string,
  rawPayload: Record<string, unknown> | null,
  authorFallback?: string,
): ArticleRichMeta | undefined {
  if (!rawPayload) return undefined

  if (platform === 'bilibili') {
    const owner =
      rawPayload.owner && typeof rawPayload.owner === 'object'
        ? (rawPayload.owner as Record<string, unknown>)
        : {}
    const stat =
      rawPayload.stat && typeof rawPayload.stat === 'object'
        ? (rawPayload.stat as Record<string, unknown>)
        : {}
    const rcmd =
      rawPayload.rcmd_reason && typeof rawPayload.rcmd_reason === 'object'
        ? (rawPayload.rcmd_reason as Record<string, unknown>)
        : {}
    const coverUrl = normalizeHttpOrProtocolRelativeUrl(rawPayload.pic)
    const author =
      (typeof owner.name === 'string' && owner.name.trim()) || authorFallback || undefined
    const durationRaw = Number(rawPayload.duration)
    const durationSec = Number.isFinite(durationRaw) && durationRaw > 0 ? Math.round(durationRaw) : undefined
    const tags = [rawPayload.tname, rcmd.content]
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .map((item) => item.trim())
    const stats: Array<{ label: string; value: string }> = []
    const statPairs: Array<[string, unknown]> = [
      ['播放', stat.view],
      ['点赞', stat.like],
      ['投币', stat.coin],
      ['收藏', stat.favorite],
      ['弹幕', stat.danmaku],
      ['评论', stat.reply],
    ]
    for (const [label, val] of statPairs) {
      const formatted = formatCompactCountZh(val)
      if (formatted) stats.push({ label, value: formatted })
    }

    if (!coverUrl && !author && stats.length === 0 && tags.length === 0) {
      return undefined
    }
    return {
      ...(coverUrl ? { coverUrl } : {}),
      ...(author ? { author } : {}),
      ...(durationSec ? { durationSec } : {}),
      ...(tags.length > 0 ? { tags } : {}),
      ...(stats.length > 0 ? { stats } : {}),
      platformHint: rawPayload.bvid ? 'B站视频详情卡片' : 'B站热门',
    }
  }

  if (platform === 'baidu') {
    const coverUrl = normalizeHttpOrProtocolRelativeUrl(rawPayload.img)
    const hotScore = Number(rawPayload.hotScore)
    const stats =
      Number.isFinite(hotScore) && hotScore > 0
        ? [{ label: '热搜指数', value: formatCompactCountZh(hotScore) }]
        : []
    if (!coverUrl && stats.length === 0) return undefined
    return {
      ...(coverUrl ? { coverUrl } : {}),
      ...(stats.length > 0 ? { stats } : {}),
      platformHint: '百度实时热搜',
    }
  }

  const coverUrl =
    normalizeHttpOrProtocolRelativeUrl(rawPayload.pic) ??
    normalizeHttpOrProtocolRelativeUrl(rawPayload.cover) ??
    normalizeHttpOrProtocolRelativeUrl(rawPayload.image) ??
    normalizeHttpOrProtocolRelativeUrl(rawPayload.img)
  if (!coverUrl) return undefined
  return {
    coverUrl,
    ...(authorFallback ? { author: authorFallback } : {}),
  }
}

function extractMatchTokens(text: string): string[] {
  const tokens = new Set<string>()
  for (const match of text.toLowerCase().matchAll(/[a-z0-9][a-z0-9.+-]{2,}/g)) {
    const word = match[0]
    if (!ENGLISH_STOPWORDS.has(word)) tokens.add(word)
  }
  for (const seg of text.match(/[\u4e00-\u9fff]{2,}/g) ?? []) {
    if (seg.length <= 4) {
      tokens.add(seg)
    } else {
      for (let i = 0; i <= seg.length - 2 && tokens.size < 18; i += 1) {
        tokens.add(seg.slice(i, i + 2))
        if (i + 3 <= seg.length) tokens.add(seg.slice(i, i + 3))
      }
    }
    if (tokens.size >= 18) break
  }
  return Array.from(tokens).slice(0, 18)
}

export function findRelatedLocalSources(
  database: ReturnType<typeof getDatabase>,
  sourceRow: DbRow | undefined,
  canonicalUrl: string,
  fallbackTitle: string,
  limit = 5,
): SourceItem[] {
  const seenUrls = new Set<string>([canonicalUrl])
  const results: SourceItem[] = []

  const pushCandidate = (row: DbRow): boolean => {
    const item = sourceItemFromDbRow(row)
    if (!item.url || seenUrls.has(item.url)) return false
    seenUrls.add(item.url)
    results.push(item)
    return results.length >= limit
  }

  try {
    if (sourceRow?.id) {
      const sameTopicRows = database
        .prepare(
          `SELECT s.* FROM topic_sources ts1
           JOIN topic_sources ts2 ON ts2.topic_id = ts1.topic_id
           JOIN sources s ON s.id = ts2.source_id
           WHERE ts1.source_id = ? AND s.url != ?
           ORDER BY s.article_cached DESC, s.engagement_score DESC, s.published_at DESC
           LIMIT 30`,
        )
        .all(String(sourceRow.id), canonicalUrl) as DbRow[]

      sameTopicRows.sort((a, b) => {
        const scoreA =
          (FULLTEXT_PLATFORMS.has(String(a.platform)) ? 2 : 0) + (a.article_cached ? 1 : 0)
        const scoreB =
          (FULLTEXT_PLATFORMS.has(String(b.platform)) ? 2 : 0) + (b.article_cached ? 1 : 0)
        if (scoreA !== scoreB) return scoreB - scoreA
        return Number(b.engagement_score ?? 0) - Number(a.engagement_score ?? 0)
      })

      for (const row of sameTopicRows) {
        if (FULLTEXT_PLATFORMS.has(String(row.platform)) || row.article_cached) {
          if (pushCandidate(row)) return results
        }
      }
    }

    const titleText = String(sourceRow?.title ?? fallbackTitle ?? '').trim()
    const tokens = extractMatchTokens(titleText)
    if (tokens.length === 0) return results

    const fulltextList = Array.from(FULLTEXT_PLATFORMS).map((p) => `'${p}'`).join(', ')
    const recentCandidates = database
      .prepare(
        `SELECT * FROM sources
         WHERE url != ? AND (article_cached = 1 OR platform IN (${fulltextList}))
         ORDER BY published_at DESC
         LIMIT 150`,
      )
      .all(canonicalUrl) as DbRow[]

    const scored: Array<{ row: DbRow; hits: number; weight: number }> = []
    for (const row of recentCandidates) {
      const candUrl = String(row.url)
      if (seenUrls.has(candUrl)) continue
      const haystack = `${String(row.title)} ${String(row.excerpt)}`.toLowerCase()
      let hits = 0
      let hasStrongToken = false
      for (const tok of tokens) {
        if (haystack.includes(tok)) {
          hits += 1
          if (tok.length >= 4) hasStrongToken = true
        }
      }
      if (hits >= 2 || (hits >= 1 && hasStrongToken)) {
        scored.push({
          row,
          hits,
          weight: hits * 10 + (row.article_cached ? 3 : 0),
        })
      }
    }

    scored.sort((a, b) => {
      if (b.weight !== a.weight) return b.weight - a.weight
      return Date.parse(String(b.row.published_at)) - Date.parse(String(a.row.published_at))
    })

    for (const item of scored) {
      if (pushCandidate(item.row)) break
    }
  } catch {
    // 关联检索只做增强，不应阻断正文阅读主流程
  }

  return results
}


export function extractFastPathFromSource(
  sourceRow: DbRow | undefined,
  canonicalUrl: string,
  fallbackTitle: string,
): {
  contentSource: ArticleContentSource
  title: string
  byline?: string
  siteName?: string
  publishedAt?: string
  blocks: ArticleBlock[]
  plainText: string
  excerpt?: string
} | null {
  if (!sourceRow) return null
  const platform = String(sourceRow.platform)
  const raw = parseRawPayload(sourceRow.raw_payload)
  if (!raw) return null

  const title = cleanInlineText(String(sourceRow.title || fallbackTitle || '未命名文章'))
  const byline = sourceRow.author_handle ? cleanInlineText(String(sourceRow.author_handle)) : undefined
  const publishedAt = sourceRow.published_at ? String(sourceRow.published_at) : undefined

  if (platform === 'bilibili' && raw.bvid) {
    const descRaw =
      (typeof raw.desc === 'string' && raw.desc.trim()) ||
      (typeof raw.dynamic === 'string' && raw.dynamic.trim()) ||
      cleanInlineText(String(sourceRow.excerpt ?? ''))
    const blocks: ArticleBlock[] = []
    if (descRaw && descRaw !== '-' && descRaw !== title) {
      blocks.push(...htmlFragmentToBlocks(descRaw, canonicalUrl))
    }
    const rcmd =
      raw.rcmd_reason && typeof raw.rcmd_reason === 'object'
        ? (raw.rcmd_reason as Record<string, unknown>).content
        : undefined
    if (typeof rcmd === 'string' && rcmd.trim()) {
      blocks.push({ type: 'blockquote', text: `编辑推荐理由：${rcmd.trim()}` })
    }
    if (blocks.length === 0) {
      blocks.push({ type: 'paragraph', text: title })
    }
    const plainText = blocksToPlainText(blocks)
    return {
      contentSource: 'rich_card',
      title,
      byline,
      siteName: 'bilibili',
      publishedAt,
      blocks,
      plainText,
      excerpt: plainText.slice(0, 240),
    }
  }

  let candidateHtml = ''
  let minChars = 20

  if (platform === 'cls') {
    candidateHtml =
      (typeof raw.content === 'string' && raw.content.trim()) ||
      (typeof raw.brief === 'string' && raw.brief.trim()) ||
      ''
  } else if (platform === 'wallstreetcn') {
    candidateHtml =
      (typeof raw.content === 'string' && raw.content.trim()) ||
      (typeof raw.content_text === 'string' && raw.content_text.trim()) ||
      ''
  } else if (platform === 'jin10') {
    const data = raw.data && typeof raw.data === 'object' ? (raw.data as Record<string, unknown>) : {}
    candidateHtml = (typeof data.content === 'string' && data.content.trim()) || ''
  } else if (platform === 'gelonghui') {
    candidateHtml = (typeof raw.content === 'string' && raw.content.trim()) || ''
  } else if (platform === 'kr36') {
    const mat =
      raw.templateMaterial && typeof raw.templateMaterial === 'object'
        ? (raw.templateMaterial as Record<string, unknown>)
        : {}
    candidateHtml = (typeof mat.widgetContent === 'string' && mat.widgetContent.trim()) || ''
  } else if (platform === 'v2ex') {
    candidateHtml =
      (typeof raw.content_rendered === 'string' && raw.content_rendered.trim()) ||
      (typeof raw.content === 'string' && raw.content.trim()) ||
      ''
    minChars = 15
  } else if (typeof raw.contentHtml === 'string' && raw.contentHtml.trim()) {
    candidateHtml = raw.contentHtml.trim()
    minChars = 160
  }

  if (!candidateHtml) return null
  const blocks = htmlFragmentToBlocks(candidateHtml, canonicalUrl)
  const plainText = blocksToPlainText(blocks)
  if (plainText.length < minChars) return null

  return {
    contentSource: 'fast_path',
    title,
    byline,
    siteName: platform === 'rss' ? byline : platform,
    publishedAt,
    blocks,
    plainText,
    excerpt: plainText.slice(0, 240),
  }
}

function collectJsonStringByKeys(
  node: unknown,
  keys: Set<string>,
  minLength: number,
  out: string[],
  depth = 0,
): void {
  if (depth > 8 || out.length >= 6 || !node) return
  if (typeof node === 'string') return
  if (Array.isArray(node)) {
    for (const item of node) {
      collectJsonStringByKeys(item, keys, minLength, out, depth + 1)
    }
    return
  }
  if (typeof node === 'object') {
    const rec = node as Record<string, unknown>
    for (const [k, v] of Object.entries(rec)) {
      if (keys.has(k) && typeof v === 'string' && v.trim().length >= minLength) {
        out.push(v.trim())
      } else if (v && typeof v === 'object') {
        collectJsonStringByKeys(v, keys, minLength, out, depth + 1)
      }
    }
  }
}

function extractJsonLdMeta(node: unknown): { headline?: string; author?: string; datePublished?: string } {
  if (!node) return {}
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = extractJsonLdMeta(item)
      if (hit.headline || hit.author) return hit
    }
    return {}
  }
  if (typeof node === 'object') {
    const rec = node as Record<string, unknown>
    const headline = typeof rec.headline === 'string' ? cleanInlineText(rec.headline) : undefined
    const datePublished =
      typeof rec.datePublished === 'string' ? cleanInlineText(rec.datePublished) : undefined
    let author: string | undefined
    if (typeof rec.author === 'string') {
      author = cleanInlineText(rec.author)
    } else if (rec.author && typeof rec.author === 'object' && !Array.isArray(rec.author)) {
      const name = (rec.author as Record<string, unknown>).name
      if (typeof name === 'string') author = cleanInlineText(name)
    }
    if (headline || author || datePublished) {
      return { headline, author, datePublished }
    }
    if (rec['@graph']) {
      return extractJsonLdMeta(rec['@graph'])
    }
  }
  return {}
}

export function extractStructuredFallbackFromHtml(
  rawHtml: string,
  baseUrl: string,
  fallbackTitle = '',
): { payload: ExtractedArticlePayload | null; ogDescription?: string } {
  const { document } = parseHTML(rawHtml)
  const ogDesc =
    document.querySelector('meta[property="og:description"]')?.getAttribute('content') ??
    document.querySelector('meta[name="description"]')?.getAttribute('content') ??
    ''
  const cleanOgDesc = cleanInlineText(ogDesc) || undefined

  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    const text = script.textContent?.trim()
    if (!text) continue
    try {
      const parsed = JSON.parse(text) as unknown
      const candidates: string[] = []
      collectJsonStringByKeys(parsed, new Set(['articleBody', 'text']), 120, candidates)
      for (const candidate of candidates) {
        const blocks = htmlFragmentToBlocks(candidate, baseUrl)
        const plainText = blocksToPlainText(blocks)
        if (plainText.length >= 120) {
          const meta = extractJsonLdMeta(parsed)
          return {
            ogDescription: cleanOgDesc,
            payload: {
              title: meta.headline || cleanInlineText(fallbackTitle) || '未命名文章',
              byline: meta.author,
              publishedAt: meta.datePublished,
              blocks,
              plainText,
              excerpt: cleanOgDesc ?? plainText.slice(0, 240),
            },
          }
        }
      }
    } catch {
      // Ignore malformed JSON-LD block
    }
  }

  const nextDataEl = document.querySelector('script#__NEXT_DATA__')
  const nextRaw = nextDataEl?.textContent?.trim()
  if (nextRaw) {
    try {
      const parsed = JSON.parse(nextRaw) as unknown
      const candidates: string[] = []
      collectJsonStringByKeys(
        parsed,
        new Set(['articleBody', 'contentHtml', 'content', 'body']),
        160,
        candidates,
      )
      for (const candidate of candidates) {
        const blocks = htmlFragmentToBlocks(candidate, baseUrl)
        const plainText = blocksToPlainText(blocks)
        if (plainText.length >= 120) {
          return {
            ogDescription: cleanOgDesc,
            payload: {
              title: cleanInlineText(fallbackTitle) || '未命名文章',
              blocks,
              plainText,
              excerpt: cleanOgDesc ?? plainText.slice(0, 240),
            },
          }
        }
      }
    } catch {
      // Ignore malformed __NEXT_DATA__
    }
  }

  return { payload: null, ogDescription: cleanOgDesc }
}

