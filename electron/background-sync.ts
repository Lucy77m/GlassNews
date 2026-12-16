import { BrowserWindow, Notification } from 'electron'
import { readStoredSettings } from './settings-service'
import { syncBackendAll } from './backend-service'
import { cacheArticlesOfflineBatch, DEFAULT_OFFLINE_MEDIA_LIMIT_MB } from './backend/offline-media'
import { getDailyBriefing } from './backend/briefing'
import { evaluatePostSyncAlerts, type AlertEvaluationSettings } from './backend/alerts'
import { refreshPendingIndex } from './backend/search-index'
import { captureDatabaseCancellation } from './backend/database'
import type { BackendSyncAllOptions } from '../src/contracts/backend'
import type { NetworkMode, Platform, TopicCategory } from '../src/contracts/glassnews'
import { type MainLogger } from './logger'
import { pruneExpiredData } from './backend/storage-maintenance'
import { asRecord } from './desktop-settings'

export function readStorageSettingsFields(rawSettings: unknown): {
  retentionDays: 0 | 7 | 14 | 30 | 90
} {
  const root = asRecord(rawSettings)
  const storage = asRecord(root.storage)
  const rawDays = storage.retentionDays
  const retentionDays: 0 | 7 | 14 | 30 | 90 =
    rawDays === 0 || rawDays === 7 || rawDays === 14 || rawDays === 30 || rawDays === 90
      ? rawDays
      : 30
  return { retentionDays }
}

function readRefreshIntervalMin(rawSettings: unknown): 0 | 30 | 60 {
  const root = asRecord(rawSettings)
  const sources = asRecord(root.sources)
  if (sources.refreshIntervalMin === 0 || sources.refreshIntervalMin === 60) {
    return sources.refreshIntervalMin
  }
  return 30
}

function extractEnabledRssPresets(raw: unknown): Array<{
  url: string
  label?: string
  category?: Exclude<TopicCategory, 'all'>
}> {
  if (!Array.isArray(raw)) return []
  const result: Array<{ url: string; label?: string; category?: Exclude<TopicCategory, 'all'> }> = []
  for (const item of raw) {
    const rec = asRecord(item)
    if (rec.enabled !== true || typeof rec.url !== 'string' || !rec.url.trim()) continue
    result.push({
      url: rec.url.trim(),
      ...(typeof rec.label === 'string' && rec.label.trim() ? { label: rec.label.trim() } : {}),
      ...(typeof rec.category === 'string' && rec.category !== 'all'
        ? { category: rec.category as Exclude<TopicCategory, 'all'> }
        : {}),
    })
  }
  return result
}

export function buildSyncAllOptionsFromSettings(rawSettings: unknown): BackendSyncAllOptions {
  const root = asRecord(rawSettings)
  const sources = asRecord(root.sources)
  const networkMode: NetworkMode = sources.networkMode === 'global' ? 'global' : 'cn-direct'
  const enabledAdaptersObj = asRecord(sources.enabledAdapters)
  const enabledAdapterIds = Object.entries(enabledAdaptersObj)
    .filter(([, enabled]) => Boolean(enabled))
    .map(([id]) => id as Platform)
  const cnRssFeeds = extractEnabledRssPresets(sources.cnRssPresets)
  const globalRssFeeds = extractEnabledRssPresets(sources.globalRssPresets)
  const disabledRss = new Set(Array.isArray(sources.disabledCustomRssUrls) ? sources.disabledCustomRssUrls : [])
  const customRssUrls = Array.isArray(sources.customRssUrls)
    ? sources.customRssUrls.filter((u): u is string => typeof u === 'string' && Boolean(u.trim()) && !disabledRss.has(u))
    : []
  return {
    networkMode,
    clusterSensitivity: sources.clusterSensitivity === 'conservative' || sources.clusterSensitivity === 'sensitive' ? sources.clusterSensitivity : 'balanced',
    ...(sources.enabledAdapters && typeof sources.enabledAdapters === 'object' ? { enabledAdapterIds } : {}),
    ...(cnRssFeeds.length > 0 ? { cnRssFeeds } : {}),
    ...(globalRssFeeds.length > 0 ? { globalRssFeeds } : {}),
    customRssUrls,
    sourceRouting: {
      customProxyUrl: typeof sources.customProxyUrl === 'string' ? sources.customProxyUrl : '',
      sourceProxyModes: Object.fromEntries(
        Object.entries(asRecord(sources.sourceProxyModes)).filter((entry): entry is [string, 'auto' | 'direct' | 'proxy'] =>
          entry[1] === 'auto' || entry[1] === 'direct' || entry[1] === 'proxy'),
      ),
    },
  }
}

