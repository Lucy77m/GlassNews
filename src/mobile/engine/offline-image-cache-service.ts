/**
 * Stage A4 — Offline image LRU cache for pinned offline articles.
 * Security: https-only via safe image fetcher, strict `image/*` MIME + magic byte validation,
 * per-image <= 3 MB cap, Capacitor Cache `offline-images/` storage, default 80 MB LRU eviction
 * that always protects pinned article images. Web preview degrades honestly (no fake cache).
 */
import { Capacitor } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { hashUrl, normalizeArticleUrl, sha256Hex } from '@/core'
import { fetchSafeMobileImage } from '@/mobile/native/http-bridge'
import type { MobileOfflineImageCacheRow, MobileRepository } from '@/mobile/storage'

export const OFFLINE_IMAGE_MAX_BYTES = 3 * 1024 * 1024
export const DEFAULT_OFFLINE_IMAGE_CACHE_MB = 80
export const OFFLINE_IMAGE_DIR = 'offline-images'

export interface MobileOfflineFilesystemLike {
  writeFile(options: {
    path: string
    data: string
    directory: string
    recursive?: boolean
  }): Promise<unknown>
  deleteFile(options: { path: string; directory: string }): Promise<unknown>
}

export interface CacheMobileOfflineImagesOptions {
  isNative?: boolean
  filesystem?: MobileOfflineFilesystemLike
  downloadImage?: (url: string) => Promise<string | null>
  now?: Date
  pinned?: boolean
  requirePinnedArticle?: boolean
}

export interface MobileOfflineImageCacheResult {
  supported: boolean
  totalRequested: number
  downloaded: number
  skippedExisting: number
  skippedUnsafe: number
  skippedTooLarge: number
  skippedInvalid: number
  skippedNotPinned: number
  failed: number
  evicted: number
  totalBytes: number
}

export interface MobileOfflineImageEvictionResult {
  evicted: number
  freedBytes: number
  totalBytes: number
  overBudget: boolean
}

export interface MobileOfflineImageCacheStats {
  supported: boolean
  count: number
  pinnedCount: number
  totalBytes: number
  maxBytes: number
}

interface DetectedImageType {
  mime: string
  ext: string
}

const BASE64_LOOKUP = (() => {
  const table = new Int16Array(128).fill(-1)
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  for (let i = 0; i < alphabet.length; i += 1) table[alphabet.charCodeAt(i)] = i
  return table
})()

function decodeBase64Strict(input: string): Uint8Array | null {
  const clean = input.replace(/\s+/g, '')
  if (!clean || clean.length % 4 !== 0) return null
  let padding = 0
  if (clean.endsWith('==')) padding = 2
  else if (clean.endsWith('=')) padding = 1
  const outLen = (clean.length / 4) * 3 - padding
  if (outLen <= 0) return null
  const out = new Uint8Array(outLen)
  let outPos = 0
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = clean.charCodeAt(i)
    const c1 = clean.charCodeAt(i + 1)
    const c2 = clean.charCodeAt(i + 2)
    const c3 = clean.charCodeAt(i + 3)
    const v0 = c0 < 128 ? BASE64_LOOKUP[c0]! : -1
    const v1 = c1 < 128 ? BASE64_LOOKUP[c1]! : -1
    const c2IsPad = c2 === 61
    const c3IsPad = c3 === 61
    const v2 = c2IsPad ? 0 : c2 < 128 ? BASE64_LOOKUP[c2]! : -1
    const v3 = c3IsPad ? 0 : c3 < 128 ? BASE64_LOOKUP[c3]! : -1
    if (v0 < 0 || v1 < 0 || v2 < 0 || v3 < 0) return null
    if ((c2IsPad || c3IsPad) && i + 4 !== clean.length) return null
    if (c2IsPad && !c3IsPad) return null
    out[outPos] = (v0 << 2) | (v1 >> 4)
    outPos += 1
    if (!c2IsPad && outPos < outLen) {
      out[outPos] = ((v1 & 15) << 4) | (v2 >> 2)
      outPos += 1
    }
    if (!c3IsPad && outPos < outLen) {
      out[outPos] = ((v2 & 3) << 6) | v3
      outPos += 1
    }
  }
  return outPos === outLen ? out : null
}

