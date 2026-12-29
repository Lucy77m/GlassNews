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
 * 自动化与工作台状态只读工具：status/filters、规则、专业源包、Webhook 渠道与摘要推送（写门控）。
 */

export function readStatus(host: HandlerHost): Record<string, unknown> {
    const dbInfo = dbOrThrow(host.withDb((db) => {
      const versionRow = host.row(db, "SELECT value FROM schema_meta WHERE key = 'version'")
      const topics = host.row(db, 'SELECT COUNT(*) AS n FROM topics')
      const sources = host.row(db, 'SELECT COUNT(*) AS n FROM sources')
      const feeds = host.row(db, 'SELECT COUNT(*) AS n FROM feeds')
      return {
        schemaVersion: Number(versionRow?.value ?? 0) || undefined,
        topics: Number(topics?.n ?? 0),
        sources: Number(sources?.n ?? 0),
        feeds: Number(feeds?.n ?? 0),
      }
    }, { schemaVersion: undefined as number | undefined, topics: 0, sources: 0, feeds: 0 }))
    const agent = host.getAgentSettings()
    return {
      app: 'GlassNews',
      version: AGENT_MCP_SERVER_VERSION,
      dbReady: existsSync(host.getDbPath()),
      schemaVersion: dbInfo.schemaVersion,
      counts: { topics: dbInfo.topics, sources: dbInfo.sources, feeds: dbInfo.feeds },
      permissions: {
        allowWrites: agent.allowWrites,
        allowAiExecution: agent.allowAiExecution,
        allowWebhookPush: agent.allowWebhookPush,
      },
      mcpEndpointEnabled: agent.enabled,
      mcpPort: agent.port,
    }
  }

export function readFilters(host: HandlerHost): Record<string, unknown> {
    const settings = host.getSettings()
    const sources = asRecord(settings.sources)
    const navigation = asRecord(settings.navigation)
    return {
      mutedKeywords: asStringArray(sources.mutedKeywords, 100),
      boostKeywords: asStringArray(sources.boostKeywords, 100),
      customTopics: Array.isArray(navigation.customTopics) ? navigation.customTopics.slice(0, 50) : [],
    }
  }


export function listRules(host: HandlerHost): Record<string, unknown> {
    const automation = sanitizeAutomationSettings(asRecord(host.getSettings().automation))
    const matchRows = dbOrThrow(host.withDb(
      (db) => host.rows(db, 'SELECT rule_id, COUNT(*) AS matches, MAX(matched_at) AS last_matched FROM rule_matches GROUP BY rule_id'),
      [],
    ))
    const stats = new Map<string, { matches: number; lastMatchedAt?: string }>()
    for (const row of matchRows) {
      const ruleId = asString(row.rule_id)
      if (!ruleId) continue
      stats.set(ruleId, {
        matches: Number(row.matches ?? 0),
        ...(asString(row.last_matched) ? { lastMatchedAt: asString(row.last_matched) } : {}),
      })
    }
    return {
      rules: automation.rules.map((rule) => {
        const stat = stats.get(rule.id)
        return {
          id: rule.id,
          name: rule.name,
          enabled: rule.enabled,
          ...(rule.templateId ? { templateId: rule.templateId } : {}),
          conditions: rule.conditions,
          actions: rule.actions,
          matchesCount: stat?.matches ?? 0,
          ...(stat?.lastMatchedAt ? { lastMatchedAt: stat.lastMatchedAt } : {}),
          createdAt: rule.createdAt,
          updatedAt: rule.updatedAt,
        }
      }),
      count: automation.rules.length,
    }
  }

export function listSourcePacks(host: HandlerHost): Record<string, unknown> {
    const settings = host.getSettings()
    const sources = asRecord(settings.sources)
    const networkMode = sources.networkMode === 'global' ? 'global' : 'cn-direct'
    const enabledPacks = asRecord(sources.enabledSourcePacks)
    const disabledPackSources = asStringArray(sources.disabledPackSources, 200)
    const packs = SOURCE_PACKS.map((pack) => ({
      id: pack.id,
      name: pack.name,
      description: pack.description,
      networkMode: pack.networkMode,
      enabled: enabledPacks[pack.id] === true,
      availableInCurrentNetworkMode: pack.networkMode === 'cn-direct' || networkMode === 'global',
      adapters: pack.adapters.map((adapter) => ({
        id: adapter.id,
        label: adapter.label,
        category: adapter.category,
        hasFullText: adapter.hasFullText,
      })),
      feeds: pack.feeds.map((feed) => ({
        id: feed.id,
        label: feed.label,
        url: feed.url,
        category: feed.category,
        disabled: isPackSourceDisabled(disabledPackSources, feed.id),
      })),
      sourceCount: listPackSourceIds(pack).length,
    }))
    return {
      currentNetworkMode: networkMode,
      availableInCurrentNetworkMode: networkMode === 'global' || packs.some((pack) => pack.networkMode === 'cn-direct'),
      packs,
      count: packs.length,
      ...(networkMode === 'global' ? {} : { note: '纯国内直连模式下，cn-direct 源包启用即生效；global 源包仅在你显式切换为「全球全源」后并入同步，绝不静默修改网络模式。' }),
    }
  }

