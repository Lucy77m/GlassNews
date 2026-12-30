import { app } from 'electron'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { readResponseBytesWithinBudget, ResponseByteBudgetError } from '../../src/core/response-byte-budget'
import type { ArticleBlock, ArticleDocument, BackendReadArticleInput } from '../../src/contracts/backend'
import type {
  OfflineMediaEntry,
  OfflineMediaStats,
  OfflineSnapshotResult,
} from '../../src/contracts/r8'
import { normalizeReadUrl } from '../../src/lib/read-state-keys'
import { readAndCacheArticle } from './article-reader'
import { captureDatabaseCancellation, getDatabase, type DbRow } from './database'
import { safeImageUrl } from './image-proxy'
import { getBackendFetch, type FetchLike } from './net-client'

export const MAX_OFFLINE_IMAGE_BYTES = 2 * 1024 * 1024
export const MAX_OFFLINE_IMAGES_PER_ARTICLE = 12
export const DEFAULT_OFFLINE_MEDIA_LIMIT_MB = 200

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
}

const EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
}

const ALLOWED_EXTS = Object.keys(EXT_TO_MIME)

export interface OfflineMediaOptions {
  briefingDate?: string
  offlineMediaDir?: string
  db?: DatabaseSync
  fetcher?: FetchLike
  limitMb?: number
  timeoutMs?: number
  shouldCancel?: () => boolean
}

import { reportFault, storage } from '../stability/storage-fault'
export function resolveOfflineMediaDir(customDir?: string): string {
  const dir = customDir?.trim() || join(app.getPath('userData'), 'offline-media')
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true })
  }
  return dir
}

export function hashOfflineMediaUrl(rawUrl: string): string {
  return createHash('sha256').update(rawUrl.trim()).digest('hex')
}

function hashArticleUrl(url: string): string {
  return createHash('sha256').update(url).digest('hex').slice(0, 24)
}

function canonicalizeUrl(rawUrl: string): string {
  const parsed = safeImageUrl(rawUrl.trim())
  parsed.hash = ''
  parsed.hostname = parsed.hostname.toLowerCase()
  return parsed.toString()
}

function findMediaFileByHash(dir: string, sha256: string): { filePath: string; ext: string; mimeType: string } | null {
  if (!existsSync(dir)) return null
  for (const ext of ALLOWED_EXTS) {
    const filePath = join(dir, `${sha256}.${ext}`)
    if (existsSync(filePath)) {
      return { filePath, ext, mimeType: EXT_TO_MIME[ext]! }
    }
  }
  return null
}

/**
 * Look up a locally cached offline image by original URL and return a data URL
 * without touching the network. Returns null if not cached locally.
 */
export function readOfflineMediaDataUrl(
  rawUrl: string,
  options: { offlineMediaDir?: string } = {},
): { ok: true; contentType: string; dataUrl: string } | null {
  const trimmed = rawUrl.trim()
  if (!trimmed) return null
  let dir: string
  try {
    dir = options.offlineMediaDir?.trim() || join(app.getPath('userData'), 'offline-media')
  } catch {
    return null
  }
  if (!existsSync(dir)) return null

  const candidates = new Set<string>([hashOfflineMediaUrl(trimmed)])
  try {
    const canonical = canonicalizeUrl(trimmed)
    if (canonical !== trimmed) {
      candidates.add(hashOfflineMediaUrl(canonical))
    }
  } catch {
    // Ignore invalid URL canonicalization
  }

  for (const sha of candidates) {
    const hit = findMediaFileByHash(dir, sha)
    if (!hit) continue
    try {
      const stat = statSync(hit.filePath)
      if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_OFFLINE_IMAGE_BYTES) continue
      const buf = readFileSync(hit.filePath)
      return {
        ok: true,
        contentType: hit.mimeType,
        dataUrl: `data:${hit.mimeType};base64,${buf.toString('base64')}`,
      }
    } catch {
      continue
    }
  }
  return null
}

/** Hands over one chunk at a time and asks before each, so a removed article stops its download. */
function untilCanceled(body: ReadableStream<Uint8Array>, canceled: () => boolean): ReadableStream<Uint8Array> {
  const reader = body.getReader()
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = canceled() ? { done: true, value: undefined } : await reader.read()
      if (value) controller.enqueue(value)
      if (!done) return
      controller.close()
      await reader.cancel()
    },
    cancel: (reason) => reader.cancel(reason),
  }, { highWaterMark: 0 })
}

/**
 * Download a single image with SSRF protection, redirect validation, MIME allow-list,
 * and 2 MiB size ceiling, then write atomically into userData/offline-media/<sha256>.<ext>.
 */
