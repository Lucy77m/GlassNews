import { assertSafePublicUrl, normalizeArticleUrl, sha256Hex } from '@/core'
import { isTranslationTargetLang } from '@/contracts/translation'
import { isUiLocale } from '@/i18n/types'
import { buildOpmlDocumentV2, parseOpmlTree } from '@/lib/opml-tree'
import type { OpmlFeedNode, OpmlFolderNode, OpmlTreeNode } from '@/contracts/r21'
import type { MobileAtomicWriter } from '@/mobile/storage/atomic-writes'
import { forgetManualAdd } from './manual-readd-proof'
import { resolvePaperThemeId } from '@/styles/palette'
import { parseMobileWebdavAddress, safeMobileWebdavAddressForExport, WEBDAV_UNSAFE_ADDRESS } from '@/mobile/native/webdav-address-policy'
import { protectWebdavSettingsOnRestore } from '@/mobile/native/webdav-target-policy'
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
    /** Stage A3 R19 selective extension (dossier_draft stays passthrough, never exported). */
    dossiers?: {
      dossiers: import('@/mobile/storage').MobileDossierRow[]
      items: import('@/mobile/storage').MobileDossierItemRow[]
    }
    /** Stage A3 R20/R21 selective extension (secrets & comment cache never exported). */
    r20?: {
      webWatchSources: import('@/mobile/storage').MobileWebWatchSourceRow[]
      searchWatchFeeds: import('@/mobile/storage').MobileSearchWatchFeedRow[]
    }
    r21?: {
      weeklyReviews: import('@/mobile/storage').MobileWeeklyReviewRow[]
    }
    /** Stage A4 smart channels & local automation rules (non-secret; rule logs never exported). */
    a4?: {
      smartChannels: import('@/mobile/storage').MobileSmartChannelRow[]
      automationRules: import('@/mobile/storage').MobileLocalAutomationRuleRow[]
    }
  }
}

export async function exportMobileBackupV4(repo: MobileRepository): Promise<MobileBackupV4> {
  const [settings, bookmarks, trackings, feeds, readItems, highlights, audioStates, feedGroups, feedGroupMembers, dossiers, dossierItems, webWatchSources, searchWatchFeeds, weeklyReviews, smartChannels, automationRules] =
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
      repo.listTopicDossiers(),
      repo.listDossierItems(),
      repo.listWebWatchSources(),
      repo.listSearchWatchFeeds(),
      repo.listWeeklyReviews(),
      repo.listSmartChannels(),
      repo.listLocalAutomationRules(),
    ])

  const stageA3 = {
    dossiers: { dossiers, items: dossierItems },
    r20: { webWatchSources, searchWatchFeeds },
    r21: { weeklyReviews },
    a4: { smartChannels, automationRules },
  }
  stripSecretsDeep(stageA3)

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
        webdavEnabled: settings.webdavEnabled && Boolean(safeMobileWebdavAddressForExport(settings.webdavUrl)),
        webdavUrl: safeMobileWebdavAddressForExport(settings.webdavUrl),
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
      ...stageA3,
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
  importedFeedGroupMembers?: number
  importedWeeklyReviews?: number
  skippedUnsupportedRecords?: number
  skippedInvalidRecords?: number
  skippedDeletedRecords?: number
  importedDossiers?: number
  importedDossierItems?: number
  importedWebWatches?: number
  importedSearchWatches?: number
  importedSmartChannels?: number
  importedAutomationRules?: number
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
    // Preserve only the boolean encryption requirement, never any passphrase material.
    if (key === 'webdavPassphraseProtected' && typeof rec[key] === 'boolean') continue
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
  try {
    const summary = await repo.withAtomicWrite(async tx => {
      const out = await stageMobileBackupV4(tx, rawJson)
      if (!out.ok) throw new MobileBackupValidationError(out)
      return out
    })
    // Optional maintenance is intentionally separate from restoring personal data.
    await repo.abortRunningCopilotMessages().catch(() => 0)
    return summary
  } catch (err) {
    if (err instanceof MobileBackupValidationError) return err.summary
    return { ok: false, importedFeeds: 0, importedBookmarks: 0, importedTrackings: 0, importedReadItems: 0,
      error: 'MOBILE_BACKUP_COMMIT_NOT_CONFIRMED' }
  }
}