export function extractAlertEvaluationSettings(rawSettings: unknown): AlertEvaluationSettings {
  const rec = rawSettings && typeof rawSettings === 'object' ? (rawSettings as Record<string, unknown>) : {}
  const sources = rec.sources && typeof rec.sources === 'object' ? (rec.sources as Record<string, unknown>) : {}
  const rem = rec.reminders && typeof rec.reminders === 'object' ? (rec.reminders as Record<string, unknown>) : {}
  const brief = rec.briefing && typeof rec.briefing === 'object' ? (rec.briefing as Record<string, unknown>) : {}

  const boostKeywords = Array.isArray(sources.boostKeywords)
    ? sources.boostKeywords.filter((kw): kw is string => typeof kw === 'string' && kw.trim().length > 0)
    : []

  return {
    boostKeywords,
    reminders: {
      desktopNotifications: rem.desktopNotifications === true,
      mutedUntil: typeof rem.mutedUntil === 'string' ? rem.mutedUntil : '',
      boostKeywordAlerts: rem.boostKeywordAlerts !== false,
      watchedTopicAlerts: rem.watchedTopicAlerts !== false,
      githubReleaseAlerts: rem.githubReleaseAlerts !== false,
      dailyBriefingAlerts: rem.dailyBriefingAlerts !== false,
      quietHoursEnabled: rem.quietHoursEnabled !== false,
      quietHoursStart: typeof rem.quietHoursStart === 'string' ? rem.quietHoursStart : '22:00',
      quietHoursEnd: typeof rem.quietHoursEnd === 'string' ? rem.quietHoursEnd : '08:00',
    },
    briefing: {
      enabled: brief.enabled !== false,
      scheduleTime: typeof brief.scheduleTime === 'string' ? brief.scheduleTime : '08:30',
      maxTopics: typeof brief.maxTopics === 'number' ? brief.maxTopics : 8,
      autoOfflineOnGenerate: brief.autoOfflineOnGenerate === true,
    },
  }
}

interface BackgroundSyncContext {
  readonly mainWindow: BrowserWindow | null
  readonly logger: MainLogger | null
  readonly backupRestoreInFlight: boolean
  readonly isQuitting: boolean
}

