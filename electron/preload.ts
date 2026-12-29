import type { DailyBriefingQuery } from '../src/contracts/r8'
import { contextBridge, ipcRenderer } from 'electron'
import type { ProgressBridge } from '../src/contracts/progress'
import type { FrontPageBridge } from '../src/contracts/front-page'
import type { ProvenanceBridge } from '../src/contracts/provenance'
import type { DossierBridge } from '../src/contracts/dossier'
import type { R20Bridge } from '../src/contracts/r20'
import type { R21Bridge } from '../src/contracts/r21'
import type { R22Bridge } from '../src/contracts/r22'
import type { DeepLinkEventPayload, R23Bridge } from '../src/contracts/r23'
import type { R34Bridge } from '../src/contracts/r34'
import type { R35Bridge } from '../src/contracts/r35'
import type { ClipIncomingPayload, R37Bridge } from '../src/contracts/r37'
import type { LanTransferBridge } from '../src/contracts/lan-transfer'
import type { BackendFeedSource } from '../src/contracts/backend'
import type { GitHubRequest } from '../src/contracts/github'
import { createAppMenuCommandRouter } from '../src/core/windows-shell-pure'

const appMenuCommands = createAppMenuCommandRouter()
ipcRenderer.on('app:menu-command', (_event, command: unknown) => appMenuCommands.receive(command))

