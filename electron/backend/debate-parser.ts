import type { BackendDebateInput, BackendDebateResult } from '../../src/contracts/backend'
import type { TopicCluster } from '../../src/contracts/glassnews'

/** 模型常把 sourceId 写成 "[src-1]"（带方括号/引号/空白），校验前统一剥净。 */
function normalizeCitedSourceId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimEdges = (value: string, re: RegExp) => {
    let prev = value
    let next = value.replace(re, '')
    while (next !== prev) {
      prev = next
      next = next.replace(re, '')
    }
    return next
  }
  const leading = /^[\[\]【】()（）"'`\s]/
  const trailing = /[\[\]【】()（）"'`\s]$/
  const cleaned = trimEdges(trimEdges(raw.trim(), leading), trailing)
  return cleaned || null
}

/** 无 Markdown code fence 时，退化为「首个 `{` 到最后一个 `}`」的 JSON 片段。 */
function extractJsonCandidate(raw: string): string {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]
  if (fenced && fenced.trim()) return fenced.trim()

  const trimmed = raw.trim()
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) return trimmed

  const first = trimmed.indexOf('{')
  const last = trimmed.lastIndexOf('}')
  if (first >= 0 && last > first) return trimmed.slice(first, last + 1)
  return trimmed
}

export function parseDebateOutput(raw: string, cluster: TopicCluster, input: BackendDebateInput): BackendDebateResult['output'] | null {
  const candidate = extractJsonCandidate(raw)
  let parsed: unknown
  try { parsed = JSON.parse(candidate) } catch { return null }
  if (!parsed || typeof parsed !== 'object') return null
  const record = parsed as Record<string, unknown>
  const sourceIds = new Set(cluster.sources.map((source) => source.id))
  const messages = Array.isArray(record.messages) ? record.messages : []
  const safeMessages = messages
    .filter((message): message is Record<string, unknown> => Boolean(message) && typeof message === 'object' && !Array.isArray(message))
    .map((message) => {
      const rawCitations = Array.isArray(message.citedSourceIds) ? message.citedSourceIds : []
      const citedSourceIds = rawCitations
        .map(normalizeCitedSourceId)
        .filter((id): id is string => Boolean(id))
      // 零编造红线：空引用或任何不在本议题 sources 内的 ID 一律拒绝。
      if (!citedSourceIds.length || citedSourceIds.some((id) => !sourceIds.has(id))) throw new Error('invalid_citation')
      return {
        observerRole: typeof message.observerRole === 'string' ? message.observerRole : 'skeptic',
        observerName: typeof message.observerName === 'string' ? message.observerName : '观察员',
        stanceTag: typeof message.stanceTag === 'string' ? message.stanceTag : '待核实',
        content: typeof message.content === 'string' ? message.content : '',
        citedSourceIds,
        round: typeof message.round === 'number' && message.round >= 1 && message.round <= input.maxRounds ? message.round : 1,
      }
    })
    .filter((message): message is NonNullable<typeof message> => Boolean(message && message.content.trim()))
  if (!safeMessages.length || safeMessages.length !== messages.length) return null
  const strings = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && Boolean(item.trim())).slice(0, 12) : []
  const branches = Array.isArray(record.branches72h)
    ? record.branches72h.filter((branch): branch is Record<string, unknown> => Boolean(branch) && typeof branch === 'object' && !Array.isArray(branch)).map((branch) => ({
      title: typeof branch.title === 'string' ? branch.title : '未命名分支',
      probabilityRange: typeof branch.probabilityRange === 'string' ? branch.probabilityRange : '待估计',
      triggerSignal: typeof branch.triggerSignal === 'string' ? branch.triggerSignal : '待观察信号',
      outcomeSummary: typeof branch.outcomeSummary === 'string' ? branch.outcomeSummary : '待补充',
    })).slice(0, 8)
    : []
  return { messages: safeMessages, consensus: strings(record.consensus), coreDivergences: strings(record.coreDivergences), branches72h: branches }
}
