import { unavailableConnectivity, unavailableRecluster, unavailableSourceProbe } from './source-health-fallback'
import type {
  TranslationBatchRequest,
  TranslationBatchResponse,
  TranslationCacheStoreV1,
} from '@/contracts/translation'
import type { WorkspaceV1 } from '@/contracts/workspace'
import type {
  ArticleDocument,
  BackendAdapterSyncResult,
  BackendCaptureInput,
  BackendCaptureResult,
  BackendChannelPreviewsResult,
  BackendSyncAllOptions,
  BackendSyncAllResult,
  BackendSyncResult,
  FeedSubscription,
  SourceAdapterStatus,
} from '@/contracts/backend'
import type { Platform, SourceItem, TopicCluster } from '@/contracts/glassnews'
import type {
  AlertBatchEvent,
  AlertItem,
  ArticleHighlight,
  CreateHighlightInput,
  DailyBriefing,
  DailyBriefingQuery,
  DailyBriefingSummary,
  HighlightColor,
  OfflineMediaStats,
  OfflineSnapshotResult,
  ReadingProgress,
  ReadingProgressWriteInput,
  SearchIndexStats,
  SearchQueryInput,
  SearchQueryResult,
  UpdateHighlightInput,
  VaultDirectoryPickResult,
  VaultExportRequest,
  VaultExportResult,
} from '@/contracts/r8'
import { normalizeReadUrl } from '@/lib/read-state-keys'
import {
  buildLlmTranslationMessages,
  buildOpenAiCompatibleChatBody,
  extractAnthropicMessageText,
  parseLlmBatchOutput,
} from '@/lib/translation-lang'
import { migrateSettings } from '@/settings/defaults'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import type { PlatformAdapter, PlatformCredentialSummary } from './types'
import { tr } from '@/i18n/runtime'

export type BrowserPlatformOptions = {
  runtime?: 'browser' | 'mobile-web'
  storagePrefix?: string
}

