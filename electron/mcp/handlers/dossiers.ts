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
import { buildEntityBriefPrompt } from './r23-curation'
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
 * 选题单证据包、创作包、覆盖盲点与周报提示词（只读）。
 */

export function resolvePacketForMcp(host: HandlerHost, args: Record<string, unknown>): DossierEvidencePacket {
    const dossierId = typeof args.dossierId === 'string' ? args.dossierId.trim() : ''
    const topicId = typeof args.topicId === 'string' ? args.topicId.trim() : ''
    if (!dossierId && !topicId) {
      throw new ToolFailure('INVALID_ARGUMENT', 'dossierId 与 topicId 至少提供一个。')
    }
    const packet = dbOrThrow(host.withDb((db) => {
      if (dossierId) return buildDossierPacket(db, dossierId)
      return buildDossierPacketForTopic(db, topicId, 'research')
    }, null))
    if (!packet) {
      throw new ToolFailure('NOT_FOUND', dossierId ? `未找到选题单：${dossierId}` : `未找到议题：${topicId}`)
    }
    return packet
  }

export function listDossiersRead(host: HandlerHost, args: Record<string, unknown>): Record<string, unknown> {
    const status = typeof args.status === 'string' ? args.status : 'all'
    const targetPlatform = typeof args.targetPlatform === 'string' ? args.targetPlatform : 'all'
    const query = typeof args.query === 'string' ? args.query.trim() : undefined
    const limit = typeof args.limit === 'number' && Number.isFinite(args.limit)
      ? Math.min(100, Math.max(1, Math.round(args.limit)))
      : 30
    const dossiers = dbOrThrow(host.withDb(
      (db) => listDossiers(db, {
        status: status as DossierStatus | 'all',
        targetPlatform: targetPlatform as DossierPlatform | 'all',
        query,
        limit,
      }),
      [],
    ))
    return { total: dossiers.length, dossiers }
  }

export function getDossierPacketRead(host: HandlerHost, args: Record<string, unknown>): DossierEvidencePacket {
    return resolvePacketForMcp(host, args)
  }

export function buildCreatorBriefRead(host: HandlerHost, args: Record<string, unknown>): Record<string, unknown> {
    const packet = resolvePacketForMcp(host, args)
    const rawPlatform = typeof args.platform === 'string' ? args.platform : packet.dossier.targetPlatform || 'research'
    const platform: DossierPlatform = rawPlatform === 'wechat' || rawPlatform === 'bilibili' || rawPlatform === 'xiaohongshu' || rawPlatform === 'research'
      ? rawPlatform
      : 'research'
    const rawFormat = typeof args.format === 'string' ? args.format : 'markdown'
    if (rawFormat === 'csl-json' || rawFormat === 'bibtex' || rawFormat === 'ris' || rawFormat === 'gbt7714' || rawFormat === 'apa7') {
      const citation = buildCitationExport(packet, rawFormat as CitationFormat)
      return {
        dossierId: packet.dossier.id,
        title: packet.dossier.title,
        platform,
        format: rawFormat,
        content: citation.content,
        filename: citation.filename,
        hasUnverifiedOrDebunked: packet.hasUnverifiedOrDebunked,
        disclaimer: packet.disclaimer,
      }
    }
    if (platform === 'research') {
      return {
        dossierId: packet.dossier.id,
        title: packet.dossier.title,
        platform,
        format: 'markdown',
        content: buildResearchBrief(packet),
        hasUnverifiedOrDebunked: packet.hasUnverifiedOrDebunked,
        disclaimer: packet.disclaimer,
      }
    }
    const briefFormat = rawFormat === 'wechat-html' && platform === 'wechat' ? 'wechat-html' : 'markdown'
    const brief = buildCreatorBrief(packet, platform, briefFormat)
    return {
      dossierId: packet.dossier.id,
      title: packet.dossier.title,
      platform: brief.platform,
      format: brief.format,
      content: brief.content,
      ...(brief.safeHtml ? { safeHtml: brief.safeHtml } : {}),
      hasUnverifiedOrDebunked: packet.hasUnverifiedOrDebunked,
      disclaimer: packet.disclaimer,
    }
  }

