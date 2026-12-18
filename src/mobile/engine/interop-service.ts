import { assertSafePublicUrl, normalizeArticleUrl, sha256Hex } from '@/core'
import { isTranslationTargetLang } from '@/contracts/translation'
import { isUiLocale } from '@/i18n'
import { buildOpmlDocumentV2, parseOpmlTree } from '@/lib/opml-tree'
import type { OpmlFeedNode, OpmlFolderNode, OpmlTreeNode } from '@/contracts/r21'
import { resolvePaperThemeId } from '@/styles/palette'
import type {
  MobileAudioKind,
  MobileAudioStateRow,
  MobileBookmarkRow,
  MobileFeedGroupMemberRow,
  MobileFeedGroupRow,
  MobileFeedRow,
  MobileHighlightColor,
  MobileHighlightRow,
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
 * Strictly excludes credentials, passwords, sync passphrases, API keys, cookies,
 * offline article bodies, translation cache, and external_comment_cache.
 */
export const MOBILE_BACKUP_FORMAT = 'glassnews-backup' as const

export interface MobileBackupV4 {
  format: typeof MOBILE_BACKUP_FORMAT
  schemaVersion: 4
  version: 4
  source: 'glassnews-mobile'
  secretFree: true
  exportedAt: string
  data: {
    settings: Pick<
      MobileSettings,
      | 'networkMode'
      | 'paperTheme'
      | 'locale'
      | 'fontScale'
      | 'retentionDays'
      | 'enabledSourcePacks'
      | 'disabledAdapters'
      | 'defaultTranslationTarget'
      | 'followSystemDark'
      | 'mutedKeywords'
      | 'spotlightKeywords'
      | 'wifiOnlyImages'
      | 'wifiAutoRefreshOnLaunch'
      | 'hapticsEnabled'
      | 'ttsRate'
      | 'podcastRate'
      | 'webdavEnabled'
      | 'webdavUrl'
      | 'webdavUsername'
      | 'webdavRemotePath'
      | 'webdavAllowLanSelfHosted'
      | 'webdavPassphraseProtected'
    >
    bookmarks: MobileBookmarkRow[]
    trackings: MobileTopicTrackingRow[]
    feeds: MobileFeedRow[]
    readItems: MobileReadItemRow[]
    highlights: MobileHighlightRow[]
    audioStates: MobileAudioStateRow[]
    feedGroups: MobileFeedGroupRow[]
    feedGroupMembers: MobileFeedGroupMemberRow[]
  }
}

export async function exportMobileBackupV4(repo: MobileRepository): Promise<MobileBackupV4> {
  const [settings, bookmarks, trackings, feeds, readItems, highlights, audioStates, feedGroups, feedGroupMembers] =
    await Promise.all([
      repo.getSettings(),
      repo.listBookmarks(),
      repo.listTopicTrackings(),
      repo.listFeeds(),
      repo.listReadItems(),
      repo.listHighlights(),
      repo.listAudioStates(),
      repo.listFeedGroups(),
      repo.listFeedGroupMembers(),
    ])

  return {
    format: MOBILE_BACKUP_FORMAT,
    schemaVersion: 4,
    version: 4,
    source: 'glassnews-mobile',
    secretFree: true,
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
        followSystemDark: settings.followSystemDark,
        mutedKeywords: [...settings.mutedKeywords],
        spotlightKeywords: [...settings.spotlightKeywords],
        wifiOnlyImages: settings.wifiOnlyImages,
        wifiAutoRefreshOnLaunch: settings.wifiAutoRefreshOnLaunch,
        hapticsEnabled: settings.hapticsEnabled,
        ttsRate: settings.ttsRate,
        podcastRate: settings.podcastRate,
        webdavEnabled: settings.webdavEnabled,
        webdavUrl: settings.webdavUrl,
        webdavUsername: settings.webdavUsername,
        webdavRemotePath: settings.webdavRemotePath,
        webdavAllowLanSelfHosted: settings.webdavAllowLanSelfHosted,
        webdavPassphraseProtected: settings.webdavPassphraseProtected,
      },
      bookmarks,
      trackings,
      feeds,
      readItems,
      highlights,
      audioStates,
      feedGroups,
      feedGroupMembers,
    },
  }
}