function asciiAt(bytes: Uint8Array, start: number, text: string): boolean {
  if (bytes.length < start + text.length) return false
  for (let i = 0; i < text.length; i += 1) {
    if (bytes[start + i] !== text.charCodeAt(i)) return false
  }
  return true
}

/** Detects real image type from magic bytes; SVG/HTML/text payloads are rejected outright. */
export function detectImageMagic(bytes: Uint8Array): DetectedImageType | null {
  if (!bytes || bytes.length < 4) return null
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' }
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes.length >= 8 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: 'png' }
  }
  if (asciiAt(bytes, 0, 'GIF87a') || asciiAt(bytes, 0, 'GIF89a')) return { mime: 'image/gif', ext: 'gif' }
  if (asciiAt(bytes, 0, 'RIFF') && asciiAt(bytes, 8, 'WEBP')) return { mime: 'image/webp', ext: 'webp' }
  if (asciiAt(bytes, 4, 'ftyp')) {
    const brand = String.fromCharCode(bytes[8] ?? 0, bytes[9] ?? 0, bytes[10] ?? 0, bytes[11] ?? 0)
    if (brand === 'avif' || brand === 'avis') return { mime: 'image/avif', ext: 'avif' }
  }
  if (bytes[0] === 0x42 && bytes[1] === 0x4d) return { mime: 'image/bmp', ext: 'bmp' }
  return null
}

function mimeMatchesDetected(declared: string, detected: string): boolean {
  if (declared === detected) return true
  if (detected === 'image/jpeg' && (declared === 'image/jpg' || declared === 'image/pjpeg')) return true
  return false
}

interface ParsedImageDataUrl {
  mime: string
  bytes: Uint8Array
}

function parseImageDataUrl(dataUrl: string): ParsedImageDataUrl | null {
  if (typeof dataUrl !== 'string') return null
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl.trim())
  if (!match) return null
  const declared = match[1]!.toLowerCase()
  const bytes = decodeBase64Strict(match[2]!)
  if (!bytes) return null
  return { mime: declared, bytes }
}

function defaultFilesystem(): MobileOfflineFilesystemLike {
  return Filesystem as unknown as MobileOfflineFilesystemLike
}

function articlePinnedFromCache(pinnedOffline: number | undefined): boolean {
  return pinnedOffline === 1
}

export function offlineImageCacheKey(articleUrl: string, imageUrl: string): string {
  return sha256Hex(`${articleUrl}\n${imageUrl}`).slice(0, 48)
}

export function offlineImageBudgetBytes(maxMb: number | undefined): number {
  const mb = Number(maxMb)
  const safeMb = Number.isFinite(mb) && mb > 0 ? Math.min(4096, Math.max(8, Math.round(mb))) : DEFAULT_OFFLINE_IMAGE_CACHE_MB
  return safeMb * 1024 * 1024
}

/**
 * Evict unpinned cached images in LRU order until total bytes <= budget. Pinned images are
 * never evicted, even when pinned entries alone exceed the budget (result reports `overBudget`).
 */