export function listWebhookChannels(host: HandlerHost): Record<string, unknown> {
    const automation = sanitizeAutomationSettings(asRecord(host.getSettings().automation))
    const statRows = dbOrThrow(host.withDb(
      (db) => host.rows(db, 'SELECT channel_id, status, COUNT(*) AS n, MAX(delivered_at) AS last_at FROM webhook_deliveries GROUP BY channel_id, status'),
      [],
    ))
    const statsByChannel = new Map<string, { sent: number; failed: number; skipped: number; blocked: number; lastDeliveryAt?: string }>()
    for (const row of statRows) {
      const channelId = asString(row.channel_id)
      if (!channelId) continue
      const current = statsByChannel.get(channelId) ?? { sent: 0, failed: 0, skipped: 0, blocked: 0 }
      const count = Number(row.n ?? 0)
      const status = asString(row.status)
      if (status === 'sent') current.sent += count
      else if (status === 'failed') current.failed += count
      else if (status === 'skipped') current.skipped += count
      else if (status === 'blocked') current.blocked += count
      const lastAt = asString(row.last_at)
      if (lastAt && (!current.lastDeliveryAt || lastAt > current.lastDeliveryAt)) current.lastDeliveryAt = lastAt
      statsByChannel.set(channelId, current)
    }
    return {
      channels: automation.webhooks.map((channel) => ({
        id: channel.id,
        name: channel.name,
        type: channel.type,
        enabled: channel.enabled,
        hasSecretConfigured: channel.hasSecretConfigured === true || Boolean(channel.maskedEndpoint),
        ...(channel.maskedEndpoint ? { maskedEndpoint: channel.maskedEndpoint } : {}),
        triggers: channel.triggers,
        quietHoursMode: channel.quietHoursMode,
        ...(channel.customQuietStart ? { customQuietStart: channel.customQuietStart } : {}),
        ...(channel.customQuietEnd ? { customQuietEnd: channel.customQuietEnd } : {}),
        safeOptions: {
          ...(channel.options?.barkLevel ? { barkLevel: channel.options.barkLevel } : {}),
          ...(channel.options?.ntfyPriority !== undefined ? { ntfyPriority: channel.options.ntfyPriority } : {}),
          ...(channel.options?.useProxy !== undefined ? { useProxy: channel.options.useProxy } : {}),
        },
        deliveryStats: statsByChannel.get(channel.id) ?? { sent: 0, failed: 0, skipped: 0, blocked: 0 },
        createdAt: channel.createdAt,
        updatedAt: channel.updatedAt,
      })),
      count: automation.webhooks.length,
    }
  }


export async function sendWebhookDigest(host: HandlerHost, args: Record<string, unknown>): Promise<ToolEnvelope> {
    const validation = validateAgentWebhookDigestArgs(args)
    if (!validation.ok) return host.fail('INVALID_ARGUMENT', validation.message)
    const value = validation.value
    const now = host.nowMs()
    const last = host.webhookPushAt.get(value.channelId)
    if (last !== undefined && now - last < AGENT_WEBHOOK_PUSH_COOLDOWN_MS) {
      const waitSeconds = Math.max(1, Math.ceil((AGENT_WEBHOOK_PUSH_COOLDOWN_MS - (now - last)) / 1000))
      return host.fail('WEBHOOK_RATE_LIMITED', `Webhook 推送冷却中，请等待 ${waitSeconds} 秒后再试。`)
    }
    const result = await host.dispatchDesktopAction('send_webhook_digest', {
      channelId: value.channelId,
      title: value.title,
      ...(value.summary ? { summary: value.summary } : {}),
      items: value.items,
    })
    if (result.ok) host.webhookPushAt.set(value.channelId, now)
    return result
  }