export interface BackupImportSummary {
  ok: boolean
  importedFeeds: number
  importedBookmarks: number
  importedTrackings: number
  importedReadItems: number
  importedHighlights?: number
  importedAudioStates?: number
  importedFeedGroups?: number
  error?: string
}

const FORBIDDEN_SECRET_KEY_PATTERN =
  /api[_-]?key|secret|token|password|passwd|passphrase|credential|authorization|cookie|private[_-]?key|access[_-]?key|github[_-]?pat|byokkey/i

const FORBIDDEN_SECRET_VALUE_PATTERN =
  /(?:^|[\s=:"'?&])(?:Bearer\s+[A-Za-z0-9._\-+/=]{8,}|sk-[A-Za-z0-9_\-]{12,}|ghp_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_\-]{12,}|AIza[0-9A-Za-z\-_]{20,})/

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function stripSecretsDeep(obj: unknown): void {
  if (!obj || typeof obj !== 'object') return
  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i += 1) {
      const item = obj[i]
      if (typeof item === 'string' && FORBIDDEN_SECRET_VALUE_PATTERN.test(item)) {
        obj[i] = ''
      } else {
        stripSecretsDeep(item)
      }
    }
    return
  }
  const rec = obj as Record<string, unknown>
  for (const key of Object.keys(rec)) {
    if (FORBIDDEN_SECRET_KEY_PATTERN.test(key)) {
      delete rec[key]
      continue
    }
    const val = rec[key]
    if (typeof val === 'string' && FORBIDDEN_SECRET_VALUE_PATTERN.test(val)) {
      rec[key] = ''
      continue
    }
    stripSecretsDeep(val)
  }
}

function resolveBackupVersion(rec: Record<string, unknown>): number {
  if (rec.format !== undefined && rec.format !== MOBILE_BACKUP_FORMAT) {
    return NaN
  }
  const schemaVersion = rec.schemaVersion !== undefined ? Number(rec.schemaVersion) : NaN
  if (Number.isFinite(schemaVersion)) return schemaVersion
  return rec.version !== undefined ? Number(rec.version) : NaN
}