export async function downloadOfflineMediaImage(
  rawUrl: string,
  options: {
    offlineMediaDir?: string
    fetcher?: FetchLike
    timeoutMs?: number
    shouldCancel?: () => boolean
  } = {},
): Promise<OfflineMediaEntry | null> {
  const trimmed = rawUrl.trim()
  if (!trimmed || options.shouldCancel?.()) return null

  let parsed: URL
  try {
    parsed = safeImageUrl(trimmed)
  } catch {
    return null
  }

  const dir = resolveOfflineMediaDir(options.offlineMediaDir)
  const sha256 = hashOfflineMediaUrl(trimmed)

  const existing = findMediaFileByHash(dir, sha256)
  if (existing) {
    try {
      const st = statSync(existing.filePath)
      if (st.isFile() && st.size > 0 && st.size <= MAX_OFFLINE_IMAGE_BYTES) {
        return {
          url: trimmed,
          sha256,
          ext: existing.ext,
          mimeType: existing.mimeType,
          bytes: st.size,
          savedAt: new Date(st.mtimeMs).toISOString(),
        }
      }
    } catch {
      // Re-download if stat failed
    }
  }

  const fetcher = options.fetcher ?? getBackendFetch()
  const timeoutMs = options.timeoutMs ?? 15_000
  const canceled = () => options.shouldCancel?.() === true
  let response: Response | undefined
  let tmpPath: string | undefined

  try {
    const signal = AbortSignal.timeout(timeoutMs)
    const request = (url: URL) =>
      fetcher(url.toString(), {
        redirect: 'manual',
        signal,
        headers: {
          accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif;q=0.9,*/*;q=0.1',
        },
      })

    let currentUrl = parsed
    response = await request(currentUrl)
    for (let hops = 0; hops < 5 && response.status >= 300 && response.status < 400 && !canceled(); hops += 1) {
      const next = response.headers.get('location')
      if (!next) break
      await response.body?.cancel()
      if (canceled()) return null
      currentUrl = safeImageUrl(new URL(next, currentUrl).href)
      response = await request(currentUrl)
    }

    if (canceled()) return null
    safeImageUrl(response.url || currentUrl.toString())
    if (!response.ok) return null

    const contentType = (response.headers.get('content-type') || '').split(';')[0]!.trim().toLowerCase()
    const ext = MIME_TO_EXT[contentType]
    if (!ext || !response.body) return null

    response = new Response(untilCanceled(response.body, canceled), { headers: response.headers })
    const bytes = await readResponseBytesWithinBudget(response, MAX_OFFLINE_IMAGE_BYTES, signal)
    if (canceled() || bytes.byteLength === 0) return null

    if (storage.fault) return null
    const targetPath = join(dir, `${sha256}.${ext}`)
    tmpPath = `${targetPath}.tmp-${process.pid}-${Date.now()}`
    writeFileSync(tmpPath, bytes)
    renameSync(tmpPath, targetPath)

    return {
      url: trimmed,
      sha256,
      ext,
      mimeType: contentType,
      bytes: bytes.byteLength,
      savedAt: new Date().toISOString(),
    }
  } catch (error) {
    if (tmpPath) rmSync(tmpPath, { force: true })
    if (!(error instanceof ResponseByteBudgetError)) reportFault(error)
    return null
  } finally {
    // Whatever was not read is let go. Nothing happens when the body was read to its end.
    void response?.body?.cancel().catch(() => {})
  }
}

export function extractArticleImageUrls(doc: Pick<ArticleDocument, 'blocks' | 'richMeta'>): string[] {
  const seen = new Set<string>()
  const urls: string[] = []
  const push = (raw?: string) => {
    if (!raw || typeof raw !== 'string') return
    const trimmed = raw.trim()
    if (!/^https?:\/\//i.test(trimmed)) return
    if (seen.has(trimmed)) return
    seen.add(trimmed)
    urls.push(trimmed)
  }

  for (const block of doc.blocks) {
    if (block.type === 'image') {
      push(block.originalUrl || block.proxyUrl)
    }
  }
  return urls.slice(0, MAX_OFFLINE_IMAGES_PER_ARTICLE)
}

export function enforceOfflineMediaQuota(
  limitMb: number = DEFAULT_OFFLINE_MEDIA_LIMIT_MB,
  options: { offlineMediaDir?: string } = {},
): { evictedCount: number; freedBytes: number; totalBytes: number } {
  const clampedLimitMb = Math.max(10, Math.min(2048, Number.isFinite(limitMb) ? limitMb : DEFAULT_OFFLINE_MEDIA_LIMIT_MB))
  const limitBytes = clampedLimitMb * 1024 * 1024
  const dir = options.offlineMediaDir?.trim() || join(app.getPath('userData'), 'offline-media')
  if (!existsSync(dir)) {
    return { evictedCount: 0, freedBytes: 0, totalBytes: 0 }
  }

  const entries: Array<{ path: string; size: number; mtimeMs: number }> = []
  let totalBytes = 0
  for (const name of readdirSync(dir)) {
    if (name.includes('.tmp-')) continue
    const full = join(dir, name)
    try {
      const st = statSync(full)
      if (!st.isFile()) continue
      entries.push({ path: full, size: st.size, mtimeMs: st.mtimeMs })
      totalBytes += st.size
    } catch {
      continue
    }
  }

  if (totalBytes <= limitBytes) {
    return { evictedCount: 0, freedBytes: 0, totalBytes }
  }

  entries.sort((a, b) => a.mtimeMs - b.mtimeMs)
  let evictedCount = 0
  let freedBytes = 0
  for (const entry of entries) {
    if (totalBytes <= limitBytes) break
    try {
      unlinkSync(entry.path)
      totalBytes -= entry.size
      freedBytes += entry.size
      evictedCount += 1
    } catch {
      continue
    }
  }

  return { evictedCount, freedBytes, totalBytes: Math.max(0, totalBytes) }
}

/** Offline saves the user started, by article. Removing the article stops them before they can pin it again. */
const userSaves = new Map<string, Set<{ canceled: boolean }>>()

function articleKey(rawUrl: string): string | null {
  try {
    return hashArticleUrl(canonicalizeUrl(rawUrl))
  } catch {
    return null
  }
}

/**
 * Pin an article into SQLite article_cache (offline_pinned = 1) and cache up to
 * 12 inline images under userData/offline-media/ for true offline reading.
 */
export async function cacheArticleOffline(
  input: BackendReadArticleInput,
  options: OfflineMediaOptions = {},
): Promise<OfflineSnapshotResult> {
  const key = articleKey(String(input.url ?? ''))
  // A briefing keeps its own hold on an article, whatever happens to the saved copy.
  if (!key || options.briefingDate) return saveArticleOffline(input, options)
  const save = { canceled: false }
  const saves = userSaves.get(key) ?? new Set()
  userSaves.set(key, saves.add(save))
  try {
    const result = await saveArticleOffline(input, {
      ...options, shouldCancel: () => save.canceled || Boolean(options.shouldCancel?.()),
    })
    return save.canceled && !result.ok ? { ...result, error: '文章已移出收藏，本次离线保存已停止。' } : result
  } finally {
    saves.delete(save)
    if (saves.size === 0) userSaves.delete(key)
  }
}

/** A save that was still running when the app closed never finished. What is on disk decides what it shows now. */
export function settleInterruptedOfflineSaves<T>(workspace: T, openDb: () => DatabaseSync = getDatabase): T {
  const articles = (workspace as { savedArticles?: unknown } | null)?.savedArticles
  if (!Array.isArray(articles) || !articles.some((item) => item?.offlineStatus === 'saving')) return workspace
  const pinned = openDb().prepare(
    "SELECT 1 FROM article_cache WHERE url_hash = ? AND offline_pinned = 1 AND COALESCE(pin_owner, 'user') <> 'briefing'",
  )
  return {
    ...workspace,
    savedArticles: articles.map((item) => {
      if (item?.offlineStatus !== 'saving') return item
      const key = articleKey(String(item.url))
      if (key && userSaves.has(key)) return item
      return { ...item, offlineStatus: key && pinned.get(key) ? 'ready' : 'failed' }
    }),
  }
}

async function saveArticleOffline(
  input: BackendReadArticleInput,
  options: OfflineMediaOptions = {},
): Promise<OfflineSnapshotResult> {
  const rawUrl = String(input.url ?? '').trim()
  const normalizedUrl = normalizeReadUrl(rawUrl) || rawUrl
  const canceled: OfflineSnapshotResult = {
    ok: false, articleUrl: rawUrl, normalizedUrl, pinned: false, mediaCount: 0, mediaBytes: 0,
    error: '工作台正在恢复或关闭，本次离线保存已取消。',
  }
  const staleWorkspace = captureDatabaseCancellation(options.shouldCancel)
  if (staleWorkspace()) return canceled
  if (!rawUrl) {
    return {
      ok: false,
      articleUrl: rawUrl,
      normalizedUrl,
      pinned: false,
      mediaCount: 0,
      mediaBytes: 0,
      error: '文章链接不能为空',
    }
  }

  const db = options.db ?? getDatabase()
  const shouldCancel = () => staleWorkspace() || !db.isOpen
  if (shouldCancel()) return canceled
  let canonicalUrl: string
  try {
    canonicalUrl = canonicalizeUrl(rawUrl)
  } catch (error) {
    return {
      ok: false,
      articleUrl: rawUrl,
      normalizedUrl,
      pinned: false,
      mediaCount: 0,
      mediaBytes: 0,
      error: error instanceof Error ? error.message : '文章链接无效',
    }
  }

  const urlHash = hashArticleUrl(canonicalUrl)
  let doc: ArticleDocument | null = null

  // If caller passed a custom test DB, check if article_cache already has it before calling readAndCacheArticle
  if (options.db) {
    const existing = db
      .prepare('SELECT * FROM article_cache WHERE url_hash = ? OR url = ? LIMIT 1')
      .get(urlHash, canonicalUrl) as DbRow | undefined
    if (existing) {
      let blocks: ArticleBlock[] = []
      try {
        blocks = JSON.parse(String(existing.blocks_json ?? '[]')) as ArticleBlock[]
      } catch {
        blocks = []
      }
      doc = {
        urlHash: String(existing.url_hash),
        url: String(existing.url),
        status: String(existing.status) as ArticleDocument['status'],
        title: String(existing.title ?? input.title ?? canonicalUrl),
        blocks,
        plainText: String(existing.plain_text ?? ''),
        fallbackExcerpt: existing.excerpt ? String(existing.excerpt) : input.fallbackExcerpt,
        fetchedAt: String(existing.fetched_at ?? new Date().toISOString()),
      }
    }
  }

  if (!doc) {
    try {
      doc = await readAndCacheArticle(
        {
          url: canonicalUrl,
          title: input.title,
          fallbackExcerpt: input.fallbackExcerpt,
        },
        { fetchImpl: options.fetcher, timeoutMs: options.timeoutMs, shouldCancel },
      )
    } catch (error) {
      if (shouldCancel()) return canceled
      return {
        ok: false,
        articleUrl: canonicalUrl,
        normalizedUrl,
        pinned: false,
        mediaCount: 0,
        mediaBytes: 0,
        error: error instanceof Error ? error.message : '离线抓取正文失败',
      }
    }
  }

  if (shouldCancel()) return canceled
  if (!doc || (doc.status !== 'ok' && doc.blocks.length === 0 && !doc.plainText && !doc.fallbackExcerpt)) {
    return {
      ok: false,
      articleUrl: canonicalUrl,
      normalizedUrl,
      pinned: false,
      mediaCount: 0,
      mediaBytes: 0,
      error: doc?.error || '无法提取可离线保存的正文内容',
    }
  }

  const imageUrls = extractArticleImageUrls(doc)
  const savedMedia: OfflineMediaEntry[] = []

  // Bounded concurrency = 3
  for (let i = 0; i < imageUrls.length; i += 3) {
    const batch = imageUrls.slice(i, i + 3)
    const results = await Promise.all(
      batch.map((imgUrl) =>
        downloadOfflineMediaImage(imgUrl, {
          offlineMediaDir: options.offlineMediaDir,
          fetcher: options.fetcher,
          timeoutMs: options.timeoutMs,
          shouldCancel,
        }),
      ),
    )
    if (shouldCancel()) return canceled
    for (const item of results) {
      if (item) savedMedia.push(item)
    }
  }

  const savedAt = new Date().toISOString()
  const mediaJson = JSON.stringify(savedMedia)

  // Ensure row exists in db (important when options.db is injected in tests)
  const hasRow = db
    .prepare('SELECT offline_pinned,pin_owner FROM article_cache WHERE url_hash = ?')
    .get(doc.urlHash)
  if (hasRow) {
    db.prepare(
      'UPDATE article_cache SET offline_pinned = 1, offline_media_json = ? WHERE url_hash = ?',
    ).run(mediaJson, doc.urlHash)
  } else {
    db.prepare(
      `INSERT INTO article_cache
        (url_hash, url, title, byline, site_name, published_at, blocks_json, plain_text, excerpt, status, content_source, error_message, fetched_at, offline_pinned, offline_media_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    ).run(
      doc.urlHash,
      doc.url,
      doc.title,
      doc.byline ?? null,
      doc.siteName ?? null,
      doc.publishedAt ?? null,
      JSON.stringify(doc.blocks),
      doc.plainText,
      doc.fallbackExcerpt ?? null,
      doc.status,
      doc.contentSource ?? null,
      doc.error ?? null,
      doc.fetchedAt,
      mediaJson,
    )
  }

  if (options.briefingDate) {
    if (!hasRow?.offline_pinned) db.prepare("UPDATE article_cache SET pin_owner='briefing' WHERE url_hash=?").run(doc.urlHash)
    db.prepare('INSERT OR IGNORE INTO briefing_article_refs SELECT date_key,? FROM daily_briefings WHERE date_key=?').run(doc.urlHash, options.briefingDate)
  } else db.prepare("UPDATE article_cache SET pin_owner='user' WHERE url_hash=?").run(doc.urlHash)
  enforceOfflineMediaQuota(options.limitMb ?? DEFAULT_OFFLINE_MEDIA_LIMIT_MB, {
    offlineMediaDir: options.offlineMediaDir,
  })

  const mediaBytes = savedMedia.reduce((sum, item) => sum + item.bytes, 0)

  return {
    ok: true,
    articleUrl: doc.url,
    normalizedUrl,
    pinned: true,
    mediaCount: savedMedia.length,
    mediaBytes,
    savedAt,
  }
}

export async function cacheArticlesOfflineBatch(
  inputs: BackendReadArticleInput[],
  options: OfflineMediaOptions = {},
): Promise<OfflineSnapshotResult[]> {
  const results: OfflineSnapshotResult[] = []
  const shouldCancel = captureDatabaseCancellation(options.shouldCancel)
  for (const input of inputs) {
    if (shouldCancel()) break
    const res = await cacheArticleOffline(input, { ...options, shouldCancel })
    results.push(res)
  }
  return results
}

export function unpinArticleOffline(
  articleUrl: string,
  options: { db?: DatabaseSync } = {},
): boolean {
  const trimmed = String(articleUrl ?? '').trim()
  if (!trimmed) return false
  const db = options.db ?? getDatabase()
  let canonical = trimmed
  try {
    canonical = canonicalizeUrl(trimmed)
  } catch {
    // Keep raw url
  }
  const urlHash = hashArticleUrl(canonical)
  for (const save of userSaves.get(urlHash) ?? []) save.canceled = true
  const res = db
    .prepare("UPDATE article_cache SET offline_pinned=EXISTS(SELECT 1 FROM briefing_article_refs r WHERE r.url_hash=article_cache.url_hash),pin_owner='briefing' WHERE url_hash = ? OR url = ?")
    .run(urlHash, canonical)
  return Number(res.changes ?? 0) > 0
}

export function getOfflineMediaStats(
  limitMb: number = DEFAULT_OFFLINE_MEDIA_LIMIT_MB,
  options: { db?: DatabaseSync; offlineMediaDir?: string } = {},
): OfflineMediaStats {
  const dir = options.offlineMediaDir?.trim() || join(app.getPath('userData'), 'offline-media')
  let fileCount = 0
  let totalBytes = 0
  if (existsSync(dir)) {
    for (const name of readdirSync(dir)) {
      if (name.includes('.tmp-')) continue
      try {
        const st = statSync(join(dir, name))
        if (!st.isFile()) continue
        fileCount += 1
        totalBytes += st.size
      } catch {
        continue
      }
    }
  }

  let pinnedArticleCount = 0
  try {
    const db = options.db ?? getDatabase()
    const row = db
      .prepare('SELECT COUNT(*) AS cnt FROM article_cache WHERE COALESCE(offline_pinned, 0) = 1')
      .get() as DbRow | undefined
    pinnedArticleCount = Number(row?.cnt ?? 0)
  } catch {
    pinnedArticleCount = 0
  }

  return {
    fileCount,
    totalBytes,
    limitMb: Number.isFinite(limitMb) ? limitMb : DEFAULT_OFFLINE_MEDIA_LIMIT_MB,
    pinnedArticleCount,
  }
}

export function clearOfflineMedia(
  options: { db?: DatabaseSync; offlineMediaDir?: string } = {},
): { deletedFiles: number; freedBytes: number } {
  const dir = options.offlineMediaDir?.trim() || join(app.getPath('userData'), 'offline-media')
  let deletedFiles = 0
  let freedBytes = 0
  if (existsSync(dir)) {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name)
      try {
        const st = statSync(full)
        if (!st.isFile()) continue
        unlinkSync(full)
        deletedFiles += 1
        freedBytes += st.size
      } catch {
        continue
      }
    }
  }

  try {
    const db = options.db ?? getDatabase()
    db.prepare('UPDATE article_cache SET offline_media_json = NULL WHERE offline_media_json IS NOT NULL').run()
  } catch {
    // Ignore if table not present
  }

  return { deletedFiles, freedBytes }
}
