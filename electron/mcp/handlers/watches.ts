import { getObservedRadar } from '../../backend/observed-radar'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { SourceProxyMode } from '../../../src/contracts/source-routing'
import type { TopicCategory } from '../../../src/contracts/glassnews'
import type { AgentApiSettings } from '../../../src/contracts/agent'
import { AGENT_MCP_SERVER_VERSION, DEFAULT_AGENT_PORT } from '../../../src/contracts/agent'
import type { TranslationTargetLang } from '../../../src/contracts/translation'
import { isTranslationTargetLang } from '../../../src/contracts/translation'
import type { FreeTranslationRequest, FreeTranslationRunResult } from '../../free-translation'
import { runFreeDirectTranslation } from '../../free-translation'
import type { FetchLike } from '../../backend/net-client'
import { getBurstRadarSnapshot, getTopicSpreadTimeline } from '../../backend/lifecycle'
import type { BurstRadarSnapshot } from '../../../src/contracts/lifecycle'
import { sanitizeAutomationSettings } from '../../../src/contracts/automation-settings'
import { SOURCE_PACKS, isPackSourceDisabled, listPackSourceIds } from '../../../src/contracts/desktop-source-packs'
import { AGENT_WEBHOOK_PUSH_COOLDOWN_MS, validateAgentWebhookDigestArgs } from '../../../src/contracts/webhook-push'
import { redactSensitivePayload, redactSensitiveText } from '../redaction'
import { MCP_RESOURCE_MAP, getMcpPromptDefinition, getMcpToolDefinition, type McpPromptDefinition } from '../tools-registry'
import { buildTopicProvenancePacket, RUMOR_NEUTRAL_DISCLAIMER } from '../../backend/provenance'
import { listRumorTopics } from '../../backend/rumor-engine'
import { buildSourceQualityReport } from '../../backend/source-quality'
import { buildDossierPacket, buildDossierPacketForTopic, listDossiers } from '../../backend/dossier-store'
import { buildCreatorBrief, buildResearchBrief } from '../../../src/lib/creator-briefs'
import { buildCitationExport } from '../../../src/lib/citation-export'
import type { CitationFormat, DossierEvidencePacket, DossierPlatform, DossierStatus } from '../../../src/contracts/dossier'
import type { RumorDomain, RumorState } from '../../../src/contracts/provenance'
import { askLocalLibrary, getTopicCoverage, type LibraryQaInput } from '../../backend/library-qa'
import {
  SEARCH_PROVIDER_META,
  providerRequiresApiKey,
  searchWatchRowToFeed,
  webWatchRowToSource,
} from '../../backend/r20-watch-rows'
import { isPrivateOrReservedHost } from '../../backend/url-safety'
import { computeLocalReadingStats } from '../../backend/reading-stats'
import { generateWeeklyReview } from '../../backend/weekly-review'
import type { CopilotScopeKind, LibraryQaResult, SearchWatchProviderId } from '../../../src/contracts/r20'
import { isSearchWatchProviderId } from '../../../src/contracts/r20'

export type ToolErrorCode =
  | 'INVALID_ARGUMENT'
  | 'UNKNOWN_TOOL'
  | 'UNKNOWN_RESOURCE'
  | 'NOT_FOUND'
  | 'WRITE_DISABLED'
  | 'WEBHOOK_DISABLED'
  | 'WEBHOOK_RATE_LIMITED'
  | 'WEBHOOK_DELIVERY_FAILED'
import { ToolFailure, asFiniteNumber, asRecord, asString, asStringArray, clampInt, dbOrThrow, type HandlerHost, type ToolEnvelope } from './shared'

/**
 * 无脚本网页监测源与主题搜索追踪源只读工具（零密钥）。
 */

export function listWebWatchesRead(host: HandlerHost, args: Record<string, unknown>): Record<string, unknown> {
    const enabledOnly = args.enabledOnly === true
    const limit = clampInt(args.limit, 50, 1, 100)
    const rows = dbOrThrow(host.withDb((db) => host.rows(db, 'SELECT * FROM web_watch_sources ORDER BY updated_at DESC'), []))
    const all = rows.map((row) => webWatchRowToSource(row))
    const webWatches = (enabledOnly ? all.filter((item) => item.enabled) : all).slice(0, limit)
    return {
      total: webWatches.length,
      webWatches,
      ...(webWatches.length === 0
        ? { note: '本机尚未配置无脚本网页监测源；可在桌面端「设置 → 信源与质量 → 高级采集与同步」用可视化点选向导创建。' }
        : {}),
    }
  }

export function listSearchWatchesRead(host: HandlerHost, args: Record<string, unknown>): Record<string, unknown> {
    const enabledOnly = args.enabledOnly === true
    const provider = isSearchWatchProviderId(args.provider) ? (args.provider as SearchWatchProviderId) : undefined
    const limit = clampInt(args.limit, 50, 1, 100)
    const rows = dbOrThrow(host.withDb((db) => host.rows(db, 'SELECT * FROM search_watch_feeds ORDER BY updated_at DESC'), []))
    const all = rows.map((row) => searchWatchRowToFeed(row))
    const searchWatches = all
      .filter((feed) => (!enabledOnly || feed.enabled) && (!provider || feed.provider === provider))
      .slice(0, limit)
      .map((feed) => ({ ...feed, requiresUserKey: providerRequiresApiKey(feed.provider) }))
    return {
      total: searchWatches.length,
      searchWatches,
      providers: SEARCH_PROVIDER_META.map((meta) => ({ id: meta.id, kind: meta.kind, requiresUserKey: meta.requiresApiKey })),
      ...(searchWatches.length === 0
        ? { note: '本机尚未配置主题搜索追踪源；可在桌面端「设置 → 信源与质量 → 高级采集与同步」创建（默认的 bing-news-rss 无需密钥）。' }
        : {}),
    }
  }

export function readWatchesOverview(host: HandlerHost): Record<string, unknown> {
    const web = listWebWatchesRead(host, { limit: 100 })
    const search = listSearchWatchesRead(host, { limit: 100 })
    const webWatches = Array.isArray(web.webWatches) ? (web.webWatches as unknown[]) : []
    const searchWatches = Array.isArray(search.searchWatches) ? (search.searchWatches as unknown[]) : []
    return {
      webWatches,
      searchWatches,
      providers: Array.isArray(search.providers) ? search.providers : [],
      counts: { webWatches: webWatches.length, searchWatches: searchWatches.length },
    }
  }

