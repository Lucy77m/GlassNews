import { assertSafePublicUrl, normalizeArticleUrl, sha256Hex } from '@/core'
import { buildOpmlDocumentV2, parseOpmlTree } from '@/lib/opml-tree'
import type { OpmlFeedNode, OpmlFolderNode, OpmlTreeNode } from '@/contracts/r21'
import { resolvePaperThemeId } from '@/styles/palette'
import type {
  MobileBookmarkRow,
  MobileFeedRow,
  MobileReadItemRow,
  MobileRepository,
  MobileSettings,
  MobileTopicTrackingRow,
} from '@/mobile/storage'

export interface OpmlImportSummary {
  imported: number
  skippedUnsafe: number
  skippedDuplicate: number
}

function flattenOpmlFeeds(nodes: OpmlTreeNode[], folderCategory?: string): Array<OpmlFeedNode & { inferredCategory: string }> {
  const out: Array<OpmlFeedNode & { inferredCategory: string }> = []
  for (const node of nodes) {
    if (node.kind === 'feed') {
      out.push({
        ...node,
        inferredCategory: node.category || folderCategory || 'general',
      })
    } else {
      const folder = node as OpmlFolderNode
      out.push(...flattenOpmlFeeds(folder.children, folder.title || folderCategory))
    }
  }
  return out
}

export async function exportMobileOpml(repo: MobileRepository): Promise<string> {
  const feeds = await repo.listFeeds()
  const byCategory = new Map<string, OpmlFeedNode[]>()
  for (const feed of feeds) {
    const cat = feed.category || 'general'
    const list = byCategory.get(cat) ?? []
    list.push({
      kind: 'feed',
      title: feed.title,
      url: feed.url,
      category: cat,
    })
    byCategory.set(cat, list)
  }

  return buildOpmlDocumentV2({
    title: 'GlassNews Mobile Subscriptions',
    comment: 'Exported from GlassNews Mobile',
    groups: Array.from(byCategory.entries()).map(([name, children]) => ({
      name,
      children,
    })),
  })
}

export async function importMobileOpml(
  repo: MobileRepository,
  xml: string,
): Promise<OpmlImportSummary> {
  const parsed = parseOpmlTree(xml)
  const existingFeeds = await repo.listFeeds()
  const existingUrls = new Set(existingFeeds.map((f) => normalizeArticleUrl(f.url)))

  const allNodes: Array<OpmlFeedNode & { inferredCategory: string }> = [
    ...parsed.feeds.map((f) => ({ ...f, inferredCategory: f.category || 'general' })),
    ...flattenOpmlFeeds(parsed.folders),
  ]

  let imported = 0
  let skippedUnsafe = parsed.skipped
  let skippedDuplicate = 0
  const nowIso = new Date().toISOString()

  for (const item of allNodes) {
    let safeUrl: URL
    try {
      safeUrl = assertSafePublicUrl(item.url)
    } catch {
      skippedUnsafe += 1
      continue
    }
    const normalized = normalizeArticleUrl(safeUrl.toString())
    if (existingUrls.has(normalized)) {
      skippedDuplicate += 1
      continue
    }
    existingUrls.add(normalized)
    const id = `feed-${sha256Hex(normalized).slice(0, 16)}`
    const row: MobileFeedRow = {
      id,
      url: safeUrl.toString(),
      title: item.title || safeUrl.hostname,
      category: item.inferredCategory || 'general',
      enabled: 1,
      last_synced_at: null,
      last_error: null,
      created_at: nowIso,
    }
    await repo.upsertFeed(row)
    imported += 1
  }

  return { imported, skippedUnsafe, skippedDuplicate }
}

/**
 * Sanitized Backup v4 subset compatible with GlassNews Desktop Backup v4.
 * Strictly excludes credentials, API keys, cookies, offline article bodies, and translation cache.
 */
export interface MobileBackupV4 {
  version: 4
  source: 'glassnews-mobile'
  exportedAt: string
  data: {
    settings: Pick<
      MobileSettings,
      'networkMode' | 'paperTheme' | 'locale' | 'fontScale' | 'retentionDays' | 'enabledSourcePacks' | 'disabledAdapters' | 'defaultTranslationTarget'
    >
    bookmarks: MobileBookmarkRow[]
    trackings: MobileTopicTrackingRow[]
    feeds: MobileFeedRow[]
    readItems: MobileReadItemRow[]
  }
}

