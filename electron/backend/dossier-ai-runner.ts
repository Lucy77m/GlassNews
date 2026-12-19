import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type {
  DossierAiFactCheckClaim,
  DossierAiFactCheckPayload,
  DossierAiOutlinePayload,
  DossierAiOutlineSection,
  DossierAiRunResult,
  DossierDraftMode,
  DossierEvidencePacket,
  DossierPlatform,
  FactCheckVerdict,
} from '../../src/contracts/dossier'
import type { BackendDebateInput } from '../../src/contracts/backend'
import {
  callStructuredProvider,
  redactSecretText,
  type StructuredCallOptions,
  type StructuredCallResult,
} from './provider'

export const DOSSIER_AI_NOTICE = 'AI 辅助草稿 · 请人工复核'
const DEFAULT_DOSSIER_TOKEN_BUDGET = 12_000
const MIN_OUTPUT_TOKENS = 256
const MAX_OUTPUT_TOKENS = 4096

function estimatePromptTokens(text: string): number {
  if (!text) return 0
  // Conservative mixed CJK/ASCII estimate: ~1.5 chars per token for CJK, ~3.5 for ASCII
  let cjk = 0
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) > 0x2e7f) cjk += 1
  }
  const ascii = text.length - cjk
  return Math.ceil(cjk / 1.4 + ascii / 3.5)
}

function enforceTokenBudget(
  prompt: string,
  tokenBudget: number,
): { prompt: string; maxOutputTokens: number; estimatedInputTokens: number; trimmed: boolean } {
  const safeBudget = Math.max(1024, Math.floor(tokenBudget))
  const reservedOutput = Math.min(MAX_OUTPUT_TOKENS, Math.max(MIN_OUTPUT_TOKENS, Math.floor(safeBudget * 0.35)))
  const maxInputTokens = Math.max(512, safeBudget - reservedOutput)
  const initialTokens = estimatePromptTokens(prompt)

  let finalPrompt = prompt
  let trimmed = false
  if (initialTokens > maxInputTokens) {
    const ratio = maxInputTokens / initialTokens
    const targetChars = Math.max(400, Math.floor(prompt.length * ratio * 0.92))
    const notice = '\n\n[注：输入证据已按 dossierTokenBudget 硬上限截断，请仅基于上方保留内容输出。]'
    finalPrompt = `${prompt.slice(0, Math.max(200, targetChars - notice.length))}${notice}`
    trimmed = true
  }

  const estimatedInputTokens = estimatePromptTokens(finalPrompt)
  const remainingForOutput = Math.max(MIN_OUTPUT_TOKENS, safeBudget - estimatedInputTokens)
  const maxOutputTokens = Math.min(MAX_OUTPUT_TOKENS, remainingForOutput)
  return { prompt: finalPrompt, maxOutputTokens, estimatedInputTokens, trimmed }
}
const VALID_VERDICTS = new Set<FactCheckVerdict>([
  'supported',
  'conflict',
  'missing_evidence',
  'rumor_risk',
])

export interface DossierAiProviderConfig {
  providerId: string
  kind: BackendDebateInput['kind']
  baseUrl: string
  model: string
  secret?: string
  tokenBudget?: number
}

export type StructuredProviderCaller = (
  input: Pick<BackendDebateInput, 'kind' | 'baseUrl' | 'model'>,
  prompt: string,
  secret?: string,
  options?: StructuredCallOptions,
) => Promise<StructuredCallResult>

const activeRuns = new Map<string, AbortController>()

export function abortDossierAiRun(dossierId: string): boolean {
  const controller = activeRuns.get(dossierId)
  if (!controller) return false
  controller.abort()
  activeRuns.delete(dossierId)
  return true
}

function insertDraftRow(
  db: DatabaseSync,
  row: {
    id: string
    dossierId: string
    mode: DossierDraftMode
    targetPlatform: DossierPlatform
    providerId: string
    providerKind: string
    model: string
    tokenBudget: number
    startedAt: string
  },
): void {
  db.prepare(
    `INSERT INTO dossier_drafts (
      id, dossier_id, mode, target_platform, provider_id, provider_kind, model,
      status, token_budget, tokens_used, usage_estimated, started_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'running', ?, 0, 1, ?)`,
  ).run(
    row.id,
    row.dossierId,
    row.mode,
    row.targetPlatform,
    row.providerId,
    row.providerKind,
    row.model,
    row.tokenBudget,
    row.startedAt,
  )
}

