import {
  blocksToPlainText,
  extractArticleBlocksFromHtml,
  extractStructuredFallbackFromHtml,
  fetchResponseText,
  hashUrl,
  isLoginWallHost,
  isRedirectedToLoginOrVerify,
  isWafChallengeHtml,
  normalizeArticleUrl,
  runFreeDirectTranslation,
  sha256Hex,
  type FetchLike,
  type FreeTranslationProvider,
} from '@/core'
import type { ArticleBlock } from '@/contracts/backend'
import type { TranslationTargetLang } from '@/contracts/translation'
import { createMobileFetch } from '@/mobile/native/http-bridge'
import type {
  MobileArticleCacheRow,
  MobileArticleStatus,
  MobileNetworkTier,
  MobileRepository,
  MobileSourceRow,
} from '@/mobile/storage'

const CACHE_TTL_MS = 24 * 60 * 60 * 1000

export interface ReadMobileArticleInput {
  url: string
  title?: string
  excerpt?: string
  siteName?: string
  topicId?: string | null
  forceRefresh?: boolean
}

export interface MobileArticleResult {
  urlHash: string
  url: string
  normalizedUrl: string
  title: string
  byline: string
  siteName: string
  publishedAt: string | null
  blocks: ArticleBlock[]
  plainText: string
  excerpt: string
  contentSource: string
  status: MobileArticleStatus
  errorMessage: string | null
  fetchedAt: string
  pinnedOffline: boolean
  fromCache: boolean
  relatedFullTextSources: MobileSourceRow[]
}

function parseBlocksJson(raw: string): ArticleBlock[] {
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as ArticleBlock[]) : []
  } catch {
    return []
  }
}

function extractHostname(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.toLowerCase()
  } catch {
    return ''
  }
}

async function findRelatedFullTextSources(
  repo: MobileRepository,
  topicId: string | null | undefined,
  currentNormalizedUrl: string,
): Promise<MobileSourceRow[]> {
  if (!topicId) return []
  const links = await repo.listTopicSources(topicId)
  if (links.length === 0) return []
  const sourceIdSet = new Set(links.map((l) => l.source_id))
  const allSources = await repo.listSources()
  return allSources.filter(
    (s) =>
      sourceIdSet.has(s.id) &&
      s.normalized_url !== currentNormalizedUrl &&
      !isLoginWallHost(extractHostname(s.url)),
  )
}

function cacheRowToResult(
  row: MobileArticleCacheRow,
  fromCache: boolean,
  relatedFullTextSources: MobileSourceRow[],
): MobileArticleResult {
  return {
    urlHash: row.url_hash,
    url: row.url,
    normalizedUrl: row.normalized_url,
    title: row.title,
    byline: row.byline,
    siteName: row.site_name,
    publishedAt: row.published_at,
    blocks: parseBlocksJson(row.blocks_json),
    plainText: row.plain_text,
    excerpt: row.excerpt,
    contentSource: row.content_source,
    status: row.status,
    errorMessage: row.error_message,
    fetchedAt: row.fetched_at,
    pinnedOffline: row.pinned_offline === 1,
    fromCache,
    relatedFullTextSources,
  }
}

async function resolveSourceMetadataFallback(
  repo: MobileRepository,
  normalizedUrl: string,
  input: ReadMobileArticleInput,
): Promise<{ title: string; excerpt: string; siteName: string }> {
  let title = input.title ?? ''
  let excerpt = input.excerpt ?? ''
  let siteName = input.siteName ?? ''
  if (!excerpt || !siteName || !title) {
    try {
      const allSources = await repo.listSources()
      const matched = allSources.find((s) => s.normalized_url === normalizedUrl)
      if (matched) {
        if (!title) title = matched.title
        if (!excerpt) excerpt = matched.excerpt
        if (!siteName) siteName = matched.source_label || matched.platform
      }
    } catch {
      // Ignore fallback lookup errors
    }
  }
  return {
    title: title || input.url,
    excerpt,
    siteName,
  }
}

