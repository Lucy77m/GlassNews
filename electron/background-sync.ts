import { showRuleNotification } from './backend/rule-notifications'
import { app, BrowserWindow } from 'electron'
import { showDesktopNotice } from './desktop-notice'
import { readStoredSettings, readFeedSyncSecret, writeStoredSettings } from './settings-service'
import { join } from 'node:path'
import { AUTO_BACKUP_DIR_NAME, createAutoBackupRunner } from './auto-backup-service'
import { buildFullWorkspaceBackup } from './backup-export'
import { isPortableBuild } from './release-config'
import { runScheduleTick } from './schedule-runtime'
import { listBackendClusters, syncBackendAll } from './backend-service'
import { cacheArticlesOfflineBatch, DEFAULT_OFFLINE_MEDIA_LIMIT_MB } from './backend/offline-media'
import { getDailyBriefing } from './backend/briefing'
import { evaluatePostSyncAlerts, type AlertEvaluationSettings } from './backend/alerts'
import { refreshPendingIndex } from './backend/search-index'
import { captureDatabaseCancellation } from './backend/database'
import { type MainLogger } from './logger'
import { paused, runtime } from './stability/runtime'
import { recordEvent } from './backend/health-snapshot'
import { getDatabase } from './backend/database'
import { pruneExpiredData } from './backend/storage-maintenance'
import { asRecord } from './desktop-settings'
import { evaluateAutomationRules } from './backend/rule-engine'
import { dispatchWebhookEvents, type WebhookDispatchEvent } from './backend/webhook-dispatcher'
import { isExportDeepLinkEnabled } from './deep-link-format'
import { sanitizeAutomationSettings } from '../src/contracts/automation-settings'
import { buildSyncAllOptionsFromSettings } from '../src/contracts/sync-options'
export { buildSyncAllOptionsFromSettings } from '../src/contracts/sync-options'
import { mainT } from './i18n-main'
import { runExclusiveSync } from './sync-coordinator'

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
    domesticOnly: sources.networkMode !== 'global',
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

function automaticDays(settings: unknown) {
  const auto = asRecord(asRecord(asRecord(settings).maintenance).autoRetention)
  const days = auto.keepDays
  return auto.enabled === true && typeof days === 'number' && Number.isInteger(days) && days >= 1 && days <= 3650 ? days : 0
}