function finalizeDraftRow(
  db: DatabaseSync,
  row: {
    id: string
    status: 'completed' | 'failed' | 'aborted'
    tokensUsed: number
    usageEstimated: boolean
    payloadJson?: string
    errorCode?: string
    errorMessage?: string
    completedAt: string
    durationMs: number
  },
): void {
  db.prepare(
    `UPDATE dossier_drafts
     SET status = ?, tokens_used = ?, usage_estimated = ?,
         payload_json = ?, error_code = ?, error_message = ?,
         completed_at = ?, duration_ms = ?
     WHERE id = ?`,
  ).run(
    row.status,
    row.tokensUsed,
    row.usageEstimated ? 1 : 0,
    row.payloadJson ?? null,
    row.errorCode ?? null,
    row.errorMessage ?? null,
    row.completedAt,
    row.durationMs,
    row.id,
  )
}

export function extractFirstJsonObject(raw: string): Record<string, unknown> | null {
  const text = String(raw ?? '').trim()
  if (!text) return null
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const candidate = fenced ? fenced[1].trim() : text
  try {
    const parsed = JSON.parse(candidate)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
  } catch {
    // Fall through to brace scan
  }
  const start = candidate.indexOf('{')
  const end = candidate.lastIndexOf('}')
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(candidate.slice(start, end + 1))
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>
      }
    } catch {
      return null
    }
  }
  return null
}