class MobileBackupValidationError extends Error {
  constructor(readonly summary: BackupImportSummary) { super('Mobile backup was not accepted') }
}

async function stageMobileBackupV4(
  repo: MobileAtomicWriter,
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
  const r21 = asRecord(data.r21)
  const firstList = (...sources: unknown[]): unknown[] => sources.find(Array.isArray) as unknown[] | undefined ?? []
  const countLists = (value: unknown) => Object.values(asRecord(value) ?? {}).reduce<number>((n, v) => n + (Array.isArray(v) ? v.length : 0), 0)
  let optionalInputCount = 0

  // 1. Safe settings subset (supports both mobile backup & desktop backup v1-v4)
  const rawSettings = asRecord(data.settings)
  if (rawSettings) {
    if (typeof rawSettings.webdavUrl === 'string' && rawSettings.webdavUrl.trim() &&
        !parseMobileWebdavAddress(rawSettings.webdavUrl)) {
      return { ok: false, importedFeeds: 0, importedBookmarks: 0, importedTrackings: 0,
        importedReadItems: 0, error: WEBDAV_UNSAFE_ADDRESS }
    }
    const patch = extractSettingsPatch(rawSettings)
    if (Object.keys(patch).some((key) => key.startsWith('webdav'))) {
      await protectWebdavSettingsOnRestore(await repo.getSettings(), patch)
    }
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
  const hasLibraryRows = rawBookmarkCandidates.length || (Array.isArray(data.trackings) && data.trackings.length)
    || (Array.isArray(data.topicTrackings) && data.topicTrackings.length) || Object.keys(asRecord(workspace?.trackings) ?? {}).length
  const deleted = new Set((hasLibraryRows ? await repo.listTombstones() : []).map(t => t.entity_kind + ':' + t.entity_id))
  let skippedDeletedRecords = 0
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
      if ([itemKey, b.item_key, b.id].some(key => typeof key === 'string' && deleted.has('bookmark:' + key))) {
        skippedDeletedRecords++; continue
      }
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
  await runSequentially(bookmarksToUpsert, async row => {
    await forgetManualAdd(repo, 'bookmark', row.item_key)
    await repo.upsertBookmark(row)
  })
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
    if (deleted.has('tracking:' + topicId)) { skippedDeletedRecords++; continue }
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
      if (deleted.has('tracking:' + topicId)) { skippedDeletedRecords++; continue }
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
  await runSequentially(trackingsToUpsert, async row => {
    await forgetManualAdd(repo, 'tracking', row.topic_id)
    await repo.upsertTopicTracking(row)
  })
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
  const rawHighlights = firstList(data.highlights, data.articleHighlights)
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
  const rawAudioStates = firstList(data.audioStates, r21?.audioPlaybackState)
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
  const rawFeedGroups = firstList(data.feedGroups, r21?.feedGroups)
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

  const rawFeedGroupMembers = firstList(data.feedGroupMembers, r21?.feedGroupMembers)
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

  const weeks = firstList(r21?.weeklyReviews)
  let importedWeeklyReviews = 0
  for (const row of weeks) {
    const v = asRecord(row)
    if (!v || typeof v.id !== 'string' || !v.id.trim() || typeof v.week_key !== 'string' || !v.week_key.trim()
        || typeof v.range_start !== 'string' || typeof v.range_end !== 'string' || typeof v.generated_at !== 'string'
        || ![v.range_start, v.range_end, v.generated_at].every(s => Number.isFinite(Date.parse(s)))
        || typeof v.payload_json !== 'string' || typeof v.topic_ids_json !== 'string') continue
    let serialized: string, ids: string[]
    try {
      const p = asRecord(JSON.parse(v.payload_json)); const rawIds: unknown = JSON.parse(v.topic_ids_json)
      if (!p || typeof p.headline !== 'string' || typeof p.overview !== 'string' || !Array.isArray(p.topTopics)
          || !Array.isArray(p.changes) || !Array.isArray(p.caveats) || !asRecord(p.reading) || !asRecord(p.dossiers)
          || !asRecord(p.sourceHealth) || !Array.isArray(rawIds) || !rawIds.every((id): id is string => typeof id === 'string')) continue
      stripSecretsDeep(p); serialized = JSON.stringify(p); ids = rawIds
    } catch { continue }
    await repo.upsertWeeklyReview({ id: v.id, week_key: v.week_key, range_start: v.range_start, range_end: v.range_end,
      generated_at: v.generated_at, topic_ids_json: JSON.stringify(ids), payload_json: serialized })
    importedWeeklyReviews++
  }

  // 9. Stage A3: dossiers (data.dossiers) — never include dossier_draft (passthrough-only)
  const dataDossiers = asRecord(data.dossiers)
  let importedDossiers = 0
  let importedDossierItems = 0
  if (dataDossiers) {
    const dossierList = firstList(dataDossiers.dossiers, dataDossiers.topicDossiers)
    optionalInputCount += dossierList.length
    const dossierRows: Parameters<MobileRepository['upsertTopicDossier']>[0][] = []
    for (const item of dossierList) {
      const d = asRecord(item)
      if (!d) continue
      const id = typeof d.id === 'string' ? d.id.trim() : ''
      const title = typeof d.title === 'string' ? d.title.trim() : ''
      if (!id || !title) continue
      const statusRaw = typeof d.status === 'string' ? d.status : 'inbox'
      const status = (['inbox', 'researching', 'drafting', 'published'].includes(statusRaw) ? statusRaw : 'inbox') as 'inbox' | 'researching' | 'drafting' | 'published'
      const platformRaw = typeof d.target_platform === 'string' ? d.target_platform : typeof d.targetPlatform === 'string' ? d.targetPlatform : 'wechat'
      const targetPlatform = (['wechat', 'bilibili', 'xiaohongshu', 'research'].includes(platformRaw) ? platformRaw : 'wechat') as 'wechat' | 'bilibili' | 'xiaohongshu' | 'research'
      dossierRows.push({
        id,
        title: title.slice(0, 240),
        angle: typeof d.angle === 'string' ? d.angle : typeof d.angle_note === 'string' ? d.angle_note : typeof d.angleNote === 'string' ? d.angleNote : '',
        status,
        target_platform: targetPlatform,
        created_at: typeof d.created_at === 'string' ? d.created_at : typeof d.createdAt === 'string' ? d.createdAt : nowIso,
        updated_at: typeof d.updated_at === 'string' ? d.updated_at : nowIso,
      })
    }
    await runSequentially(dossierRows, (row) => repo.upsertTopicDossier(row))
    importedDossiers = dossierRows.length

    const itemList = firstList(dataDossiers.items, dataDossiers.dossierItems)
    optionalInputCount += itemList.length
    const itemRows: Parameters<MobileRepository['upsertDossierItem']>[0][] = []
    for (const item of itemList) {
      const it = asRecord(item)
      if (!it) continue
      const id = typeof it.id === 'string' ? it.id.trim() : ''
      const dossierId = typeof it.dossier_id === 'string' ? it.dossier_id : typeof it.dossierId === 'string' ? it.dossierId : ''
      const entityId = typeof it.entity_id === 'string' ? it.entity_id : typeof it.entityId === 'string' ? it.entityId : ''
      if (!id || !dossierId || !entityId) continue
      const itemKindRaw = typeof it.item_kind === 'string' ? it.item_kind : typeof it.itemKind === 'string' ? it.itemKind : 'saved'
      const itemKind = (['topic', 'saved', 'highlight', 'note'].includes(itemKindRaw) ? itemKindRaw : 'saved') as 'topic' | 'saved' | 'highlight' | 'note'
      itemRows.push({
        id,
        dossier_id: dossierId,
        item_kind: itemKind,
        entity_id: entityId,
        url: typeof it.url === 'string' ? it.url : null,
        title: typeof it.title === 'string' ? it.title : '',
        excerpt: typeof it.excerpt === 'string' ? it.excerpt : '',
        user_note: typeof it.user_note === 'string' ? it.user_note : typeof it.userNote === 'string' ? it.userNote : '',
        sort_order: Number(it.sort_order ?? it.sortOrder ?? 0) || 0,
        added_at: typeof it.added_at === 'string' ? it.added_at : typeof it.addedAt === 'string' ? it.addedAt : nowIso,
      })
    }
    await runSequentially(itemRows, (row) => repo.upsertDossierItem(row))
    importedDossierItems = itemRows.length
  }

  // 10. Stage A3: web watch & search watch (data.r20)
  const dataR20 = asRecord(data.r20)
  let importedWebWatches = 0
  let importedSearchWatches = 0
  if (dataR20) {
    const webList = Array.isArray(dataR20.webWatchSources) ? dataR20.webWatchSources : []
    optionalInputCount += webList.length
    const webRows: Parameters<MobileRepository['upsertWebWatchSource']>[0][] = []
    for (const item of webList) {
      const w = asRecord(item)
      if (!w) continue
      const id = typeof w.id === 'string' ? w.id.trim() : ''
      const pageUrl = typeof w.page_url === 'string' ? w.page_url : typeof w.pageUrl === 'string' ? w.pageUrl : ''
      if (!id || !pageUrl) continue
      try {
        const safe = assertSafePublicUrl(pageUrl)
        webRows.push({
          id,
          name: typeof w.name === 'string' ? w.name.slice(0, 120) : safe.hostname,
          page_url: safe.toString(),
          item_selector: String(w.item_selector ?? w.itemSelector ?? ''),
          title_selector: String(w.title_selector ?? w.titleSelector ?? ''),
          link_selector: String(w.link_selector ?? w.linkSelector ?? ''),
          summary_selector: String(w.summary_selector ?? w.summarySelector ?? ''),
          date_selector: String(w.date_selector ?? w.dateSelector ?? ''),
          category: String(w.category ?? 'hot'),
          region: String(w.region ?? 'cn'),
          enabled: w.enabled === false || w.enabled === 0 ? 0 : 1,
          last_synced_at: null,
          last_success_at: null,
          last_error: null,
          consecutive_failures: 0,
          item_count: Number(w.item_count ?? 0) || 0,
          created_at: typeof w.created_at === 'string' ? w.created_at : nowIso,
          updated_at: typeof w.updated_at === 'string' ? w.updated_at : nowIso,
        })
      } catch {
        // skip unsafe web watch url
      }
    }
    await runSequentially(webRows, (row) => repo.upsertWebWatchSource(row))
    importedWebWatches = webRows.length

    const searchList = Array.isArray(dataR20.searchWatchFeeds) ? dataR20.searchWatchFeeds : []
    optionalInputCount += searchList.length
    const searchRows: Parameters<MobileRepository['upsertSearchWatchFeed']>[0][] = []
    for (const item of searchList) {
      const s = asRecord(item)
      if (!s) continue
      const id = typeof s.id === 'string' ? s.id.trim() : ''
      const query = typeof s.query === 'string' ? s.query.trim() : ''
      if (!id || !query) continue
      searchRows.push({
        id,
        name: typeof s.name === 'string' ? s.name.slice(0, 120) : query.slice(0, 120),
        query: query.slice(0, 200),
        exclude_terms_json: typeof s.exclude_terms_json === 'string' ? s.exclude_terms_json : typeof s.excludeTermsJson === 'string' ? s.excludeTermsJson : '[]',
        provider: String(s.provider ?? 'bing-news-rss'),
        custom_template_url: String(s.custom_template_url ?? s.customTemplateUrl ?? ''),
        language: String(s.language ?? 'zh-CN'),
        freshness_days: Number(s.freshness_days ?? s.freshnessDays ?? 7) || 7,
        category: String(s.category ?? 'hot'),
        region: String(s.region ?? 'cn'),
        enabled: s.enabled === false || s.enabled === 0 ? 0 : 1,
        daily_quota_limit: Number(s.daily_quota_limit ?? s.dailyQuotaLimit ?? 20) || 20,
        daily_requests_used: 0,
        quota_date: '',
        last_synced_at: null,
        last_success_at: null,
        last_error: null,
        consecutive_failures: 0,
        item_count: Number(s.item_count ?? 0) || 0,
        created_at: typeof s.created_at === 'string' ? s.created_at : nowIso,
        updated_at: typeof s.updated_at === 'string' ? s.updated_at : nowIso,
      })
    }
    await runSequentially(searchRows, (row) => repo.upsertSearchWatchFeed(row))
    importedSearchWatches = searchRows.length
  }

  // 11. Stage A4: smart channels & local automation rules (data.a4)
  const dataA4 = asRecord(data.a4)
  let importedSmartChannels = 0
  let importedAutomationRules = 0
  if (dataA4) {
    const channelList = Array.isArray(dataA4.smartChannels) ? dataA4.smartChannels : []
    optionalInputCount += channelList.length
    const channelRows: Parameters<MobileRepository['upsertSmartChannel']>[0][] = []
    const stringList = (value: unknown): string[] =>
      Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string').map((v) => v.trim()).filter(Boolean).slice(0, 40) : []
    const parseListField = (value: unknown): string[] => {
      if (typeof value === 'string') {
        try {
          return stringList(JSON.parse(value))
        } catch {
          return []
        }
      }
      return stringList(value)
    }
    for (const item of channelList.slice(0, 100)) {
      const c = asRecord(item)
      if (!c) continue
      const id = typeof c.id === 'string' ? c.id.trim() : ''
      const name = typeof c.name === 'string' ? c.name.trim() : ''
      if (!id || !name) continue
      const rumorRaw = typeof c.rumor_filter === 'string' ? c.rumor_filter : typeof c.rumorFilter === 'string' ? c.rumorFilter : 'any'
      const rumorFilter = rumorRaw === 'exclude_unverified' || rumorRaw === 'only_unverified' ? rumorRaw : 'any'
      const minHeat = Number(c.min_heat_index ?? c.minHeatIndex ?? 0)
      channelRows.push({
        id: id.slice(0, 120),
        name: name.slice(0, 80),
        include_keywords_json: JSON.stringify(parseListField(c.include_keywords_json ?? c.includeKeywords)),
        exclude_keywords_json: JSON.stringify(parseListField(c.exclude_keywords_json ?? c.excludeKeywords)),
        categories_json: JSON.stringify(parseListField(c.categories_json ?? c.categories)),
        platforms_json: JSON.stringify(parseListField(c.platforms_json ?? c.platforms)),
        min_heat_index: Number.isFinite(minHeat) ? Math.max(0, Math.min(100, Math.round(minHeat))) : 0,
        rumor_filter: rumorFilter,
        sort_order: Number.isFinite(Number(c.sort_order ?? c.sortOrder)) ? Math.round(Number(c.sort_order ?? c.sortOrder)) : 0,
        enabled: c.enabled === false || c.enabled === 0 ? 0 : 1,
        created_at: typeof c.created_at === 'string' ? c.created_at : typeof c.createdAt === 'string' ? c.createdAt : nowIso,
        updated_at: typeof c.updated_at === 'string' ? c.updated_at : nowIso,
      })
    }
    await runSequentially(channelRows, (row) => repo.upsertSmartChannel(row))
    importedSmartChannels = channelRows.length

    const ruleList = Array.isArray(dataA4.automationRules) ? dataA4.automationRules : []
    optionalInputCount += ruleList.length
    const ruleRows: Parameters<MobileRepository['upsertLocalAutomationRule']>[0][] = []
    for (const item of ruleList.slice(0, 100)) {
      const r = asRecord(item)
      if (!r) continue
      const id = typeof r.id === 'string' ? r.id.trim() : ''
      const name = typeof r.name === 'string' ? r.name.trim() : ''
      if (!id || !name) continue
      const conditionsJson =
        typeof r.conditions_json === 'string'
          ? r.conditions_json
          : JSON.stringify(r.conditions && typeof r.conditions === 'object' ? r.conditions : {})
      const actionsJson =
        typeof r.actions_json === 'string'
          ? r.actions_json
          : JSON.stringify(r.actions && typeof r.actions === 'object' ? r.actions : {})
      ruleRows.push({
        id: id.slice(0, 120),
        name: name.slice(0, 100),
        enabled: r.enabled === false || r.enabled === 0 ? 0 : 1,
        template_id: typeof r.template_id === 'string' ? r.template_id : typeof r.templateId === 'string' ? r.templateId : null,
        conditions_json: conditionsJson,
        actions_json: actionsJson,
        quiet_hours_start: typeof r.quiet_hours_start === 'string' ? r.quiet_hours_start : typeof r.quietHoursStart === 'string' ? r.quietHoursStart : '',
        quiet_hours_end: typeof r.quiet_hours_end === 'string' ? r.quiet_hours_end : typeof r.quietHoursEnd === 'string' ? r.quietHoursEnd : '',
        cooldown_minutes: Number.isFinite(Number(r.cooldown_minutes ?? r.cooldownMinutes)) ? Math.max(0, Math.min(1440, Math.round(Number(r.cooldown_minutes ?? r.cooldownMinutes)))) : 0,
        daily_limit: Number.isFinite(Number(r.daily_limit ?? r.dailyLimit)) ? Math.max(0, Math.min(100, Math.round(Number(r.daily_limit ?? r.dailyLimit)))) : 0,
        created_at: typeof r.created_at === 'string' ? r.created_at : typeof r.createdAt === 'string' ? r.createdAt : nowIso,
        updated_at: typeof r.updated_at === 'string' ? r.updated_at : nowIso,
      })
    }
    await runSequentially(ruleRows, (row) => repo.upsertLocalAutomationRule(row))
    importedAutomationRules = ruleRows.length
  }

  return {
    ok: true,
    importedFeeds,
    importedBookmarks,
    importedTrackings,
    importedReadItems,
    importedHighlights,
    importedAudioStates,
    importedFeedGroups,
    importedFeedGroupMembers: membersToUpsert.length,
    importedWeeklyReviews,
    skippedDeletedRecords,
    skippedUnsupportedRecords: countLists(data.r23) + firstList(dataDossiers?.dossierDrafts).length,
    skippedInvalidRecords: Math.max(0, rawFeeds.length + rawBookmarkCandidates.length + rawTrackingList.length + Object.keys(workspaceTrackings ?? {}).length
      + rawReadItems.length + rawHighlights.length + rawAudioStates.length + rawFeedGroups.length + rawFeedGroupMembers.length + weeks.length + optionalInputCount
      - skippedDeletedRecords - (importedFeeds + importedBookmarks + importedTrackings + importedReadItems + importedHighlights + importedAudioStates + importedFeedGroups
        + membersToUpsert.length + importedWeeklyReviews + importedDossiers + importedDossierItems + importedWebWatches + importedSearchWatches
        + importedSmartChannels + importedAutomationRules)),
    importedDossiers,
    importedDossierItems,
    importedWebWatches,
    importedSearchWatches,
    importedSmartChannels,
    importedAutomationRules,
  }
}
