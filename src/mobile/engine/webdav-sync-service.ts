import type {
  LocalSyncEntityKind,
  LocalSyncEntityRecord,
  LocalSyncEnvelope,
  LocalSyncMergeStats,
  LocalSyncRunResult,
  LocalSyncTombstone,
} from '@/contracts/r21'
import {
  WebdavClient,
  decodeRemoteSyncFileAsync,
  mergeManyLocalSyncEnvelopes,
  normalizeArticleUrl,
  normalizeSmartChannelRumorFilter,
  normalizeSyncEntity,
  normalizeSyncTombstone,
  sanitizeSyncPayload,
  serializeSyncEnvelopeAsync,
  type WebdavFetchImpl,
} from '@/core'
import { isTranslationTargetLang } from '@/contracts/translation'
import { isUiLocale } from '@/i18n/types'
import { readSettingsRevision, settingsSyncSubset } from '@/mobile/storage/settings-sync-revision'
import { resolvePaperThemeId } from '@/styles/palette'
import { forgetManualAdd, honorLocalManualAdds } from './manual-readd-proof'
import { createMobileWebdavFetchImpl } from '@/mobile/native/http-bridge'
import { statusDiagnostic, syncDiagnostic } from '@/mobile/native/sync-diagnostic'
import { parseMobileWebdavAddress, WEBDAV_UNSAFE_ADDRESS } from '@/mobile/native/webdav-address-policy'
import {
  MOBILE_WEBDAV_TARGET_REQUIRES_PASSWORD,
  configuredMobileWebdavTarget,
  sameMobileWebdavTarget,
} from '@/mobile/native/webdav-target-policy'
import { getMobileNetworkStatus, type MobileNetworkInfo } from '@/mobile/native/device-bridge'
import {
  SYNC_PASSPHRASE_VAULT_KEY,
  WEBDAV_PASSWORD_VAULT_KEY,
  createMobileVault,
  type MobileVaultClient,
} from '@/mobile/native/vault-bridge'
import {
  normalizeMobileTombstoneKind,
  type MobileAudioKind,
  type MobileHighlightColor,
  type MobileRepository,
  type MobileSettings,
} from '@/mobile/storage'

const MANIFEST_FILE = 'manifest.json'
const DEVICES_DIR = 'devices'

/** Desktop-only entity kinds preserved losslessly in `sync_passthrough_entities`. */
export const DESKTOP_PASSTHROUGH_KINDS = new Set<LocalSyncEntityKind>([
  'dossier_draft',
])

interface SyncManifest {
  schema: 1
  updatedAt: string
  devices: Array<{ deviceId: string; file: string; updatedAt: string }>
}