export async function evictMobileOfflineImages(
  repo: MobileRepository,
  options: { maxBytes?: number; maxMb?: number; filesystem?: MobileOfflineFilesystemLike; isNative?: boolean } = {},
): Promise<MobileOfflineImageEvictionResult> {
  const rows = await repo.listOfflineImageCache()
  const totalBytes = rows.reduce((sum, row) => sum + Math.max(0, Number(row.byte_size) || 0), 0)
  let maxBytes = options.maxBytes
  if (!Number.isFinite(maxBytes) || Number(maxBytes) <= 0) {
    if (Number.isFinite(options.maxMb) && Number(options.maxMb) > 0) {
      maxBytes = offlineImageBudgetBytes(options.maxMb)
    } else {
      const settings = await repo.getSettings()
      maxBytes = offlineImageBudgetBytes(settings.offlineImageCacheMaxMb)
    }
  }
  if (totalBytes <= maxBytes!) {
    return { evicted: 0, freedBytes: 0, totalBytes, overBudget: false }
  }
  const native = options.isNative ?? Capacitor.isNativePlatform()
  const fs = options.filesystem ?? defaultFilesystem()
  const evictable = rows
    .filter((row) => row.pinned !== 1)
    .sort(
      (a, b) =>
        a.last_accessed_at.localeCompare(b.last_accessed_at) ||
        a.cached_at.localeCompare(b.cached_at) ||
        a.cache_key.localeCompare(b.cache_key),
    )
  const evictionPlan: typeof evictable = []
  let remaining = totalBytes
  for (const row of evictable) {
    if (remaining <= maxBytes!) break
    evictionPlan.push(row)
    remaining -= Math.max(0, Number(row.byte_size) || 0)
  }
  const freedBytes = evictionPlan.reduce((sum, row) => sum + Math.max(0, Number(row.byte_size) || 0), 0)
  await Promise.all(
    evictionPlan.map((row) =>
      native && row.local_path
        ? fs.deleteFile({ path: row.local_path, directory: Directory.Cache }).catch(() => {})
        : Promise.resolve(),
    ),
  )
  if (evictionPlan.length > 0) {
    await repo.deleteOfflineImageCacheByKeys(evictionPlan.map((row) => row.cache_key))
  }
  return {
    evicted: evictionPlan.length,
    freedBytes,
    totalBytes: Math.max(0, remaining),
    overBudget: remaining > maxBytes!,
  }
}

/**
 * Cache images for a pinned offline article into Capacitor Cache/offline-images/ with LRU eviction.
 * Web preview returns `supported: false` honestly without writing DB rows.
 */
export async function cacheMobileOfflineImagesForArticle(
  repo: MobileRepository,
  input: { articleUrl: string; imageUrls: string[] },
  options: CacheMobileOfflineImagesOptions = {},
): Promise<MobileOfflineImageCacheResult> {
  const result: MobileOfflineImageCacheResult = {
    supported: true,
    totalRequested: 0,
    downloaded: 0,
    skippedExisting: 0,
    skippedUnsafe: 0,
    skippedTooLarge: 0,
    skippedInvalid: 0,
    skippedNotPinned: 0,
    failed: 0,
    evicted: 0,
    totalBytes: 0,
  }
  let articleUrl: string
  try {
    articleUrl = normalizeArticleUrl(input.articleUrl)
  } catch {
    result.supported = true
    result.skippedUnsafe = Array.isArray(input.imageUrls) ? input.imageUrls.length : 0
    return result
  }
  const native = options.isNative ?? Capacitor.isNativePlatform()
  if (!native) {
    result.supported = false
    return result
  }

  const settings = await repo.getSettings()
  const articleHash = hashUrl(articleUrl)
  const article = await repo.getArticleCache(articleHash).catch(() => null)
  const pinned = options.pinned === true || articlePinnedFromCache(article?.pinned_offline)
  if (options.requirePinnedArticle !== false && !pinned) {
    result.skippedNotPinned = Array.isArray(input.imageUrls) ? input.imageUrls.length : 0
    return result
  }

  const fs = options.filesystem ?? defaultFilesystem()
  const download =
    options.downloadImage ?? ((url: string) => fetchSafeMobileImage(url, { timeoutMs: 12_000 }))
  const nowIso = (options.now ?? new Date()).toISOString()
  const uniqueUrls = Array.from(
    new Set((Array.isArray(input.imageUrls) ? input.imageUrls : []).filter((u): u is string => typeof u === 'string' && u.trim().length > 0)),
  ).slice(0, 24)
  result.totalRequested = uniqueUrls.length

  for (const rawImageUrl of uniqueUrls) {
    let imageUrl: string
    try {
      const parsed = new URL(rawImageUrl.trim())
      if (parsed.protocol !== 'https:') {
        result.skippedUnsafe += 1
        continue
      }
      imageUrl = parsed.toString()
    } catch {
      result.skippedUnsafe += 1
      continue
    }
    const cacheKey = offlineImageCacheKey(articleUrl, imageUrl)
    const existing = await repo.getOfflineImageCache(cacheKey)
    if (existing) {
      await repo.touchOfflineImageCache(cacheKey, nowIso)
      result.skippedExisting += 1
      continue
    }
    let dataUrl: string | null
    try {
      dataUrl = await download(imageUrl)
    } catch {
      result.failed += 1
      continue
    }
    if (!dataUrl) {
      result.failed += 1
      continue
    }
    const parsed = parseImageDataUrl(dataUrl)
    if (!parsed) {
      result.skippedInvalid += 1
      continue
    }
    if (parsed.bytes.byteLength > OFFLINE_IMAGE_MAX_BYTES) {
      result.skippedTooLarge += 1
      continue
    }
    const detected = detectImageMagic(parsed.bytes)
    if (!detected || !mimeMatchesDetected(parsed.mime, detected.mime)) {
      result.skippedInvalid += 1
      continue
    }
    const localPath = `${OFFLINE_IMAGE_DIR}/${cacheKey}.${detected.ext}`
    try {
      await fs.writeFile({
        path: localPath,
        data: dataUrl.slice(dataUrl.indexOf(',') + 1).replace(/\s+/g, ''),
        directory: Directory.Cache,
        recursive: true,
      })
    } catch {
      result.failed += 1
      continue
    }
    const row: MobileOfflineImageCacheRow = {
      cache_key: cacheKey,
      article_url: articleUrl,
      image_url: imageUrl,
      local_path: localPath,
      byte_size: parsed.bytes.byteLength,
      mime: detected.mime,
      pinned: pinned ? 1 : 0,
      last_accessed_at: nowIso,
      cached_at: nowIso,
    }
    await repo.upsertOfflineImageCache(row)
    result.downloaded += 1
  }

  const eviction = await evictMobileOfflineImages(repo, {
    maxMb: settings.offlineImageCacheMaxMb,
    filesystem: fs,
    isNative: native,
  })
  result.evicted = eviction.evicted
  result.totalBytes = eviction.totalBytes
  return result
}