export function buildBlindspotPrompt(host: HandlerHost, definition: McpPromptDefinition, args: Record<string, unknown>): Record<string, unknown> {
    const topicId = typeof args.topicId === 'string' ? args.topicId.trim() : ''
    if (!topicId) throw new ToolFailure('INVALID_ARGUMENT', 'blindspot_analysis 需要 topicId。')
    const coverage = dbOrThrow(host.withDb((db) => getTopicCoverage(db, topicId), null))
    if (!coverage) throw new ToolFailure('NOT_FOUND', `未找到议题：${topicId}`)
    const detail = dbOrThrow(host.withDb((db) => {
      const topic = host.row(db, 'SELECT id, headline, neutral_summary FROM topics WHERE id = ?', [topicId])
      return topic ? { headline: asString(topic.headline), summary: asString(topic.neutral_summary) } : null
    }, null))
    const bucketLines = coverage.buckets.map(
      (bucket) =>
        `- ${bucket.dimension}（${bucket.label}）：${bucket.count} 个独立来源，占比 ${(bucket.share * 100).toFixed(0)}%${bucket.outlets.length ? `；代表来源：${bucket.outlets.join('、')}` : ''}`,
    )
    const blindspotLines = coverage.blindspots.length > 0
      ? coverage.blindspots.map((hint) => `- ${hint}`).join('\n')
      : '- 五维均有独立来源覆盖；仍请核对一手原文与可核验时间戳。'
    const instruction = `请基于以下 GlassNews 本地确定性计算的信源覆盖结构，做一次「信源覆盖盲点分析」：
- 仅基于覆盖结构给出中性的补源、交叉核对与查阅建议，不得评价任何立场、倾向或真实性结论。
- 严禁编造未在覆盖结构中出现的来源、数字或发布时间；未知发布时间只能标注本机观测时间。
- 如议题涉及未证实或已辟谣线索，请保留中性风险提示。
- 不要调用任何付费工具；本提示词仅用于文本分析。

### 议题
${detail?.headline ?? topicId}
${detail?.summary ?? ''}

### 五维覆盖（独立来源 ${coverage.independentSourceCount} 个，已折叠相似转载 ${coverage.collapsedReprintCount} 条）
${bucketLines.join('\n')}

已覆盖维度：${coverage.coveredDimensions.join(', ') || '（暂无）'}
缺失维度：${coverage.missingDimensions.join(', ') || '（无）'}

### 中性盲点提示
${blindspotLines}

### 中性声明
${coverage.neutralityNote}`
    return {
      description: definition.description,
      messages: [
        {
          role: 'user',
          content: { type: 'text', text: redactSensitiveText(instruction) },
        },
      ],
    }
  }

  export function buildWeeklyIntelligencePrompt(
    host: HandlerHost,
    def: McpPromptDefinition,
    args: Record<string, unknown>,
  ): { description: string; messages: Array<{ role: string; content: { type: string; text: string } }> } {
    const weekKeyRaw = asString(args.weekKey).trim()
    if (weekKeyRaw && !/^\d{4}-W\d{2}$/.test(weekKeyRaw)) {
      throw new ToolFailure('INVALID_ARGUMENT', 'weekKey 格式应为 YYYY-Www（如 2026-W51）。')
    }
    const review = dbOrThrow(host.withDb(
      (db) => generateWeeklyReview(db, {
        ...(weekKeyRaw ? { weekKey: weekKeyRaw } : {}),
        now: new Date(host.nowMs()),
        persist: false,
        maxTopics: 10,
      }),
      null,
    ))
    const dataText = review
      ? JSON.stringify(review.payload, null, 2).slice(0, 14_000)
      : '（本机尚未生成周报数据：请先运行 GlassNews 桌面端完成一次同步后重试。）'
    const instruction = [
      '请基于以下 GlassNews 本地周报数据撰写「一周情报复盘与下周选题规划」：',
      '- 严格只使用周报中的真实议题、来源计数、阅读统计、变化记录与信源健康数据，不得编造任何数据、日期或来源。',
      '- 结构：1) 本周三条主线（引用周报中的 topicId 与标题）；2) 值得继续追踪的重要变化；3) 阅读行为与信源健康观察；4) 下周 3-5 个可执行选题建议（说明切入角度与所需补源）。',
      '- 如包含未证实或已辟谣议题，必须保留中性风险提示，不得把传闻写成事实。',
      '',
      '### 本地周报数据',
      dataText,
    ].join('\n')
    return {
      description: def.description,
      messages: [
        {
          role: 'user',
          content: { type: 'text', text: redactSensitiveText(instruction) },
        },
      ],
    }
  }

