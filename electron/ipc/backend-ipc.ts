import { ipcMain } from 'electron'
import { resolveStoredSwarmProvider } from '../backend/swarm-provider'
import { resolveSensitivityThreshold } from '../backend/source-utils'
function sensitivity() {
  const value = (readStoredSettings() as {sources?:{clusterSensitivity?:string}})?.sources?.clusterSensitivity
  return resolveSensitivityThreshold(value === 'sensitive' || value === 'conservative' ? value : 'balanced')
}
import { readStoredSettings } from '../settings-service'
import { captureBackendSource, getBackendDebateRun, listBackendAdapterStatuses, listBackendChannelItems, listBackendChannelPreviews, listBackendClusters, listBackendChanges, listBackendDebateRuns, listBackendFeeds, listBackendSnapshots, listBackendSyncStatus, getBackendTopicDetail, readBackendArticle, refreshBackendTopic, runBackendDebate, proxyBackendImage, searchBackendLocal, syncBackendAdapter, syncBackendAll, syncBackendFeeds } from '../backend-service'
import { indexTranslations, refreshPendingIndex, upsertSearchDoc } from '../backend/search-index'
import { captureDatabaseCancellation } from '../backend/database'
import { handleGitHubRequest } from '../backend/github-explorer'
import type { GitHubRequest } from '../../src/contracts/github'
import type { BackendFeedSource } from '../../src/contracts/backend'
import type { NetworkMode, Platform } from '../../src/contracts/glassnews'
import { clearStoredTranslationCache, executeTranslationBatch, readStoredTranslationCache, writeStoredTranslationCache } from '../translation-service'
import type { MainIpcContext } from './types'
import { probeBackendSources } from '../backend/source-health'
import { sanitizeReclusterOptions, sanitizeSourceProbe } from './r9-inputs'
import { reclusterRecentTopics } from '../backend/recluster'

export function registerBackendIpc(ctx: MainIpcContext): void {
  const workspaceUnavailable = () => ctx.isQuitting || ctx.backupRestoreInFlight
  function ensureWritable(){
    if(ctx.backupRestoreInFlight) throw Error('正在恢复工作台，请稍后重试')
  }
  ipcMain.handle('backend:probe-sources', (_event, request: unknown) => probeBackendSources(sanitizeSourceProbe(request)))
  ipcMain.handle('backend:recluster-recent', (_event, input: unknown) => reclusterRecentTopics(sanitizeReclusterOptions(input)))
  ipcMain.handle('backend:clusters', (_event,page) => listBackendClusters(page))

  ipcMain.handle('backend:feeds', () => listBackendFeeds())

  ipcMain.handle('backend:sync-feeds', (_event, urls: unknown, source?: BackendFeedSource) =>
    (ensureWritable(),syncBackendFeeds(
      Array.isArray(urls) ? urls.filter((url): url is string => typeof url === 'string') : [],
      source, sensitivity(), { shouldCancel: workspaceUnavailable },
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

  ipcMain.handle('backend:topic-refresh', (_event, payload: unknown) => {
    const record =
      payload && typeof payload === 'object' ? (payload as { topicId?: unknown; urls?: unknown }) : {}
    return refreshBackendTopic(
      typeof record.topicId === 'string' ? record.topicId : '',
      Array.isArray(record.urls)
        ? record.urls.filter((url): url is string => typeof url === 'string')
        : [],
      { shouldCancel: workspaceUnavailable },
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
    const shouldCancel = captureDatabaseCancellation(workspaceUnavailable)
    const request = options && typeof options === 'object' ? (options as Parameters<typeof syncBackendAll>[0]) : {}
    const result = await syncBackendAll({ ...request, shouldCancel })
    if (shouldCancel()) return result
    try {
      refreshPendingIndex()
    } catch (error) {
      ctx.logger?.warn('manual sync search index rebuild failed', error)
    }
    ctx.runPostSyncAlertCheck(readStoredSettings())
    return result
  })

  ipcMain.handle('backend:sync-adapter', async (_event, adapterId: unknown) => {
    ensureWritable()
    const shouldCancel = captureDatabaseCancellation(workspaceUnavailable)
    const result = await syncBackendAdapter((typeof adapterId === 'string' ? adapterId : 'cls') as Platform, {
      bypassCooldown: true, sensitivity: sensitivity(), shouldCancel,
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
    const doc = await readBackendArticle(request, { shouldCancel })
    if (!request.cacheOnly && doc.status === 'ok' && doc.urlHash && !shouldCancel()) {
      try {
        upsertSearchDoc({
          docId: `article:${doc.urlHash}`,
          kind: 'article',
          entityId: doc.urlHash,
          title: doc.title || doc.url,
          body: doc.plainText || doc.fallbackExcerpt || '',
          tags: doc.siteName || '',
          sourceLabel: doc.siteName || undefined,
          url: doc.url,
          publishedAt: doc.publishedAt || doc.fetchedAt,
          updatedAt: doc.fetchedAt,
        })
      } catch {
        // ignore incremental search index errors
      }
    }
    return doc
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
