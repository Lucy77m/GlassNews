import type { ArticleBlock, ArticleDocument } from '@/contracts/backend'
import type { DebateSession, PredictionCapsule, SourceItem, TopicCluster } from '@/contracts/glassnews'
import type { SwarmExportDigest } from '@/contracts/swarm'
import type { ArticleHighlight, DailyBriefing, HighlightColor } from '@/contracts/r8'
import { normalizeReadUrl } from '@/lib/read-state-keys'
import { displaySourceName, formatDateZh, statusLabel } from './format'

/** Quote a scalar as a JSON string literal (a valid YAML double-quoted scalar). */
function yamlStr(value: string): string {
  return JSON.stringify(value ?? '')
}

/** Render multi-line prose as a blockquote, prefixing every line with "> ". */
function yamlBlockquote(value: string): string {
  return String(value ?? '')
    .split(/\r?\n/)
    .map((line) => `> ${line}`)
    .join('\n')
}

const HIGHLIGHT_COLOR_LABELS: Record<HighlightColor, string> = {
  amber: '琥珀',
  pine: '松绿',
  vermilion: '朱砂',
}

function formatHighlightCallout(hl: ArticleHighlight): string {
  const colorLabel = HIGHLIGHT_COLOR_LABELS[hl.color] ?? '高亮'
  const lines = [
    `> [!quote] ${colorLabel}摘录`,
    ...hl.quoteText.split(/\r?\n/).map((line) => `> ${line}`),
  ]
  if (hl.note.trim()) {
    lines.push('>')
    lines.push(`> **批注**：${hl.note.trim().replace(/\r?\n/g, ' ')}`)
  }
  return lines.join('\n')
}

