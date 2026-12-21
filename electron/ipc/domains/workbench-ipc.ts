import {hasActiveInterview} from '../swarm-ipc'
import { flushWindow } from '../../flush-window'
import { hasRunningSync } from '../../backend/sync-engine'
import { isAnySyncLeaseInFlight } from '../../sync-coordinator'
import { resolveLegacyTopics,migrateLegacyTopics } from '../../backend/topic-identity'
import {readBackendWorkspace} from '../../backend/topic-store'
import {writeStoredWorkspace} from '../../workspace-service'
import { getDatabase } from '../../backend/database'
import { ipcMain } from 'electron'
import { readStoredSettings, resolveWindowThemeColors } from '../../settings-service'
import { applyBackendProxyConfig } from '../../backend/net-client'
import { cacheArticleOffline, cacheArticlesOfflineBatch, clearOfflineMedia, DEFAULT_OFFLINE_MEDIA_LIMIT_MB, getOfflineMediaStats, unpinArticleOffline } from '../../backend/offline-media'
import type { VaultExportRequest } from '../../../src/contracts/r8'
import { exportMarkdownToVault, pickVaultDirectoryWithDialog, saveMarkdownWithDialog, type VaultExportConfig } from '../../vault-export-service'
import { isExportDeepLinkEnabled } from '../../deep-link-format'
import { generateDailyBriefing, getDailyBriefing, listDailyBriefings } from '../../backend/briefing'
import { clearAllAlerts, dismissAlertItem, listRecentAlerts } from '../../backend/alerts'
import { getSearchIndexStats, querySearchIndex, rebuildSearchIndex } from '../../backend/search-index'
import { exportBackupWithDialog, importBackupWithDialog } from '../../backup-service'
import { applyUpdaterProxyConfig } from '../../updater-service'
import { runtime } from '../../stability/runtime'
import { getStorageStats, pruneExpiredData } from '../../backend/storage-maintenance'
import { asRecord, applyLoginItemFromSettings } from '../../desktop-settings'
import { extractAlertEvaluationSettings, readStorageSettingsFields } from '../../background-sync'
import type { MainIpcContext } from '../types'