export async function touchMobileOfflineImage(
  repo: MobileRepository,
  cacheKey: string,
  nowIso: string = new Date().toISOString(),
): Promise<void> {
  await repo.touchOfflineImageCache(cacheKey, nowIso)
}

export async function pinMobileOfflineImagesForArticle(
  repo: MobileRepository,
  articleUrl: string,
  pinned: boolean,
): Promise<number> {
  const normalized = normalizeArticleUrl(articleUrl)
  const rows = await repo.listOfflineImageCache()
  const next = pinned ? 1 : 0
  const targets = rows.filter((row) => row.article_url === normalized && row.pinned !== next)
  await Promise.all(targets.map((row) => repo.setOfflineImagePinned(row.cache_key, pinned)))
  return targets.length
}

export async function getMobileOfflineImageCacheStats(
  repo: MobileRepository,
  options: { isNative?: boolean } = {},
): Promise<MobileOfflineImageCacheStats> {
  const [rows, settings] = await Promise.all([repo.listOfflineImageCache(), repo.getSettings()])
  return {
    supported: options.isNative ?? Capacitor.isNativePlatform(),
    count: rows.length,
    pinnedCount: rows.filter((r) => r.pinned === 1).length,
    totalBytes: rows.reduce((sum, r) => sum + Math.max(0, Number(r.byte_size) || 0), 0),
    maxBytes: offlineImageBudgetBytes(settings.offlineImageCacheMaxMb),
  }
}

export async function clearMobileOfflineImages(
  repo: MobileRepository,
  options: { includePinned?: boolean; filesystem?: MobileOfflineFilesystemLike; isNative?: boolean } = {},
): Promise<{ deleted: number; freedBytes: number }> {
  const rows = await repo.listOfflineImageCache()
  const native = options.isNative ?? Capacitor.isNativePlatform()
  const fs = options.filesystem ?? defaultFilesystem()
  const targets = options.includePinned ? rows : rows.filter((r) => r.pinned !== 1)
  const freedBytes = targets.reduce((sum, row) => sum + Math.max(0, Number(row.byte_size) || 0), 0)
  await Promise.all(
    targets.map((row) =>
      native && row.local_path
        ? fs.deleteFile({ path: row.local_path, directory: Directory.Cache }).catch(() => {})
        : Promise.resolve(),
    ),
  )
  if (targets.length > 0) {
    await repo.deleteOfflineImageCacheByKeys(targets.map((r) => r.cache_key))
  }
  return { deleted: targets.length, freedBytes }
}