export function buildReviewMarkdown(
  cluster: TopicCluster,
  debate: DebateSession | undefined,
  options?: {
    includeSourceFooter?: boolean
    includeTranslations?: boolean
    resolveTranslation?: (text: string) => { translatedText: string; engineLabel: string } | null
    /** R10：附带最新趋势推演摘要（群体演化表 / 拐点 / 分叉结论）。 */
    swarm?: SwarmExportDigest | null
    includeSwarm?: boolean
  },
) {
  const includeSourceFooter = options?.includeSourceFooter ?? true
  const analysis = debate?.clusterId === cluster.id ? debate : undefined
  const includeTranslations = options?.includeTranslations ?? false
  const resolveTranslation = options?.resolveTranslation
  const includeSwarm = options?.includeSwarm ?? true
  const swarm = includeSwarm ? options?.swarm ?? null : null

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

  const swarmSection = swarm
    ? [
        '',
        '## 趋势推演摘要',
        '',
        `- 推演模型：${swarm.model}（${swarm.depthLabel}）`,
        `- 推演时间：${swarm.startedAt}`,
        `- Token 用量：${swarm.tokensUsed.toLocaleString()}${swarm.tokensEstimated ? '（含字符估算）' : ''}`,
        swarm.fork
          ? `- 分叉：自 +${swarm.fork.shockHour}h 起，条件：${swarm.fork.conditions.join('、') || '未记录'}`
          : '- 基准趋势推演',
        '',
        '### 总评',
        '',
        yamlBlockquote(swarm.brief || '（本次推演未生成总评）'),
        '',
        '### 群体演化（终态）',
        '',
        '| 群体 | 归属 | 占比 | 平均情绪 | 核心关注点 |',
        '| --- | --- | ---: | ---: | --- |',
        ...swarm.cohorts.map(
          (cohort) =>
            `| ${cohort.name} | ${cohort.regionFocus ?? 'global'} | ${cohort.sharePercent.toFixed(1)}% | ${
              cohort.avgSentiment > 0 ? '+' : ''
            }${cohort.avgSentiment.toFixed(2)} | ${cohort.dominantNarrative} |`,
        ),
        '',
        '### 关键拐点与时间步',
        '',
        swarm.steps.length > 0
          ? swarm.steps
              .map(
                (step) =>
                  `- +${step.stepHour}h（极化 ${step.polarization}）：${step.summary}${
                    step.maxDivergence ? `｜最大分歧：${step.maxDivergence}` : ''
                  }`,
              )
              .join('\n')
          : '本次推演未产出时间步摘要。',
        '',
        '### 可核验预测',
        '',
        swarm.branches.length > 0
          ? swarm.branches
              .map(
                (branch) =>
                  `- **${branch.claim}**（置信度 ${branch.confidence}）：核验标准 ${branch.checkCriteria}`,
              )
              .join('\n')
          : '暂无可核验预测。',
        '',
        '> [模拟推演 · 非真实发言] 以上群体与发言均由模型推演合成，不代表真实用户观点。',
        '',
      ].join('\n')
    : ''

  const tagLines = ['GlassNews', ...(cluster.tags ?? []).filter(Boolean)]
    .map((tag) => `  - ${yamlStr(tag)}`)
    .join('\n')

  return `---
glassnews_id: ${yamlStr(`topic:${cluster.id}`)}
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
${swarmSection}${sourceSection}`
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
glassnews_id: ${yamlStr(`capsule:${capsule.id}`)}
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

function renderBlockToMarkdown(
  block: ArticleBlock,
  options?: {
    includeTranslation?: boolean
    resolveTranslation?: (text: string) => { translatedText: string; engineLabel: string } | null
  },
): string {
  const withTranslation = (text: string): string => {
    if (!options?.includeTranslation || !options.resolveTranslation) return ''
    const hit = options.resolveTranslation(text)
    if (!hit || !hit.translatedText.trim()) return ''
    return `\n\n> 译文（${hit.engineLabel}）：${hit.translatedText.trim()}`
  }

  switch (block.type) {
    case 'heading': {
      const level = Math.min(6, Math.max(2, block.level + 1))
      return `${'#'.repeat(level)} ${block.text}${withTranslation(block.text)}`
    }
    case 'paragraph':
      return `${block.text}${withTranslation(block.text)}`
    case 'blockquote':
      return `${yamlBlockquote(block.text)}${withTranslation(block.text)}`
    case 'list':
      return block.items
        .map((item, idx) => (block.ordered ? `${idx + 1}. ${item}` : `- ${item}`))
        .join('\n')
    case 'code':
      return `\`\`\`\n${block.text}\n\`\`\``
    case 'image':
      return `![${block.alt ?? '配图'}](${block.originalUrl})`
    default:
      return ''
  }
}

export interface BuildArticleMarkdownInput {
  source: Pick<SourceItem, 'title' | 'url' | 'platform' | 'sourceLabel' | 'publishedAt' | 'excerpt'>
  doc?: Pick<ArticleDocument, 'title' | 'byline' | 'siteName' | 'publishedAt' | 'blocks' | 'plainText'> | null
  highlights?: ArticleHighlight[]
  note?: string
  tags?: string[]
  includeBody?: boolean
  includeTranslation?: boolean
  resolveTranslation?: (text: string) => { translatedText: string; engineLabel: string } | null
  glassnewsId?: string
  exportedAt?: string
}

export function buildArticleMarkdown(input: BuildArticleMarkdownInput): {
  glassnewsId: string
  markdown: string
} {
  const normalizedUrl = normalizeReadUrl(input.source.url) || input.source.url.trim()
  const glassnewsId = input.glassnewsId || `article:${normalizedUrl}`
  const title = input.doc?.title?.trim() || input.source.title.trim() || input.source.url
  const sourceName = input.doc?.siteName || displaySourceName(input.source)
  const publishedAt = input.doc?.publishedAt || input.source.publishedAt
  const exportedAt = input.exportedAt || new Date().toISOString()
  const tags = Array.from(new Set(['GlassNews', ...(input.tags ?? []).map((t) => t.trim()).filter(Boolean)]))
  const tagLines = tags.map((tag) => `  - ${yamlStr(tag)}`).join('\n')

  const sections: string[] = [
    `---
glassnews_id: ${yamlStr(glassnewsId)}
title: ${yamlStr(title)}
url: ${yamlStr(input.source.url)}
source: ${yamlStr(sourceName)}
published_at: ${yamlStr(publishedAt)}
exported_at: ${yamlStr(exportedAt)}
tags:
${tagLines}
---`,
    `# ${title}`,
    `- **来源**：${sourceName}\n- **原文链接**：${input.source.url}\n- **发布时间**：${formatDateZh(publishedAt)}${input.doc?.byline ? `\n- **作者**：${input.doc.byline}` : ''}`,
  ]

  if (input.includeTranslation && input.resolveTranslation) {
    const titleHit = input.resolveTranslation(title)
    if (titleHit?.translatedText.trim()) {
      sections.push(`> **标题译文**（${titleHit.engineLabel}）：${titleHit.translatedText.trim()}`)
    }
  }

  if (input.note?.trim()) {
    sections.push(`## 个人备注\n\n${input.note.trim()}`)
  }

  const highlights = input.highlights ?? []
  if (highlights.length > 0) {
    sections.push(
      `## 高亮摘录 (${highlights.length})\n\n${highlights.map(formatHighlightCallout).join('\n\n')}`,
    )
  }

  const includeBody = input.includeBody ?? true
  if (includeBody) {
    const blocks = input.doc?.blocks ?? []
    if (blocks.length > 0) {
      const renderedBlocks = blocks
        .map((block) =>
          renderBlockToMarkdown(block, {
            includeTranslation: input.includeTranslation,
            resolveTranslation: input.resolveTranslation,
          }),
        )
        .filter(Boolean)
        .join('\n\n')
      if (renderedBlocks) {
        sections.push(`## 正文\n\n${renderedBlocks}`)
      }
    } else if (input.doc?.plainText?.trim() || input.source.excerpt?.trim()) {
      sections.push(`## 正文摘要\n\n${(input.doc?.plainText || input.source.excerpt).trim()}`)
    }
  }

  return {
    glassnewsId,
    markdown: `${sections.join('\n\n')}\n`,
  }
}

export function buildBriefingMarkdown(
  briefing: DailyBriefing,
  options?: { exportedAt?: string },
): { glassnewsId: string; markdown: string } {
  const glassnewsId = briefing.previewRef ? briefing.id : `briefing:${briefing.dateKey}`
  const exportedAt = options?.exportedAt || new Date().toISOString()
  const lead = briefing.aiPolishedLead?.trim() || briefing.leadSummary.trim()

  const sections: string[] = [
    `---
glassnews_id: ${yamlStr(glassnewsId)}
title: ${yamlStr(`今日速览 · ${briefing.dateKey}`)}
date: ${yamlStr(briefing.dateKey)}
generated_at: ${yamlStr(briefing.generatedAt)}
exported_at: ${yamlStr(exportedAt)}
total_items: ${briefing.totalItems}
tags:
  - "GlassNews"
  - "今日速览"
---`,
    `# 今日速览 · ${briefing.dateKey}`,
  ]

  if (lead) {
    sections.push(yamlBlockquote(lead))
  }

  if (briefing.topTopics.length > 0) {
    const lines = briefing.topTopics.map(
      (topic, idx) =>
        `${idx + 1}. **${topic.headline}**（${topic.category} · ${topic.sourceCount} 条信源 · 热度 ${topic.heatIndex}）\n   - 原文：${topic.leadUrl}`,
    )
    sections.push(`## 头条共振 (${briefing.topTopics.length})\n\n${lines.join('\n')}`)
  }

  if (briefing.keywordHits.length > 0) {
    const lines = briefing.keywordHits.map(
      (hit) =>
        `- **[${hit.keyword}]** ${hit.title}（${hit.sourceLabel || hit.platform}） — ${hit.url}`,
    )
    sections.push(`## 关心词命中 (${briefing.keywordHits.length})\n\n${lines.join('\n')}`)
  }

  if (briefing.watchedUpdates.length > 0) {
    const lines = briefing.watchedUpdates.map(
      (item) => `- **${item.headline}**：${item.changeSummary}（${formatDateZh(item.updatedAt)}）`,
    )
    sections.push(`## 重点关注动态 (${briefing.watchedTopicCount ?? new Set(briefing.watchedUpdates.map(item => item.topicId)).size} 个话题)\n\n${lines.join('\n')}`)
  }

  if (briefing.githubReleases.length > 0) {
    const lines = briefing.githubReleases.map(
      (rel) => `- **${rel.fullName} ${rel.tagName}**：${rel.title} — ${rel.url}`,
    )
    sections.push(`## GitHub 新版发布 (${briefing.githubReleases.length})\n\n${lines.join('\n')}`)
  }

  return {
    glassnewsId,
    markdown: `${sections.join('\n\n')}\n`,
  }
}

export function buildHighlightsDigestMarkdown(
  highlights: ArticleHighlight[],
  options?: { title?: string; dateKey?: string; exportedAt?: string },
): { glassnewsId: string; markdown: string } {
  const exportedAt = options?.exportedAt || new Date().toISOString()
  const dateKey = options?.dateKey || exportedAt.slice(0, 10)
  const glassnewsId = `highlights:${dateKey}`
  const title = options?.title || `高亮摘录汇总 · ${dateKey}`

  const grouped = new Map<string, { title: string; url: string; items: ArticleHighlight[] }>()
  for (const hl of highlights) {
    const key = hl.normalizedUrl || hl.articleUrl
    const existing = grouped.get(key)
    if (existing) {
      existing.items.push(hl)
    } else {
      grouped.set(key, {
        title: hl.articleTitle || hl.articleUrl,
        url: hl.articleUrl,
        items: [hl],
      })
    }
  }

  const sections: string[] = [
    `---
glassnews_id: ${yamlStr(glassnewsId)}
title: ${yamlStr(title)}
exported_at: ${yamlStr(exportedAt)}
count: ${highlights.length}
tags:
  - "GlassNews"
  - "高亮摘录"
---`,
    `# ${title}`,
  ]

  if (grouped.size === 0) {
    sections.push('当前暂无高亮摘录。')
  } else {
    for (const group of grouped.values()) {
      const body = group.items.map(formatHighlightCallout).join('\n\n')
      sections.push(`## ${group.title}\n\n来源：${group.url}\n\n${body}`)
    }
  }

  return {
    glassnewsId,
    markdown: `${sections.join('\n\n')}\n`,
  }
}