function safeDeviceFileName(deviceId: string): string {
  const clean = String(deviceId ?? '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64)
  return clean || 'mobile-device'
}

function createRunId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `sync-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function manifestFromText(text: string | null): SyncManifest | null {
  if (!text) return null
  try {
    const parsed = JSON.parse(text) as Partial<SyncManifest>
    if (parsed && parsed.schema === 1 && Array.isArray(parsed.devices)) {
      return {
        schema: 1,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
        devices: parsed.devices.filter((d): d is SyncManifest['devices'][number] =>
          Boolean(d) && typeof d === 'object' && typeof (d as { deviceId?: unknown }).deviceId === 'string',
        ),
      }
    }
  } catch {
    // ignore corrupt manifest
  }
  return null
}

function safeNormUrl(raw: string): string {
  try {
    return normalizeArticleUrl(raw)
  } catch {
    return raw.trim()
  }
}

function safeJsonParseArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []
  } catch {
    return []
  }
}

function safeJsonParseObject(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

function asStringArray(value: unknown, maxItems = 30, maxLen = 80): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const clean = item.trim().slice(0, maxLen)
    if (!clean) continue
    out.push(clean)
    if (out.length >= maxItems) break
  }
  return out
}

function asClockString(value: unknown): string {
  if (typeof value !== 'string') return ''
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(value.trim())
  return match ? `${match[1]!.padStart(2, '0')}:${match[2]}` : ''
}

/**
 * Build a LocalSyncEnvelope from MobileRepository:
 * - Exports mobile-managed entities (bookmark, tracking, highlight, read_state, audio_state,
 *   feed_group, feed_group_member, settings_subset) + tombstones.
 * - Losslessly re-attaches desktop-only entities from `sync_passthrough_entities`.
 * - Strictly excludes secrets, passphrases, and `external_comment_cache`.
 */
const TRACKING_SYNC_META_KV_KEY = 'tracking_sync_meta'

interface TrackingSyncMetaEntry {
  desktopStatus: string
  createdAt: string
  mobileStatus: 'tracking' | 'archived'
}

async function loadTrackingSyncMeta(repo: MobileRepository): Promise<Record<string, TrackingSyncMetaEntry>> {
  const raw = await repo.getKv(TRACKING_SYNC_META_KV_KEY)
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, TrackingSyncMetaEntry>
    }
  } catch {
    // ignore malformed meta
  }
  return {}
}

export async function buildMobileSyncEnvelope(
  repo: MobileRepository,
  options: { deviceId?: string; nowIso?: string } = {},
): Promise<LocalSyncEnvelope> {  const nowIso = options.nowIso ?? new Date().toISOString()
  const deviceId = options.deviceId || (await repo.getOrCreateDeviceId())

  const [
    settings,
    bookmarks,
    trackings,
    highlights,
    readItems,
    audioStates,
    feedGroups,
    feedGroupMembers,
    passthroughs,
    rawTombstones,
    trackingMeta,
    dossiers,
    dossierItems,
    webWatches,
    searchWatches,
    smartChannels,
    automationRules,
  ] = await Promise.all([
    repo.getSettings(),
    repo.listBookmarks(),
    repo.listTopicTrackings(),
    repo.listHighlights(),
    repo.listReadItems(),
    repo.listAudioStates(),
    repo.listFeedGroups(),
    repo.listFeedGroupMembers(),
    repo.listSyncPassthroughEntities(),
    repo.listTombstones(),
    loadTrackingSyncMeta(repo),
    repo.listTopicDossiers(),
    repo.listDossierItems(),
    repo.listWebWatchSources(),
    repo.listSearchWatchFeeds(),
    repo.listSmartChannels(),
    repo.listLocalAutomationRules(),
  ])

  const entities: LocalSyncEntityRecord[] = []
  const push = (
    kind: LocalSyncEntityKind,
    id: string,
    updatedAt: string,
    payload: Record<string, unknown>,
    entityDeviceId: string = deviceId,
  ) => {
    if (!id) return
    entities.push({
      kind,
      id,
      updatedAt: updatedAt || nowIso,
      deviceId: entityDeviceId || deviceId,
      payload: sanitizeSyncPayload(payload),
    })
  }

  for (const b of bookmarks) {
    push('bookmark', b.item_key, b.updated_at || b.created_at || nowIso, {
      url: b.url,
      normalizedUrl: b.normalized_url,
      title: b.title,
      excerpt: b.excerpt,
      platform: b.platform,
      savedAt: b.created_at,
      ...(b.topic_id ? { clusterId: b.topic_id } : {}),
    })
  }

  for (const t of trackings) {
    const meta = trackingMeta[t.topic_id]
    const preservedStatus =
      meta && meta.mobileStatus === t.status && meta.desktopStatus
        ? meta.desktopStatus
        : t.status === 'archived'
          ? 'resolved'
          : 'watching'
    const preservedCreatedAt = meta?.createdAt || t.updated_at || nowIso
    push('tracking', t.topic_id, t.updated_at || nowIso, {
      topicId: t.topic_id,
      headline: t.headline,
      status: preservedStatus,
      pinned: t.pinned === 1,
      createdAt: preservedCreatedAt,
      lastChangedAt: t.updated_at || nowIso,
    })
  }

  for (const h of highlights) {
    push('highlight', h.id, h.updated_at || h.created_at || nowIso, {
      articleUrl: h.article_url,
      normalizedUrl: h.normalized_url,
      articleTitle: h.article_title,
      platform: h.platform,
      sourceLabel: h.source_label,
      blockIndex: h.block_index,
      startOffset: h.start_offset,
      endOffset: h.end_offset,
      quoteText: h.quote_text,
      prefixText: h.prefix_text,
      suffixText: h.suffix_text,
      color: h.color,
      note: h.note,
      createdAt: h.created_at,
    })
  }

  for (const r of readItems) {
    push('read_state', r.item_key, r.read_at || nowIso, { kind: 'url' })
  }

  for (const a of audioStates) {
    push('audio_state', a.audio_url, a.updated_at || nowIso, {
      kind: a.kind,
      title: a.title,
      positionSec: a.position_sec,
      durationSec: a.duration_sec,
      rate: a.rate,
    })
  }

  for (const g of feedGroups) {
    push('feed_group', g.id, g.updated_at || g.created_at || nowIso, {
      name: g.name,
      parentId: g.parent_id,
      sortOrder: g.sort_order,
      source: g.source,
      createdAt: g.created_at,
    })
  }

  for (const m of feedGroupMembers) {
    push('feed_group_member', `${m.group_id}|${m.feed_url}`, m.created_at || nowIso, {
      groupId: m.group_id,
      feedUrl: m.feed_url,
      feedTitle: m.feed_title,
      createdAt: m.created_at,
    })
  }

  for (const d of dossiers) {
    push('dossier', d.id, d.updated_at || d.created_at || nowIso, {
      title: d.title,
      angle: d.angle,
      status: d.status,
      targetPlatform: d.target_platform,
      createdAt: d.created_at,
    })
  }

  for (const it of dossierItems) {
    push('dossier_item', it.id, it.added_at || nowIso, {
      dossierId: it.dossier_id,
      itemKind: it.item_kind,
      entityId: it.entity_id,
      url: it.url,
      title: it.title,
      excerpt: it.excerpt,
      userNote: it.user_note,
      sortOrder: it.sort_order,
      addedAt: it.added_at,
    })
  }

  for (const w of webWatches) {
    push('web_watch', w.id, w.updated_at || w.created_at || nowIso, {
      name: w.name,
      pageUrl: w.page_url,
      itemSelector: w.item_selector,
      titleSelector: w.title_selector,
      linkSelector: w.link_selector,
      summarySelector: w.summary_selector,
      dateSelector: w.date_selector,
      category: w.category,
      region: w.region,
      enabled: w.enabled === 1,
      createdAt: w.created_at,
    })
  }

  for (const s of searchWatches) {
    push('search_watch', s.id, s.updated_at || s.created_at || nowIso, {
      name: s.name,
      query: s.query,
      excludeTermsJson: s.exclude_terms_json,
      provider: s.provider,
      customTemplateUrl: s.custom_template_url,
      language: s.language,
      freshnessDays: s.freshness_days,
      category: s.category,
      region: s.region,
      enabled: s.enabled === 1,
      dailyQuotaLimit: s.daily_quota_limit,
      createdAt: s.created_at,
    })
  }

  for (const c of smartChannels) {
    push('smart_channel', c.id, c.updated_at || c.created_at || nowIso, {
      name: c.name,
      includeKeywords: safeJsonParseArray(c.include_keywords_json),
      excludeKeywords: safeJsonParseArray(c.exclude_keywords_json),
      categories: safeJsonParseArray(c.categories_json),
      platforms: safeJsonParseArray(c.platforms_json),
      minHeatIndex: c.min_heat_index,
      rumorFilter: c.rumor_filter,
      sortOrder: c.sort_order,
      enabled: c.enabled === 1,
      createdAt: c.created_at,
    })
  }

  for (const r of automationRules) {
    push('automation_rule', r.id, r.updated_at || r.created_at || nowIso, {
      name: r.name,
      enabled: r.enabled === 1,
      templateId: r.template_id,
      conditions: safeJsonParseObject(r.conditions_json),
      actions: safeJsonParseObject(r.actions_json),
      quietHoursStart: r.quiet_hours_start,
      quietHoursEnd: r.quiet_hours_end,
      cooldownMinutes: r.cooldown_minutes,
      dailyLimit: r.daily_limit,
      createdAt: r.created_at,
    })
  }

  const settingsRevision = await readSettingsRevision(repo)
  push('settings_subset', 'default', settingsRevision.updatedAt, settingsSyncSubset(settings), settingsRevision.deviceId || deviceId)

  // Losslessly re-attach desktop-only entities stored in sync_passthrough_entities
  for (const pt of passthroughs) {
    if (!DESKTOP_PASSTHROUGH_KINDS.has(pt.entity_kind)) continue
    let parsedPayload: Record<string, unknown> = {}
    try {
      const raw = JSON.parse(pt.payload_json)
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        parsedPayload = raw as Record<string, unknown>
      }
    } catch {
      parsedPayload = {}
    }
    push(pt.entity_kind, pt.entity_id, pt.updated_at || nowIso, parsedPayload, pt.device_id || deviceId)
  }

  const tombstones: LocalSyncTombstone[] = []
  for (const raw of rawTombstones) {
    const normalizedKind = normalizeMobileTombstoneKind(raw.entity_kind)
    const t = normalizeSyncTombstone({
      kind: normalizedKind as LocalSyncEntityKind,
      id: raw.entity_id,
      deletedAt: raw.deleted_at,
      deviceId: raw.device_id || deviceId,
    })
    if (t) tombstones.push(t)
  }

  return {
    schema: 1,
    deviceId,
    exportedAt: nowIso,
    entities,
    tombstones,
  }
}

/**
 * Apply a merged LocalSyncEnvelope back into MobileRepository:
 * - Persists tombstones and enforces non-revival across all entity kinds (including passthroughs).
 * - Updates mobile-managed tables and preserves desktop-only entities in `sync_passthrough_entities`.
 */
function runSequentially<T>(items: T[], fn: (item: T) => Promise<void>): Promise<void> {
  return items.reduce<Promise<void>>((chain, item) => chain.then(() => fn(item)), Promise.resolve())
}

export async function applyMobileSyncEnvelope(
  repo: MobileRepository,
  envelope: LocalSyncEnvelope,
  nowIso: string = new Date().toISOString(),
): Promise<void> {
  envelope = await honorLocalManualAdds(repo, envelope)
  const trackingMeta = await loadTrackingSyncMeta(repo)
  let trackingMetaDirty = false
  const removedLibrary = new Set<string>()
  if (envelope.entities?.some(e => e?.kind === 'bookmark' || e?.kind === 'tracking')) {
    for (const t of await repo.listTombstones()) {
      if (t.entity_kind === 'bookmark' || t.entity_kind === 'tracking') removedLibrary.add(t.entity_kind + ':' + t.entity_id)
    }
  }

  // 1. Apply tombstones sequentially to avoid SQLite concurrent write lock contention
  await runSequentially(envelope.tombstones ?? [], async (raw) => {
    const t = normalizeSyncTombstone(raw)
    if (!t) return
    if (t.kind === 'bookmark' || t.kind === 'tracking') {
      removedLibrary.add(t.kind + ':' + t.id)
      await forgetManualAdd(repo, t.kind, t.id)
    }
    await repo.recordTombstone({
      entity_kind: t.kind,
      entity_id: t.id,
      deleted_at: t.deletedAt,
      device_id: t.deviceId,
    })
    if (DESKTOP_PASSTHROUGH_KINDS.has(t.kind)) {
      await repo.deleteSyncPassthroughEntity(t.kind, t.id)
      return
    }
    switch (t.kind) {
      case 'bookmark':
        await repo.deleteBookmark(t.id)
        break
      case 'tracking':
        await repo.deleteTopicTracking(t.id)
        if (trackingMeta[t.id]) {
          delete trackingMeta[t.id]
          trackingMetaDirty = true
        }
        break
      case 'highlight':
        await repo.deleteHighlight(t.id)
        break
      case 'read_state':
        await repo.unmarkRead(t.id)
        break
      case 'audio_state':
        await repo.deleteAudioState(t.id)
        break
      case 'feed_group':
        await repo.deleteFeedGroup(t.id)
        break
      case 'feed_group_member': {
        const sep = t.id.indexOf('|')
        if (sep > 0) {
          await repo.deleteFeedGroupMember(t.id.slice(0, sep), t.id.slice(sep + 1))
        }
        break
      }
      case 'dossier':
        await repo.deleteTopicDossier(t.id)
        break
      case 'dossier_item':
        await repo.deleteDossierItem(t.id)
        break
      case 'web_watch':
        await repo.deleteWebWatchSource(t.id)
        break
      case 'search_watch':
        await repo.deleteSearchWatchFeed(t.id)
        break
      case 'smart_channel':
        await repo.deleteSmartChannel(t.id)
        break
      case 'automation_rule':
        await repo.deleteLocalAutomationRule(t.id)
        await repo.deleteRuleMatchLogsByRule(t.id)
        break
      default:
        break
    }
  })

  // 2. Apply surviving entities sequentially
  const existingTrackings = new Map((await repo.listTopicTrackings()).map((t) => [t.topic_id, t]))
  const webWatchRows = new Map((envelope.entities?.some(e => e?.kind === 'web_watch') ? await repo.listWebWatchSources() : []).map(r => [r.id,r]))
  const searchWatchRows = new Map((envelope.entities?.some(e => e?.kind === 'search_watch') ? await repo.listSearchWatchFeeds() : []).map(r => [r.id,r]))
  const readBatch: Array<{ item_key: string; read_at: string }> = []

  await runSequentially(envelope.entities ?? [], async (raw) => {
    const e = normalizeSyncEntity(raw)
    if (!e) return
    if ((e.kind === 'bookmark' || e.kind === 'tracking') && removedLibrary.has(e.kind + ':' + e.id)) return
    const p = e.payload ?? {}

    if (DESKTOP_PASSTHROUGH_KINDS.has(e.kind)) {
      await repo.upsertSyncPassthroughEntity({
        entity_kind: e.kind,
        entity_id: e.id,
        updated_at: e.updatedAt || nowIso,
        device_id: e.deviceId || 'remote',
        payload_json: JSON.stringify(p),
      })
      return
    }

    switch (e.kind) {
      case 'bookmark': {
        const url = String(p.url ?? '').trim()
        if (!url) break
        const normalized = typeof p.normalizedUrl === 'string' && p.normalizedUrl ? p.normalizedUrl : safeNormUrl(url)
        await repo.upsertBookmark({
          item_key: e.id,
          url,
          normalized_url: normalized,
          title: String(p.title ?? url),
          platform: String(p.platform ?? 'rss') || 'rss',
          topic_id: typeof p.clusterId === 'string' && p.clusterId ? p.clusterId : null,
          excerpt: String(p.excerpt ?? ''),
          created_at: typeof p.savedAt === 'string' && p.savedAt ? p.savedAt : e.updatedAt || nowIso,
          updated_at: e.updatedAt || nowIso,
        })
        break
      }
      case 'tracking': {
        const rawStatus = String(p.status ?? 'watching')
        if (rawStatus === 'untracked') break
        const topicId = String(p.topicId ?? e.id)
        const prev = existingTrackings.get(topicId)
        const headline =
          (typeof p.headline === 'string' && p.headline.trim()) || prev?.headline || topicId
        const status: 'tracking' | 'archived' =
          rawStatus === 'archived' || rawStatus === 'resolved' || rawStatus === 'closed' || rawStatus === 'paused'
            ? 'archived'
            : 'tracking'
        const createdAt =
          typeof p.createdAt === 'string' && p.createdAt
            ? p.createdAt
            : trackingMeta[topicId]?.createdAt || e.updatedAt || nowIso
        trackingMeta[topicId] = {
          desktopStatus: rawStatus,
          createdAt,
          mobileStatus: status,
        }
        trackingMetaDirty = true
        await repo.upsertTopicTracking({
          topic_id: topicId,
          headline,
          status,
          pinned: p.pinned === true || p.pinned === 1 ? 1 : 0,
          updated_at: e.updatedAt || nowIso,
        })
        break
      }
      case 'highlight': {
        const quoteText = String(p.quoteText ?? '').trim()
        const articleUrl = String(p.articleUrl ?? '').trim()
        if (!quoteText || !articleUrl) break
        const colorRaw = String(p.color ?? 'amber')
        const color: MobileHighlightColor =
          colorRaw === 'sage' || colorRaw === 'rose' ? colorRaw : 'amber'
        await repo.upsertHighlight({
          id: e.id,
          article_url: articleUrl,
          normalized_url:
            typeof p.normalizedUrl === 'string' && p.normalizedUrl ? p.normalizedUrl : safeNormUrl(articleUrl),
          article_title: String(p.articleTitle ?? articleUrl),
          platform: String(p.platform ?? 'rss'),
          source_label: typeof p.sourceLabel === 'string' ? p.sourceLabel : null,
          block_index: Number(p.blockIndex ?? 0) || 0,
          start_offset: Number(p.startOffset ?? 0) || 0,
          end_offset: Number(p.endOffset ?? quoteText.length) || 0,
          quote_text: quoteText,
          prefix_text: String(p.prefixText ?? ''),
          suffix_text: String(p.suffixText ?? ''),
          color,
          note: String(p.note ?? ''),
          created_at: typeof p.createdAt === 'string' && p.createdAt ? p.createdAt : e.updatedAt || nowIso,
          updated_at: e.updatedAt || nowIso,
        })
        break
      }
      case 'read_state': {
        readBatch.push({ item_key: e.id, read_at: e.updatedAt || nowIso })
        break
      }
      case 'audio_state': {
        const kind: MobileAudioKind = p.kind === 'podcast' ? 'podcast' : 'article'
        await repo.upsertAudioState({
          audio_url: e.id,
          kind,
          title: typeof p.title === 'string' ? p.title : '',
          position_sec: Math.max(0, Number(p.positionSec ?? 0) || 0),
          duration_sec: Math.max(0, Number(p.durationSec ?? 0) || 0),
          rate: Math.min(2.0, Math.max(0.8, Number(p.rate ?? 1) || 1)),
          updated_at: e.updatedAt || nowIso,
        })
        break
      }
      case 'feed_group': {
        const name = String(p.name ?? '').trim()
        if (!name) break
        const source = p.source === 'opml' || p.source === 'sync' ? p.source : 'manual'
        await repo.upsertFeedGroup({
          id: e.id,
          name,
          parent_id: typeof p.parentId === 'string' ? p.parentId : null,
          sort_order: Number(p.sortOrder ?? 0) || 0,
          source,
          created_at: typeof p.createdAt === 'string' && p.createdAt ? p.createdAt : e.updatedAt || nowIso,
          updated_at: e.updatedAt || nowIso,
        })
        break
      }
      case 'feed_group_member': {
        const groupId = String(p.groupId ?? '').trim()
        const feedUrl = String(p.feedUrl ?? '').trim()
        if (!groupId || !feedUrl) break
        await repo.upsertFeedGroupMember({
          group_id: groupId,
          feed_url: feedUrl,
          feed_title: String(p.feedTitle ?? ''),
          created_at: typeof p.createdAt === 'string' && p.createdAt ? p.createdAt : e.updatedAt || nowIso,
        })
        break
      }
      case 'settings_subset': {
        const patch: Partial<MobileSettings> = {}
        if (typeof p.paperTheme === 'string') patch.paperTheme = resolvePaperThemeId(p.paperTheme)
        if (typeof p.locale === 'string' && isUiLocale(p.locale)) patch.locale = p.locale
        if (typeof p.fontScale === 'number' && p.fontScale >= 0.85 && p.fontScale <= 1.45) {
          patch.fontScale = p.fontScale
        }
        if (p.retentionDays === 7 || p.retentionDays === 14 || p.retentionDays === 30) {
          patch.retentionDays = p.retentionDays
        }
        if (typeof p.defaultTranslationTarget === 'string' && isTranslationTargetLang(p.defaultTranslationTarget)) {
          patch.defaultTranslationTarget = p.defaultTranslationTarget
        }
        if (Array.isArray(p.mutedKeywords)) {
          patch.mutedKeywords = p.mutedKeywords.filter((v): v is string => typeof v === 'string')
        }
        if (Array.isArray(p.spotlightKeywords)) {
          patch.spotlightKeywords = p.spotlightKeywords.filter((v): v is string => typeof v === 'string')
        }
        if (typeof p.ttsRate === 'number' && p.ttsRate >= 0.8 && p.ttsRate <= 2.0) {
          patch.ttsRate = p.ttsRate
        }
        if (typeof p.podcastRate === 'number' && p.podcastRate >= 0.8 && p.podcastRate <= 2.0) {
          patch.podcastRate = p.podcastRate
        }
        if (Object.keys(patch).length > 0) {
          const prior = await readSettingsRevision(repo)
          const previousId = prior.deviceId || await repo.getOrCreateDeviceId()
          const diff = Date.parse(e.updatedAt) - Date.parse(prior.updatedAt)
          if (diff > 0 || (diff === 0 && e.deviceId >= previousId)) {
            await repo.saveSettings(patch,{updatedAt:e.updatedAt,deviceId:e.deviceId})
          }
        }
        break
      }
      case 'dossier': {
        const title = String(p.title ?? '').trim()
        if (!title) break
        const statusRaw = String(p.status ?? 'inbox')
        const status = ['inbox', 'researching', 'drafting', 'published'].includes(statusRaw)
          ? (statusRaw as 'inbox' | 'researching' | 'drafting' | 'published')
          : 'inbox'
        const platformRaw = String(p.targetPlatform ?? 'wechat')
        const targetPlatform = ['wechat', 'bilibili', 'xiaohongshu', 'research'].includes(platformRaw)
          ? (platformRaw as 'wechat' | 'bilibili' | 'xiaohongshu' | 'research')
          : 'wechat'
        await repo.upsertTopicDossier({
          id: e.id,
          title: title.slice(0, 240),
          angle: String(p.angle ?? ''),
          status,
          target_platform: targetPlatform,
          created_at: typeof p.createdAt === 'string' && p.createdAt ? p.createdAt : e.updatedAt || nowIso,
          updated_at: e.updatedAt || nowIso,
        })
        break
      }
      case 'dossier_item': {
        const dossierId = String(p.dossierId ?? '').trim()
        const entityId = String(p.entityId ?? e.id ?? '').trim()
        if (!dossierId || !entityId) break
        const itemKindRaw = String(p.itemKind ?? 'saved')
        const itemKind = ['topic', 'saved', 'highlight', 'note'].includes(itemKindRaw)
          ? (itemKindRaw as 'topic' | 'saved' | 'highlight' | 'note')
          : 'saved'
        await repo.upsertDossierItem({
          id: e.id,
          dossier_id: dossierId,
          item_kind: itemKind,
          entity_id: entityId,
          url: typeof p.url === 'string' && p.url ? p.url : null,
          title: String(p.title ?? ''),
          excerpt: String(p.excerpt ?? ''),
          user_note: String(p.userNote ?? ''),
          sort_order: Number(p.sortOrder ?? 0) || 0,
          added_at: typeof p.addedAt === 'string' && p.addedAt ? p.addedAt : e.updatedAt || nowIso,
        })
        break
      }
      case 'web_watch': {
        const pageUrl = String(p.pageUrl ?? '').trim()
        const name = String(p.name ?? '').trim()
        if (!pageUrl || !name) break
        const prior = webWatchRows.get(e.id)
        if (prior && Date.parse(prior.updated_at) > Date.parse(e.updatedAt)) break
        await repo.upsertWebWatchSource({
          id: e.id,
          name: name.slice(0, 120),
          page_url: pageUrl.slice(0, 1000),
          item_selector: String(p.itemSelector ?? ''),
          title_selector: String(p.titleSelector ?? ''),
          link_selector: String(p.linkSelector ?? ''),
          summary_selector: String(p.summarySelector ?? ''),
          date_selector: String(p.dateSelector ?? ''),
          category: String(p.category ?? 'hot'),
          region: String(p.region ?? 'cn'),
          enabled: p.enabled === true || p.enabled === 1 ? 1 : 0,
          last_synced_at: prior?.last_synced_at ?? null,
          last_success_at: prior?.last_success_at ?? null,
          last_error: prior?.last_error ?? null,
          consecutive_failures: prior?.consecutive_failures ?? 0,
          item_count: prior?.item_count ?? 0,
          created_at: prior?.created_at || (typeof p.createdAt === 'string' && p.createdAt ? p.createdAt : e.updatedAt || nowIso),
          updated_at: e.updatedAt || nowIso,
        })
        break
      }
      case 'search_watch': {
        const query = String(p.query ?? '').trim()
        const name = String(p.name ?? '').trim()
        if (!query || !name) break
        const prior = searchWatchRows.get(e.id)
        if (prior && Date.parse(prior.updated_at) > Date.parse(e.updatedAt)) break
        await repo.upsertSearchWatchFeed({
          id: e.id,
          name: name.slice(0, 120),
          query: query.slice(0, 200),
          exclude_terms_json: String(p.excludeTermsJson ?? '[]'),
          provider: String(p.provider ?? 'bing-news-rss'),
          custom_template_url: String(p.customTemplateUrl ?? ''),
          language: String(p.language ?? 'zh-CN'),
          freshness_days: Number(p.freshnessDays ?? 7) || 7,
          category: String(p.category ?? 'hot'),
          region: String(p.region ?? 'cn'),
          enabled: p.enabled === true || p.enabled === 1 ? 1 : 0,
          daily_quota_limit: Number(p.dailyQuotaLimit ?? 20) || 20,
          daily_requests_used: prior?.daily_requests_used ?? 0,
          quota_date: prior?.quota_date ?? '',
          last_synced_at: prior?.last_synced_at ?? null,
          last_success_at: prior?.last_success_at ?? null,
          last_error: prior?.last_error ?? null,
          consecutive_failures: prior?.consecutive_failures ?? 0,
          item_count: prior?.item_count ?? 0,
          created_at: prior?.created_at || (typeof p.createdAt === 'string' && p.createdAt ? p.createdAt : e.updatedAt || nowIso),
          updated_at: e.updatedAt || nowIso,
        })
        break
      }
      case 'smart_channel': {
        const name = String(p.name ?? '').trim()
        if (!name) break
        const minHeatRaw = Number(p.minHeatIndex ?? 0)
        await repo.upsertSmartChannel({
          id: e.id,
          name: name.slice(0, 80),
          include_keywords_json: JSON.stringify(asStringArray(p.includeKeywords)),
          exclude_keywords_json: JSON.stringify(asStringArray(p.excludeKeywords)),
          categories_json: JSON.stringify(asStringArray(p.categories).map((c) => c.toLowerCase())),
          platforms_json: JSON.stringify(asStringArray(p.platforms).map((c) => c.toLowerCase())),
          min_heat_index: Number.isFinite(minHeatRaw) ? Math.max(0, Math.min(100, Math.round(minHeatRaw))) : 0,
          rumor_filter: normalizeSmartChannelRumorFilter(p.rumorFilter),
          sort_order: Number.isFinite(Number(p.sortOrder)) ? Math.round(Number(p.sortOrder)) : 0,
          enabled: p.enabled === true || p.enabled === 1 ? 1 : 0,
          created_at: typeof p.createdAt === 'string' && p.createdAt ? p.createdAt : e.updatedAt || nowIso,
          updated_at: e.updatedAt || nowIso,
        })
        break
      }
      case 'automation_rule': {
        const name = String(p.name ?? '').trim()
        if (!name) break
        const conditionsRaw = p.conditions && typeof p.conditions === 'object' ? (p.conditions as Record<string, unknown>) : {}
        const actionsRaw = p.actions && typeof p.actions === 'object' ? (p.actions as Record<string, unknown>) : {}
        const conditions = {
          matchMode: conditionsRaw.matchMode === 'any' ? 'any' : 'all',
          keywords: asStringArray(conditionsRaw.keywords),
          excludeKeywords: asStringArray(conditionsRaw.excludeKeywords),
          platforms: asStringArray(conditionsRaw.platforms, 20, 40),
          categories: asStringArray(conditionsRaw.categories).map((c) => c.toLowerCase()),
          lifecycleStates: asStringArray(conditionsRaw.lifecycleStates),
          ...(Number.isFinite(Number(conditionsRaw.minHeatIndex)) ? { minHeatIndex: Number(conditionsRaw.minHeatIndex) } : {}),
          ...(Number.isFinite(Number(conditionsRaw.minPlatformCount)) ? { minPlatformCount: Number(conditionsRaw.minPlatformCount) } : {}),
          ...(Number.isFinite(Number(conditionsRaw.minTempGap)) ? { minTempGap: Number(conditionsRaw.minTempGap) } : {}),
        }
        const actions = {
          routeToChannel: actionsRaw.routeToChannel === true,
          promotedToSidebar: actionsRaw.promotedToSidebar === true,
          pinBoost: actionsRaw.pinBoost === true,
          mute: actionsRaw.mute === true,
          autoBookmark: actionsRaw.autoBookmark === true,
          autoOfflineCache: actionsRaw.autoOfflineCache === true,
          desktopNotify: actionsRaw.desktopNotify === true,
          webhookChannelIds: asStringArray(actionsRaw.webhookChannelIds, 10, 120),
          autoAddToDossier: actionsRaw.autoAddToDossier === true,
        }
        await repo.upsertLocalAutomationRule({
          id: e.id,
          name: name.slice(0, 100),
          enabled: p.enabled === true || p.enabled === 1 ? 1 : 0,
          template_id: typeof p.templateId === 'string' && p.templateId.trim() ? p.templateId.trim().slice(0, 80) : null,
          conditions_json: JSON.stringify(conditions),
          actions_json: JSON.stringify(actions),
          quiet_hours_start: asClockString(p.quietHoursStart),
          quiet_hours_end: asClockString(p.quietHoursEnd),
          cooldown_minutes: Number.isFinite(Number(p.cooldownMinutes)) ? Math.max(0, Math.min(1440, Math.round(Number(p.cooldownMinutes)))) : 0,
          daily_limit: Number.isFinite(Number(p.dailyLimit)) ? Math.max(0, Math.min(100, Math.round(Number(p.dailyLimit)))) : 0,
          created_at: typeof p.createdAt === 'string' && p.createdAt ? p.createdAt : e.updatedAt || nowIso,
          updated_at: e.updatedAt || nowIso,
        })
        break
      }
      default:
        break
    }
  })

  if (readBatch.length > 0) {
    await repo.markReadBatch(readBatch)
  }
  if (trackingMetaDirty) {
    await repo.setKv(TRACKING_SYNC_META_KV_KEY, JSON.stringify(trackingMeta))
  }
}

export interface MobileWebdavSyncOptions {
  /** Set only by the manual Test/Sync/Retry actions, not automatic sync. */
  userInitiatedLocalNetwork?: boolean
  vault?: MobileVaultClient
  fetchImpl?: WebdavFetchImpl
  now?: Date
  /** Optional explicit overrides (otherwise read from settings + vault). */
  url?: string
  username?: string
  password?: string
  remotePath?: string
  allowLanSelfHosted?: boolean
  passphrase?: string | null
}

/**
 * Test connectivity to the configured WebDAV server using PROPFIND/MKCOL.
 */
export async function testMobileWebdavConnection(
  repo: MobileRepository,
  options: MobileWebdavSyncOptions = {},
): Promise<{ ok: boolean; error?: string }> {
  const settings = await repo.getSettings()
  const vault = options.vault ?? createMobileVault()
  const url = (options.url ?? settings.webdavUrl).trim()
  const username = (options.username ?? settings.webdavUsername).trim()
  const remotePath = (options.remotePath ?? settings.webdavRemotePath) || '/glassnews-sync'
  const allowLan = options.allowLanSelfHosted ?? settings.webdavAllowLanSelfHosted

  if (!url) return { ok: false, error: 'WebDAV server URL is not configured' }
  if (!parseMobileWebdavAddress(url)) return { ok: false, error: WEBDAV_UNSAFE_ADDRESS }
  if (options.password === undefined &&
      !sameMobileWebdavTarget({ url, username, remotePath }, configuredMobileWebdavTarget(settings))) {
    return { ok: false, error: MOBILE_WEBDAV_TARGET_REQUIRES_PASSWORD }
  }
  const password = options.password ?? (await vault.getSecret(WEBDAV_PASSWORD_VAULT_KEY).catch(() => null)) ?? ''
  if (!password) return { ok: false, error: 'WebDAV password is not configured in secure vault' }

  try {
    const fetchImpl = options.fetchImpl ?? createMobileWebdavFetchImpl({
      allowLanSelfHosted: allowLan, userInitiatedLocalNetwork: options.userInitiatedLocalNetwork === true,
    })
    const client = new WebdavClient({
      baseUrl: url,
      username,
      password,
      remotePath,
      allowLanSelfHosted: allowLan,
      fetchImpl,
    })
    await client.ensureCollection('')
    await client.propfind('')
    return { ok: true }
  } catch (error) {
    return { ok: false, error: syncDiagnostic(error, 'WEBDAV_REQUEST_FAILED') }
  }
}

/**
 * Run bidirectional end-to-end encrypted WebDAV sync compatible with GlassNews Desktop R21:
 * - Reads WebDAV password & optional E2E passphrase strictly from MobileVault (zero localStorage).
 * - Downloads manifest + peer device envelopes, decrypts via scryptAsync + WebCrypto AES-256-GCM,
 *   merges deterministically with LWW + non-reviving tombstones, and preserves desktop-only entities.
 * - Uploads own device file + manifest with ETag / If-Match optimistic locking.
 */
export async function runMobileWebdavSync(
  repo: MobileRepository,
  options: MobileWebdavSyncOptions = {},
): Promise<LocalSyncRunResult> {
  const nowIso = (options.now ?? new Date()).toISOString()
  const settings = await repo.getSettings()
  const vault = options.vault ?? createMobileVault()

  const url = (options.url ?? settings.webdavUrl).trim()
  const username = (options.username ?? settings.webdavUsername).trim()
  const remotePath = (options.remotePath ?? settings.webdavRemotePath) || '/glassnews-sync'
  const matchesConfiguredTarget = sameMobileWebdavTarget(
    { url, username, remotePath }, configuredMobileWebdavTarget(settings),
  )
  if (url && !parseMobileWebdavAddress(url)) {
    return { ok: false, mode: 'webdav', skippedReason: 'not_configured', error: WEBDAV_UNSAFE_ADDRESS }
  }
  if (url && options.password === undefined && !matchesConfiguredTarget) {
    return {
      ok: false, mode: 'webdav', skippedReason: 'not_configured',
      error: MOBILE_WEBDAV_TARGET_REQUIRES_PASSWORD,
    }
  }
  const password = options.password ?? (await vault.getSecret(WEBDAV_PASSWORD_VAULT_KEY).catch(() => null)) ?? ''
  if (!url || !password) {
    return { ok: false, mode: 'webdav', skippedReason: 'not_configured', error: 'WebDAV URL or password is not configured' }
  }
  const allowLan = options.allowLanSelfHosted ?? settings.webdavAllowLanSelfHosted
  const needPassphrase = (): LocalSyncRunResult => ({
    ok: false,
    mode: 'webdav',
    skippedReason: 'no_passphrase',
    error: 'Enter the existing sync passphrase to continue protected WebDAV sync.',
  })
  let passphrase: string | null
  try {
    passphrase = options.passphrase !== undefined
      ? options.passphrase
      : matchesConfiguredTarget ? await vault.getSecret(SYNC_PASSPHRASE_VAULT_KEY) : null
  } catch {
    // An unavailable vault is not proof that this profile can sync without encryption.
    return needPassphrase()
  }
  if (settings.webdavPassphraseProtected && (!passphrase || passphrase.length < 8)) {
    return needPassphrase()
  }

  const deviceId = await repo.getOrCreateDeviceId()
  const runId = createRunId()
  await repo.upsertLocalSyncRun({
    id: runId,
    mode: 'webdav',
    status: 'running',
    started_at: nowIso,
    completed_at: null,
    stats_json: '{}',
    error_message: null,
  })

  const finishRun = async (
    status: 'completed' | 'failed' | 'aborted',
    stats?: LocalSyncMergeStats,
    errorMessage?: string,
  ) => {
    await repo.upsertLocalSyncRun({
      id: runId,
      mode: 'webdav',
      status,
      started_at: nowIso,
      completed_at: new Date().toISOString(),
      stats_json: JSON.stringify(stats ?? {}),
      error_message: errorMessage ? syncDiagnostic(errorMessage, 'WEBDAV_REQUEST_FAILED') : null,
    })
  }

  try {
    const fetchImpl = options.fetchImpl ?? createMobileWebdavFetchImpl({
      allowLanSelfHosted: allowLan, userInitiatedLocalNetwork: options.userInitiatedLocalNetwork === true,
    })
    const client = new WebdavClient({
      baseUrl: url,
      username,
      password,
      remotePath,
      allowLanSelfHosted: allowLan,
      fetchImpl,
    })

    await client.ensureCollection('')
    await client.ensureCollection(`/${DEVICES_DIR}`)

    const manifestRes = await client.getText(`/${MANIFEST_FILE}`)
    const manifest = manifestFromText(manifestRes?.text ?? null)
    const ownFileName = `${safeDeviceFileName(deviceId)}.json`

    const localEnvelope = await buildMobileSyncEnvelope(repo, { deviceId, nowIso })
    const remoteEnvelopes: LocalSyncEnvelope[] = []
    const deviceFiles = new Set<string>(
      (manifest?.devices ?? []).map((d) => d.file).filter((file) => file.startsWith(`${DEVICES_DIR}/`)),
    )
    deviceFiles.add(`${DEVICES_DIR}/${ownFileName}`)

    let ownEtag: string | null = null
    let downloaded = false
    for (const file of Array.from(deviceFiles).sort()) {
      const res = await client.getText(`/${file}`)
      if (!res) continue
      if (file === `${DEVICES_DIR}/${ownFileName}`) {
        ownEtag = res.etag
        continue
      }
      const decoded = await decodeRemoteSyncFileAsync(res.text, passphrase ?? null)
      if (!decoded.ok) {
        const diagnostic = decoded.needsPassphrase ? 'WEBDAV_PASSPHRASE_REQUIRED' : 'WEBDAV_REMOTE_DOCUMENT_INVALID'
        await finishRun('failed', undefined, diagnostic)
        return {
          ok: false,
          mode: 'webdav',
          ...(decoded.needsPassphrase ? { skippedReason: 'no_passphrase' as const } : {}),
          error: diagnostic,
        }
      }
      remoteEnvelopes.push(decoded.envelope)
      downloaded = true
    }

    const remoteForLocal = await Promise.all(remoteEnvelopes.map(peer => honorLocalManualAdds(repo, peer)))
    const { merged, stats } = mergeManyLocalSyncEnvelopes(localEnvelope, remoteForLocal)
    await applyMobileSyncEnvelope(repo, merged, nowIso)

    const ownEnvelope: LocalSyncEnvelope = { ...merged, deviceId, exportedAt: nowIso }
    const ownBody = await serializeSyncEnvelopeAsync(ownEnvelope, passphrase ?? null)
    const putOwn = await client.putText(`/${DEVICES_DIR}/${ownFileName}`, ownBody, {
      ifMatch: ownEtag,
    })
    if (!putOwn.ok) {
      const diagnostic = statusDiagnostic(putOwn.status, 'WEBDAV_REQUEST_FAILED')
      await finishRun('failed', stats, diagnostic)
      return {
        ok: false,
        mode: 'webdav',
        stats,
        ...(putOwn.conflict ? { skippedReason: 'conflict' as const } : {}),
        error: diagnostic,
      }
    }

    const nextManifest: SyncManifest = {
      schema: 1,
      updatedAt: nowIso,
      devices: Array.from(
        new Map(
          [
            ...(manifest?.devices ?? []),
            { deviceId: safeDeviceFileName(deviceId), file: `${DEVICES_DIR}/${ownFileName}`, updatedAt: nowIso },
          ].map((d) => [d.file, d]),
        ).values(),
      ),
    }
    const putManifest = await client.putText(`/${MANIFEST_FILE}`, JSON.stringify(nextManifest, null, 2), {
      ifMatch: manifestRes?.etag ?? null,
    })
    if (!putManifest.ok) {
      const diagnostic = statusDiagnostic(putManifest.status, 'WEBDAV_REQUEST_FAILED')
      await finishRun('failed', stats, diagnostic)
      return {
        ok: false,
        mode: 'webdav',
        stats,
        ...(putManifest.conflict ? { skippedReason: 'conflict' as const } : {}),
        error: diagnostic,
      }
    }

    await finishRun('completed', stats)
    return {
      ok: true,
      mode: 'webdav',
      stats,
      uploaded: true,
      downloaded,
      ...(putOwn.etag ? { etag: putOwn.etag } : {}),
    }
  } catch (error) {
    const message = syncDiagnostic(error, 'WEBDAV_REQUEST_FAILED')
    await finishRun('failed', undefined, message)
    return { ok: false, mode: 'webdav', error: message }
  }
}

/**
 * One-click recovery for HTTP 412 optimistic-lock conflicts: re-reads the freshest manifest/ETag and
 * merges local + remote before retrying (equivalent to a fresh sync run with up-to-date If-Match).
 */
export async function resolveConflictAndRetryWebdavSync(
  repo: MobileRepository,
  options: MobileWebdavSyncOptions = {},
): Promise<LocalSyncRunResult> {
  return runMobileWebdavSync(repo, options)
}

export const AUTO_WEBDAV_SYNC_DEBOUNCE_MS = 10 * 60 * 1000
const AUTO_WEBDAV_SYNC_KV_KEY = 'last_auto_webdav_sync_at'

export interface AutoWebdavSyncDecision {
  shouldSync: boolean
  reason: 'ok' | 'disabled' | 'not_configured' | 'offline' | 'cellular' | 'debounced'
}

/**
 * Foreground-return debounced auto-sync gate (Stage A3 D6). Honors `webdavAutoSync` and
 * `webdavAutoSyncWifiOnly`; never silently changes the network mode; 10-minute debounce.
 */
export async function shouldRunAutoWebdavSync(
  repo: MobileRepository,
  options: { nowMs?: number; networkInfo?: MobileNetworkInfo; debounceMs?: number } = {},
): Promise<AutoWebdavSyncDecision> {
  const settings = await repo.getSettings()
  if (!settings.webdavAutoSync) return { shouldSync: false, reason: 'disabled' }
  if (!settings.webdavEnabled || !settings.webdavUrl.trim()) return { shouldSync: false, reason: 'not_configured' }
  const network = options.networkInfo ?? (await getMobileNetworkStatus())
  if (!network.connected) return { shouldSync: false, reason: 'offline' }
  if (settings.webdavAutoSyncWifiOnly && !network.isWifi) return { shouldSync: false, reason: 'cellular' }
  const nowMs = options.nowMs ?? Date.now()
  const debounceMs = options.debounceMs ?? AUTO_WEBDAV_SYNC_DEBOUNCE_MS
  const lastRaw = await repo.getKv(AUTO_WEBDAV_SYNC_KV_KEY)
  if (lastRaw) {
    const lastMs = Date.parse(lastRaw)
    if (Number.isFinite(lastMs) && nowMs - lastMs < debounceMs) {
      return { shouldSync: false, reason: 'debounced' }
    }
  }
  return { shouldSync: true, reason: 'ok' }
}

export async function recordAutoWebdavSyncTimestamp(
  repo: MobileRepository,
  nowMs: number = Date.now(),
): Promise<void> {
  await repo.setKv(AUTO_WEBDAV_SYNC_KV_KEY, new Date(nowMs).toISOString())
}