contextBridge.exposeInMainWorld('glassNewsDesktop', {
  progress: {
    listCatchUp: (input) => ipcRenderer.invoke('backend:list-catch-up', input),
    acknowledgeProgress: (input) => ipcRenderer.invoke('backend:acknowledge-progress', input),
    getProgressEvidence: (topicId) => ipcRenderer.invoke('backend:get-progress-evidence', topicId),
    getTrendSeries: (input) => ipcRenderer.invoke('backend:get-trend-series', input),
    getTrackOverview: (tracks) => ipcRenderer.invoke('backend:get-track-overview', tracks),
    setEvidenceExclusion: (topicId, sourceId, excluded) =>
      ipcRenderer.invoke('backend:set-evidence-exclusion', topicId, sourceId, excluded),
  } satisfies ProgressBridge,
  frontPage: {
    getFrontPageOverview: (input) => ipcRenderer.invoke('backend:get-front-page-overview', input),
    getReportDifference: (topicId, differenceId) => ipcRenderer.invoke('backend:get-report-difference', topicId, differenceId),
  } satisfies FrontPageBridge,
  provenance: {
    getTopicProvenance: (topicId) => ipcRenderer.invoke('backend:get-topic-provenance', topicId),
    listRumors: (query) => ipcRenderer.invoke('backend:list-rumors', query),
    setRumorOverride: (input) => ipcRenderer.invoke('backend:set-rumor-override', input),
    discoverFeeds: (url) => ipcRenderer.invoke('backend:discover-feeds', url),
    getSourceQuality: (days) => ipcRenderer.invoke('backend:get-source-quality', days),
  } satisfies ProvenanceBridge,
  dossier: {
    list: (filter) => ipcRenderer.invoke('dossier:list', filter),
    get: (dossierId) => ipcRenderer.invoke('dossier:get', dossierId),
    create: (input) => ipcRenderer.invoke('dossier:create', input),
    update: (dossierId, patch) => ipcRenderer.invoke('dossier:update', dossierId, patch),
    delete: (dossierId) => ipcRenderer.invoke('dossier:delete', dossierId),
    addItem: (dossierId, input) => ipcRenderer.invoke('dossier:add-item', dossierId, input),
    removeItem: (dossierId, itemId) => ipcRenderer.invoke('dossier:remove-item', dossierId, itemId),
    reorderItems: (dossierId, itemIds) => ipcRenderer.invoke('dossier:reorder-items', dossierId, itemIds),
    updateItemNote: (dossierId, itemId, userNote) =>
      ipcRenderer.invoke('dossier:update-item-note', dossierId, itemId, userNote),
    getPacket: (dossierId) => ipcRenderer.invoke('dossier:get-packet', dossierId),
    listDrafts: (dossierId) => ipcRenderer.invoke('dossier:list-drafts', dossierId),
    runAiOutline: (dossierId, platform) => ipcRenderer.invoke('dossier:run-ai-outline', dossierId, platform),
    runAiFactCheck: (dossierId, draftMarkdown) =>
      ipcRenderer.invoke('dossier:run-ai-fact-check', dossierId, draftMarkdown),
    abortAi: (dossierId) => ipcRenderer.invoke('dossier:abort-ai', dossierId),
    exportVault: (dossierId, customMarkdown) =>
      ipcRenderer.invoke('dossier:export-vault', dossierId, customMarkdown),
    saveTextFile: (req) => ipcRenderer.invoke('dossier:save-text-file', req),
    savePngCards: (req) => ipcRenderer.invoke('dossier:save-png-cards', req),
    writeRichClipboard: (payload) => ipcRenderer.invoke('clipboard:write-rich', payload),
    siyuanSaveToken: (token) => ipcRenderer.invoke('siyuan:save-token', token),
    siyuanDeleteToken: () => ipcRenderer.invoke('siyuan:delete-token'),
    siyuanTestConnection: (baseUrl) => ipcRenderer.invoke('siyuan:test-connection', baseUrl),
    siyuanListNotebooks: (baseUrl) => ipcRenderer.invoke('siyuan:list-notebooks', baseUrl),
    siyuanExportDossier: (req) => ipcRenderer.invoke('siyuan:export-dossier', req),
  } satisfies DossierBridge,
  r20: {
    webWatch: {
      list: () => ipcRenderer.invoke('r20:web-watch-list'),
      create: (input) => ipcRenderer.invoke('r20:web-watch-create', input),
      update: (id, patch) => ipcRenderer.invoke('r20:web-watch-update', id, patch),
      remove: (id) => ipcRenderer.invoke('r20:web-watch-delete', id),
      preview: (pageUrl) => ipcRenderer.invoke('r20:web-watch-preview', pageUrl),
      testSelectors: (input) => ipcRenderer.invoke('r20:web-watch-test', input),
      inferSelectors: (input) => ipcRenderer.invoke('r20:web-watch-infer', input),
      syncNow: (id) => ipcRenderer.invoke('r20:web-watch-sync', id),
    },
    searchWatch: {
      list: () => ipcRenderer.invoke('r20:search-watch-list'),
      create: (input) => ipcRenderer.invoke('r20:search-watch-create', input),
      update: (id, patch) => ipcRenderer.invoke('r20:search-watch-update', id, patch),
      remove: (id) => ipcRenderer.invoke('r20:search-watch-delete', id),
      syncNow: (id) => ipcRenderer.invoke('r20:search-watch-sync', id),
      saveApiKey: (provider, apiKey) => ipcRenderer.invoke('r20:search-watch-save-key', provider, apiKey),
      deleteApiKey: (provider) => ipcRenderer.invoke('r20:search-watch-delete-key', provider),
      listApiKeyStatus: () => ipcRenderer.invoke('r20:search-watch-key-status'),
    },
    copilot: {
      listSessions: () => ipcRenderer.invoke('r20:copilot-sessions'),
      listMessages: (sessionId) => ipcRenderer.invoke('r20:copilot-messages', sessionId),
      deleteSession: (sessionId) => ipcRenderer.invoke('r20:copilot-delete-session', sessionId),
      askLocal: (input) => ipcRenderer.invoke('r20:copilot-ask-local', input),
      askGrounded: (input) => ipcRenderer.invoke('r20:copilot-ask-grounded', input),
      abort: (sessionId) => ipcRenderer.invoke('r20:copilot-abort', sessionId),
      getTopicCoverage: (topicId) => ipcRenderer.invoke('r20:copilot-topic-coverage', topicId),
    },
    tts: {
      synthesize: (request) => ipcRenderer.invoke('r20:tts-synthesize', request),
      testConnection: (request) => ipcRenderer.invoke('r20:tts-test', request),
      saveApiKey: (scope, apiKey) => ipcRenderer.invoke('r20:tts-save-key', scope, apiKey),
      deleteApiKey: (scope) => ipcRenderer.invoke('r20:tts-delete-key', scope),
      getStatus: () => ipcRenderer.invoke('r20:tts-status'),
    },
  } satisfies R20Bridge,
  r21: {
    feedSync: {
      listAccounts: () => ipcRenderer.invoke('r21:feed-sync-list-accounts'),
      saveAccount: (input) => ipcRenderer.invoke('r21:feed-sync-save-account', input),
      deleteAccount: (id) => ipcRenderer.invoke('r21:feed-sync-delete-account', id),
      saveSecret: (accountId, payload) => ipcRenderer.invoke('r21:feed-sync-save-secret', accountId, payload),
      deleteSecret: (accountId) => ipcRenderer.invoke('r21:feed-sync-delete-secret', accountId),
      syncNow: (id) => ipcRenderer.invoke('r21:feed-sync-sync-now', id),
    },
    opml: {
      importTree: (xml) => ipcRenderer.invoke('r21:opml-import-tree', xml),
      exportTree: () => ipcRenderer.invoke('r21:opml-export-tree'),
    },
    localSync: {
      getSettings: () => ipcRenderer.invoke('r21:local-sync-get-settings'),
      saveSettings: (patch) => ipcRenderer.invoke('r21:local-sync-save-settings', patch),
      savePassphrase: (passphrase) => ipcRenderer.invoke('r21:local-sync-save-passphrase', passphrase),
      deletePassphrase: () => ipcRenderer.invoke('r21:local-sync-delete-passphrase'),
      saveWebdavSecret: (secret) => ipcRenderer.invoke('r21:local-sync-save-webdav-secret', secret),
      syncNow: () => ipcRenderer.invoke('r21:local-sync-sync-now'),
      listRuns: (limit) => ipcRenderer.invoke('r21:local-sync-list-runs', limit),
    },
    audio: {
      getState: (audioUrl) => ipcRenderer.invoke('r21:audio-get-state', audioUrl),
      saveState: (state) => ipcRenderer.invoke('r21:audio-save-state', state),
    },
    briefing: {
      getWeeklyReview: (weekKey) => ipcRenderer.invoke('r21:briefing-weekly-get', weekKey),
      generateWeeklyReview: (weekKey) => ipcRenderer.invoke('r21:briefing-weekly-generate', weekKey),
      exportBroadsheetHtml: (request) => ipcRenderer.invoke('r21:briefing-export-html', request),
      exportArticlePdf: (request) => ipcRenderer.invoke('r21:briefing-export-pdf', request),
      getScheduleSlots: () => ipcRenderer.invoke('r21:briefing-schedule-get'),
      saveScheduleSlots: (slots) => ipcRenderer.invoke('r21:briefing-schedule-save', slots),
      saveSmtpSecret: (password) => ipcRenderer.invoke('r21:briefing-smtp-save-secret', password),
      deleteSmtpSecret: () => ipcRenderer.invoke('r21:briefing-smtp-delete-secret'),
      sendEmail: (request) => ipcRenderer.invoke('r21:briefing-send-email', request),
    },
    stats: {
      getReadingStats: (days) => ipcRenderer.invoke('r21:stats-reading', days),
      batchMarkRead: (request) => ipcRenderer.invoke('r21:stats-batch-mark-read', request),
      batchAddToDossier: (request) => ipcRenderer.invoke('r21:stats-batch-add-dossier', request),
      batchOfflineCache: (request) => ipcRenderer.invoke('r21:stats-batch-offline', request),
      disableDeadSources: () => ipcRenderer.invoke('r21:stats-disable-dead-sources'),
    },
    diagnostics: {
      runCheck: () => ipcRenderer.invoke('r21:diagnostics-run'),
      vacuum: () => ipcRenderer.invoke('r21:diagnostics-vacuum'),
      rebuildFts: () => ipcRenderer.invoke('r21:diagnostics-rebuild-fts'),
    },
  } satisfies R21Bridge,
  r22: {
    feedGroups: {
      list: () => ipcRenderer.invoke('r22:feed-groups-list'),
      assign: (input) => ipcRenderer.invoke('r22:feed-groups-assign', input),
    },
    comments: {
      fetchArticle: (request) => ipcRenderer.invoke('r22:comments-fetch-article', request),
      fetchTopic: (request) => ipcRenderer.invoke('r22:comments-fetch-topic', request),
      synthesize: (request) => ipcRenderer.invoke('r22:comments-synthesize', request),
    },
  } satisfies R22Bridge,
  stability: {
    state:()=>ipcRenderer.sendSync('stability:state'),
    subscribe(fn) {
      const listener=()=>fn()
      ipcRenderer.on('stability:changed',listener)
      return ()=>{ipcRenderer.removeListener('stability:changed',listener)}
    },
    getHealth:()=>ipcRenderer.invoke('stability:get-health'),
    probeStorage: () => ipcRenderer.invoke('stability:probe-storage'),
    preview:days=>ipcRenderer.invoke('stability:preview-retention',days),
    run:days=>ipcRenderer.invoke('stability:run-retention',days),
    list:()=>ipcRenderer.invoke('stability:list-snapshots'),
    restore:name=>ipcRenderer.invoke('stability:restore-snapshot',name),
    restart:()=>ipcRenderer.invoke('stability:enter-normal-mode'),
  } satisfies import('../src/contracts/r24').StabilityBridge,
  r23: {
    savedSearches: {
      list: () => ipcRenderer.invoke('r23:saved-searches-list'),
      save: (input) => ipcRenderer.invoke('r23:saved-searches-save', input),
      remove: (id) => ipcRenderer.invoke('r23:saved-searches-remove', id),
      setPinned: (id, pinned) => ipcRenderer.invoke('r23:saved-searches-pin', id, pinned),
    },
    deepLink: {
      getStatus: () => ipcRenderer.invoke('r23:deep-link-status'),
      setEnabled: (enabled) => ipcRenderer.invoke('r23:deep-link-set-enabled', enabled),
      consumePending: () => ipcRenderer.invoke('r23:deep-link-consume-pending'),
      onOpen: (listener) => {
        const wrapped = (_event: Electron.IpcRendererEvent, payload: DeepLinkEventPayload) => listener(payload)
        ipcRenderer.on('r23:deep-link', wrapped)
        return () => ipcRenderer.removeListener('r23:deep-link', wrapped)
      },
    },
    localDocs: {
      import: (input) => ipcRenderer.invoke('r23:local-docs-import', input),
      list: () => ipcRenderer.invoke('r23:local-docs-list'),
      get: (id) => ipcRenderer.invoke('r23:local-docs-get', id),
      remove: (id) => ipcRenderer.invoke('r23:local-docs-remove', id),
    },
    readingHistory: {
      record: (input) => ipcRenderer.invoke('r23:reading-history-record', input),
      list: (query) => ipcRenderer.invoke('r23:reading-history-list', query),
      remove: (url) => ipcRenderer.invoke('r23:reading-history-remove', url),
      clear: () => ipcRenderer.invoke('r23:reading-history-clear'),
    },
    audio: {
      recentStates: (options) => ipcRenderer.invoke('r23:audio-recent-states', options),
      removeState: (audioUrl) => ipcRenderer.invoke('r23:audio-remove-state', audioUrl),
    },
    articleExport: {
      exportPdf: (input) => ipcRenderer.invoke('r23:article-export-pdf', input),
    },
    entityProfile: {
      get: (input) => ipcRenderer.invoke('r23:entity-profile', input),
    },
    curation: {
      list: () => ipcRenderer.invoke('r23:curation-list'),
      merge: (input) => ipcRenderer.invoke('r23:curation-merge', input),
      split: (input) => ipcRenderer.invoke('r23:curation-split', input),
      revert: (id) => ipcRenderer.invoke('r23:curation-revert', id),
    },
    github: {
      releaseHighlights: () => ipcRenderer.invoke('r23:github-release-highlights'),
      relatedTopics: (key) => ipcRenderer.invoke('r23:github-related-topics', key),
    },
    diagnostics: {
      exportBundle: () => ipcRenderer.invoke('r23:diagnostics-export-bundle'),
    },
  } satisfies R23Bridge,
  lanTransfer: {
    startSession: () => ipcRenderer.invoke('lan-transfer:start-session'),
    stopSession: () => ipcRenderer.invoke('lan-transfer:stop-session'),
    status: () => ipcRenderer.invoke('lan-transfer:status'),
    exportGnxfer: (input) => ipcRenderer.invoke('lan-transfer:export-gnxfer', input),
    importGnxfer: (input) => ipcRenderer.invoke('lan-transfer:import-gnxfer', input),
  } satisfies LanTransferBridge,
  r34: {
    getFramingLens: (input) => ipcRenderer.invoke('r34:framing-lens', input),
    generateFramingBrief: (input) => ipcRenderer.invoke('r34:framing-brief', input),
    queryContextRecall: (input) => ipcRenderer.invoke('r34:context-recall', input),
    listHighlightReview: (input) => ipcRenderer.invoke('r34:highlight-review-list', input),
    actHighlightReview: (input) => ipcRenderer.invoke('r34:highlight-review-act', input),
  } satisfies R34Bridge,
  r35: {
    backtestRule: (input) => ipcRenderer.invoke('r35:rule-backtest', input),
    countInterests: (interests) => ipcRenderer.invoke('r35:rule-backtest', { interests }),
  } satisfies R35Bridge,
  r37: {
    clipperBridge: {
      status: () => ipcRenderer.invoke('r37:clipper-bridge', { action: 'status' }),
      configure: (input) => ipcRenderer.invoke('r37:clipper-bridge', { ...input, action: 'configure' }),
      rotateToken: () => ipcRenderer.invoke('r37:clipper-bridge', { action: 'rotate-token' }),
      copyToken: () => ipcRenderer.invoke('r37:clipper-bridge', { action: 'copy-token' }),
      openExtensionDir: () => ipcRenderer.invoke('r37:clipper-bridge', { action: 'open-extension-dir' }),
      consumePending: () => ipcRenderer.invoke('r37:clipper-bridge', { action: 'consume-pending' }),
      onClipIncoming: (listener: (payload: ClipIncomingPayload) => void) => {
        const handler = (_event: Electron.IpcRendererEvent, payload: ClipIncomingPayload) => listener(payload)
        ipcRenderer.on('r37:clip-incoming', handler)
        return () => ipcRenderer.removeListener('r37:clip-incoming', handler)
      },
    } satisfies R37Bridge['clipperBridge'],
    localDocs: {
      queryPage: (query) => ipcRenderer.invoke('r37:local-docs-query', query),
    } satisfies R37Bridge['localDocs'],
  } satisfies R37Bridge,
  github: (request: GitHubRequest) => ipcRenderer.invoke('backend:github', request),
  platform: process.platform,
  openCapture: () => ipcRenderer.invoke('capture:open'),
  closeCapture: () => ipcRenderer.invoke('capture:close'),
  minimize: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
  isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
  close: () => ipcRenderer.invoke('window:close'),
  onMaximizedChange: (callback: (maximized: boolean) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, maximized: boolean) => callback(maximized)
    ipcRenderer.on('window:maximized-change', listener)
    return () => ipcRenderer.removeListener('window:maximized-change', listener)
  },
  onFocusChange: (callback: (focused: boolean) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, focused: boolean) => callback(focused)
    ipcRenderer.on('window:focus-change', listener)
    return () => ipcRenderer.removeListener('window:focus-change', listener)
  },
  openExternal: (url: string) => ipcRenderer.invoke('shell:open-external', url),
  readClipboardImageDataUrl: () => ipcRenderer.invoke('clipboard:read-image-data-url'),
  onCaptureFocus: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on('capture:focus', listener)
    return () => ipcRenderer.removeListener('capture:focus', listener)
  },
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (settings: unknown) => ipcRenderer.invoke('settings:set', settings),
  getWorkspace: () => ipcRenderer.invoke('workspace:get'),
  saveWorkspace: (workspace: unknown) => ipcRenderer.invoke('workspace:set', workspace),
  resetWorkspace: () => ipcRenderer.invoke('workspace:reset'),
  loadTranslationCache: () => ipcRenderer.invoke('translation:cache-get'),
  saveTranslationCache: (cache: unknown) => ipcRenderer.invoke('translation:cache-save', cache),
  clearTranslationCache: () => ipcRenderer.invoke('translation:cache-clear'),
  translateBatch: (request: unknown) => ipcRenderer.invoke('translation:translate-batch', request),
  showDueReviewNotification: (payload: { title: string; body: string }) => ipcRenderer.invoke('notification:show-due-review', payload),
  submitCapture: (payload: unknown) => ipcRenderer.invoke('capture:submit', payload),
  onCaptureSubmitted: (callback: (payload: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: unknown) => callback(payload)
    ipcRenderer.on('capture:submitted', listener)
    return () => ipcRenderer.removeListener('capture:submitted', listener)
  },
  onNavigateReviewQueue: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on('app:navigate-review-queue', listener)
    return () => ipcRenderer.removeListener('app:navigate-review-queue', listener)
  },
  listCredentials: () => ipcRenderer.invoke('credentials:list'),
  saveCredential: (providerId: string, apiKey: string) =>
    ipcRenderer.invoke('credentials:set', providerId, apiKey),
  deleteCredential: (providerId: string) => ipcRenderer.invoke('credentials:delete', providerId),
  clearAllCredentials: () => ipcRenderer.invoke('credentials:clear'),
  getCaptureShortcut: () => ipcRenderer.invoke('shortcut:get'),
  updateCaptureShortcut: (accelerator: string) =>
    ipcRenderer.invoke('shortcut:update', accelerator),
  probeOllama: (baseUrl: string) => ipcRenderer.invoke('ollama:probe', baseUrl),
  probeProviderModels: (payload: {
    providerId: string
    kind: 'openai-compatible' | 'anthropic'
    baseUrl: string
  }) => ipcRenderer.invoke('provider:probe-models', payload),
  getDiagnosticsMeta: () => ipcRenderer.invoke('app:diagnostics-meta'),
  backendListClusters: (page?:{offset:number;limit:number}) => ipcRenderer.invoke('backend:clusters',page),
  backendListFeeds: () => ipcRenderer.invoke('backend:feeds'),
  backendSyncFeeds: (urls: string[], source?: BackendFeedSource) => ipcRenderer.invoke('backend:sync-feeds', urls, source),
  backendCapture: (input: unknown) => ipcRenderer.invoke('backend:capture', input),
  backendListSnapshots: (topicId?: string) => ipcRenderer.invoke('backend:snapshots', topicId),
  backendListChanges: (topicId?: string | string[]) => ipcRenderer.invoke('backend:changes', topicId),
  backendProxyImage: (url: string) => ipcRenderer.invoke('backend:proxy-image', url),
  backendTopicDetail: (topicId: string) => ipcRenderer.invoke('backend:topic-detail', topicId),
  backendTopicTimeline: (topicId: string) => ipcRenderer.invoke('backend:topic-timeline', topicId),
  backendBurstRadar: (options?: unknown) => ipcRenderer.invoke('backend:burst-radar', options),
  backendTopicRefresh: (topicId: string, urls: string[]) => ipcRenderer.invoke('backend:topic-refresh', { topicId, urls }),
  backendDebate: (input: unknown) => ipcRenderer.invoke('backend:debate', input),
  backendSyncStatus: () => ipcRenderer.invoke('backend:sync-status'),
  backendDebateRuns: (topicId?: string) => ipcRenderer.invoke('backend:debate-runs', topicId),
  backendDebateRun: (runId: string) => ipcRenderer.invoke('backend:debate-run', runId),
  backendSyncAll: (options?: unknown) => ipcRenderer.invoke('backend:sync-all', options),
  backendSyncAdapter: (adapterId: string) => ipcRenderer.invoke('backend:sync-adapter', adapterId),
  backendAdapterStatuses: (networkMode?: string) =>
    ipcRenderer.invoke('backend:adapter-statuses', networkMode),
  backendChannelItems: (query?: unknown) => ipcRenderer.invoke('backend:channel-items', query),
  backendChannelPreviews: (query?: unknown) =>
    ipcRenderer.invoke('backend:channel-previews', query),
  backendReadArticle: (input: unknown) => ipcRenderer.invoke('backend:read-article', input),
  backendSearchLocal: (query: unknown) => ipcRenderer.invoke('backend:search-local', query),
  backendProbeSources: (request: unknown) => ipcRenderer.invoke('backend:probe-sources', request),
  backendTestConnectivity: (request: unknown) => ipcRenderer.invoke('backend:test-connectivity', request),
  backendSetSourceProxyMode: (key: string, mode: unknown) => ipcRenderer.invoke('backend:set-source-proxy-mode', key, mode),
  onMenuCommand: (callback: (command: string) => unknown) => appMenuCommands.subscribe(callback),
  mcpGetStatus: () => ipcRenderer.invoke('mcp:get-status'),
  mcpSetConfig: (patch: unknown) => ipcRenderer.invoke('mcp:set-config', patch),
  mcpRotateToken: () => ipcRenderer.invoke('mcp:rotate-token'),
  mcpGetClientConfig: (kind: string) => ipcRenderer.invoke('mcp:get-client-config', kind),
  automationListRuleMatches: (request?: unknown) => ipcRenderer.invoke('automation:list-rule-matches', request),
  automationSaveWebhookSecret: (channelId: string, payload: unknown) =>
    ipcRenderer.invoke('automation:save-webhook-secret', channelId, payload),
  automationDeleteWebhookSecret: (channelId: string) =>
    ipcRenderer.invoke('automation:delete-webhook-secret', channelId),
  automationTestWebhook: (channelId: string) => ipcRenderer.invoke('automation:test-webhook', channelId),
  automationListDeliveries: (limit?: number) => ipcRenderer.invoke('automation:list-deliveries', limit),
  automationRunRulesNow: () => ipcRenderer.invoke('automation:run-rules-now'),
  backendReclusterRecent: (options: unknown) => ipcRenderer.invoke('backend:recluster-recent', options),
  readerWebOpen: (url: string, bounds: unknown) =>
    ipcRenderer.invoke('reader-web:open', { url, bounds }),
  readerWebSetBounds: (bounds: unknown) => ipcRenderer.invoke('reader-web:set-bounds', bounds),
  readerWebSetVisible: (visible: boolean) => ipcRenderer.invoke('reader-web:set-visible', visible),
  readerWebClose: () => ipcRenderer.invoke('reader-web:close'),
  readerWebReload: () => ipcRenderer.invoke('reader-web:reload'),
  readerWebGoBack: () => ipcRenderer.invoke('reader-web:go-back'),
  readerWebGoForward: () => ipcRenderer.invoke('reader-web:go-forward'),
  readerWebClearSession: () => ipcRenderer.invoke('reader-web:clear-session'),
  readerWebToggleMute: () => ipcRenderer.invoke('reader-web:toggle-mute'),
  readerWebBilingualToggle: () => ipcRenderer.invoke('reader-web:bilingual-toggle'),
  readerWebBilingualSwitchEngine: (engine: string) => ipcRenderer.invoke('reader-web:bilingual-switch-engine', engine),
  readerWebBilingualRestore: () => ipcRenderer.invoke('reader-web:bilingual-restore'),
  readerWebFindInPage: (query: string, options?: unknown) =>
    ipcRenderer.invoke('reader-web:find-in-page', { query, options }),
  readerWebStopFind: (action?: string) => ipcRenderer.invoke('reader-web:stop-find', action),
  readerWebScrollToTop: (smooth?: boolean) => ipcRenderer.invoke('reader-web:scroll-to-top', smooth),
  onReaderWebFindResult: (callback: (result: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, result: unknown) => callback(result)
    ipcRenderer.on('reader-web:find-result', listener)
    return () => ipcRenderer.removeListener('reader-web:find-result', listener)
  },
  onReaderWebState: (callback: (state: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: unknown) => callback(state)
    ipcRenderer.on('reader-web:state', listener)
    return () => ipcRenderer.removeListener('reader-web:state', listener)
  },
  onDownloadBlocked: (callback: (payload: { title: string; body: string }) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: { title: string; body: string }) => callback(payload)
    ipcRenderer.on('session:download-blocked', listener)
    return () => ipcRenderer.removeListener('session:download-blocked', listener)
  },
  getRuntimeCapabilities: () => ipcRenderer.invoke('desktop:get-runtime-capabilities'),
  syncWindowTheme: (appearance: unknown) => ipcRenderer.invoke('desktop:sync-window-theme', appearance),
  setLinuxLogin: (mode: 'off' | 'visible' | 'hidden') => ipcRenderer.invoke('desktop:set-linux-login', mode),
  openUserDataDir: () => ipcRenderer.invoke('desktop:open-user-data-dir'),
  openLogsDir: () => ipcRenderer.invoke('desktop:open-logs-dir'),
  relaunchApp: () => ipcRenderer.invoke('desktop:relaunch'),
  onBackgroundSynced: (callback: (payload: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: unknown) => callback(payload)
    ipcRenderer.on('backend:background-synced', listener)
    return () => ipcRenderer.removeListener('backend:background-synced', listener)
  },
  onSyncProgress: (callback: (payload: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: unknown) => callback(payload)
    ipcRenderer.on('backend:sync-progress', listener)
    return () => ipcRenderer.removeListener('backend:sync-progress', listener)
  },
  onOpenUpdateCheck: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on('app:open-update-check', listener)
    return () => ipcRenderer.removeListener('app:open-update-check', listener)
  },
  updaterGetState: () => ipcRenderer.invoke('updater:get-state'),
  updaterCheck: (options?: { includePrerelease?: boolean }) => ipcRenderer.invoke('updater:check', options),
  updaterDownload: () => ipcRenderer.invoke('updater:download'),
  updaterInstall: () => ipcRenderer.invoke('updater:install'),
  updaterOpenDownloadPage: () => ipcRenderer.invoke('updater:open-download-page'),
  onUpdaterState: (callback: (state: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: unknown) => callback(state)
    ipcRenderer.on('updater:state', listener)
    return () => ipcRenderer.removeListener('updater:state', listener)
  },
  resolveTopic: (legacy:string,topic:string)=>ipcRenderer.invoke('storage:resolve-topic',legacy,topic),
  storageGetStats: () => ipcRenderer.invoke('storage:stats'),
  storagePruneNow: (retentionDays?: number) => ipcRenderer.invoke('storage:prune-now', retentionDays),
  readStateList: () => ipcRenderer.invoke('read-state:list'),
  readStateMarkRead: (keys: string[]) => ipcRenderer.invoke('read-state:mark-read', keys),
  readStateMarkUnread: (keys: string[]) => ipcRenderer.invoke('read-state:mark-unread', keys),
  highlightsList: (filter?: unknown) => ipcRenderer.invoke('highlights:list', filter),
  highlightsCreate: (input: unknown) => ipcRenderer.invoke('highlights:create', input),
  highlightsUpdate: (input: unknown) => ipcRenderer.invoke('highlights:update', input),
  highlightsDelete: (id: string) => ipcRenderer.invoke('highlights:delete', id),
  readingProgressGet: (articleUrl: string) => ipcRenderer.invoke('reading-progress:get', articleUrl),
  readingProgressSave: (input: unknown) => ipcRenderer.invoke('reading-progress:save', input),
  readingProgressList: (limit?: number) => ipcRenderer.invoke('reading-progress:list', limit),
  offlineCacheArticle: (input: unknown) => ipcRenderer.invoke('offline:cache-article', input),
  offlineCacheBatch: (inputs: unknown[]) => ipcRenderer.invoke('offline:cache-batch', inputs),
  offlineUnpinArticle: (articleUrl: string) => ipcRenderer.invoke('offline:unpin-article', articleUrl),
  offlineMediaStats: () => ipcRenderer.invoke('offline:media-stats'),
  offlineClearMedia: () => ipcRenderer.invoke('offline:clear-media'),
  vaultPickDirectory: () => ipcRenderer.invoke('vault:pick-directory'),
  vaultExportMarkdown: (request: unknown) => ipcRenderer.invoke('vault:export-markdown', request),
  vaultSaveAsMarkdown: (request: unknown) => ipcRenderer.invoke('vault:save-as-markdown', request),
  briefingGet: (dateKey?: string) => ipcRenderer.invoke('briefing:get', dateKey),
  briefingList: (limit?: number) => ipcRenderer.invoke('briefing:list', limit),
  briefingGenerate: (options?: DailyBriefingQuery) =>
    ipcRenderer.invoke('briefing:generate', options),
  alertsList: () => ipcRenderer.invoke('alerts:list'),
  alertsDismiss: (id: string) => ipcRenderer.invoke('alerts:dismiss', id),
  alertsClear: () => ipcRenderer.invoke('alerts:clear'),
  onAlertsBatch: (callback: (batch: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, batch: unknown) => callback(batch)
    ipcRenderer.on('alerts:batch', listener)
    return () => ipcRenderer.removeListener('alerts:batch', listener)
  },
  searchQuery: (input: unknown) => ipcRenderer.invoke('search:query', input),
  searchStats: () => ipcRenderer.invoke('search:stats'),
  searchRebuild: () => ipcRenderer.invoke('search:rebuild'),
  onFlush: (fn: () => Promise<void>) => {
    ipcRenderer.on('storage:flush', (_event, id: string) => {
      void fn().then(() => ipcRenderer.send('storage:flushed', id, true), () => ipcRenderer.send('storage:flushed', id, false))
    })
  },
  backupExportFile: () => ipcRenderer.invoke('backup:export-file'),
  backupImportFile: () => ipcRenderer.invoke('backup:import-file'),
  swarmRun: (input: unknown) => ipcRenderer.invoke('swarm:run', input),
  swarmAbort: (runId?: string) => ipcRenderer.invoke('swarm:abort', runId),
  swarmRuns: (topicId?: string) => ipcRenderer.invoke('swarm:runs', topicId),
  swarmRunDetail: (runId: string) => ipcRenderer.invoke('swarm:run-detail', runId),
  swarmDeleteRun: (runId: string) => ipcRenderer.invoke('swarm:delete-run', runId),
  swarmInterviews: (runId: string, cohortId?: string) =>
    ipcRenderer.invoke('swarm:interviews', runId, cohortId),
  swarmInterview: (input: unknown) => ipcRenderer.invoke('swarm:interview', input),
  swarmInterviewAbort: (runId: string, cohortId: string) => ipcRenderer.invoke('swarm:interview-abort', runId, cohortId),
  swarmInterviewFailedUsage: (runId: string, cohortId?: string) => ipcRenderer.invoke('swarm:interview-failed-usage', runId, cohortId),
  swarmClearInterviews: (runId: string, cohortId?: string) =>
    ipcRenderer.invoke('swarm:interviews-clear', runId, cohortId),
  onSwarmEvent: (callback: (event: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: unknown) => callback(payload)
    ipcRenderer.on('swarm:event', listener)
    return () => ipcRenderer.removeListener('swarm:event', listener)
  },
})