export async function exportMobileBackupV4(repo: MobileRepository): Promise<MobileBackupV4> {
  const [settings, bookmarks, trackings, feeds, readItems] = await Promise.all([
    repo.getSettings(),
    repo.listBookmarks(),
    repo.listTopicTrackings(),
    repo.listFeeds(),
    repo.listReadItems(),
  ])

  return {
    version: 4,
    source: 'glassnews-mobile',
    exportedAt: new Date().toISOString(),
    data: {
      settings: {
        networkMode: settings.networkMode,
        paperTheme: settings.paperTheme,
        locale: settings.locale,
        fontScale: settings.fontScale,
        retentionDays: settings.retentionDays,
        enabledSourcePacks: [...settings.enabledSourcePacks],
        disabledAdapters: [...settings.disabledAdapters],
        defaultTranslationTarget: settings.defaultTranslationTarget,
      },
      bookmarks,
      trackings,
      feeds,
      readItems,
    },
  }
}

export interface BackupImportSummary {
  ok: boolean
  importedFeeds: number
  importedBookmarks: number
  importedTrackings: number
  importedReadItems: number
  error?: string
}

const FORBIDDEN_SECRET_KEYS = [
  'apiKey',
  'api_key',
  'password',
  'secret',
  'token',
  'cookie',
  'authorization',
  'webdavPassword',
  'byokKey',
]

function stripSecretsDeep(obj: unknown): void {
  if (!obj || typeof obj !== 'object') return
  if (Array.isArray(obj)) {
    for (const item of obj) stripSecretsDeep(item)
    return
  }
  const rec = obj as Record<string, unknown>
  for (const key of Object.keys(rec)) {
    const lower = key.toLowerCase()
    if (FORBIDDEN_SECRET_KEYS.some((k) => lower.includes(k.toLowerCase()))) {
      delete rec[key]
      continue
    }
    stripSecretsDeep(rec[key])
  }
}