function extractSettingsPatch(rawSettings: Record<string, unknown>): Partial<MobileSettings> {
  const appObj = asRecord(rawSettings.app)
  const appearance = asRecord(rawSettings.appearance)
  const sources = asRecord(rawSettings.sources)
  const storage = asRecord(rawSettings.storage)
  const translation = asRecord(rawSettings.translation)

  const patch: Partial<MobileSettings> = {}

  const rawPaperTheme = appearance?.paperTheme ?? appObj?.paperTheme ?? rawSettings.paperTheme
  if (rawPaperTheme) {
    patch.paperTheme = resolvePaperThemeId(rawPaperTheme)
  }

  const rawLocale = appearance?.language ?? appObj?.locale ?? rawSettings.locale
  if (isUiLocale(rawLocale)) {
    patch.locale = rawLocale
  }

  const rawFollowDark =
    appearance?.followSystemDark ?? appObj?.followSystemDark ?? rawSettings.followSystemDark
  if (typeof rawFollowDark === 'boolean') {
    patch.followSystemDark = rawFollowDark
  }

  const rawFontScale = appearance?.fontScale ?? appObj?.fontScale ?? rawSettings.fontScale
  if (typeof rawFontScale === 'number' && rawFontScale >= 0.8 && rawFontScale <= 1.5) {
    patch.fontScale = rawFontScale
  }

  const rawNetworkMode = sources?.networkMode ?? appObj?.networkMode ?? rawSettings.networkMode
  if (rawNetworkMode === 'cn-direct' || rawNetworkMode === 'global') {
    patch.networkMode = rawNetworkMode
  }

  const rawPacks =
    sources?.enabledSourcePacks ?? appObj?.enabledSourcePacks ?? rawSettings.enabledSourcePacks
  if (Array.isArray(rawPacks)) {
    patch.enabledSourcePacks = rawPacks.filter((v): v is string => typeof v === 'string')
  } else {
    const packMap = asRecord(rawPacks)
    if (packMap) {
      patch.enabledSourcePacks = Object.entries(packMap)
        .filter(([, enabled]) => enabled === true)
        .map(([packId]) => packId)
    }
  }

  const rawDisabled = appObj?.disabledAdapters ?? rawSettings.disabledAdapters
  if (Array.isArray(rawDisabled)) {
    patch.disabledAdapters = rawDisabled.filter((v): v is string => typeof v === 'string')
  } else {
    const enabledAdaptersMap = asRecord(sources?.enabledAdapters)
    if (enabledAdaptersMap) {
      patch.disabledAdapters = Object.entries(enabledAdaptersMap)
        .filter(([, enabled]) => enabled === false)
        .map(([adapterId]) => adapterId)
    }
  }

  const rawRetention = storage?.retentionDays ?? appObj?.retentionDays ?? rawSettings.retentionDays
  if (rawRetention === 7 || rawRetention === 14 || rawRetention === 30) {
    patch.retentionDays = rawRetention
  }

  const rawTargetLang =
    translation?.targetLang ??
    appObj?.defaultTranslationTarget ??
    rawSettings.defaultTranslationTarget
  if (isTranslationTargetLang(rawTargetLang)) {
    patch.defaultTranslationTarget = rawTargetLang
  }

  if (Array.isArray(rawSettings.mutedKeywords)) {
    patch.mutedKeywords = rawSettings.mutedKeywords.filter((v): v is string => typeof v === 'string')
  }
  if (Array.isArray(rawSettings.spotlightKeywords)) {
    patch.spotlightKeywords = rawSettings.spotlightKeywords.filter((v): v is string => typeof v === 'string')
  }
  if (typeof rawSettings.wifiOnlyImages === 'boolean') {
    patch.wifiOnlyImages = rawSettings.wifiOnlyImages
  }
  if (typeof rawSettings.wifiAutoRefreshOnLaunch === 'boolean') {
    patch.wifiAutoRefreshOnLaunch = rawSettings.wifiAutoRefreshOnLaunch
  }
  if (typeof rawSettings.hapticsEnabled === 'boolean') {
    patch.hapticsEnabled = rawSettings.hapticsEnabled
  }
  if (typeof rawSettings.ttsRate === 'number' && rawSettings.ttsRate >= 0.8 && rawSettings.ttsRate <= 2.0) {
    patch.ttsRate = rawSettings.ttsRate
  }
  if (typeof rawSettings.podcastRate === 'number' && rawSettings.podcastRate >= 0.8 && rawSettings.podcastRate <= 2.0) {
    patch.podcastRate = rawSettings.podcastRate
  }
  if (typeof rawSettings.webdavEnabled === 'boolean') {
    patch.webdavEnabled = rawSettings.webdavEnabled
  }
  if (typeof rawSettings.webdavUrl === 'string') {
    patch.webdavUrl = rawSettings.webdavUrl
  }
  if (typeof rawSettings.webdavUsername === 'string') {
    patch.webdavUsername = rawSettings.webdavUsername
  }
  if (typeof rawSettings.webdavRemotePath === 'string' && rawSettings.webdavRemotePath.trim()) {
    patch.webdavRemotePath = rawSettings.webdavRemotePath
  }
  if (typeof rawSettings.webdavAllowLanSelfHosted === 'boolean') {
    patch.webdavAllowLanSelfHosted = rawSettings.webdavAllowLanSelfHosted
  }
  if (typeof rawSettings.webdavPassphraseProtected === 'boolean') {
    patch.webdavPassphraseProtected = rawSettings.webdavPassphraseProtected
  }

  return patch
}

