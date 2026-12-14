import type { DebateSession, PredictionCapsule, TopicCluster } from '@/contracts/glassnews'
import { formatDateZh, statusLabel } from './format'

/** Quote a scalar as a JSON string literal (a valid YAML double-quoted scalar). */
function yamlStr(value: string): string {
  return JSON.stringify(value ?? '')
}

/** Render multi-line prose as a YAML folded block, prefixing every line with "> ". */
function yamlBlockquote(value: string): string {
  return String(value ?? '')
    .split(/\r?\n/)
    .map((line) => `> ${line}`)
    .join('\n')
}

export function buildReviewMarkdown(
  cluster: TopicCluster,
  debate: DebateSession | undefined,
  options?: {
    includeSourceFooter?: boolean
    includeTranslations?: boolean
    resolveTranslation?: (text: string) => { translatedText: string; engineLabel: string } | null
  },
) {
  const includeSourceFooter = options?.includeSourceFooter ?? true
  const analysis = debate?.clusterId === cluster.id ? debate : undefined
  const includeTranslations = options?.includeTranslations ?? false
  const resolveTranslation = options?.resolveTranslation

  const formatSourceLine = (item: TopicCluster['sources'][number]) => {
    if (includeTranslations && resolveTranslation) {
      const hit = resolveTranslation(item.title)
      if (hit) {
        return `- [${item.id}] ${hit.translatedText}（译文 · ${hit.engineLabel}）\n  - 原文：${item.title} — ${item.url}`
      }
    }
    return `- [${item.id}] ${item.title} — ${item.url}`
  }

  const sourceSection = includeSourceFooter
    ? `\n## 参考信源\n\n${cluster.sources.map(formatSourceLine).join('\n')}\n`
    : ''

  const tagLines = ['GlassNews', ...(cluster.tags ?? []).filter(Boolean)]
    .map((tag) => `  - ${yamlStr(tag)}`)
    .join('\n')

  return `---
title: ${yamlStr(cluster.headline)}
tags:
${tagLines}
source: GlassNews
---

# ${cluster.headline}

${yamlBlockquote(cluster.neutralSummary)}

## 中外温差摘要

- ${cluster.temperatureGapLabel}
- 中外温差：${cluster.temperatureGapScore}/100
- 热度指数：${cluster.heatIndex}/100

## 多方研判结论

### 基本共识

${analysis?.verdict.consensus.map((item) => `- ${item}`).join('\n') ?? '当前议题尚无研判结果。'}

### 核心分歧

${analysis?.verdict.coreDivergences.map((item) => `- ${item}`).join('\n') ?? '等待生成研判。'}

### 72 小时观察信号

${analysis?.verdict.branches72h.map((branch) => `- **${branch.title}**（${branch.probabilityRange}）：${branch.triggerSignal}`).join('\n') ?? '暂无观察信号。'}
${sourceSection}`
}

export function buildCapsuleMarkdown(capsule: PredictionCapsule) {
  const modeLabel = capsule.originMode === 'swarm' ? '趋势推演' : '多方研判'
  const missedBlock = capsule.missedVariables?.length
    ? `\n### 未考虑到的因素\n\n${capsule.missedVariables.map((v) => `- ${v}`).join('\n')}\n`
    : ''
  const evidenceBlock = capsule.evidenceUrls?.length
    ? `\n### 参考证据\n\n${capsule.evidenceUrls.map((u) => `- ${u}`).join('\n')}\n`
    : ''

  return `---
title: ${yamlStr(`预测记录 · ${capsule.clusterHeadline}`)}
status: ${yamlStr(statusLabel(capsule.status))}
origin: ${yamlStr(capsule.originMode)}
model: ${yamlStr(capsule.modelUsed ?? '本地工作台')}
confidence: ${yamlStr(capsule.confidenceLabel)}
---

# 预测内容

${capsule.claim}

## 基本信息

- **关联议题**：${capsule.clusterHeadline}
- **分析方式**：${modeLabel}
- **使用模型**：${capsule.modelUsed ?? '本地工作台'}
- **置信评估**：${capsule.confidenceLabel}
- **当前状态**：${statusLabel(capsule.status)}
- **到期时间**：${formatDateZh(capsule.dueAt)}${capsule.snoozedUntil ? `\n- **延后至**：${formatDateZh(capsule.snoozedUntil)}` : ''}${capsule.verifiedAt ? `\n- **核验时间**：${formatDateZh(capsule.verifiedAt)}` : ''}

## 核验标准

${capsule.checkCriteria}
${capsule.verificationNote ? `\n## 复盘结果\n\n${capsule.verificationNote}\n` : ''}${missedBlock}${evidenceBlock}`
}
