import { asRecord } from '../desktop-settings'
import { getObservedRadar } from '../backend/observed-radar'
import { BrowserWindow, ipcMain } from 'electron'
import { registerProgressIpc } from './progress-ipc'
import { resolveStoredSwarmProvider } from '../backend/swarm-provider'
import { resolveSensitivityThreshold } from '../backend/source-utils'
function sensitivity() {
  const value = (readStoredSettings() as {sources?:{clusterSensitivity?:string}})?.sources?.clusterSensitivity
  return resolveSensitivityThreshold(value === 'sensitive' || value === 'conservative' ? value : 'balanced')
}
import { readStoredSettings, writeStoredSettings } from '../settings-service'
import { runtime } from '../stability/runtime'
import { captureBackendSource, getBackendDebateRun, listBackendAdapterStatuses, listBackendChannelItems, listBackendChannelPreviews, listBackendClusters, listBackendChanges, listBackendDebateRuns, listBackendFeeds, listBackendSnapshots, listBackendSyncStatus, getBackendTopicDetail, readBackendArticle, refreshBackendTopic, runBackendDebate, proxyBackendImage, searchBackendLocal, syncBackendAdapter, syncBackendAll, syncBackendFeeds } from '../backend-service'
import { indexTranslations, refreshPendingIndex } from '../backend/search-index'
import { captureDatabaseCancellation, getDatabase } from '../backend/database'
import { getTopicSpreadTimeline } from '../backend/lifecycle'
import { handleGitHubRequest } from '../backend/github-explorer'
import type { GitHubRequest } from '../../src/contracts/github'
import type { BackendFeedSource } from '../../src/contracts/backend'
import type { NetworkMode, Platform, TopicCategory } from '../../src/contracts/glassnews'
import { clearStoredTranslationCache, executeTranslationBatch, readStoredTranslationCache, writeStoredTranslationCache } from '../translation-service'
import type { MainIpcContext } from './types'
import { emptySourceProbe, probeBackendSources } from '../backend/source-health'
import { sanitizeReclusterOptions, sanitizeSourceProbe } from './r9-inputs'
import { reclusterRecentTopicsWithEmbedding } from '../backend/recluster'
import { extractConnectivitySettings, sanitizeConnectivityRequest, testSourceConnectivity } from '../backend/source-connectivity'
import { isSourceProxyMode } from '../../src/contracts/source-routing'
import { isSyncLeaseInFlight, runExclusiveSync, isAnySyncLeaseInFlight } from '../sync-coordinator'
import { hasRunningSync } from '../backend/sync-engine'

