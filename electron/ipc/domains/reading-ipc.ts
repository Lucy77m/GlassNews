import { ipcMain } from 'electron'
import type {
  BroadsheetTtsSettings,
  CopilotAskInput,
  R20Bridge,
  SearchKeyProvider,
  SearchProviderSettings,
  SearchWatchFeedInput,
  TtsKeyScope,
  TtsSynthesizeRequest,
  TtsTestRequest,
  WebWatchSourceInput,
} from '../../../src/contracts/r20'
import { captureDatabaseCancellation, getDatabase } from '../../backend/database'
import {
  createWebWatchSource,
  deleteWebWatchSource,
  inferWebWatchSelectors,
  listWebWatchSources,
  previewWebWatchPage,
  syncWebWatchSource,
  testWebWatchSelectors,
  updateWebWatchSource,
} from '../../backend/web-watch-engine'
import {
  createSearchWatchFeed,
  deleteSearchWatchFeed,
  listSearchWatchFeeds,
  syncSearchWatchFeed,
  updateSearchWatchFeed,
} from '../../backend/search-watch-engine'
import { abortCopilotRun, askGroundedCopilot, askLocalCopilotInSlices } from '../../backend/copilot-runner'
import {
  deleteCopilotSession,
  listCopilotMessages,
  listCopilotSessions,
} from '../../backend/copilot-store'
import { getTopicCoverage } from '../../backend/library-qa'
import { synthesizeSpeech, testTtsConnection } from '../../backend/tts-service'
import { asRecord } from '../../desktop-settings'
import {
  SEARCH_KEY_PROVIDERS,
  TTS_KEY_SCOPES,
  deleteSearchApiKey,
  deleteTtsApiKey,
  maskApiKey,
  readDecryptedCredential,
  readSearchApiKey,
  readStoredSettings,
  readTtsApiKey,
  saveSearchApiKey,
  saveTtsApiKey,
  type SearchKeyProviderId,
  type TtsKeyScopeId,
} from '../../settings-service'
import type { SourceProxyMode } from '../../../src/contracts/source-routing'
import type { MainIpcContext } from '../types'

function bounded(value: unknown, maxLen = 240): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLen) : ''
}

function readRouting(): { customProxyUrl?: string; sourceProxyModes?: Record<string, SourceProxyMode> } {
  const stored = asRecord(readStoredSettings())
  const sources = asRecord(stored.sources)
  const rawModes = asRecord(sources.sourceProxyModes)
  const modes: Record<string, SourceProxyMode> = {}
  for (const [key, value] of Object.entries(rawModes)) {
    if (value === 'auto' || value === 'direct' || value === 'proxy') modes[key] = value
  }
  return {
    ...(typeof sources.customProxyUrl === 'string' && sources.customProxyUrl.trim()
      ? { customProxyUrl: sources.customProxyUrl.trim() }
      : {}),
    sourceProxyModes: modes,
  }
}

import { runtime } from '../../stability/runtime'
function ensureAvailable() {
  if (runtime.safe || runtime.suspended) throw Error('stability-paused')
}
function readTtsSettings(): BroadsheetTtsSettings {
  const stored = asRecord(readStoredSettings())
  const reading = asRecord(stored.reading)
  return asRecord(reading.tts) as BroadsheetTtsSettings
}

function readSearchProviders(): SearchProviderSettings {
  const stored = asRecord(readStoredSettings())
  const sources = asRecord(stored.sources)
  return asRecord(sources.searchProviders) as SearchProviderSettings
}

function isSearchKeyProvider(value: unknown): value is SearchKeyProvider {
  return typeof value === 'string' && (SEARCH_KEY_PROVIDERS as readonly string[]).includes(value)
}

function isTtsScope(value: unknown): value is TtsKeyScope {
  return typeof value === 'string' && (TTS_KEY_SCOPES as readonly string[]).includes(value)
}