function maskKeyForSession(raw: string): string {
  const trimmed = raw.trim()
  if (trimmed.length <= 8) return `••••${trimmed.slice(-2)}`
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`
}

export function createBrowserPlatformAdapter(
  options: BrowserPlatformOptions = {},
): PlatformAdapter {
  const runtime = options.runtime ?? 'browser'
  const prefix = options.storagePrefix ?? 'glassnews'
  const workspaceKey = `${prefix}.workspace.v1`
  const settingsKey = `${prefix}.settings.v1`
  const translationsKey = `${prefix}.translations.v1`
  const readStateKey = `${prefix}.read-state.v1`
  const highlightsKey = `${prefix}.highlights.v1`
  const readingProgressKey = `${prefix}.reading-progress.v1`

  // Keep credentials in instance-private memory only; never write plaintext API keys to localStorage.
  const sessionKeys = new Map<string, string>()
  const sessionSummaries = new Map<string, PlatformCredentialSummary>()

  return {
    runtime,
    storageBackend: 'local-storage',
    capabilities: {
      hasWindowControls: false,
      hasGlobalShortcut: false,
      hasLocalOllamaProbe: false,
      hasLiquidGlass: runtime === 'browser',
      hasNativeSecureStorage: false,
      hasNativeNotifications: false,
      hasEmbeddedWebView: false,
    },
    workspace: {
      async load(): Promise<WorkspaceV1 | null> {
        if (typeof localStorage === 'undefined') return null
        const raw = localStorage.getItem(workspaceKey)
        return raw ? (JSON.parse(raw) as WorkspaceV1) : null
      },
      async save(data: WorkspaceV1): Promise<void> {
        if (typeof localStorage === 'undefined') return
        localStorage.setItem(workspaceKey, JSON.stringify(data))
      },
      async reset(): Promise<void> {
        if (typeof localStorage === 'undefined') return
        localStorage.removeItem(workspaceKey)
      },
    },
    readState: {
      async list(): Promise<string[]> {
        if (typeof localStorage === 'undefined') return []
        try {
          const raw = localStorage.getItem(readStateKey)
          const parsed = raw ? (JSON.parse(raw) as unknown) : []
          return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
        } catch {
          return []
        }
      },
      async markRead(keys: string[]): Promise<string[]> {
        if (typeof localStorage === 'undefined' || keys.length === 0) return keys
        const current = new Set(await this.list())
        for (const k of keys) current.add(k)
        localStorage.setItem(readStateKey, JSON.stringify([...current]))
        return keys
      },
      async markUnread(keys: string[]): Promise<string[]> {
        if (typeof localStorage === 'undefined' || keys.length === 0) return keys
        const current = new Set(await this.list())
        for (const k of keys) current.delete(k)
        localStorage.setItem(readStateKey, JSON.stringify([...current]))
        return keys
      },
    },
    highlights: {
      async list(filter?: {
        articleUrl?: string
        color?: HighlightColor
        category?: import('@/contracts/r23').HighlightCategory
        query?: string
        limit?: number
      }): Promise<ArticleHighlight[]> {
        if (typeof localStorage === 'undefined') return []
        try {
          const raw = localStorage.getItem(highlightsKey)
          const parsed = raw ? (JSON.parse(raw) as ArticleHighlight[]) : []
          if (!Array.isArray(parsed)) return []
          const targetUrl = filter?.articleUrl
            ? normalizeReadUrl(filter.articleUrl) || filter.articleUrl.trim()
            : ''
          const q = filter?.query?.trim().toLowerCase() ?? ''
          return parsed
            .filter((item) => {
              if (targetUrl && item.normalizedUrl !== targetUrl) return false
              if (filter?.color && item.color !== filter.color) return false
              if (filter?.category && (item.category ?? 'quote') !== filter.category) return false
              if (
                q &&
                !item.quoteText.toLowerCase().includes(q) &&
                !item.note.toLowerCase().includes(q) &&
                !item.articleTitle.toLowerCase().includes(q)
              ) {
                return false
              }
              return true
            })
            .slice(0, filter?.limit ?? 200)
        } catch {
          return []
        }
      },
      async create(input: CreateHighlightInput): Promise<ArticleHighlight> {
        const now = new Date().toISOString()
        const normalizedUrl = normalizeReadUrl(input.articleUrl) || input.articleUrl.trim()
        const item: ArticleHighlight = {
          id: `hl_${Math.random().toString(36).slice(2, 12)}`,
          articleUrl: input.articleUrl.trim(),
          normalizedUrl,
          articleTitle: input.articleTitle.trim() || input.articleUrl.trim(),
          platform: input.platform ?? '',
          sourceLabel: input.sourceLabel,
          blockIndex: Math.max(0, Math.floor(input.blockIndex)),
          startOffset: Math.max(0, Math.floor(input.startOffset)),
          endOffset: Math.max(1, Math.floor(input.endOffset)),
          quoteText: input.quoteText.trim(),
          prefixText: (input.prefixText ?? '').slice(-80),
          suffixText: (input.suffixText ?? '').slice(0, 80),
          color: input.color ?? 'amber',
          category: input.category ?? 'quote',
          note: (input.note ?? '').trim(),
          createdAt: now,
          updatedAt: now,
        }
        if (typeof localStorage !== 'undefined') {
          const list = await this.list({ limit: 500 })
          localStorage.setItem(highlightsKey, JSON.stringify([item, ...list]))
        }
        return item
      },
      async update(input: UpdateHighlightInput): Promise<ArticleHighlight | null> {
        if (typeof localStorage === 'undefined') return null
        const list = await this.list({ limit: 500 })
        let updated: ArticleHighlight | null = null
        const next = list.map((item) => {
          if (item.id !== input.id) return item
          updated = {
            ...item,
            color: input.color ?? item.color,
            category: input.category ?? item.category ?? 'quote',
            note: input.note !== undefined ? input.note.trim() : item.note,
            updatedAt: new Date().toISOString(),
          }
          return updated
        })
        if (updated) {
          localStorage.setItem(highlightsKey, JSON.stringify(next))
        }
        return updated
      },
      async remove(id: string): Promise<boolean> {
        if (typeof localStorage === 'undefined') return false
        const list = await this.list({ limit: 500 })
        const next = list.filter((item) => item.id !== id)
        if (next.length === list.length) return false
        localStorage.setItem(highlightsKey, JSON.stringify(next))
        return true
      },
    },
    readingProgress: {
      async get(articleUrl: string): Promise<ReadingProgress | null> {
        const list = await this.list(500)
        const normalized = normalizeReadUrl(articleUrl) || articleUrl.trim()
        return list.find((item) => item.normalizedUrl === normalized) ?? null
      },
      async save(input: ReadingProgressWriteInput): Promise<ReadingProgress | null> {
        const normalizedUrl = normalizeReadUrl(input.articleUrl) || input.articleUrl.trim()
        if (!normalizedUrl) return null
        if ('action' in input) {
          if (typeof localStorage === 'undefined' || (input.action !== 'remove' && input.action !== 'complete')) return null
          const rows = await this.list(500)
          const target = rows.find((item) => item.normalizedUrl === normalizedUrl && item.updatedAt === input.expectedUpdatedAt)
          if (!target) return null
          const remaining = rows.filter((item) => item.normalizedUrl !== normalizedUrl)
          const completed = { ...target, scrollRatio: 1, updatedAt: new Date().toISOString() }
          localStorage.setItem(readingProgressKey, JSON.stringify(input.action === 'remove' ? remaining : [completed, ...remaining]))
          return input.action === 'remove' ? target : completed
        }
        const nextItem: ReadingProgress = {
          normalizedUrl,
          articleUrl: input.articleUrl.trim(),
          scrollRatio: Math.min(1, Math.max(0, input.scrollRatio)),
          blockIndex: Math.max(0, Math.floor(input.blockIndex)),
          scrollTop: Math.max(0, Math.round(input.scrollTop)),
          updatedAt: new Date().toISOString(),
        }
        if (typeof localStorage !== 'undefined') {
          const list = (await this.list(500)).filter((i) => i.normalizedUrl !== normalizedUrl)
          localStorage.setItem(readingProgressKey, JSON.stringify([nextItem, ...list].slice(0, 200)))
        }
        return nextItem
      },
      async list(limit = 100): Promise<ReadingProgress[]> {
        if (typeof localStorage === 'undefined') return []
        try {
          const raw = localStorage.getItem(readingProgressKey)
          const parsed = raw ? (JSON.parse(raw) as ReadingProgress[]) : []
          return Array.isArray(parsed) ? parsed.slice(0, limit) : []
        } catch {
          return []
        }
      },
    },
    offlineMedia: {
      async cacheArticle(input): Promise<OfflineSnapshotResult> {
        const normalizedUrl = normalizeReadUrl(input.url) || input.url
        return {
          ok: false,
          articleUrl: input.url,
          normalizedUrl,
          pinned: false,
          mediaCount: 0,
          mediaBytes: 0,
          error: tr('common.theBrowserPreviewEnvironmentDoes'),
        }
      },
      async cacheBatch(inputs): Promise<OfflineSnapshotResult[]> {
        return Promise.all(inputs.map((item) => this.cacheArticle(item)))
      },
      async unpinArticle(): Promise<boolean> {
        return false
      },
      async getStats(): Promise<OfflineMediaStats> {
        return { fileCount: 0, totalBytes: 0, limitMb: 200, pinnedArticleCount: 0 }
      },
      async clear(): Promise<{ deletedFiles: number; freedBytes: number; stats: OfflineMediaStats }> {
        return {
          deletedFiles: 0,
          freedBytes: 0,
          stats: { fileCount: 0, totalBytes: 0, limitMb: 200, pinnedArticleCount: 0 },
        }
      },
    },
    vault: {
      async pickDirectory(): Promise<VaultDirectoryPickResult> {
        return {
          ok: false,
          error: tr('common.theBrowserPreviewEnvironmentDoes2'),
        }
      },
      async exportMarkdown(_request: VaultExportRequest): Promise<VaultExportResult> {
        return {
          ok: false,
          error: tr('common.theBrowserPreviewEnvironmentDoes3'),
        }
      },
      async saveAsMarkdown(request: {
        title: string
        markdown: string
        suggestedFilename?: string
      }): Promise<VaultExportResult> {
        if (typeof document === 'undefined' || typeof Blob === 'undefined') {
          return { ok: false, error: tr('common.theCurrentEnvironmentDoesNot') }
        }
        const rawName = (request.suggestedFilename || request.title || 'glassnews-note')
          .replace(/\.md$/i, '')
          .replace(/[<>:"/\\|?*]+/g, '-')
          .trim()
          .slice(0, 80)
        const fileName = `${rawName || 'glassnews-note'}.md`
        const blob = new Blob([request.markdown], { type: 'text/markdown;charset=utf-8' })
        const url = URL.createObjectURL(blob)
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.download = fileName
        anchor.click()
        URL.revokeObjectURL(url)
        return { ok: true, filePath: fileName, action: 'saved-as' }
      },
    },
    briefing: {
      async get(): Promise<DailyBriefing | null> {
        return null
      },
      async list(): Promise<DailyBriefingSummary[]> {
        return []
      },
      async generate(options?: DailyBriefingQuery): Promise<DailyBriefing> {
        const now = new Date()
        const dateKey = options?.dateKey || now.toISOString().slice(0, 10)
        return {
          id: `briefing:${dateKey}`,
          dateKey,
          generatedAt: now.toISOString(),
          sinceAt: options?.sinceAt,
          leadSummary: tr('common.theBrowserPreviewEnvironmentIs'),
          topTopics: [],
          keywordHits: [],
          watchedUpdates: [],
          githubReleases: [],
          totalItems: 0,
        }
      },
    },
    alerts: {
      async list(): Promise<AlertItem[]> {
        return []
      },
      async dismiss(): Promise<AlertItem[]> {
        return []
      },
      async clear(): Promise<void> {},
      onBatch(_callback: (batch: AlertBatchEvent) => void): () => void {
        return () => {}
      },
    },
    search: {
      async query(input: SearchQueryInput): Promise<SearchQueryResult> {
        return {
          query: input.query,
          mode: 'empty',
          hits: [],
          totalIndexed: 0,
          tookMs: 0,
        }
      },
      async stats(): Promise<SearchIndexStats> {
        return {
          totalDocs: 0,
          byKind: {
            topic: 0,
            source: 0,
            article: 0,
            saved: 0,
            highlight: 0,
            github: 0,
            debate: 0,
            dossier: 0,
            rumor: 0,
            weekly_review: 0,
            directory: 0,
            comment: 0,
            local_doc: 0,
            reading_history: 0,
          },
        }
      },
      async rebuild(): Promise<SearchIndexStats> {
        return this.stats()
      },
    },
    translation: {
      async loadCache(): Promise<TranslationCacheStoreV1 | null> {
        if (typeof localStorage === 'undefined') return null
        try {
          const raw = localStorage.getItem(translationsKey)
          return raw ? (JSON.parse(raw) as TranslationCacheStoreV1) : null
        } catch {
          localStorage.removeItem(translationsKey)
          return null
        }
      },
      async saveCache(store: TranslationCacheStoreV1): Promise<void> {
        if (typeof localStorage === 'undefined') return
        localStorage.setItem(translationsKey, JSON.stringify(store))
      },
      async clearCache(): Promise<void> {
        if (typeof localStorage === 'undefined') return
        localStorage.removeItem(translationsKey)
      },
      async translateBatch(request: TranslationBatchRequest): Promise<TranslationBatchResponse> {
        if (request.engine === 'free-direct') {
          return {
            ok: false,
            errorCode: 'desktop_only',
            message: tr('common.theInAppKeyFree'),
          }
        }
        if (request.engine === 'deepl') {
          return {
            ok: false,
            errorCode: 'cors_blocked',
            message: tr('common.theOfficialInterfaceOfDeepl'),
          }
        }
        const provider = request.provider
        if (!provider || !provider.baseUrl || !provider.model) {
          return {
            ok: false,
            errorCode: 'invalid_request',
            message: tr('common.theTranslationModelConfigurationIs'),
          }
        }
        if (provider.kind === 'ollama') {
          return {
            ok: false,
            errorCode: 'desktop_only',
            message: tr('common.theBrowserPreviewModeCannot'),
          }
        }

        const secret = sessionKeys.get(provider.id)
        if (!secret) {
          return {
            ok: false,
            errorCode: 'missing_credential',
            message: tr('common.theSessionApiKeyFor', { name: provider.name }),
          }
        }

        const isAnthropic = provider.kind === 'anthropic'
        const endpoint = `${provider.baseUrl.replace(/\/+$/, '')}${
          isAnthropic ? '/messages' : '/chat/completions'
        }`
        const messages = buildLlmTranslationMessages(request.units, {
          targetLang: request.targetLang,
          style: request.style,
          glossary: request.glossary,
        })

        let requestBody: Record<string, unknown>
        let requestHeaders: Record<string, string>
        if (isAnthropic) {
          const system = messages
            .filter((m) => m.role === 'system')
            .map((m) => m.content)
            .join('\n')
            .trim()
          // Anthropic's /v1/messages rejects a "system" role inside `messages`;
          // system content is supplied via the top-level `system` field instead.
          const chatMessages = messages
            .filter((m) => m.role !== 'system')
            .map((m) => ({ role: m.role, content: m.content }))
          requestBody = {
            model: provider.model,
            max_tokens: 4096,
            messages: chatMessages,
            ...(system ? { system } : {}),
          }
          requestHeaders = {
            'x-api-key': secret,
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true',
            'Content-Type': 'application/json',
          }
        } else {
          requestBody = buildOpenAiCompatibleChatBody(provider.model, provider.baseUrl, messages)
          requestHeaders = {
            Authorization: `Bearer ${secret}`,
            'Content-Type': 'application/json',
          }
        }

        try {
          const response = await fetch(endpoint, {
            method: 'POST',
            headers: requestHeaders,
            body: JSON.stringify(requestBody),
          })
          if (!response.ok) {
            if (response.status === 401 || response.status === 403) {
              return {
                ok: false,
                errorCode: 'auth_failed',
                message: tr('common.keyAuthenticationFailedPleaseCheck', { name: provider.name }),
              }
            }
            if (response.status === 429) {
              return {
                ok: false,
                errorCode: 'rate_limited',
                message: tr('common.theRequestReachedTheRate', { name: provider.name }),
              }
            }
            return {
              ok: false,
              errorCode: 'network_error',
              message: tr('common.theInterfaceReturnsStatus', { name: provider.name, status: response.status }),
            }
          }
          const data = (await response.json()) as unknown
          const content = isAnthropic
            ? extractAnthropicMessageText(data)
            : ((data as { choices?: Array<{ message?: { content?: string } }> }).choices?.[0]?.message
                ?.content ?? '')
          const items = parseLlmBatchOutput(content, request.units)
          if (items.length === 0) {
            return {
              ok: false,
              errorCode: 'parse_error',
              message: tr('common.theReturnedResultFormatCould', { name: provider.name }),
            }
          }
          return {
            ok: true,
            engineLabel: `${provider.name} · ${provider.model}`,
            items,
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : tr('common.networkOrCrossDomainRestrictions')
          return {
            ok: false,
            errorCode: 'cors_blocked',
            message: tr('common.directBrowserConnectionToFailed', { name: provider.name, msg }),
          }
        }
      },
    },
    settings: {
      loadSyncCache(): SettingsV1 | null {
        if (typeof localStorage === 'undefined') return null
        try {
          const raw = localStorage.getItem(settingsKey)
          if (!raw) return null
          return migrateSettings(JSON.parse(raw))
        } catch {
          return null
        }
      },
      saveSyncCache(settings: SettingsV1): void {
        if (typeof localStorage === 'undefined') return
        localStorage.setItem(settingsKey, JSON.stringify(settings))
      },
      async load(): Promise<unknown | null> {
        if (typeof localStorage === 'undefined') return null
        try {
          const raw = localStorage.getItem(settingsKey)
          return raw ? JSON.parse(raw) : null
        } catch {
          return null
        }
      },
      async save(settings: SettingsV1): Promise<void> {
        if (typeof localStorage === 'undefined') return
        localStorage.setItem(settingsKey, JSON.stringify(settings))
      },
    },
    credentials: {
      async list(): Promise<Record<string, PlatformCredentialSummary>> {
        return Object.fromEntries(sessionSummaries.entries())
      },
      async save(providerId: string, apiKey: string) {
        const trimmed = apiKey.trim()
        if (!trimmed) {
          return { ok: false as const, error: tr('common.keyCannotBeEmpty') }
        }
        const summary: PlatformCredentialSummary = {
          configured: true,
          masked: maskKeyForSession(trimmed),
          updatedAt: new Date().toISOString(),
          storage: 'session-only',
        }
        sessionKeys.set(providerId, trimmed)
        sessionSummaries.set(providerId, summary)
        return { ok: true as const, summary }
      },
      async remove(providerId: string): Promise<void> {
        sessionKeys.delete(providerId)
        sessionSummaries.delete(providerId)
      },
      async clearAll(): Promise<void> {
        sessionKeys.clear()
        sessionSummaries.clear()
      },
    },
    external: {
      async openUrl(url: string): Promise<void> {
        if (!/^https?:\/\//i.test(url)) return
        if (typeof window !== 'undefined') {
          window.open(url, '_blank', 'noopener,noreferrer')
        }
      },
    },
    notifications: {
      async showDueReview(): Promise<boolean> {
        return false
      },
    },
    backend: {
      async listClusters(): Promise<TopicCluster[]> { return [] },
      async listFeeds(): Promise<FeedSubscription[]> { return [] },
      async syncFeeds(urls: string[]): Promise<BackendSyncResult[]> {
        // Returning [] used to be reported as a green "已导入 0 条" success.
        // Emit one explicit failure per requested feed so the UI shows a real error.
        return urls.map((url) => ({
          ok: false,
          feedId: url,
          imported: 0,
          updated: 0,
          clusters: 0,
          error: tr('common.browserPreviewModeDoesNot'),
        }))
      },
      async capture(_input: BackendCaptureInput): Promise<BackendCaptureResult> {
        return { ok: false, error: tr('common.browserPreviewModeDoesNot2') }
      },
      async listSnapshots(): Promise<never[]> { return [] },
      async listChanges(): Promise<never[]> { return [] },
      async proxyImage(): Promise<{ ok: false; error: string }> { return { ok: false, error: tr('common.browserPreviewModeDoesNot3') } },
      async getTopicDetail(): Promise<null> { return null },
      async getTopicTimeline(): Promise<null> { return null },
      async getBurstRadar(options?: import('../contracts/lifecycle').BurstRadarOptions) {
        const windowHours = options?.windowHours ?? 24
        const now = Date.now()
        const currentHourMs = Math.floor(now / 3_600_000) * 3_600_000
        return {
          generatedAt: new Date(now).toISOString(),
          windowHours,
          hourlyMatrix: Array.from({ length: windowHours }, (_, i) => {
            const hourIso = new Date(currentHourMs - (windowHours - 1 - i) * 3_600_000).toISOString()
            return { hourIso, hourLabel: `${hourIso.slice(11, 13)}:00`, newCount: 0, surgingCount: 0, crossPlatformCount: 0, intensity: 0 }
          }),
          surgingTopics: [],
          newlyAppearedTopics: [],
          crossPlatformTopics: [],
          crossRegionLagTopics: [],
        }
      },
      async refreshTopic(): Promise<{ ok: false; syncResults: never[]; error: string }> { return { ok: false, syncResults: [], error: tr('common.browserPreviewModeDoesNot2') } },
      async runDebate(): Promise<{ ok: false; error: string }> { return { ok: false, error: tr('common.theBrowserPreviewModeDoes') } },
      async getSyncStatus(): Promise<never[]> { return [] },
      async probeSources() { return unavailableSourceProbe() },
      async testConnectivity(request) { return unavailableConnectivity(request) },
      async setSourceProxyMode() { return { ok: false, error: tr('common.browserPreviewModeDoesNot4') } },
      async reclusterRecent(options) { return unavailableRecluster(options) },
      async listDebateRuns(): Promise<never[]> { return [] },
      async getDebateRun(): Promise<null> { return null },
      async syncAll(options?: BackendSyncAllOptions): Promise<BackendSyncAllResult> {
        return {
          ok: false,
          networkMode: options?.networkMode ?? 'cn-direct',
          syncedAt: new Date().toISOString(),
          adapterResults: [],
          feedResults: [],
          totalImported: 0,
          clusters: 0,
        }
      },
      async syncAdapter(adapterId: Platform): Promise<BackendAdapterSyncResult> {
        return {
          adapterId,
          ok: false,
          imported: 0,
          updated: 0,
          itemCount: 0,
          durationMs: 0,
          error: tr('common.theBrowserPreviewModeDoes2'),
        }
      },
      async listAdapterStatuses(): Promise<SourceAdapterStatus[]> { return [] },
      async listChannelItems(): Promise<SourceItem[]> { return [] },
      async listChannelPreviews(): Promise<BackendChannelPreviewsResult> {
        return { previews: [], generatedAt: new Date().toISOString() }
      },
      async readArticle(input): Promise<ArticleDocument> {
        return {
          urlHash: 'browser-unavailable',
          url: input.url,
          status: 'failed',
          title: input.title ?? input.url,
          blocks: [],
          plainText: '',
          fallbackExcerpt: input.fallbackExcerpt,
          error: tr('common.theBrowserPreviewModeDoes3'),
          fetchedAt: new Date().toISOString(),
        }
      },
      async searchLocal(): Promise<never[]> { return [] },
    },
    swarm: {
      async run(): Promise<{ ok: false; errorCode: 'unsupported'; error: string }> {
        return {
          ok: false,
          errorCode: 'unsupported',
          error: tr('common.theBrowserPreviewModeDoes4'),
        }
      },
      async abort(): Promise<boolean> { return false },
      async listRuns(): Promise<never[]> { return [] },
      async getRun(): Promise<null> { return null },
      async deleteRun(): Promise<boolean> { return false },
      async listInterviews(): Promise<never[]> { return [] },
      async ask(): Promise<{ ok: false; errorCode: 'unsupported'; error: string }> {
        return {
          ok: false,
          errorCode: 'unsupported',
          error: tr('common.browserPreviewModeDoesNot5'),
        }
      },
      async abortInterview(): Promise<boolean> { return false },
      async listFailedInterviewUsage(): Promise<never[]> { return [] },
      async clearInterviews(): Promise<boolean> { return false },
      onEvent(): () => void { return () => {} },
    },
  }
}