export function registerR8WorkbenchIpc(ctx: MainIpcContext): void {
  const shouldCancel = () => ctx.isQuitting || ctx.backupRestoreInFlight
  const resolveOfflineMediaLimitMb = (): number => {
    const settings = asRecord(readStoredSettings())
    const value = Number(asRecord(settings.storage).offlineMediaLimitMb)
    return Number.isFinite(value) && value > 0 ? value : DEFAULT_OFFLINE_MEDIA_LIMIT_MB
  }
  ipcMain.handle('storage:stats', () => ({...getStorageStats(),
    pendingDocs:Number(getDatabase().prepare('SELECT count(*) AS n FROM index_pending').get()?.n),
    conflicts:resolveLegacyTopics(readBackendWorkspace()).conflicts}))
  ipcMain.handle('storage:resolve-topic',async(_event,legacy:string,topic:string)=>{
    if(ctx.backupRestoreInFlight) throw Error('恢复中')
    await flushWindow(ctx.mainWindow)
    writeStoredWorkspace(migrateLegacyTopics(readBackendWorkspace(),{legacy,topic}))
    ctx.mainWindow?.reload()
  })

  ipcMain.handle('storage:prune-now', (_event, retentionDaysOverride?: unknown) => {
    if (runtime.safe) throw Error('safe-mode')
    if(ctx.backupRestoreInFlight) throw Error('恢复中')
    const configured = readStorageSettingsFields(readStoredSettings()).retentionDays
    const retentionDays =
      typeof retentionDaysOverride === 'number' && Number.isFinite(retentionDaysOverride)
        ? retentionDaysOverride
        : configured
    const prune = pruneExpiredData(retentionDays, { compact: true })
    const stats = getStorageStats()
    return { prune, stats }
  })

  ipcMain.handle('offline:cache-article', (_event, input: unknown) =>
    cacheArticleOffline(
      input && typeof input === 'object'
        ? (input as Parameters<typeof cacheArticleOffline>[0])
        : { url: '' },
      { limitMb: resolveOfflineMediaLimitMb(), shouldCancel },
    ),
  )

  ipcMain.handle('offline:cache-batch', (_event, inputs: unknown) =>
    cacheArticlesOfflineBatch(
      Array.isArray(inputs)
        ? (inputs.filter((item) => item && typeof item === 'object') as Parameters<
            typeof cacheArticlesOfflineBatch
          >[0])
        : [],
      { limitMb: resolveOfflineMediaLimitMb(), shouldCancel },
    ),
  )

  ipcMain.handle('offline:unpin-article', (_event, articleUrl: unknown) =>
    unpinArticleOffline(typeof articleUrl === 'string' ? articleUrl : ''),
  )

  ipcMain.handle('offline:media-stats', () =>
    getOfflineMediaStats(resolveOfflineMediaLimitMb()),
  )

  ipcMain.handle('offline:clear-media', () => {
    const cleared = clearOfflineMedia()
    const stats = getOfflineMediaStats(resolveOfflineMediaLimitMb())
    return { ...cleared, stats }
  })

  ipcMain.handle('vault:pick-directory', () =>
    pickVaultDirectoryWithDialog(ctx.mainWindow ?? undefined),
  )

  ipcMain.handle('vault:export-markdown', (_event, request: unknown) => {
    const stored = readStoredSettings() as { vault?: Partial<VaultExportConfig> } | null
    const storedVault = stored && typeof stored === 'object' ? stored.vault : undefined
    const vaultConfig: VaultExportConfig = {
      directory: '',
      layout: 'subfolders',
      articlesDir: 'Articles',
      briefingsDir: 'Briefings',
      topicsDir: 'Topics',
      conflictPolicy: 'update-owned',
      includeBodyInExport: false,
      includeTranslationInExport: false,
      ...(storedVault ?? {}),
      includeDeepLink: isExportDeepLinkEnabled(stored) && storedVault?.includeDeepLink !== false,
    }
    if (!request || typeof request !== 'object') {
      return { ok: false, error: '导出参数无效' }
    }
    return exportMarkdownToVault(request as VaultExportRequest, vaultConfig)
  })

  ipcMain.handle('vault:save-as-markdown', (_event, request: unknown) => {
    if (!request || typeof request !== 'object') {
      return { ok: false, error: '导出参数无效' }
    }
    const payload = request as { title?: string; markdown?: string; suggestedFilename?: string }
    return saveMarkdownWithDialog(
      {
        title: typeof payload.title === 'string' ? payload.title : 'glassnews-note',
        markdown: typeof payload.markdown === 'string' ? payload.markdown : '',
        suggestedFilename:
          typeof payload.suggestedFilename === 'string' ? payload.suggestedFilename : undefined,
      },
      ctx.mainWindow ?? undefined,
    )
  })

  ipcMain.handle('briefing:get', (_event, dateKey: unknown) =>
    getDailyBriefing(typeof dateKey === 'string' ? dateKey : undefined),
  )

  ipcMain.handle('briefing:list', (_event, limit: unknown) =>
    listDailyBriefings(typeof limit === 'number' ? limit : 14),
  )

  ipcMain.handle('briefing:generate', (_event, options: unknown) => {
    if (shouldCancel()) throw Error('工作台正在恢复或关闭，请稍后生成简报。')
    const evalSettings = extractAlertEvaluationSettings(readStoredSettings())
    const payload = options && typeof options === 'object' ? (options as import('../../../src/contracts/r8').DailyBriefingQuery) : {}
    const generated = generateDailyBriefing({
      dateKey: typeof payload.dateKey === 'string' ? payload.dateKey : undefined,
      sinceAt: typeof payload.sinceAt === 'string' ? payload.sinceAt : undefined,
      category: payload.category,
      includeBroadAi: payload.includeBroadAi === true,
      topicIds: payload.topicIds,
      maxTopics: evalSettings.briefing.maxTopics,
      boostKeywords: evalSettings.boostKeywords,
      domesticOnly: evalSettings.domesticOnly,
    })
    if (!generated.previewRef && evalSettings.briefing.autoOfflineOnGenerate) {
      const leadInputs = generated.topTopics
        .filter((t) => /^https?:\/\//i.test(t.leadUrl))
        .slice(0, 6)
        .map((t) => ({ url: t.leadUrl, title: t.headline }))
      if (leadInputs.length > 0) {
        void cacheArticlesOfflineBatch(leadInputs, {
          briefingDate: generated.dateKey, limitMb: resolveOfflineMediaLimitMb(), shouldCancel,
        }).catch((error) => {
          ctx.logger?.warn('briefing offline article cache failed', error)
        })
      }
    }
    return generated
  })

  ipcMain.handle('alerts:list', () => listRecentAlerts())

  ipcMain.handle('alerts:dismiss', (_event, id: unknown) =>
    dismissAlertItem(typeof id === 'string' ? id : ''),
  )

  ipcMain.handle('alerts:clear', () => {
    clearAllAlerts()
    return true
  })

  ipcMain.handle('search:query', (_event, input: unknown) => {
    const payload = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
    return querySearchIndex({
      query: typeof payload.query === 'string' ? payload.query : '',
      scope: typeof payload.scope === 'string' ? (payload.scope as Parameters<typeof querySearchIndex>[0]['scope']) : undefined,
      timeRange: typeof payload.timeRange === 'string' ? (payload.timeRange as Parameters<typeof querySearchIndex>[0]['timeRange']) : undefined,
      limit: typeof payload.limit === 'number' ? payload.limit : undefined,
    })
  })

  ipcMain.handle('search:stats', () => getSearchIndexStats())

  ipcMain.handle('search:rebuild', () => rebuildSearchIndex())

  ipcMain.handle('backup:export-file', async () => { await flushWindow(ctx.mainWindow); return exportBackupWithDialog(ctx.mainWindow ?? undefined) })

  ipcMain.handle('backup:import-file', async () => {
    if(hasActiveInterview()) return {ok:false,error:"请等待访谈结束后恢复"}
    if (ctx.backupRestoreInFlight || ctx.backgroundSyncInFlight || hasRunningSync() || isAnySyncLeaseInFlight()) {
      return {
        ok: false,
        error: '后台正在同步热点数据，请稍候片刻再恢复备份',
      }
    }
    ctx.backupRestoreInFlight = true
    try {
      const result = await importBackupWithDialog(ctx.mainWindow ?? undefined, async () => {
        await flushWindow(ctx.mainWindow)
        if (getDatabase().prepare("SELECT id FROM debate_runs WHERE status='running' UNION ALL SELECT id FROM swarm_runs WHERE status='running' LIMIT 1").get())
          throw Error('请等待研判结束或主动中止推演后再恢复')
      })
      if (result.ok) {
        const nextSettings = readStoredSettings()
        ctx.syncDesktopBehaviorFlags(nextSettings)
        applyLoginItemFromSettings(nextSettings, ctx.logger)
        ctx.configureBackgroundSyncScheduler(nextSettings)

        const nextRoot = asRecord(nextSettings)
        const nextSources = asRecord(nextRoot.sources)
        const nextProxy =
          typeof nextSources.customProxyUrl === 'string' ? nextSources.customProxyUrl : ''
        await applyBackendProxyConfig(nextProxy)
        await ctx.readerWebController.applyProxy(nextProxy)
        await applyUpdaterProxyConfig(nextProxy)

        const nextShortcuts = asRecord(nextRoot.shortcuts)
        if (typeof nextShortcuts.globalCapture === 'string' && nextShortcuts.globalCapture.trim()) {
          ctx.registerCaptureShortcut(nextShortcuts.globalCapture.trim())
        }

        if (ctx.mainWindow && !ctx.mainWindow.isDestroyed()) {
          const { canvas } = resolveWindowThemeColors(nextSettings)
          ctx.mainWindow.setBackgroundColor(canvas)
          ctx.captureWindow?.destroy()
          ctx.mainWindow.reload()
        }
      }
      return result
    } finally {
      ctx.backupRestoreInFlight = false
    }
  })
}