export function registerBackendIpc(ctx: MainIpcContext): void {
  registerProgressIpc(ctx)
  const workspaceUnavailable = () => ctx.isQuitting || ctx.backupRestoreInFlight
  function sourceRoutingFromStored() {
    const snapshot = extractConnectivitySettings(readStoredSettings())
    return { customProxyUrl: snapshot.customProxyUrl, sourceProxyModes: snapshot.sourceProxyModes }
  }
  function ensureWritable(){
    if(ctx.backupRestoreInFlight) throw Error('正在恢复工作台，请稍后重试')
  }
  ipcMain.handle('backend:probe-sources', (_event, request: unknown) => {
    const busy = () => emptySourceProbe('已有同步或重算正在进行中，请稍候重试。')
    if (hasRunningSync()) return busy()
    return runExclusiveSync('full', busy, () => probeBackendSources(sanitizeSourceProbe(request), {
      sourceRouting: sourceRoutingFromStored(), shouldCancel: workspaceUnavailable,
    }))
  })
  ipcMain.handle('backend:test-connectivity', (_event, request: unknown) => {
    const snapshot = extractConnectivitySettings(readStoredSettings())
    const sanitized = sanitizeConnectivityRequest(request)
    // 持久化的代理与单源路由是诊断依据；请求里的临时覆盖仅影响本次体检，不回写设置。
    return testSourceConnectivity(
      { ...sanitized, customProxyUrl: snapshot.customProxyUrl, sourceProxyModes: snapshot.sourceProxyModes },
      snapshot,
    )
  })
  ipcMain.handle('backend:set-source-proxy-mode', async (_event, key: unknown, mode: unknown) => {
    if (typeof key !== 'string' || !key.trim() || key.length > 2048) return { ok: false, error: '无效的源标识' }
    if (!isSourceProxyMode(mode)) return { ok: false, error: '无效的路由模式' }
    const raw = readStoredSettings()
    const root = raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...(raw as Record<string, unknown>) } : {}
    const sources = root.sources && typeof root.sources === 'object' && !Array.isArray(root.sources)
      ? { ...(root.sources as Record<string, unknown>) }
      : {}
    const modes = sources.sourceProxyModes && typeof sources.sourceProxyModes === 'object' && !Array.isArray(sources.sourceProxyModes)
      ? { ...(sources.sourceProxyModes as Record<string, unknown>) }
      : {}
    const normalizedKey = key.trim()
    if (mode === 'auto') delete modes[normalizedKey]
    else modes[normalizedKey] = mode
    sources.sourceProxyModes = modes
    await writeStoredSettings({ ...root, sources })
    return { ok: true, sourceProxyModes: modes }
  })
  ipcMain.handle('backend:recluster-recent', (_event, input: unknown) => {
    ensureWritable()
    const options = sanitizeReclusterOptions(input)
    if (
      ctx.isQuitting || ctx.backgroundSyncInFlight || hasRunningSync() ||
      isSyncLeaseInFlight('full') || isSyncLeaseInFlight('local')
    ) {
      const requested = options.windowHours ?? 72
      const windowHours = Number.isFinite(requested) ? Math.max(1, Math.min(72, Math.floor(requested))) : 72
      return {
        ok: false, windowHours, scannedSources: 0, topicsBefore: 0, topicsAfter: 0,
        mergedTopics: 0, protectedTopics: 0, durationMs: 0, error: '后台同步或本地同步进行中，请稍后重试。',
      }
    }
    return reclusterRecentTopicsWithEmbedding(options)
  })
  ipcMain.handle('backend:clusters', (_event,page) => listBackendClusters(page))

  ipcMain.handle('backend:feeds', () => listBackendFeeds())

  ipcMain.handle('backend:sync-feeds', (_event, urls: unknown, source?: BackendFeedSource) =>
    (ensureWritable(),syncBackendFeeds(
      Array.isArray(urls) ? urls.filter((url): url is string => typeof url === 'string') : [],
      source, sensitivity(), { shouldCancel: workspaceUnavailable, sourceRouting: sourceRoutingFromStored() },
    )),
  )

  ipcMain.handle('backend:capture', (_event, input: unknown) =>
    (ensureWritable(),captureBackendSource(input as Parameters<typeof captureBackendSource>[0])),
  )

  ipcMain.handle('backend:snapshots', (_event, topicId?: string) =>
    listBackendSnapshots(typeof topicId === 'string' ? topicId : undefined),
  )

  ipcMain.handle('backend:changes', (_event, topicId?: unknown) => {
    if (Array.isArray(topicId)) {
      return listBackendChanges(topicId.filter((id): id is string => typeof id === 'string'))
    }
    return listBackendChanges(typeof topicId === 'string' ? topicId : undefined)
  })

  ipcMain.handle('backend:proxy-image', (_event, url: unknown) =>
    proxyBackendImage(typeof url === 'string' ? url : ''),
  )

  ipcMain.handle('backend:github', (_event, request: GitHubRequest) => handleGitHubRequest(request))

  ipcMain.handle('backend:topic-detail', (_event, topicId: unknown) =>
    getBackendTopicDetail(typeof topicId === 'string' ? topicId : ''),
  )

  ipcMain.handle('backend:topic-timeline', (_event, topicId: unknown) =>
    getTopicSpreadTimeline(typeof topicId === 'string' ? topicId : '', getDatabase(), { includeRankSeries: true, exclude: true, domesticOnly: asRecord(asRecord(readStoredSettings()).sources).networkMode !== 'global' }),
  )

  ipcMain.handle('backend:burst-radar', (_event, options: unknown) => {
    const record = options && typeof options === 'object'
      ? (options as { windowHours?: unknown; category?: unknown })
      : {}
    const windowHours = typeof record.windowHours === 'number' && Number.isFinite(record.windowHours)
      ? record.windowHours
      : 24
    const categories: TopicCategory[] = ['all', 'ai', 'hot', 'tech', 'finance', 'society', 'culture', 'sports']
    const category = typeof record.category === 'string' && categories.includes(record.category as TopicCategory)
      ? (record.category as TopicCategory)
      : 'all'
    return getObservedRadar(getDatabase(), readStoredSettings(), { windowHours, category })
  })

  ipcMain.handle('backend:topic-refresh', (_event, payload: unknown) => {
    const record =
      payload && typeof payload === 'object' ? (payload as { topicId?: unknown; urls?: unknown }) : {}
    return refreshBackendTopic(
      typeof record.topicId === 'string' ? record.topicId : '',
      Array.isArray(record.urls)
        ? record.urls.filter((url): url is string => typeof url === 'string')
        : [],
      { shouldCancel: workspaceUnavailable, sourceRouting: sourceRoutingFromStored() },
    )
  })

  ipcMain.handle('backend:debate', (_event, input: Parameters<typeof runBackendDebate>[0]) => {
    ensureWritable()
    const provider=resolveStoredSwarmProvider(readStoredSettings(),input.providerId)
    if(!provider) return {ok:false,error:'模型服务未启用'}
    return runBackendDebate({...input,kind:provider.kind,baseUrl:provider.baseUrl})
  })

  ipcMain.handle('backend:sync-status', () => listBackendSyncStatus())

  ipcMain.handle('backend:debate-runs', (_event, topicId?: unknown) =>
    listBackendDebateRuns(typeof topicId === 'string' ? topicId : undefined),
  )

  ipcMain.handle('backend:debate-run', (_event, runId: unknown) =>
    getBackendDebateRun(typeof runId === 'string' ? runId : ''),
  )

  ipcMain.handle('backend:sync-all', async (_event, options?: unknown) => {
    ensureWritable()
    const request: NonNullable<Parameters<typeof syncBackendAll>[0]> = options && typeof options === 'object'
      ? (options as NonNullable<Parameters<typeof syncBackendAll>[0]>)
      : {}
    const busyNetworkMode =
      request.networkMode === 'global' || request.networkMode === 'cn-direct'
        ? request.networkMode
        : (asRecord(asRecord(readStoredSettings()).sources).networkMode === 'global' ? 'global' : 'cn-direct')
    return runExclusiveSync(
      'full',
      () => ({
        ok: false, networkMode: busyNetworkMode, syncedAt: new Date().toISOString(),
        adapterResults: [], feedResults: [], totalImported: 0, clusters: 0,
        error: '已有同步或重算正在进行中，请稍候重试。',
      }),
      async () => {
        const shouldCancel = captureDatabaseCancellation(workspaceUnavailable)
        const start=Date.now()
        const onSyncProgress = (progress: import('../../src/contracts/backend').BackendSyncProgress) => {
          try {
            for (const win of BrowserWindow.getAllWindows()) {
              if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
                win.webContents.send('backend:sync-progress', progress)
              }
            }
          } catch {
            // 测试或无窗口环境下静默跳过进度广播
          }
        }
        const result = await syncBackendAll({
          ...request, bypassCooldown: request.bypassCooldown === true,
          sourceRouting: sourceRoutingFromStored(), shouldCancel, onSyncProgress,
        })
        if (result.ok) runtime.lastSync=Date.now()
        runtime.lastSyncMs=Date.now()-start
        if (shouldCancel()) return result
        try {
          refreshPendingIndex()
        } catch (error) {
          ctx.logger?.warn('manual sync search index rebuild failed', error)
        }
        ctx.runPostSyncAlertCheck(readStoredSettings())
        return result
      },
    )
  })

  ipcMain.handle('backend:sync-adapter', async (_event, adapterId: unknown) => {
    ensureWritable()
    const shouldCancel = captureDatabaseCancellation(workspaceUnavailable)
    const result = await syncBackendAdapter((typeof adapterId === 'string' ? adapterId : 'cls') as Platform, {
      bypassCooldown: true, sensitivity: sensitivity(), shouldCancel,
      sourceRouting: sourceRoutingFromStored(),
    })
    if (shouldCancel()) return result
    try {
      refreshPendingIndex()
    } catch (error) {
      ctx.logger?.warn('adapter sync search index rebuild failed', error)
    }
    return result
  })

  ipcMain.handle('backend:adapter-statuses', (_event, networkMode?: unknown) =>
    listBackendAdapterStatuses(
      networkMode === 'cn-direct' || networkMode === 'global'
        ? (networkMode as NetworkMode)
        : undefined,
    ),
  )

  ipcMain.handle('backend:channel-items', (_event, query?: unknown) =>
    listBackendChannelItems(
      query && typeof query === 'object'
        ? (query as Parameters<typeof listBackendChannelItems>[0])
        : {},
    ),
  )

  ipcMain.handle('backend:channel-previews', (_event, query?: unknown) =>
    listBackendChannelPreviews(
      query && typeof query === 'object'
        ? (query as Parameters<typeof listBackendChannelPreviews>[0])
        : { channels: [] },
    ),
  )

  ipcMain.handle('backend:read-article', async (_event, input: unknown) => {
    const shouldCancel = captureDatabaseCancellation(workspaceUnavailable)
    const request = input && typeof input === 'object'
      ? (input as Parameters<typeof readBackendArticle>[0])
      : { url: '' }
    return readBackendArticle(request, { shouldCancel })
  })

  ipcMain.handle('backend:search-local', (_event, query: unknown) =>
    searchBackendLocal(
      query && typeof query === 'object'
        ? (query as Parameters<typeof searchBackendLocal>[0])
        : { query: typeof query === 'string' ? query : '' },
    ),
  )

  ipcMain.handle('translation:cache-get', () => readStoredTranslationCache())

  ipcMain.handle('translation:cache-save', async (_event, payload: unknown) => {
    await writeStoredTranslationCache(payload)
    indexTranslations()
    return true
  })

  ipcMain.handle('translation:cache-clear', async () => {
    await clearStoredTranslationCache()
    indexTranslations()
    return true
  })

  ipcMain.handle('translation:translate-batch', (_event, payload: unknown) =>
    executeTranslationBatch(payload),
  )
}