function buildDesktopTopicHeadlineMap(
  data: Record<string, unknown>,
  workspace: Record<string, unknown> | null,
): Map<string, string> {
  const headlines = new Map<string, string>()

  const evidence = asRecord(data.evidence)
  const evidenceTopics = Array.isArray(evidence?.topics) ? evidence.topics : []
  for (const item of evidenceTopics) {
    const t = asRecord(item)
    if (t && typeof t.id === 'string' && typeof t.headline === 'string' && t.headline) {
      headlines.set(t.id, t.headline)
    }
  }

  const customClusters = Array.isArray(workspace?.customClusters) ? workspace.customClusters : []
  for (const item of customClusters) {
    const c = asRecord(item)
    if (c && typeof c.id === 'string' && typeof c.headline === 'string' && c.headline) {
      headlines.set(c.id, c.headline)
    }
  }

  const overrides = asRecord(workspace?.clusterOverrides)
  if (overrides) {
    for (const [topicId, value] of Object.entries(overrides)) {
      const ov = asRecord(value)
      if (ov && typeof ov.headline === 'string' && ov.headline) {
        headlines.set(topicId, ov.headline)
      }
    }
  }

  return headlines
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
  const version = resolveBackupVersion(rec)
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

  const data = asRecord(rec.data) ?? rec
  const workspace = asRecord(data.workspace)
  const nowIso = new Date().toISOString()

  // 1. Safe settings subset (supports both mobile backup & desktop backup v1-v4)
  const rawSettings = asRecord(data.settings)
  if (rawSettings) {
    const patch = extractSettingsPatch(rawSettings)
    if (Object.keys(patch).length > 0) {
      await repo.saveSettings(patch)
    }
  }

  // 2. Feeds (SSRF-validated)
  const rawFeeds = Array.isArray(data.feeds) ? data.feeds : []
  const feedsToUpsert: MobileFeedRow[] = []
  for (const item of rawFeeds) {
    const f = asRecord(item)
    if (!f) continue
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
function runSequentially<T>(items: T[], fn: (item: T) => Promise<void>): Promise<void> {
  return items.reduce<Promise<void>>((chain, item) => chain.then(() => fn(item)), Promise.resolve())
}

  await runSequentially(feedsToUpsert, (row) => repo.upsertFeed(row))
  const importedFeeds = feedsToUpsert.length

  // 3. Bookmarks (supports mobile data.bookmarks & desktop data.workspace.savedArticles)
  const rawBookmarkCandidates: unknown[] = [
    ...(Array.isArray(data.bookmarks) ? data.bookmarks : []),
    ...(Array.isArray(workspace?.savedArticles) ? workspace.savedArticles : []),
  ]
  const bookmarksByNormUrl = new Map<string, MobileBookmarkRow>()
  for (const item of rawBookmarkCandidates) {
    const b = asRecord(item)
    if (!b) continue
    const rawUrl = typeof b.url === 'string' ? b.url : ''
    try {
      const safe = assertSafePublicUrl(rawUrl)
      const normalized = normalizeArticleUrl(safe.toString())
      // Canonical item_key matches UI convention (normalized_url) so imported bookmarks can be unbookmarked cleanly.
      const itemKey = normalized
      const createdAt =
        typeof b.created_at === 'string'
          ? b.created_at
          : typeof b.savedAt === 'string'
            ? b.savedAt
            : nowIso
      const updatedAt = typeof b.updated_at === 'string' ? b.updated_at : createdAt
      const topicId =
        typeof b.topic_id === 'string'
          ? b.topic_id
          : typeof b.clusterId === 'string'
            ? b.clusterId
            : null
      const platform =
        typeof b.sourceLabel === 'string' && b.sourceLabel
          ? b.sourceLabel
          : typeof b.platform === 'string' && b.platform
            ? b.platform
            : 'rss'
      bookmarksByNormUrl.set(normalized, {
        item_key: itemKey,
        url: safe.toString(),
        normalized_url: normalized,
        title: typeof b.title === 'string' && b.title ? b.title : safe.toString(),
        platform,
        topic_id: topicId,
        excerpt: typeof b.excerpt === 'string' ? b.excerpt : '',
        created_at: createdAt,
        updated_at: updatedAt,
      })
    } catch {
      // Skip unsafe bookmark URLs
    }
  }
  const bookmarksToUpsert = Array.from(bookmarksByNormUrl.values())
  await runSequentially(bookmarksToUpsert, (row) => repo.upsertBookmark(row))
  const importedBookmarks = bookmarksToUpsert.length

  // 4. Trackings (supports mobile array & desktop data.workspace.trackings record)
  const headlineMap = buildDesktopTopicHeadlineMap(data, workspace)
  const trackingsById = new Map<string, MobileTopicTrackingRow>()

  const rawTrackingList = Array.isArray(data.trackings)
    ? data.trackings
    : Array.isArray(data.topicTrackings)
      ? data.topicTrackings
      : []
  for (const item of rawTrackingList) {
    const t = asRecord(item)
    if (!t) continue
    const topicId =
      typeof t.topic_id === 'string'
        ? t.topic_id
        : typeof t.topicId === 'string'
          ? t.topicId
          : ''
    if (!topicId) continue
    const headline =
      (typeof t.headline === 'string' && t.headline) || headlineMap.get(topicId) || ''
    if (!headline) continue
    trackingsById.set(topicId, {
      topic_id: topicId,
      headline,
      status: t.status === 'archived' ? 'archived' : 'tracking',
      pinned: t.pinned === 1 || t.pinned === true ? 1 : 0,
      updated_at: typeof t.updated_at === 'string' ? t.updated_at : nowIso,
    })
  }

  const workspaceTrackings = asRecord(workspace?.trackings)
  if (workspaceTrackings) {
    for (const [key, value] of Object.entries(workspaceTrackings)) {
      const t = asRecord(value)
      if (!t) continue
      const topicId = typeof t.topicId === 'string' && t.topicId ? t.topicId : key
      if (!topicId) continue
      if (t.status === 'untracked') continue
      const headline =
        (typeof t.headline === 'string' && t.headline) || headlineMap.get(topicId) || topicId
      const status =
        t.status === 'archived' ||
        t.status === 'resolved' ||
        t.status === 'closed' ||
        t.status === 'paused'
          ? 'archived'
          : 'tracking'
      const updatedAt =
        typeof t.lastChangedAt === 'string'
          ? t.lastChangedAt
          : typeof t.updated_at === 'string'
            ? t.updated_at
            : typeof t.createdAt === 'string'
              ? t.createdAt
              : nowIso
      trackingsById.set(topicId, {
        topic_id: topicId,
        headline,
        status,
        pinned: t.pinned === 1 || t.pinned === true ? 1 : 0,
        updated_at: updatedAt,
      })
    }
  }

  const trackingsToUpsert = Array.from(trackingsById.values())
  await runSequentially(trackingsToUpsert, (row) => repo.upsertTopicTracking(row))
  const importedTrackings = trackingsToUpsert.length

  // 5. Read items
  const rawReadItems = Array.isArray(data.readItems) ? data.readItems : []
  const readsToMark: Array<{ key: string; at: string }> = []
  for (const item of rawReadItems) {
    if (typeof item === 'string' && item) {
      readsToMark.push({ key: item, at: nowIso })
    } else {
      const r = asRecord(item)
      if (!r) continue
      const key =
        typeof r.item_key === 'string'
          ? r.item_key
          : typeof r.itemKey === 'string'
            ? r.itemKey
            : ''
      if (!key) continue
      readsToMark.push({ key, at: typeof r.read_at === 'string' ? r.read_at : nowIso })
    }
  }
  if (readsToMark.length > 0) {
    await repo.markReadBatch(readsToMark.map((r) => ({ item_key: r.key, read_at: r.at })))
  }
  const importedReadItems = readsToMark.length

  // 6. Stage A2: Highlights
  const rawHighlights = Array.isArray(data.highlights) ? data.highlights : []
  const highlightsToUpsert: Parameters<MobileRepository['upsertHighlight']>[0][] = []
  for (const item of rawHighlights) {
    const h = asRecord(item)
    if (!h) continue
    const id = typeof h.id === 'string' ? h.id.trim() : ''
    const articleUrl =
      typeof h.article_url === 'string'
        ? h.article_url
        : typeof h.articleUrl === 'string'
          ? h.articleUrl
          : ''
    const quoteText =
      typeof h.quote_text === 'string'
        ? h.quote_text
        : typeof h.quoteText === 'string'
          ? h.quoteText
          : ''
    if (!id || !articleUrl || !quoteText) continue
    try {
      const safe = assertSafePublicUrl(articleUrl)
      const norm = normalizeArticleUrl(safe.toString())
      const colorRaw = String(h.color ?? 'amber')
      const color: MobileHighlightColor = colorRaw === 'sage' || colorRaw === 'rose' ? colorRaw : 'amber'
      highlightsToUpsert.push({
        id,
        article_url: safe.toString(),
        normalized_url: norm,
        article_title: String(h.article_title ?? h.articleTitle ?? safe.toString()),
        platform: String(h.platform ?? 'rss'),
        source_label: typeof h.source_label === 'string' ? h.source_label : typeof h.sourceLabel === 'string' ? h.sourceLabel : null,
        block_index: Number(h.block_index ?? h.blockIndex ?? 0) || 0,
        start_offset: Number(h.start_offset ?? h.startOffset ?? 0) || 0,
        end_offset: Number(h.end_offset ?? h.endOffset ?? quoteText.length) || 0,
        quote_text: quoteText,
        prefix_text: String(h.prefix_text ?? h.prefixText ?? ''),
        suffix_text: String(h.suffix_text ?? h.suffixText ?? ''),
        color,
        note: String(h.note ?? ''),
        created_at: String(h.created_at ?? h.createdAt ?? nowIso),
        updated_at: String(h.updated_at ?? h.updatedAt ?? nowIso),
      })
    } catch {
      // Skip unsafe highlight URL
    }
  }
  await runSequentially(highlightsToUpsert, (row) => repo.upsertHighlight(row))
  const importedHighlights = highlightsToUpsert.length

  // 7. Stage A2: Audio playback states
  const rawAudioStates = Array.isArray(data.audioStates) ? data.audioStates : []
  const audioStatesToUpsert: Parameters<MobileRepository['upsertAudioState']>[0][] = []
  for (const item of rawAudioStates) {
    const a = asRecord(item)
    if (!a) continue
    const audioUrl =
      typeof a.audio_url === 'string'
        ? a.audio_url
        : typeof a.audioUrl === 'string'
          ? a.audioUrl
          : ''
    if (!audioUrl) continue
    try {
      const safe = assertSafePublicUrl(audioUrl)
      const kind: MobileAudioKind = a.kind === 'podcast' ? 'podcast' : 'article'
      audioStatesToUpsert.push({
        audio_url: safe.toString(),
        kind,
        title: String(a.title ?? ''),
        position_sec: Math.max(0, Number(a.position_sec ?? a.positionSec ?? 0) || 0),
        duration_sec: Math.max(0, Number(a.duration_sec ?? a.durationSec ?? 0) || 0),
        rate: Math.min(2.0, Math.max(0.8, Number(a.rate ?? 1) || 1)),
        updated_at: String(a.updated_at ?? a.updatedAt ?? nowIso),
      })
    } catch {
      // Skip unsafe audio URL
    }
  }
  await runSequentially(audioStatesToUpsert, (row) => repo.upsertAudioState(row))
  const importedAudioStates = audioStatesToUpsert.length

  // 8. Stage A2: Feed groups & members
  const rawFeedGroups = Array.isArray(data.feedGroups) ? data.feedGroups : []
  const feedGroupsToUpsert: Parameters<MobileRepository['upsertFeedGroup']>[0][] = []
  for (const item of rawFeedGroups) {
    const g = asRecord(item)
    if (!g) continue
    const id = typeof g.id === 'string' ? g.id.trim() : ''
    const name = typeof g.name === 'string' ? g.name.trim() : ''
    if (!id || !name) continue
    const source = g.source === 'opml' || g.source === 'sync' ? g.source : 'manual'
    feedGroupsToUpsert.push({
      id,
      name,
      parent_id: typeof g.parent_id === 'string' ? g.parent_id : typeof g.parentId === 'string' ? g.parentId : null,
      sort_order: Number(g.sort_order ?? g.sortOrder ?? 0) || 0,
      source,
      created_at: String(g.created_at ?? g.createdAt ?? nowIso),
      updated_at: String(g.updated_at ?? g.updatedAt ?? nowIso),
    })
  }
  await runSequentially(feedGroupsToUpsert, (row) => repo.upsertFeedGroup(row))
  const importedFeedGroups = feedGroupsToUpsert.length

  const rawFeedGroupMembers = Array.isArray(data.feedGroupMembers) ? data.feedGroupMembers : []
  const membersToUpsert: Parameters<MobileRepository['upsertFeedGroupMember']>[0][] = []
  for (const item of rawFeedGroupMembers) {
    const m = asRecord(item)
    if (!m) continue
    const groupId = typeof m.group_id === 'string' ? m.group_id : typeof m.groupId === 'string' ? m.groupId : ''
    const feedUrl = typeof m.feed_url === 'string' ? m.feed_url : typeof m.feedUrl === 'string' ? m.feedUrl : ''
    if (!groupId || !feedUrl) continue
    try {
      const safe = assertSafePublicUrl(feedUrl)
      membersToUpsert.push({
        group_id: groupId,
        feed_url: safe.toString(),
        feed_title: String(m.feed_title ?? m.feedTitle ?? ''),
        created_at: String(m.created_at ?? m.createdAt ?? nowIso),
      })
    } catch {
      // Skip unsafe member URL
    }
  }
  await runSequentially(membersToUpsert, (row) => repo.upsertFeedGroupMember(row))

  return {
    ok: true,
    importedFeeds,
    importedBookmarks,
    importedTrackings,
    importedReadItems,
    importedHighlights,
    importedAudioStates,
    importedFeedGroups,
  }
}