export async function importMobileBackupV4(
  repo: MobileRepository,
  rawJson: string,
): Promise<BackupImportSummary> {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawJson)
  } catch {
    return {
      ok: false,
      importedFeeds: 0,
      importedBookmarks: 0,
      importedTrackings: 0,
      importedReadItems: 0,
      error: 'Invalid JSON',
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      importedFeeds: 0,
      importedBookmarks: 0,
      importedTrackings: 0,
      importedReadItems: 0,
      error: 'Invalid backup object',
    }
  }

  stripSecretsDeep(parsed)
  const rec = parsed as Record<string, unknown>
  const version = Number(rec.version)
  if (!Number.isFinite(version) || version < 1 || version > 4) {
    return {
      ok: false,
      importedFeeds: 0,
      importedBookmarks: 0,
      importedTrackings: 0,
      importedReadItems: 0,
      error: 'Unsupported backup version',
    }
  }

  const data = (rec.data && typeof rec.data === 'object' ? rec.data : rec) as Record<string, unknown>
  const nowIso = new Date().toISOString()

  // 1. Safe settings subset (supports both mobile backup & desktop backup v4)
  const rawSettings = (data.settings && typeof data.settings === 'object' ? data.settings : null) as Record<string, unknown> | null
  if (rawSettings) {
    const appObj = (rawSettings.app && typeof rawSettings.app === 'object' ? rawSettings.app : rawSettings) as Record<string, unknown>
    const patch: Partial<MobileSettings> = {}
    if (appObj.paperTheme) {
      patch.paperTheme = resolvePaperThemeId(appObj.paperTheme)
    }
    if (appObj.networkMode === 'cn-direct' || appObj.networkMode === 'global') {
      patch.networkMode = appObj.networkMode
    }
    if (Array.isArray(appObj.enabledSourcePacks)) {
      patch.enabledSourcePacks = appObj.enabledSourcePacks.filter((v): v is string => typeof v === 'string')
    }
    if (Array.isArray(appObj.disabledAdapters)) {
      patch.disabledAdapters = appObj.disabledAdapters.filter((v): v is string => typeof v === 'string')
    }
    if (appObj.retentionDays === 7 || appObj.retentionDays === 14 || appObj.retentionDays === 30) {
      patch.retentionDays = appObj.retentionDays
    }
    if (typeof appObj.fontScale === 'number' && appObj.fontScale >= 0.8 && appObj.fontScale <= 1.5) {
      patch.fontScale = appObj.fontScale
    }
    await repo.saveSettings(patch)
  }

  // 2. Feeds (SSRF-validated)
  const rawFeeds = Array.isArray(data.feeds) ? data.feeds : []
  const feedsToUpsert: MobileFeedRow[] = []
  for (const item of rawFeeds) {
    if (!item || typeof item !== 'object') continue
    const f = item as Record<string, unknown>
    const rawUrl = typeof f.url === 'string' ? f.url : ''
    try {
      const safe = assertSafePublicUrl(rawUrl)
      const normalized = normalizeArticleUrl(safe.toString())
      feedsToUpsert.push({
        id: typeof f.id === 'string' && f.id ? f.id : `feed-${sha256Hex(normalized).slice(0, 16)}`,
        url: safe.toString(),
        title: typeof f.title === 'string' && f.title ? f.title : safe.hostname,
        category: typeof f.category === 'string' && f.category ? f.category : 'general',
        enabled: f.enabled === 0 || f.enabled === false ? 0 : 1,
        last_synced_at: null,
        last_error: null,
        created_at: typeof f.created_at === 'string' ? f.created_at : nowIso,
      })
    } catch {
      // Skip unsafe feed URLs
    }
  }
  await Promise.all(feedsToUpsert.map((row) => repo.upsertFeed(row)))
  const importedFeeds = feedsToUpsert.length

  // 3. Bookmarks
  const rawBookmarks = Array.isArray(data.bookmarks) ? data.bookmarks : []
  const bookmarksToUpsert: MobileBookmarkRow[] = []
  for (const item of rawBookmarks) {
    if (!item || typeof item !== 'object') continue
    const b = item as Record<string, unknown>
    const rawUrl = typeof b.url === 'string' ? b.url : ''
    try {
      const safe = assertSafePublicUrl(rawUrl)
      const normalized = normalizeArticleUrl(safe.toString())
      const itemKey = typeof b.item_key === 'string' && b.item_key ? b.item_key : sha256Hex(normalized).slice(0, 24)
      bookmarksToUpsert.push({
        item_key: itemKey,
        url: safe.toString(),
        normalized_url: normalized,
        title: typeof b.title === 'string' && b.title ? b.title : safe.toString(),
        platform: typeof b.platform === 'string' && b.platform ? b.platform : 'rss',
        topic_id: typeof b.topic_id === 'string' ? b.topic_id : null,
        excerpt: typeof b.excerpt === 'string' ? b.excerpt : '',
        created_at: typeof b.created_at === 'string' ? b.created_at : nowIso,
        updated_at: typeof b.updated_at === 'string' ? b.updated_at : nowIso,
      })
    } catch {
      // Skip unsafe bookmark URLs
    }
  }
  await Promise.all(bookmarksToUpsert.map((row) => repo.upsertBookmark(row)))
  const importedBookmarks = bookmarksToUpsert.length

  // 4. Trackings
  const rawTrackings = Array.isArray(data.trackings)
    ? data.trackings
    : Array.isArray(data.topicTrackings)
      ? data.topicTrackings
      : []
  const trackingsToUpsert: MobileTopicTrackingRow[] = []
  for (const item of rawTrackings) {
    if (!item || typeof item !== 'object') continue
    const t = item as Record<string, unknown>
    const topicId = typeof t.topic_id === 'string' ? t.topic_id : typeof t.topicId === 'string' ? t.topicId : ''
    const headline = typeof t.headline === 'string' ? t.headline : ''
    if (!topicId || !headline) continue
    trackingsToUpsert.push({
      topic_id: topicId,
      headline,
      status: t.status === 'archived' ? 'archived' : 'tracking',
      pinned: t.pinned === 1 || t.pinned === true ? 1 : 0,
      updated_at: typeof t.updated_at === 'string' ? t.updated_at : nowIso,
    })
  }
  await Promise.all(trackingsToUpsert.map((row) => repo.upsertTopicTracking(row)))
  const importedTrackings = trackingsToUpsert.length

  // 5. Read items
  const rawReadItems = Array.isArray(data.readItems) ? data.readItems : []
  const readsToMark: Array<{ key: string; at: string }> = []
  for (const item of rawReadItems) {
    if (typeof item === 'string' && item) {
      readsToMark.push({ key: item, at: nowIso })
    } else if (item && typeof item === 'object') {
      const r = item as Record<string, unknown>
      const key = typeof r.item_key === 'string' ? r.item_key : typeof r.itemKey === 'string' ? r.itemKey : ''
      if (!key) continue
      readsToMark.push({ key, at: typeof r.read_at === 'string' ? r.read_at : nowIso })
    }
  }
  await Promise.all(readsToMark.map((r) => repo.markRead(r.key, r.at)))
  const importedReadItems = readsToMark.length

  return {
    ok: true,
    importedFeeds,
    importedBookmarks,
    importedTrackings,
    importedReadItems,
  }
}
