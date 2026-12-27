import { createHash } from 'node:crypto'
import type { ArticleDocument, BackendReadArticleInput } from '../../src/contracts/backend'
import { getDatabase, getDatabaseRevision, type DbRow } from './database'
import { safeImageUrl } from './image-proxy'
import { upsertSearchDoc } from './search-index'
import { fetchResponseText, NetHttpError, type FetchLike } from './net-client'
import { readStoredSettings } from '../settings-service'
import { sanitizeSiteSelectors } from '../../src/settings/site-selectors'
import { extractBest } from './article-recipes'
import {
  ARTICLE_CACHE_TTL_MS,
  extractFastPathFromSource,
  extractRichMetaFromPayload,
  findRelatedLocalSources,
  hashUrl,
  isLoginWallHost,
  isRedirectedToLoginOrVerify,
  isWafChallengeHtml,
  lookupSourceRowByUrl,
  normalizeArticleUrl,
  parseRawPayload,
} from './article-extractor'
import { documentFromCacheRow, saveArticleCache } from './article-cache-store'
import { getLocalDoc, LOCAL_DOC_URL_PREFIX } from './local-doc-importer'

export { extractArticleBlocksFromHtml, type ExtractedArticlePayload } from './article-blocks'
export {
  extractRichMetaFromPayload,
  extractStructuredFallbackFromHtml,
} from './article-extractor'

/**
 * 正文阅读主流程（≤420 行门面）：缓存命中/TTL 判定、快路径与联网抓取编排、登录墙/WAF 判定与持久化。
 * 具体 HTML 块提取见 article-blocks.ts，元数据与兜底抽取见 article-extractor.ts，缓存表读写见 article-cache-store.ts。
 */