export function registerR20ExperienceIpc(ctx: MainIpcContext): void {
  // ------------------------- Visual Web Watch -------------------------
  ipcMain.handle('r20:web-watch-list', () => listWebWatchSources(getDatabase()))

  ipcMain.handle('r20:web-watch-create', (_event, input: unknown) =>
    createWebWatchSource(getDatabase(), (input ?? {}) as WebWatchSourceInput),
  )

  ipcMain.handle('r20:web-watch-update', (_event, id: unknown, patch: unknown) =>
    updateWebWatchSource(getDatabase(), bounded(id, 120), (patch ?? {}) as Partial<WebWatchSourceInput>),
  )

  ipcMain.handle('r20:web-watch-delete', (_event, id: unknown) =>
    deleteWebWatchSource(getDatabase(), bounded(id, 120)),
  )

  ipcMain.handle('r20:web-watch-preview', (_event, pageUrl: unknown) => {
    ensureAvailable()
    return previewWebWatchPage(bounded(pageUrl, 512))
  })

  ipcMain.handle('r20:web-watch-test', (_event, input: unknown) => {
    ensureAvailable()
    const rec = asRecord(input)
    return testWebWatchSelectors({
      pageUrl: bounded(rec.pageUrl, 512),
      itemSelector: bounded(rec.itemSelector, 240),
      titleSelector: bounded(rec.titleSelector, 240),
      linkSelector: bounded(rec.linkSelector, 240),
      summarySelector: bounded(rec.summarySelector, 240),
      dateSelector: bounded(rec.dateSelector, 240),
    })
  })

  ipcMain.handle('r20:web-watch-infer', (_event, input: unknown) => {
    ensureAvailable()
    const rec = asRecord(input)
    const paths = Array.isArray(rec.pointPaths)
      ? rec.pointPaths.filter((p): p is string => typeof p === 'string').map((p) => p.trim().slice(0, 240)).slice(0, 2)
      : []
    return inferWebWatchSelectors({ pageUrl: bounded(rec.pageUrl, 512), pointPaths: paths })
  })

  ipcMain.handle('r20:web-watch-sync', (_event, id: unknown) => {
    ensureAvailable()
    return syncWebWatchSource(getDatabase(), bounded(id, 120), { now: new Date(), sourceRouting: readRouting() })
  })

  // ------------------------- Topic Search Watch -------------------------
  ipcMain.handle('r20:search-watch-list', () => listSearchWatchFeeds(getDatabase()))

  ipcMain.handle('r20:search-watch-create', (_event, input: unknown) =>
    createSearchWatchFeed(getDatabase(), (input ?? {}) as SearchWatchFeedInput),
  )

  ipcMain.handle('r20:search-watch-update', (_event, id: unknown, patch: unknown) =>
    updateSearchWatchFeed(getDatabase(), bounded(id, 120), (patch ?? {}) as Partial<SearchWatchFeedInput>),
  )

  ipcMain.handle('r20:search-watch-delete', (_event, id: unknown) =>
    deleteSearchWatchFeed(getDatabase(), bounded(id, 120)),
  )

  ipcMain.handle('r20:search-watch-sync', (_event, id: unknown) =>
    syncSearchWatchFeed(getDatabase(), bounded(id, 120), {
      now: new Date(),
      readApiKey: (provider) => (isSearchKeyProvider(provider) ? readSearchApiKey(provider as SearchKeyProviderId) : null),
      searchProviders: readSearchProviders(),
      sourceRouting: readRouting(),
    }),
  )

  ipcMain.handle('r20:search-watch-save-key', (_event, provider: unknown, apiKey: unknown) => {
    if (!isSearchKeyProvider(provider)) return { ok: false, error: '无效的搜索提供方' }
    return saveSearchApiKey(provider as SearchKeyProviderId, String(apiKey ?? ''))
  })

  ipcMain.handle('r20:search-watch-delete-key', (_event, provider: unknown) => {
    if (!isSearchKeyProvider(provider)) return { ok: false }
    return deleteSearchApiKey(provider as SearchKeyProviderId)
  })

  ipcMain.handle('r20:search-watch-key-status', () =>
    SEARCH_KEY_PROVIDERS.map((provider) => {
      const secret = readSearchApiKey(provider as SearchKeyProviderId)
      return {
        provider: provider as SearchKeyProvider,
        configured: Boolean(secret),
        ...(secret ? { masked: maskApiKey(secret) } : {}),
      }
    }),
  )

  // ------------------------- Local Copilot -------------------------
  ipcMain.handle('r20:copilot-sessions', () => listCopilotSessions(getDatabase()))
  ipcMain.handle('r20:copilot-messages', (_event, sessionId: unknown) =>
    listCopilotMessages(getDatabase(), bounded(sessionId, 120)),
  )
  ipcMain.handle('r20:copilot-delete-session', (_event, sessionId: unknown) => ({
    ok: deleteCopilotSession(getDatabase(), bounded(sessionId, 120)),
  }))

  ipcMain.handle('r20:copilot-ask-local', ({ sender }, input: unknown) => {
    const rec = asRecord(input)
    const request: CopilotAskInput = rec.scopeKind === 'library' ? {
      scopeKind: 'library',
      query: bounded(rec.query, 4000),
      selectionText: bounded(rec.selectionText, 4000),
      sessionId: bounded(rec.sessionId, 120) || undefined,
    } : rec as unknown as CopilotAskInput
    const cancelled = captureDatabaseCancellation(() =>
      ctx.isQuitting || ctx.backupRestoreInFlight || sender.isDestroyed())
    return askLocalCopilotInSlices(getDatabase(), request, cancelled)
  })

  ipcMain.handle('r20:copilot-ask-grounded', (_event, input: unknown) => {
    const rec = asRecord(input)
    return askGroundedCopilot(getDatabase(), rec as unknown as CopilotAskInput, {
      now: new Date().toISOString(),
      settings: readStoredSettings(),
      secretLookup: (providerId) => readDecryptedCredential(providerId),
    })
  })

  ipcMain.handle('r20:copilot-abort', (_event, sessionId: unknown) => ({
    ok: abortCopilotRun(typeof sessionId === 'string' && sessionId.trim() ? sessionId.trim() : undefined),
  }))

  ipcMain.handle('r20:copilot-topic-coverage', (_event, topicId: unknown) =>
    getTopicCoverage(getDatabase(), bounded(topicId, 200)),
  )

  // ------------------------- Broadsheet TTS -------------------------
  ipcMain.handle('r20:tts-synthesize', (_event, request: unknown) => {
    ensureAvailable()
    return synthesizeSpeech(asRecord(request) as unknown as TtsSynthesizeRequest, {
      settings: readTtsSettings(),
      localApiKey: readTtsApiKey('local'),
      cloudApiKey: readTtsApiKey('cloud'),
    })
  })

  ipcMain.handle('r20:tts-test', (_event, request: unknown) =>
    testTtsConnection(asRecord(request) as unknown as TtsTestRequest, {
      settings: readTtsSettings(),
      localApiKey: readTtsApiKey('local'),
      cloudApiKey: readTtsApiKey('cloud'),
    }),
  )

  ipcMain.handle('r20:tts-save-key', (_event, scope: unknown, apiKey: unknown) => {
    if (!isTtsScope(scope)) return { ok: false, error: '无效的听读密钥作用域' }
    return saveTtsApiKey(scope as TtsKeyScopeId, String(apiKey ?? ''))
  })

  ipcMain.handle('r20:tts-delete-key', (_event, scope: unknown) => {
    if (!isTtsScope(scope)) return { ok: false }
    return deleteTtsApiKey(scope as TtsKeyScopeId)
  })

  ipcMain.handle('r20:tts-status', () => ({
    hasLocalKeyConfigured: Boolean(readTtsApiKey('local')),
    hasCloudKeyConfigured: Boolean(readTtsApiKey('cloud')),
  }))
}

export type R20BridgeContract = R20Bridge