function buildEvidenceContextBlock(packet: DossierEvidencePacket): string {
  const sourceLines = packet.sources.slice(0, 30).map((s) => {
    const timeNote =
      s.timeBasis === 'source-published' || s.timeBasis === 'source-updated'
        ? `发布时间=${s.publishedAt ?? '未知'}`
        : `发布时间未知（时间依据=${s.timeBasis}，首次观测=${s.observedAt}）`
    return `[sourceId="${s.sourceId}" ref=${s.refIndex}] (${s.sourceLabel} | ${timeNote} | rumor=${s.rumorSignal})\n标题：${s.title}\n摘录：${s.excerpt.slice(0, 260)}\n链接：${s.url}`
  })

  const highlightLines = packet.highlights.slice(0, 20).map(
    (h) =>
      `[highlightId="${h.id}"] 《${h.articleTitle}》\n引文：${h.quoteText.slice(0, 220)}\n批注：${h.note || '无'}`,
  )

  const noteLines = packet.notes.slice(0, 10).map(
    (n) => `[note="${n.title}"] ${n.content.slice(0, 240)}`,
  )

  const rumorLines = packet.rumorAlerts.map(
    (r) => `- ${r.headline}（状态：${r.effectiveState}；声明：${r.disclaimer}）`,
  )

  return [
    `## 选题单\n标题：${packet.dossier.title}\n角度笔记：${packet.dossier.angleNote || '无'}`,
    rumorLines.length > 0 ? `## 传闻/核查风险\n${rumorLines.join('\n')}` : '',
    `## 可引用信源（只允许引用下列 sourceId）\n${sourceLines.join('\n\n') || '无'}`,
    highlightLines.length > 0 ? `## 用户高亮摘录（只允许引用下列 highlightId）\n${highlightLines.join('\n\n')}` : '',
    noteLines.length > 0 ? `## 用户笔记\n${noteLines.join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n')
}

export function buildDossierOutlinePrompt(
  packet: DossierEvidencePacket,
  platform: DossierPlatform,
): string {
  return [
    `你是 GlassNews 的证据约束写作助手。请基于下列选题单证据包，为目标平台「${platform}」生成结构化创作大纲。`,
    '',
    '## 硬性规则',
    '- 严禁编造任何未在证据包中出现的事实、数字、日期或信源 ID。',
    '- citedSourceIds 只能填入下方证据包中真实存在的 sourceId 字符串；citedHighlightIds 只能填入真实存在的 highlightId 字符串。',
    '- 如果某条信源标注“发布时间未知”，绝不能将其观测时间写成发布时间。',
    '- 若证据包包含传闻/辟谣风险，必须在 rumorCaution 中给出中立风险提示。',
    '- 只输出单个 JSON 对象，不要代码块围栏或多余说明。',
    '',
    '## 输出 JSON Schema',
    '{',
    '  "titleSuggestions": ["标题建议1", "标题建议2", "标题建议3"],',
    '  "leadHook": "开篇切入导语",',
    '  "rumorCaution": "若含传闻/辟谣则必填中立风险提示，否则可为空字符串",',
    '  "sections": [',
    '    { "heading": "段落小标题", "points": ["要点1", "要点2"], "citedSourceIds": ["src-id"], "citedHighlightIds": ["hl-id"], "needsVerification": false }',
    '  ]',
    '}',
    '',
    buildEvidenceContextBlock(packet),
  ].join('\n')
}

export function buildDossierFactCheckPrompt(
  packet: DossierEvidencePacket,
  draftMarkdown: string,
): string {
  return [
    '你是 GlassNews 的证据核查助手。请逐条核对下方用户草稿中的事实主张是否被选题单证据包支持。',
    '',
    '## 硬性规则',
    '- 只输出单个 JSON 对象，不要代码块围栏或多余说明。',
    '- verdict 仅允许 4 个值：supported | conflict | missing_evidence | rumor_risk。',
    '- sourceId 只能填写下方证据包中真实存在的 sourceId，找不到证据时留空并将 verdict 设为 missing_evidence。',
    '- 若草稿涉及传闻/已辟谣议题但未注明风险，请标注 rumor_risk。',
    '',
    '## 输出 JSON Schema',
    '{',
    '  "summary": "一句话总结核查结论",',
    '  "claims": [',
    '    { "claim": "草稿中的具体主张", "verdict": "supported|conflict|missing_evidence|rumor_risk", "reason": "核查依据", "sourceId": "真实sourceId或空字符串" }',
    '  ]',
    '}',
    '',
    '## 待核查草稿',
    draftMarkdown.slice(0, 12_000),
    '',
    buildEvidenceContextBlock(packet),
  ].join('\n')
}

export function sanitizeAiOutlinePayload(
  rawObj: Record<string, unknown>,
  packet: DossierEvidencePacket,
  platform: DossierPlatform,
): DossierAiOutlinePayload {
  const validSourceMap = new Map(packet.sources.map((s) => [s.sourceId, s]))
  const validHighlightIds = new Set(packet.highlights.map((h) => h.id))
  const strippedHallucinatedIds: string[] = []

  const titleSuggestions = Array.isArray(rawObj.titleSuggestions)
    ? rawObj.titleSuggestions
        .map((v) => String(v ?? '').trim())
        .filter(Boolean)
        .slice(0, 5)
    : [packet.dossier.title]

  const leadHook = String(rawObj.leadHook ?? '').trim() || packet.dossier.angleNote || packet.dossier.title

  const rawSections = Array.isArray(rawObj.sections) ? rawObj.sections : []
  const sections: DossierAiOutlineSection[] = rawSections
    .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object')
    .map((entry, idx) => {
      const heading = String(entry.heading ?? '').trim() || `部分 ${idx + 1}`
      const points = Array.isArray(entry.points)
        ? entry.points.map((p) => String(p ?? '').trim()).filter(Boolean)
        : []
      const rawCitedSources = Array.isArray(entry.citedSourceIds)
        ? entry.citedSourceIds.map((id) => String(id ?? '').trim()).filter(Boolean)
        : []
      const rawCitedHighlights = Array.isArray(entry.citedHighlightIds)
        ? entry.citedHighlightIds.map((id) => String(id ?? '').trim()).filter(Boolean)
        : []

      const citedSourceIds: string[] = []
      const citedSourceIdSet = new Set<string>()
      for (const id of rawCitedSources) {
        if (validSourceMap.has(id)) {
          if (!citedSourceIdSet.has(id)) {
            citedSourceIdSet.add(id)
            citedSourceIds.push(id)
          }
        } else {
          strippedHallucinatedIds.push(id)
        }
      }

      const citedHighlightIds: string[] = []
      const citedHighlightIdSet = new Set<string>()
      for (const id of rawCitedHighlights) {
        if (validHighlightIds.has(id)) {
          if (!citedHighlightIdSet.has(id)) {
            citedHighlightIdSet.add(id)
            citedHighlightIds.push(id)
          }
        } else {
          strippedHallucinatedIds.push(id)
        }
      }

      const needsVerification =
        Boolean(entry.needsVerification) ||
        (citedSourceIds.length === 0 && citedHighlightIds.length === 0)

      return {
        heading,
        points,
        citedSourceIds,
        citedHighlightIds,
        needsVerification,
      }
    })

  const rumorCaution = packet.hasUnverifiedOrDebunked
    ? String(rawObj.rumorCaution ?? '').trim() || packet.disclaimer
    : String(rawObj.rumorCaution ?? '').trim() || undefined

  const mdLines: string[] = [
    `> ${DOSSIER_AI_NOTICE}`,
    '',
  ]
  if (rumorCaution) {
    mdLines.push(`> **风险与核查提示**：${rumorCaution}`, '')
  }
  mdLines.push(`# ${titleSuggestions[0] || packet.dossier.title}`, '')
  if (titleSuggestions.length > 1) {
    mdLines.push('**备选标题**：')
    for (const title of titleSuggestions) {
      mdLines.push(`- ${title}`)
    }
    mdLines.push('')
  }
  mdLines.push(`**开篇导语**：${leadHook}`, '')

  for (const section of sections) {
    const refBadges = section.citedSourceIds
      .map((id) => validSourceMap.get(id))
      .filter((s): s is NonNullable<typeof s> => Boolean(s))
      .map((s) => `[${s.refIndex}]`)
      .join('')
    const verifyTag = section.needsVerification ? '（待人工核实）' : ''
    mdLines.push(`## ${section.heading}${verifyTag} ${refBadges}`.trim())
    for (const point of section.points) {
      mdLines.push(`- ${point}`)
    }
    mdLines.push('')
  }

  return {
    aiNotice: DOSSIER_AI_NOTICE,
    platform,
    titleSuggestions,
    leadHook,
    sections,
    ...(rumorCaution ? { rumorCaution } : {}),
    strippedHallucinatedIds: [...new Set(strippedHallucinatedIds)],
    markdown: mdLines.join('\n').trim(),
  }
}

export function sanitizeAiFactCheckPayload(
  rawObj: Record<string, unknown>,
  packet: DossierEvidencePacket,
): DossierAiFactCheckPayload {
  const validSourceMap = new Map(packet.sources.map((s) => [s.sourceId, s]))
  const strippedHallucinatedIds: string[] = []

  const rawClaims = Array.isArray(rawObj.claims) ? rawObj.claims : []
  const claims: DossierAiFactCheckClaim[] = rawClaims
    .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object')
    .map((entry) => {
      const claim = String(entry.claim ?? '').trim()
      const reason = String(entry.reason ?? '').trim() || '请对照原始信源复核'
      const rawVerdict = String(entry.verdict ?? '').trim() as FactCheckVerdict
      let verdict: FactCheckVerdict = VALID_VERDICTS.has(rawVerdict) ? rawVerdict : 'missing_evidence'

      const rawSourceId = String(entry.sourceId ?? '').trim()
      let matchedSource = rawSourceId ? validSourceMap.get(rawSourceId) : undefined
      if (rawSourceId && !matchedSource) {
        strippedHallucinatedIds.push(rawSourceId)
        if (verdict === 'supported') {
          verdict = 'missing_evidence'
        }
      }

      return {
        claim,
        verdict,
        reason,
        ...(matchedSource
          ? {
              sourceId: matchedSource.sourceId,
              sourceLabel: matchedSource.sourceLabel,
              sourceSnippet: matchedSource.excerpt.slice(0, 160),
              sourceUrl: matchedSource.url,
            }
          : {}),
      }
    })
    .filter((c) => Boolean(c.claim))

  const summary =
    String(rawObj.summary ?? '').trim() ||
    `共核查 ${claims.length} 条主张（${DOSSIER_AI_NOTICE}）`

  return {
    aiNotice: DOSSIER_AI_NOTICE,
    summary,
    claims,
    strippedHallucinatedIds: [...new Set(strippedHallucinatedIds)],
  }
}

export async function runDossierAiOutline(
  db: DatabaseSync,
  packet: DossierEvidencePacket,
  platform: DossierPlatform,
  provider: DossierAiProviderConfig,
  callProviderImpl: StructuredProviderCaller = callStructuredProvider,
): Promise<DossierAiRunResult<DossierAiOutlinePayload>> {
  const draftId = `draft-${randomUUID().slice(0, 12)}`
  const startedAt = new Date().toISOString()
  const startedMs = Date.now()
  const tokenBudget = Math.max(1000, Math.min(64_000, provider.tokenBudget ?? DEFAULT_DOSSIER_TOKEN_BUDGET))

  // Abort any prior in-flight run for this dossier
  abortDossierAiRun(packet.dossier.id)
  const controller = new AbortController()
  activeRuns.set(packet.dossier.id, controller)

  insertDraftRow(db, {
    id: draftId,
    dossierId: packet.dossier.id,
    mode: 'ai_outline',
    targetPlatform: platform,
    providerId: provider.providerId,
    providerKind: provider.kind,
    model: provider.model,
    tokenBudget,
    startedAt,
  })

  try {
    const rawPrompt = buildDossierOutlinePrompt(packet, platform)
    const budgeted = enforceTokenBudget(rawPrompt, tokenBudget)
    const callRes = await callProviderImpl(
      { kind: provider.kind, baseUrl: provider.baseUrl, model: provider.model },
      budgeted.prompt,
      provider.secret,
      {
        signal: controller.signal,
        maxOutputTokens: budgeted.maxOutputTokens,
      },
    )
    const durationMs = Date.now() - startedMs
    const completedAt = new Date().toISOString()

    if (!callRes.ok) {
      const status = callRes.aborted ? 'aborted' : 'failed'
      const safeError = redactSecretText(callRes.error, provider.secret)
      finalizeDraftRow(db, {
        id: draftId,
        status,
        tokensUsed: 0,
        usageEstimated: true,
        errorCode: callRes.errorCode,
        errorMessage: safeError,
        completedAt,
        durationMs,
      })
      return {
        ok: false,
        draftId,
        status,
        providerId: provider.providerId,
        model: provider.model,
        durationMs,
        errorCode: callRes.errorCode,
        errorMessage: safeError,
      }
    }

    const parsed = extractFirstJsonObject(callRes.text)
    if (!parsed) {
      const errMsg = '模型未返回合法的 JSON 结构化大纲'
      finalizeDraftRow(db, {
        id: draftId,
        status: 'failed',
        tokensUsed: callRes.usage.totalTokens,
        usageEstimated: callRes.usage.estimated,
        errorCode: 'invalid_json',
        errorMessage: errMsg,
        completedAt,
        durationMs,
      })
      return {
        ok: false,
        draftId,
        status: 'failed',
        providerId: provider.providerId,
        model: provider.model,
        tokensUsed: callRes.usage.totalTokens,
        usageEstimated: callRes.usage.estimated,
        durationMs,
        errorCode: 'invalid_json',
        errorMessage: errMsg,
      }
    }

    const sanitized = sanitizeAiOutlinePayload(parsed, packet, platform)
    finalizeDraftRow(db, {
      id: draftId,
      status: 'completed',
      tokensUsed: callRes.usage.totalTokens,
      usageEstimated: callRes.usage.estimated,
      payloadJson: JSON.stringify(sanitized),
      completedAt,
      durationMs,
    })

    return {
      ok: true,
      draftId,
      status: 'completed',
      providerId: provider.providerId,
      model: provider.model,
      tokensUsed: callRes.usage.totalTokens,
      usageEstimated: callRes.usage.estimated,
      durationMs,
      payload: sanitized,
    }
  } catch (err) {
    const durationMs = Date.now() - startedMs
    const completedAt = new Date().toISOString()
    const aborted = controller.signal.aborted
    const status = aborted ? 'aborted' : 'failed'
    const errorCode = aborted ? 'aborted' : 'unexpected_error'
    const rawMsg = err instanceof Error ? err.message : String(err)
    const safeError = redactSecretText(rawMsg || 'AI 调用出现未预期异常', provider.secret)
    let recoveryNote = ''
    try {
      finalizeDraftRow(db, {
        id: draftId,
        status,
        tokensUsed: 0,
        usageEstimated: true,
        errorCode,
        errorMessage: safeError,
        completedAt,
        durationMs,
      })
    } catch (recoveryError) {
      const detail = redactSecretText(recoveryError instanceof Error ? recoveryError.message : String(recoveryError))
      recoveryNote = `（错误状态写回失败：${detail}；草稿可能仍显示运行中，重启后将自动修复）`
    }
    return {
      ok: false,
      draftId,
      status,
      providerId: provider.providerId,
      model: provider.model,
      durationMs,
      errorCode,
      errorMessage: `${safeError}${recoveryNote}`,
    }
  } finally {
    if (activeRuns.get(packet.dossier.id) === controller) {
      activeRuns.delete(packet.dossier.id)
    }
  }
}

export async function runDossierAiFactCheck(
  db: DatabaseSync,
  packet: DossierEvidencePacket,
  draftMarkdown: string,
  provider: DossierAiProviderConfig,
  callProviderImpl: StructuredProviderCaller = callStructuredProvider,
): Promise<DossierAiRunResult<DossierAiFactCheckPayload>> {
  const draftId = `draft-${randomUUID().slice(0, 12)}`
  const startedAt = new Date().toISOString()
  const startedMs = Date.now()
  const tokenBudget = Math.max(1000, Math.min(64_000, provider.tokenBudget ?? DEFAULT_DOSSIER_TOKEN_BUDGET))

  abortDossierAiRun(packet.dossier.id)
  const controller = new AbortController()
  activeRuns.set(packet.dossier.id, controller)

  insertDraftRow(db, {
    id: draftId,
    dossierId: packet.dossier.id,
    mode: 'ai_fact_check',
    targetPlatform: packet.dossier.targetPlatform,
    providerId: provider.providerId,
    providerKind: provider.kind,
    model: provider.model,
    tokenBudget,
    startedAt,
  })

  try {
    const rawPrompt = buildDossierFactCheckPrompt(packet, draftMarkdown)
    const budgeted = enforceTokenBudget(rawPrompt, tokenBudget)
    const callRes = await callProviderImpl(
      { kind: provider.kind, baseUrl: provider.baseUrl, model: provider.model },
      budgeted.prompt,
      provider.secret,
      {
        signal: controller.signal,
        maxOutputTokens: budgeted.maxOutputTokens,
      },
    )
    const durationMs = Date.now() - startedMs
    const completedAt = new Date().toISOString()

    if (!callRes.ok) {
      const status = callRes.aborted ? 'aborted' : 'failed'
      const safeError = redactSecretText(callRes.error, provider.secret)
      finalizeDraftRow(db, {
        id: draftId,
        status,
        tokensUsed: 0,
        usageEstimated: true,
        errorCode: callRes.errorCode,
        errorMessage: safeError,
        completedAt,
        durationMs,
      })
      return {
        ok: false,
        draftId,
        status,
        providerId: provider.providerId,
        model: provider.model,
        durationMs,
        errorCode: callRes.errorCode,
        errorMessage: safeError,
      }
    }

    const parsed = extractFirstJsonObject(callRes.text)
    if (!parsed) {
      const errMsg = '模型未返回合法的 JSON 核查结果'
      finalizeDraftRow(db, {
        id: draftId,
        status: 'failed',
        tokensUsed: callRes.usage.totalTokens,
        usageEstimated: callRes.usage.estimated,
        errorCode: 'invalid_json',
        errorMessage: errMsg,
        completedAt,
        durationMs,
      })
      return {
        ok: false,
        draftId,
        status: 'failed',
        providerId: provider.providerId,
        model: provider.model,
        tokensUsed: callRes.usage.totalTokens,
        usageEstimated: callRes.usage.estimated,
        durationMs,
        errorCode: 'invalid_json',
        errorMessage: errMsg,
      }
    }

    const sanitized = sanitizeAiFactCheckPayload(parsed, packet)
    finalizeDraftRow(db, {
      id: draftId,
      status: 'completed',
      tokensUsed: callRes.usage.totalTokens,
      usageEstimated: callRes.usage.estimated,
      payloadJson: JSON.stringify(sanitized),
      completedAt,
      durationMs,
    })

    return {
      ok: true,
      draftId,
      status: 'completed',
      providerId: provider.providerId,
      model: provider.model,
      tokensUsed: callRes.usage.totalTokens,
      usageEstimated: callRes.usage.estimated,
      durationMs,
      payload: sanitized,
    }
  } catch (err) {
    const durationMs = Date.now() - startedMs
    const completedAt = new Date().toISOString()
    const aborted = controller.signal.aborted
    const status = aborted ? 'aborted' : 'failed'
    const errorCode = aborted ? 'aborted' : 'unexpected_error'
    const rawMsg = err instanceof Error ? err.message : String(err)
    const safeError = redactSecretText(rawMsg || 'AI 核查出现未预期异常', provider.secret)
    let recoveryNote = ''
    try {
      finalizeDraftRow(db, {
        id: draftId,
        status,
        tokensUsed: 0,
        usageEstimated: true,
        errorCode,
        errorMessage: safeError,
        completedAt,
        durationMs,
      })
    } catch (recoveryError) {
      const detail = redactSecretText(recoveryError instanceof Error ? recoveryError.message : String(recoveryError))
      recoveryNote = `（错误状态写回失败：${detail}；草稿可能仍显示运行中，重启后将自动修复）`
    }
    return {
      ok: false,
      draftId,
      status,
      providerId: provider.providerId,
      model: provider.model,
      durationMs,
      errorCode,
      errorMessage: `${safeError}${recoveryNote}`,
    }
  } finally {
    if (activeRuns.get(packet.dossier.id) === controller) {
      activeRuns.delete(packet.dossier.id)
    }
  }
}