export async function readAndCacheArticle(
  input: BackendReadArticleInput,
  options: { fetchImpl?: FetchLike; retries?: number; timeoutMs?: number; shouldCancel?: () => boolean } = {},
): Promise<ArticleDocument> {
  const fetchedAt = new Date().toISOString()
  const rawInputUrl = String(input.url ?? '').trim()
  if (rawInputUrl.toLowerCase().startsWith(LOCAL_DOC_URL_PREFIX)) {
    const localId = rawInputUrl.slice(LOCAL_DOC_URL_PREFIX.length).replace(/\/+$/, '')
    const canonicalLocalUrl = `${LOCAL_DOC_URL_PREFIX}${localId}`
    const localHash = hashUrl(canonicalLocalUrl)
    if (options.shouldCancel?.()) {
      return {
        urlHash: localHash,
        url: canonicalLocalUrl,
        status: 'failed',
        contentSource: 'fallback',
        title: input.title?.trim() || canonicalLocalUrl,
        blocks: [],
        plainText: '',
        error: '工作台已关闭或正在恢复，本次正文加载已取消，请重新打开。',
        fetchedAt,
      }
    }
    const localDoc = getLocalDoc(localId, getDatabase())
    if (!localDoc) {
      return {
        urlHash: localHash,
        url: canonicalLocalUrl,
        status: 'failed',
        contentSource: 'fallback',
        title: input.title?.trim() || '本地文档不可用',
        blocks: [],
        plainText: '',
        error: '未找到该本地文档，可能已被移除。',
        fetchedAt,
      }
    }
    const siteName = localDoc.pageCount
      ? `${localDoc.fileName} · ${localDoc.pageCount} 页`
      : localDoc.fileName
    return {
      urlHash: localHash,
      url: localDoc.docUrl,
      status: 'ok',
      contentSource: 'local_doc',
      title: localDoc.title,
      ...(localDoc.author ? { byline: localDoc.author } : {}),
      siteName,
      ...(localDoc.publishedAt ? { publishedAt: localDoc.publishedAt } : {}),
      blocks: input.cacheOnly ? [] : localDoc.blocks,
      plainText: localDoc.plainText,
      fetchedAt,
    }
  }
  let canonicalUrl: string
  let parsedUrl: URL
  try {
    canonicalUrl = normalizeArticleUrl(input.url)
    parsedUrl = new URL(canonicalUrl)
  } catch (error) {
    return {
      urlHash: hashUrl(input.url || 'invalid'),
      url: input.url,
      status: 'failed',
      contentSource: 'fallback',
      title: input.title?.trim() || '无效链接',
      blocks: [],
      plainText: '',
      fallbackExcerpt: input.fallbackExcerpt,
      error: error instanceof Error ? error.message : '文章链接无效',
      fetchedAt,
    }
  }

  const urlHash = hashUrl(canonicalUrl)
  const unavailable = (error: string): ArticleDocument => ({
    urlHash,
    url: canonicalUrl,
    status: 'failed',
    contentSource: 'fallback',
    title: input.title?.trim() || canonicalUrl,
    blocks: [],
    plainText: '',
    error,
    fetchedAt,
  })
  const canceled = () => unavailable('工作台已关闭或正在恢复，本次正文加载已取消，请重新打开。')
  if (options.shouldCancel?.()) return canceled()

  const database = getDatabase()
  if (input.cacheOnly) {
    // Search hits can outlive a channel. Read only the stored text; do not
    // follow the URL, parse image blocks or refresh a stale copy.
    const row = database.prepare(`
      SELECT url_hash, url, status, content_source, title, byline, site_name, published_at,
             '[]' AS blocks_json, plain_text, fetched_at
      FROM article_cache WHERE url = ? AND status = 'ok'
    `).get(canonicalUrl)
    return row && String(row.plain_text).trim()
      ? documentFromCacheRow(row)
      : unavailable('本地正文缓存已清理或不可用。')
  }
  const revision = getDatabaseRevision()
  const isCanceled = () => !database.isOpen || getDatabaseRevision() !== revision || options.shouldCancel?.()
  const sourceRow = lookupSourceRowByUrl(database, canonicalUrl, input.url)
  const rawPayload = sourceRow ? parseRawPayload(sourceRow.raw_payload) : null
  const richMeta = sourceRow
    ? extractRichMetaFromPayload(
        String(sourceRow.platform),
        rawPayload,
        sourceRow.author_handle ? String(sourceRow.author_handle) : undefined,
      )
    : undefined
  const relatedSources = findRelatedLocalSources(
    database,
    sourceRow,
    canonicalUrl,
    input.title?.trim() || '',
  )

  const finishRead = (doc: ArticleDocument): ArticleDocument => {
    // Offline batches bypass the reader IPC. Index the same saved copy here,
    // before an image download or another refresh can supersede it.
    if (doc.status === 'ok' && doc.urlHash && !isCanceled()) {
      try {
        upsertSearchDoc({
          docId: `article:${doc.urlHash}`,
          kind: 'article',
          entityId: doc.urlHash,
          title: doc.title || doc.url,
          body: doc.plainText || doc.fallbackExcerpt || '',
          tags: doc.siteName || '',
          sourceLabel: doc.siteName || undefined,
          url: doc.url,
          publishedAt: doc.publishedAt || doc.fetchedAt,
          updatedAt: doc.fetchedAt,
        }, database)
      } catch {
        // ignore incremental search index errors
      }
    }
    return {
      ...doc,
      ...(richMeta ? { richMeta } : {}),
      ...(relatedSources.length > 0 ? { relatedSources } : {}),
    }
  }

  let refreshOriginal = Boolean(input.forceRefresh)
  if (!refreshOriginal) {
    const cachedRow = database
      .prepare('SELECT * FROM article_cache WHERE url_hash = ?')
      .get(urlHash) as DbRow | undefined
    if (cachedRow) {
      const cached = documentFromCacheRow(cachedRow)
      const isPinned = Number(cachedRow.offline_pinned ?? 0) === 1
      const age = Date.now() - Date.parse(cached.fetchedAt)
      if (
        (cached.status === 'ok' || cached.status === 'login_wall') &&
        (isPinned || (Number.isFinite(age) && age < ARTICLE_CACHE_TTL_MS))
      ) {
        return finishRead(cached)
      }
      // TTL expiry must not silently downgrade a fetched article to an RSS excerpt.
      refreshOriginal = cached.status === 'ok' &&
        cached.contentSource !== 'fast_path' && cached.contentSource !== 'rich_card'
    }
  }

  const fastPath = extractFastPathFromSource(sourceRow, canonicalUrl, input.title?.trim() || '')
  const feedDoc: ArticleDocument | null = fastPath && {
    urlHash,
    url: canonicalUrl,
    status: 'ok',
    contentSource: fastPath.contentSource,
    title: fastPath.title,
    byline: fastPath.byline,
    siteName: fastPath.siteName,
    publishedAt: fastPath.publishedAt,
    blocks: fastPath.blocks,
    plainText: fastPath.plainText,
    fallbackExcerpt: fastPath.excerpt ?? input.fallbackExcerpt,
    fetchedAt,
  }

  const persist = (next: ArticleDocument) => {
    // Network results must never reopen a closed database or write into a
    // workspace restored while the request was pending.
    if (isCanceled()) return canceled()
    if (next.status !== 'ok' || !next.blocks.length || !next.plainText.trim()) {
      // Check at completion time: another read may have saved a good copy
      // while this request was in flight. Only fall back to the feed if none exists.
      const old = database.prepare("SELECT * FROM article_cache WHERE url_hash=? AND status='ok' AND length(plain_text)>0").get(urlHash)
      if (old) {
        const error = '刷新失败，正在显示上次保存的正文'
        database.prepare('UPDATE article_cache SET refresh_error=? WHERE url_hash=?').run(next.error || error, urlHash)
        return finishRead({ ...documentFromCacheRow(old), error })
      }
      if (feedDoc) next = feedDoc
    }
    saveArticleCache(database, next)
    return finishRead(next)
  }
  if (feedDoc && (!refreshOriginal || feedDoc.contentSource === 'rich_card')) {
    return persist(feedDoc)
  }

  if (isLoginWallHost(parsedUrl.hostname)) {
    const doc: ArticleDocument = {
      urlHash,
      url: canonicalUrl,
      status: 'login_wall',
      contentSource: 'fallback',
      title: input.title?.trim() || canonicalUrl,
      blocks: [],
      plainText: input.fallbackExcerpt?.trim() || '',
      fallbackExcerpt: input.fallbackExcerpt?.trim() || undefined,
      error: '该站点需要登录后查看完整讨论，已展示公开摘要',
      fetchedAt,
    }
    return persist(doc)
  }

  try {
    const res = await fetchResponseText(canonicalUrl, {
      fetchImpl: options.fetchImpl,
      retries: options.retries,
      timeoutMs: options.timeoutMs,
      headers: {
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    })
    if (isCanceled()) return canceled()

    if (isLoginWallHost(new URL(res.finalUrl).hostname) || isRedirectedToLoginOrVerify(res.finalUrl) || isWafChallengeHtml(res.text)) {
      const doc: ArticleDocument = {
        urlHash,
        url: canonicalUrl,
        status: 'login_wall',
        contentSource: 'fallback',
        title: input.title?.trim() || canonicalUrl,
        blocks: [],
        plainText: input.fallbackExcerpt?.trim() || '',
        fallbackExcerpt: input.fallbackExcerpt?.trim() || undefined,
        error: '目标站点触发登录或安全验证，可切换应用内「原貌网页」或外部浏览器打开',
        fetchedAt,
      }
      return persist(doc)
    }

    const stored = readStoredSettings() as { reading?: { customSiteSelectors?: unknown } } | undefined
    const rules = sanitizeSiteSelectors(stored?.reading?.customSiteSelectors)
    const structured = extractBest(res.text, res.finalUrl, input.title?.trim() || '', rules[new URL(res.finalUrl).hostname])
    if (structured.best) {
      const { excerpt, ...article } = structured.best
      return persist({
        ...article, urlHash, url: canonicalUrl, status: 'ok', fetchedAt,
        selectorMissed: structured.missed,
        fallbackExcerpt: excerpt ?? input.fallbackExcerpt,
      })
    }

    const doc: ArticleDocument = {
      urlHash,
      url: canonicalUrl,
      status: 'failed',
      contentSource: 'fallback',
      title: input.title?.trim() || canonicalUrl,
      blocks: [],
      plainText: '',
      fallbackExcerpt: structured.ogDescription ?? input.fallbackExcerpt?.trim() ?? undefined,
      error: '未能从该页面提取结构化正文，可切换应用内「原貌网页」或外部浏览器打开',
      fetchedAt,
    }
    return persist(doc)
  } catch (error) {
    if (error instanceof NetHttpError && (error.status === 401 || error.status === 403)) {
      const doc: ArticleDocument = {
        urlHash,
        url: canonicalUrl,
        status: 'login_wall',
        contentSource: 'fallback',
        title: input.title?.trim() || canonicalUrl,
        blocks: [],
        plainText: input.fallbackExcerpt?.trim() || '',
        fallbackExcerpt: input.fallbackExcerpt?.trim() || undefined,
        error: `目标站点返回 HTTP ${error.status}，需要登录或权限验证`,
        fetchedAt,
      }
      return persist(doc)
    }

    const doc: ArticleDocument = {
      urlHash,
      url: canonicalUrl,
      status: 'failed',
      contentSource: 'fallback',
      title: input.title?.trim() || canonicalUrl,
      blocks: [],
      plainText: '',
      fallbackExcerpt: input.fallbackExcerpt?.trim() || undefined,
      error: error instanceof Error ? error.message : '正文抓取失败',
      fetchedAt,
    }
    return persist(doc)
  }
}