export async function readMobileArticle(
  repo: MobileRepository,
  input: ReadMobileArticleInput,
  options: { fetchImpl?: FetchLike; signal?: AbortSignal; nowMs?: number } = {},
): Promise<MobileArticleResult> {
  let normalizedUrl: string
  try {
    normalizedUrl = normalizeArticleUrl(input.url)
  } catch {
    normalizedUrl = input.url.trim()
  }
  const urlHash = hashUrl(normalizedUrl)
  const nowMs = options.nowMs ?? Date.now()
  const nowIso = new Date(nowMs).toISOString()

  // 1. Check 24h cache or pinned_offline
  const cached = await repo.getArticleCache(urlHash)
  if (cached && !input.forceRefresh) {
    const ageMs = nowMs - Date.parse(cached.fetched_at)
    const isFresh = Number.isFinite(ageMs) && ageMs >= 0 && ageMs < CACHE_TTL_MS
    if ((cached.pinned_offline === 1 || isFresh) && cached.status === 'ready') {
      return cacheRowToResult(cached, true, [])
    }
  }

  // 2. Honest downgrade on login-wall domains (Weibo / X / Douyin etc.)
  if (isLoginWallHost(extractHostname(input.url))) {
    const [related, fallbackMeta] = await Promise.all([
      findRelatedFullTextSources(repo, input.topicId, normalizedUrl),
      resolveSourceMetadataFallback(repo, normalizedUrl, input),
    ])
    const row: MobileArticleCacheRow = {
      url_hash: urlHash,
      url: input.url,
      normalized_url: normalizedUrl,
      title: fallbackMeta.title,
      byline: '',
      site_name: fallbackMeta.siteName,
      published_at: null,
      blocks_json: '[]',
      plain_text: fallbackMeta.excerpt,
      excerpt: fallbackMeta.excerpt,
      content_source: 'login_wall_excerpt',
      status: 'login_wall',
      error_message: null,
      fetched_at: nowIso,
      pinned_offline: cached?.pinned_offline ?? 0,
    }
    return cacheRowToResult(row, false, related)
  }

  // 3. Fetch public HTML via SSRF-guarded mobile fetch & extract via pure Readability
  const fetchImpl = options.fetchImpl ?? createMobileFetch()
  try {
    const response = await fetchResponseText(input.url, {
      fetchImpl,
      signal: options.signal,
      timeoutMs: 12_000,
      manualRedirectGuard: true,
    })

    if (isRedirectedToLoginOrVerify(response.finalUrl) || isWafChallengeHtml(response.text)) {
      const [related, fallbackMeta] = await Promise.all([
        findRelatedFullTextSources(repo, input.topicId, normalizedUrl),
        resolveSourceMetadataFallback(repo, normalizedUrl, input),
      ])
      const row: MobileArticleCacheRow = {
        url_hash: urlHash,
        url: input.url,
        normalized_url: normalizedUrl,
        title: fallbackMeta.title,
        byline: '',
        site_name: fallbackMeta.siteName,
        published_at: null,
        blocks_json: '[]',
        plain_text: fallbackMeta.excerpt,
        excerpt: fallbackMeta.excerpt,
        content_source: 'login_wall_redirect',
        status: 'login_wall',
        error_message: null,
        fetched_at: nowIso,
        pinned_offline: cached?.pinned_offline ?? 0,
      }
      return cacheRowToResult(row, false, related)
    }

    const extracted = extractArticleBlocksFromHtml(response.text, response.finalUrl || input.url)
    let blocks = extracted?.blocks ?? []
    let title = extracted?.title || input.title || input.url
    let byline = extracted?.byline ?? ''
    let siteName = extracted?.siteName || input.siteName || ''
    let publishedAt = extracted?.publishedAt ?? null
    let excerpt = extracted?.excerpt || input.excerpt || ''
    let contentSource = 'readability'

    if (blocks.length === 0) {
      const fallback = extractStructuredFallbackFromHtml(response.text, response.finalUrl || input.url, title)
      if (fallback.payload && fallback.payload.blocks.length > 0) {
        blocks = fallback.payload.blocks
        title = fallback.payload.title || title
        byline = fallback.payload.byline || byline
        siteName = fallback.payload.siteName || siteName
        publishedAt = fallback.payload.publishedAt || publishedAt
        excerpt = fallback.payload.excerpt || fallback.ogDescription || excerpt
        contentSource = 'structured_fallback'
      }
    }

    const plainText = blocksToPlainText(blocks)
    if (blocks.length === 0 && !plainText) {
      const errRow: MobileArticleCacheRow = {
        url_hash: urlHash,
        url: input.url,
        normalized_url: normalizedUrl,
        title,
        byline,
        site_name: siteName,
        published_at: publishedAt,
        blocks_json: '[]',
        plain_text: excerpt,
        excerpt,
        content_source: 'excerpt_only',
        status: 'error',
        error_message: 'Unable to extract full article content',
        fetched_at: nowIso,
        pinned_offline: cached?.pinned_offline ?? 0,
      }
      return cacheRowToResult(errRow, false, [])
    }

    const row: MobileArticleCacheRow = {
      url_hash: urlHash,
      url: input.url,
      normalized_url: normalizedUrl,
      title,
      byline,
      site_name: siteName,
      published_at: publishedAt,
      blocks_json: JSON.stringify(blocks),
      plain_text: plainText,
      excerpt: excerpt || plainText.slice(0, 220),
      content_source: contentSource,
      status: 'ready',
      error_message: null,
      fetched_at: nowIso,
      pinned_offline: cached?.pinned_offline ?? 0,
    }
    await repo.upsertArticleCache(row)
    return cacheRowToResult(row, false, [])
  } catch (err) {
    // If we have an older ready cached copy, serve it gracefully offline
    if (cached && cached.status === 'ready') {
      return cacheRowToResult(cached, true, [])
    }
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false
    const errRow: MobileArticleCacheRow = {
      url_hash: urlHash,
      url: input.url,
      normalized_url: normalizedUrl,
      title: input.title ?? input.url,
      byline: '',
      site_name: input.siteName ?? '',
      published_at: null,
      blocks_json: '[]',
      plain_text: input.excerpt ?? '',
      excerpt: input.excerpt ?? '',
      content_source: 'error',
      status: offline ? 'offline_missing' : 'error',
      error_message: err instanceof Error ? err.message : String(err),
      fetched_at: nowIso,
      pinned_offline: 0,
    }
    return cacheRowToResult(errRow, false, [])
  }
}