export function createBackgroundSync(ctx: BackgroundSyncContext) {
  let backgroundSyncTimer: ReturnType<typeof setInterval> | null = null
  let scheduleSlotTimer: ReturnType<typeof setInterval> | null = null
  let startupPruneTimer: ReturnType<typeof setTimeout> | null = null
  let backgroundSyncInFlight = false
  let disposed = false
  const workspaceUnavailable = () => disposed || ctx.isQuitting || ctx.backupRestoreInFlight || paused()
  const runAutoBackup = createAutoBackupRunner({
    readSettings: readStoredSettings,
    writeSettings: writeStoredSettings,
    dir: join(app.getPath('userData'), AUTO_BACKUP_DIR_NAME),
    buildBackup: () => buildFullWorkspaceBackup(),
    isPortable: isPortableBuild(),
    isTest: Boolean(process.env.VITEST) || process.env.NODE_ENV === 'test',
    onLastRunWriteError: () => ctx.logger?.warn('automatic workspace backup lastRunAt write failed'),
  })

  async function runDueAutoBackup(): Promise<void> {
    if (workspaceUnavailable()) return
    try {
      const result = await runAutoBackup()
      if (result.ran) {
        ctx.logger?.info('automatic workspace backup completed', { pruned: result.pruned.length, skippedDocs: result.skippedDocs ?? 0 })
      } else if (result.error) {
        ctx.logger?.warn('automatic workspace backup not written, older copies kept', { reason: result.error })
      }
    } catch (error) {
      ctx.logger?.warn('automatic workspace backup failed', error)
    }
  }

  function runLightweightRetentionPrune(reason: string): void {
    if (workspaceUnavailable()) return
    try {
      const retentionDays = automaticDays(readStoredSettings())
      if (retentionDays <= 0) return
      const result = pruneExpiredData(retentionDays, { compact: false })
      recordEvent(getDatabase(),'retention-run')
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
      if (asRecord(asRecord(rawSettings).desktop).lowLoadMode !== true && outcome.generatedBriefingDateKey && evalSettings.briefing.autoOfflineOnGenerate) {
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
          }).catch((error) => {
            ctx.logger?.warn('post-sync offline article cache failed', error)
          })
        }
      }
      if (outcome.batch) {
        if (ctx.mainWindow && !ctx.mainWindow.isDestroyed() && !ctx.mainWindow.webContents.isDestroyed()) {
          ctx.mainWindow.webContents.send('alerts:batch', outcome.batch)
        }
        if (outcome.shouldNotifyDesktop) {
          showDesktopNotice({
            title: outcome.batch.summaryTitle,
            body: outcome.batch.summaryBody,
            category: 'alert-batch',
            settings: rawSettings,
          })
        }
      }
      void runAutomationAfterSync(rawSettings, evalSettings, outcome)
    } catch (error) {
      ctx.logger?.warn('post-sync alert evaluation failed', error)
    }
  }

  async function runAutomationAfterSync(
    rawSettings: unknown,
    evalSettings: AlertEvaluationSettings,
    outcome: Awaited<ReturnType<typeof evaluatePostSyncAlerts>>,
  ): Promise<void> {
    if (workspaceUnavailable()) return
    try {
      const automation = sanitizeAutomationSettings(asRecord(rawSettings).automation)
      if (automation.rules.length === 0 && automation.webhooks.length === 0) return
      const events: WebhookDispatchEvent[] = []
      if (automation.rules.length > 0) {
        const clusters = listBackendClusters()
        const evaluation = evaluateAutomationRules(clusters, automation.rules)
        for (const hit of evaluation.webhookHits) {
          for (const channelId of hit.channelIds) {
            events.push({
              eventKind: 'rule_match',
              dedupeKey: `${hit.dedupeBase}:${channelId}`,
              title: hit.title,
              summary: hit.summary,
              items: hit.items,
              topicId: hit.topicId,
              channelIds: [channelId],
            })
          }
        }
        if (evaluation.autoOfflineUrls.length > 0) {
          const storage = asRecord(asRecord(rawSettings).storage)
          const limitMb =
            typeof storage.offlineMediaLimitMb === 'number' && Number.isFinite(storage.offlineMediaLimitMb)
              ? storage.offlineMediaLimitMb
              : DEFAULT_OFFLINE_MEDIA_LIMIT_MB
          void cacheArticlesOfflineBatch(
            evaluation.autoOfflineUrls.map((url) => ({ url })),
            { limitMb, shouldCancel: workspaceUnavailable },
          ).catch((error) => {
            ctx.logger?.warn('rule auto-offline article cache failed', error)
          })
        }
        showRuleNotification(evaluation.desktopNotifications, evalSettings.reminders)
      }
      if (outcome.generatedBriefingDateKey) {
        const briefing = getDailyBriefing(outcome.generatedBriefingDateKey)
        if (briefing) {
          events.push({
            eventKind: 'daily_briefing',
            dedupeKey: `briefing:${briefing.dateKey}:${briefing.generatedAt}`,
            title: `${mainT('notify.briefingTitle', rawSettings)} · ${briefing.dateKey}`,
            summary: briefing.leadSummary,
            items: briefing.topTopics.slice(0, 8).map((topic) => ({
              title: topic.headline,
              url: topic.leadUrl,
              sourceLabel: topic.sourceLabels.join(' / '),
              heatIndex: topic.heatIndex,
            })),
          })
        }
      }
      if (outcome.batch) {
        for (const item of outcome.batch.items) {
          if (item.kind === 'watched-topic') {
            events.push({
              eventKind: 'watched_topic',
              dedupeKey: `watched:${item.id}`,
              title: item.title,
              summary: item.subtitle,
              items: [{ title: item.title, summary: item.subtitle }],
            })
          } else if (item.kind === 'github-release') {
            events.push({
              eventKind: 'github_release',
              dedupeKey: `release:${item.id}`,
              title: item.title,
              summary: item.subtitle,
              items: [{ title: item.title, url: item.targetUrl, summary: item.subtitle }],
            })
          }
        }
      }
      if (events.length > 0 && automation.webhooks.length > 0) {
        await dispatchWebhookEvents(automation.webhooks, events, {
          includeDeepLink: isExportDeepLinkEnabled(evalSettings),
          globalSettings: {
            quietHoursEnabled: evalSettings.reminders.quietHoursEnabled,
            quietHoursStart: evalSettings.reminders.quietHoursStart,
            quietHoursEnd: evalSettings.reminders.quietHoursEnd,
            mutedUntil: evalSettings.reminders.mutedUntil,
          },
        })
      }
    } catch (error) {
      ctx.logger?.warn('post-sync automation pipeline failed', error)
    }
  }

  async function triggerBackgroundSync(trigger: 'interval' | 'tray'): Promise<void> {
    if (backgroundSyncInFlight || workspaceUnavailable()) return
    await runExclusiveSync('full', () => undefined, async () => {
      const start = Date.now()
      const shouldCancel = captureDatabaseCancellation(workspaceUnavailable)
      backgroundSyncInFlight = true
      try {
        const rawSettings = readStoredSettings()
        const options = buildSyncAllOptionsFromSettings(rawSettings)
        const result = await syncBackendAll({
          ...options,
          bypassCooldown: trigger === 'tray',
          shouldCancel,
          feedSyncSecretLookup: (accountId) => readFeedSyncSecret(accountId),
        })
        if (shouldCancel()) return
        ctx.logger?.info('background sync completed', {
          trigger,
          totalImported: result.totalImported,
          clusters: result.clusters,
        })
        if (result.ok) runtime.lastSync = Date.now()
        runtime.lastSyncMs = Date.now()-start
        runLightweightRetentionPrune('post-sync')
        try {
          refreshPendingIndex()
        } catch (error) {
          ctx.logger?.warn('post-sync search index rebuild failed', error)
        }
        runPostSyncAlertCheck(rawSettings)
        void runScheduleTick(new Date()).catch((error) => {
          ctx.logger?.warn('schedule slot tick failed', error)
        })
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
    })
  }

  function configureBackgroundSyncScheduler(rawSettings: unknown): void {
    if (backgroundSyncTimer) {
      clearInterval(backgroundSyncTimer)
      backgroundSyncTimer = null
    }
    if (scheduleSlotTimer) {
      clearInterval(scheduleSlotTimer)
      scheduleSlotTimer = null
    }
    if (disposed || ctx.isQuitting) return
    void runDueAutoBackup()
    scheduleSlotTimer = setInterval(() => {
      if (workspaceUnavailable()) return
      void runScheduleTick(new Date()).catch((error) => {
        ctx.logger?.warn('schedule slot tick failed', error)
      })
      void runDueAutoBackup()
    }, 60_000)
    const intervalMinutes = readRefreshIntervalMin(rawSettings)
    if (intervalMinutes <= 0) return
    backgroundSyncTimer = setInterval(() => {
      void triggerBackgroundSync('interval')
    }, intervalMinutes * 60_000)
  }

  function scheduleStartupPrune(settings: unknown): void {
    if (automaticDays(settings) <= 0 || disposed || ctx.isQuitting) return
    startupPruneTimer = setTimeout(() => {
      startupPruneTimer = null
      runLightweightRetentionPrune('startup')
    }, 45_000)
  }

  function dispose(): void {
    disposed = true
    if (backgroundSyncTimer) clearInterval(backgroundSyncTimer)
    if (scheduleSlotTimer) clearInterval(scheduleSlotTimer)
    if (startupPruneTimer) clearTimeout(startupPruneTimer)
    backgroundSyncTimer = null
    scheduleSlotTimer = null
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