export async function handleGetPrompt(host: HandlerHost, name: string, rawArgs: unknown = {}): Promise<ToolEnvelope> {
    const def = getMcpPromptDefinition(name)
    if (!def) return host.fail('UNKNOWN_TOOL', `未知提示词：${name}`)
    try {
      const args = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)
        ? (rawArgs as Record<string, unknown>)
        : {}
      if (name === 'blindspot_analysis') {
        return { ok: true, data: buildBlindspotPrompt(host, def, args) }
      }
      if (name === 'weekly_intelligence_review') {
        return { ok: true, data: buildWeeklyIntelligencePrompt(host, def, args) }
      }
      if (name === 'entity_30d_brief') {
        return { ok: true, data: buildEntityBriefPrompt(host, def, args) }
      }
      const hasTarget = Boolean(
        (typeof args.dossierId === 'string' && args.dossierId.trim())
        || (typeof args.topicId === 'string' && args.topicId.trim()),
      )
      const packet = hasTarget ? resolvePacketForMcp(host, args) : null
      const briefContext = packet ? buildResearchBrief(packet) : '（未传入 dossierId/topicId：请先调用 list_dossiers 或 get_dossier_packet 获取真实证据包后再开始写作。）'
      const rumorRule = packet?.hasUnverifiedOrDebunked
        ? `\n- 强制风险声明：本选题包含未证实或已辟谣线索，必须在正文显著位置保留中性提示：「${packet.disclaimer || RUMOR_NEUTRAL_DISCLAIMER}」。`
        : ''
      let instruction = ''
      if (name === 'wechat_article') {
        instruction = `请基于以下 GlassNews 真实证据包撰写微信公众号深度长文：\n- 严禁编造任何数据、日期或原话；所有事实引用必须使用 [n] 编号并与文末参考来源一一对应。\n- 正文不得包含外链 <a> 标签（仅允许纯文本与 [n] 上标尾注）。\n- 严守时间诚实原则：未知发布时间的来源仅可标注“收录/观察时间”，不得推断或声称其原始发布时间。${rumorRule}\n\n${briefContext}`
      } else if (name === 'bilibili_script') {
        instruction = `请基于以下 GlassNews 真实证据包撰写 B 站视频脚本：\n- 包含 15 秒开场 Hook、两栏口播/画面分镜表、00:00 章节时间戳与置顶评论出处清单。\n- 所有数据与原句必须可回溯到证据包中的 [n] 编号，不得编造来源或未知发布时间。${rumorRule}\n\n${briefContext}`
      } else if (name === 'xiaohongshu_cards') {
        instruction = `请基于以下 GlassNews 真实证据包撰写小红书图文与 3:4 信息图卡文案：\n- 提供 3 个备选标题、短段正文（适合移动端扫读）、话题标签与透明来源尾注。\n- 严禁夸大未证实消息；如涉及未知发布时间，仅标注观察/收录时间。${rumorRule}\n\n${briefContext}`
      } else {
        const savedDraft = packet?.dossier.draftMarkdown?.trim()
        const draftSection = savedDraft
          ? `\n\n### 待核查草稿\n\n${savedDraft}`
          : '\n\n### 待核查草稿\n\n（当前选题单尚未保存草稿正文，请先向用户索取待核查文本，或基于下方证据包指出关键核查点。）'
        instruction = `请作为审稿编辑，逐条核查以下 GlassNews 选题单草稿与真实证据包：\n1. 检查所有 [n] 引用编号是否在证据包来源范围内；\n2. 检查数字、金额、百分比与日期是否有对应来源支撑；\n3. 检查未知发布时间的来源是否被误写成具体发布时间；\n4. 检查未证实/已辟谣议题是否已附带显著中性风险提示。${rumorRule}${draftSection}\n\n### 证据包参考\n\n${briefContext}`
      }
      return {
        ok: true,
        data: {
          description: def.description,
          messages: [
            {
              role: 'user',
              content: { type: 'text', text: redactSensitiveText(instruction) },
            },
          ],
        },
      }
    } catch (error) {
      if (error instanceof ToolFailure) return host.fail(error.code, error.message)
      return host.fail('INTERNAL_ERROR', redactSensitiveText(error instanceof Error ? error.message : String(error)))
    }
  }

  /** CLI `glassnews status` 使用的本地诊断摘要（不含密钥）。 */