export function createBackgroundSync(ctx: BackgroundSyncContext) {
  let backgroundSyncTimer: ReturnType<typeof setInterval> | null = null
  let startupPruneTimer: ReturnType<typeof setTimeout> | null = null
  let backgroundSyncInFlight = false
  let disposed = false
  const workspaceUnavailable = () => disposed || ctx.isQuitting || ctx.backupRestoreInFlight

  function runLightweightRetentionPrune(reason: string): void {
    if (workspaceUnavailable()) return
    try {
      const { retentionDays } = readStorageSettingsFields(readStoredSettings())
      if (retentionDays <= 0) return
      const result = pruneExpiredData(retentionDays, { compact: false })
      if (
        result.deletedSources > 0 ||
        result.deletedTopics > 0 ||
        result.deletedArticleCache > 0 ||
        result.deletedGithubCache > 0 ||
        result.deletedReadItems > 0
      ) {
        ctx.logger?.info(`storage prune (${reason})`, result)
      }
    } catch (error) {
      ctx.logger?.warn(`storage prune (${reason}) failed`, error)
    }
  }

  function runPostSyncAlertCheck(rawSettings: unknown): void {
    if (workspaceUnavailable()) return
    try {
      const evalSettings = extractAlertEvaluationSettings(rawSettings)
      const outcome = evaluatePostSyncAlerts(evalSettings)
      if (outcome.generatedBriefingDateKey && evalSettings.briefing.autoOfflineOnGenerate) {
        const generated = getDailyBriefing(outcome.generatedBriefingDateKey)
        const leadInputs = (generated?.topTopics ?? [])
          .filter((t) => /^https?:\/\//i.test(t.leadUrl))
          .slice(0, 6)
          .map((t) => ({ url: t.leadUrl, title: t.headline }))
        if (leadInputs.length > 0) {
          const rec = rawSettings && typeof rawSettings === 'object' ? (rawSettings as Record<string, unknown>) : {}
          const storage = rec.storage && typeof rec.storage === 'object' ? (rec.storage as Record<string, unknown>) : {}
          const limitMb =
            typeof storage.offlineMediaLimitMb === 'number' && Number.isFinite(storage.offlineMediaLimitMb)
              ? storage.offlineMediaLimitMb
              : DEFAULT_OFFLINE_MEDIA_LIMIT_MB
          void cacheArticlesOfflineBatch(leadInputs, {
            limitMb, briefingDate: outcome.generatedBriefingDateKey, shouldCancel: workspaceUnavailable,
          }).catch(() => {})
        }
      }
      if (outcome.batch) {
        if (ctx.mainWindow && !ctx.mainWindow.isDestroyed() && !ctx.mainWindow.webContents.isDestroyed()) {
          ctx.mainWindow.webContents.send('alerts:batch', outcome.batch)
        }
        if (outcome.shouldNotifyDesktop && Notification.isSupported()) {
          const notice = new Notification({
            title: outcome.batch.summaryTitle,
            body: outcome.batch.summaryBody,
          })
          notice.on('click', () => {
            if (ctx.mainWindow && !ctx.mainWindow.isDestroyed()) {
              if (ctx.mainWindow.isMinimized()) ctx.mainWindow.restore()
              ctx.mainWindow.show()
              ctx.mainWindow.focus()
            }
          })
          notice.show()
        }
      }
    } catch (error) {
      ctx.logger?.warn('post-sync alert evaluation failed', error)
    }
  }

  async function triggerBackgroundSync(trigger: 'interval' | 'tray'): Promise<void> {
    if (backgroundSyncInFlight || workspaceUnavailable()) return
    const shouldCancel = captureDatabaseCancellation(workspaceUnavailable)
    backgroundSyncInFlight = true
    try {
      const rawSettings = readStoredSettings()
      const options = buildSyncAllOptionsFromSettings(rawSettings)
      const result = await syncBackendAll({ ...options, shouldCancel })
      if (shouldCancel()) return
      ctx.logger?.info('background sync completed', {
        trigger,
        totalImported: result.totalImported,
        clusters: result.clusters,
      })
      runLightweightRetentionPrune('post-sync')
      try {
        refreshPendingIndex()
      } catch (error) {
        ctx.logger?.warn('post-sync search index rebuild failed', error)
      }
      runPostSyncAlertCheck(rawSettings)
      if (ctx.mainWindow && !ctx.mainWindow.isDestroyed() && !ctx.mainWindow.webContents.isDestroyed()) {
        ctx.mainWindow.webContents.send('backend:background-synced', {
          syncedAt: result.ok ? result.syncedAt : undefined,
          totalImported: result.totalImported,
          clusters: result.clusters,
          trigger,
        })
      }
    } catch (error) {
      ctx.logger?.warn('background sync failed', error)
    } finally {
      backgroundSyncInFlight = false
    }
  }

  function configureBackgroundSyncScheduler(rawSettings: unknown): void {
    if (backgroundSyncTimer) {
      clearInterval(backgroundSyncTimer)
      backgroundSyncTimer = null
    }
    const intervalMinutes = readRefreshIntervalMin(rawSettings)
    if (intervalMinutes <= 0 || disposed || ctx.isQuitting) return
    backgroundSyncTimer = setInterval(() => {
      void triggerBackgroundSync('interval')
    }, intervalMinutes * 60_000)
  }

  function scheduleStartupPrune(settings: unknown): void {
    if (readStorageSettingsFields(settings).retentionDays <= 0 || disposed || ctx.isQuitting) return
    startupPruneTimer = setTimeout(() => {
      startupPruneTimer = null
      runLightweightRetentionPrune('startup')
    }, 45_000)
  }

  function dispose(): void {
    disposed = true
    if (backgroundSyncTimer) clearInterval(backgroundSyncTimer)
    if (startupPruneTimer) clearTimeout(startupPruneTimer)
    backgroundSyncTimer = null
    startupPruneTimer = null
  }

  return {
    triggerBackgroundSync,
    runPostSyncAlertCheck,
    configureBackgroundSyncScheduler,
    scheduleStartupPrune,
    dispose,
    get inFlight() { return backgroundSyncInFlight },
  }
}