export interface TranslateBlocksOptions {
  targetLang: TranslationTargetLang
  networkMode: MobileNetworkTier
  fetchImpl?: FetchLike
  providers?: FreeTranslationProvider[]
  signal?: AbortSignal
  chunkSize?: number
}

export interface TranslateBlocksResult {
  ok: boolean
  translations: Record<number, string>
  cacheHits: number
  fetchedCount: number
  engineLabel?: string
  errorMessage?: string
}

function extractBlockText(block: ArticleBlock): string {
  if (block.type === 'paragraph' || block.type === 'heading' || block.type === 'blockquote') {
    return block.text.trim()
  }
  return ''
}

export async function translateArticleBlocks(
  repo: MobileRepository,
  blocks: ArticleBlock[],
  options: TranslateBlocksOptions,
): Promise<TranslateBlocksResult> {
  const translations: Record<number, string> = {}
  const pending: Array<{ index: number; text: string; cacheKey: string }> = []
  let cacheHits = 0
  const engineKey = 'free-direct'

  if (options.signal?.aborted) {
    return { ok: false, translations, cacheHits, fetchedCount: 0, errorMessage: 'aborted' }
  }
  const candidates = blocks
    .map((block, index) => {
      const text = extractBlockText(block)
      if (!text) return null
      const cacheKey = `${engineKey}:${options.targetLang}:${sha256Hex(text).slice(0, 32)}`
      return { index, text, cacheKey }
    })
    .filter((c): c is { index: number; text: string; cacheKey: string } => c !== null)

  const cachedList = await Promise.all(
    candidates.map((c) => repo.getTranslationCache(c.cacheKey)),
  )
  candidates.forEach((c, idx) => {
    const cached = cachedList[idx]
    if (cached && cached.translated_text) {
      translations[c.index] = cached.translated_text
      cacheHits += 1
    } else {
      pending.push(c)
    }
  })

  if (pending.length === 0) {
    return { ok: true, translations, cacheHits, fetchedCount: 0, engineLabel: 'cache' }
  }

  const fetchImpl = options.fetchImpl ?? createMobileFetch()
  const chunkSize = Math.max(1, options.chunkSize ?? 8)
  let fetchedCount = 0
  let engineLabel: string | undefined

  for (let start = 0; start < pending.length; start += chunkSize) {
    if (options.signal?.aborted) {
      return { ok: false, translations, cacheHits, fetchedCount, engineLabel, errorMessage: 'aborted' }
    }
    const chunk = pending.slice(start, start + chunkSize)
    const runResult = await runFreeDirectTranslation(
      {
        targetLang: options.targetLang,
        glossary: [],
        networkMode: options.networkMode,
        signal: options.signal,
        units: chunk.map((c) => ({
          unitId: String(c.index),
          text: c.text,
          fieldKind: 'paragraph',
        })),
      },
      {
        fetchImpl,
        providers: options.providers,
      },
    )

    if (!runResult.ok) {
      return {
        ok: false,
        translations,
        cacheHits,
        fetchedCount,
        engineLabel,
        errorMessage: runResult.message,
      }
    }

    engineLabel = runResult.engineLabel
    const nowIso = new Date().toISOString()
    const itemMap = new Map(runResult.items.map((it) => [it.unitId, it.translatedText]))
    const writes: Promise<void>[] = []
    for (const entry of chunk) {
      const translated = itemMap.get(String(entry.index))
      if (translated) {
        translations[entry.index] = translated
        fetchedCount += 1
        writes.push(
          repo.upsertTranslationCache({
            cache_key: entry.cacheKey,
            target_lang: options.targetLang,
            engine: engineKey,
            translated_text: translated,
            updated_at: nowIso,
          }),
        )
      }
    }
    await Promise.all(writes)
  }

  return { ok: true, translations, cacheHits, fetchedCount, engineLabel }
}
