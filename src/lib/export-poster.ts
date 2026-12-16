import type { DebateSession, TopicCluster } from '@/contracts/glassnews'
import { getPaperPalette, type PaperThemeId } from '@/styles/palette'
import { computeRegionMetrics, formatShare, getDomainTheme } from './cluster-metrics'
import { formatEditionDateZh } from './format'
import { tr } from '@/i18n/runtime'

const POSTER_LOGICAL_WIDTH = 800
const POSTER_LOGICAL_HEIGHT = 590

export type PosterRenderOptions = {
  scale?: 2 | 3
  includeSourceFooter?: boolean
  paperTheme?: PaperThemeId
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  // A token wider than maxWidth (long URLs, unbroken identifiers) must be
  // hard-wrapped by character, otherwise it overflows the poster canvas.
  const fits = (value: string) => ctx.measureText(value).width <= maxWidth
  const splitOversizedToken = (token: string): string[] => {
    const chunks: string[] = []
    let chunk = ''
    for (const char of token) {
      if (!fits(chunk + char) && chunk) {
        chunks.push(chunk)
        chunk = char
      } else {
        chunk += char
      }
    }
    if (chunk) chunks.push(chunk)
    return chunks
  }

  const tokens = (text.match(/[A-Za-z0-9.,;:!?'"-]+|\s+|./g) ?? []).flatMap((token) =>
    fits(token) || /^\s+$/.test(token) ? [token] : splitOversizedToken(token),
  )
  const lines: string[] = []
  let line = ''
  for (const token of tokens) {
    const candidate = line + token
    if (!fits(candidate) && line.trim().length > 0) {
      lines.push(line.trimEnd())
      line = token.trimStart()
      if (lines.length === maxLines) break
    } else {
      line = candidate
    }
  }
  if (line.trim() && lines.length < maxLines) {
    lines.push(line.trimEnd())
  } else if (lines.length === maxLines && line.trim()) {
    // Trim the last line until the ellipsis itself fits within maxWidth.
    let last = lines[maxLines - 1].trimEnd()
    while (last.length > 1 && !fits(`${last}…`)) last = last.slice(0, -1)
    lines[maxLines - 1] = `${last}…`
  }
  return lines
}

function drawTextBlock(
  ctx: CanvasRenderingContext2D,
  lines: string[],
  x: number,
  y: number,
  lineHeight: number,
): number {
  let cursorY = y
  for (const line of lines) {
    ctx.fillText(line, x, cursorY)
    cursorY += lineHeight
  }
  return cursorY
}

export function renderBroadsheetPosterDataUrl(
  cluster: TopicCluster,
  debate: DebateSession | undefined,
  options?: PosterRenderOptions,
): string | null {
  if (typeof document === 'undefined') return null
  const analysis = debate?.clusterId === cluster.id ? debate : undefined
  const scale = options?.scale ?? 2
  const includeSourceFooter = options?.includeSourceFooter ?? true
  const canvas = document.createElement('canvas')
  canvas.width = POSTER_LOGICAL_WIDTH * scale
  canvas.height = POSTER_LOGICAL_HEIGHT * scale
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  ctx.scale(scale, scale)

  const theme = getDomainTheme(cluster)
  const metrics = computeRegionMetrics(cluster)
  const palette = getPaperPalette(options?.paperTheme)
  const padX = 44
  const contentWidth = POSTER_LOGICAL_WIDTH - padX * 2

  // Editorial paper ground
  ctx.fillStyle = palette.sheet
  ctx.fillRect(0, 0, POSTER_LOGICAL_WIDTH, POSTER_LOGICAL_HEIGHT)

  // Subtle double editorial top rule
  ctx.fillStyle = palette.ink
  ctx.fillRect(padX, 26, contentWidth, 2)
  ctx.fillStyle = palette.ruleStrong
  ctx.fillRect(padX, 30, contentWidth, 1)

  // Masthead metadata
  ctx.fillStyle = palette.inkMuted
  ctx.font = '600 12px Inter, "Microsoft YaHei UI", sans-serif'
  ctx.fillText(tr('common.glassnewsSpecialBriefing'), padX, 48)
  const dateStr = `${formatEditionDateZh()} · ${theme.label}`
  const dateWidth = ctx.measureText(dateStr).width
  ctx.fillText(dateStr, POSTER_LOGICAL_WIDTH - padX - dateWidth, 48)

  ctx.fillStyle = palette.ruleDivider
  ctx.fillRect(padX, 58, contentWidth, 1)

  // Swiss Editorial Headline
  ctx.fillStyle = palette.ink
  ctx.font = '700 24px Inter, "PingFang SC", "Noto Sans SC", "Microsoft YaHei UI", sans-serif'
  const headlineLines = wrapLines(ctx, cluster.headline, contentWidth, 2)
  let y = drawTextBlock(ctx, headlineLines, padX, 92, 32)

  // Neutral summary
  ctx.fillStyle = palette.inkMuted
  ctx.font = '400 13px Inter, "Microsoft YaHei UI", sans-serif'
  const summaryLines = wrapLines(ctx, cluster.neutralSummary, contentWidth, 2)
  y = drawTextBlock(ctx, summaryLines, padX, y + 6, 20)

  // Horizontal rule
  const bandTop = y + 10
  ctx.fillStyle = palette.ruleDivider
  ctx.fillRect(padX, bandTop, contentWidth, 1)

  // Metrics strip (Heat / Gap / CN-EN Bar)
  const metricY = bandTop + 26
  ctx.fillStyle = palette.inkSubtle
  ctx.font = '600 12px Inter, "Microsoft YaHei UI", sans-serif'
  ctx.fillText(tr('common.temperatureDifferenceBetweenInsideAnd'), padX, metricY)
  ctx.fillText(tr('common.heatIndex'), padX + 145, metricY)
  ctx.fillText(tr('common.chineseAndEnglishVolumeChinese', { v0: formatShare(metrics.cnSharePct), v1: formatShare(metrics.enSharePct) }), padX + 275, metricY)

  ctx.fillStyle = palette.accent
  ctx.font = '700 24px Inter, "Microsoft YaHei UI", sans-serif'
  ctx.fillText(`${cluster.temperatureGapScore}`, padX, metricY + 28)
  ctx.fillStyle = palette.ink
  ctx.fillText(`${cluster.heatIndex}`, padX + 145, metricY + 28)

  // Spectrum bar
  const barX = padX + 275
  const barY = metricY + 14
  const barW = contentWidth - 275
  ctx.fillStyle = palette.accent
  ctx.fillRect(barX, barY, (barW * (metrics.cnSharePct ?? 0)) / 100, 8)
  ctx.fillStyle = palette.inkSubtle
  ctx.fillRect(barX + (barW * (metrics.cnSharePct ?? 0)) / 100, barY, (barW * (metrics.enSharePct ?? 0)) / 100, 8)

  ctx.fillStyle = palette.inkMuted
  ctx.font = '500 12px Inter, "Microsoft YaHei UI", sans-serif'
  ctx.fillText(cluster.temperatureGapLabel, barX, barY + 24)

  const midRuleY = metricY + 46
  ctx.fillStyle = palette.ruleDivider
  ctx.fillRect(padX, midRuleY, contentWidth, 1)

  // Two-column editorial body (CN/EN Clash | Debate Verdict)
  const colGap = 28
  const colW = (contentWidth - colGap) / 2
  const rightX = padX + colW + colGap
  const colTop = midRuleY + 22

  // Vertical hairline between columns
  ctx.fillStyle = palette.rule
  ctx.fillRect(padX + colW + colGap / 2, midRuleY + 8, 1, 214)

  // Left column: CN vs EN quotes
  ctx.fillStyle = palette.accent
  ctx.font = '600 12px Inter, "Microsoft YaHei UI", sans-serif'
  ctx.fillText(tr('common.chineseRepresentativeSPointOf', { v0: metrics.leadCnQuote ? `[${metrics.leadCnQuote.sourceId}]` : '' }), padX, colTop)
  ctx.fillStyle = palette.ink
  ctx.font = '400 12.5px Inter, "Microsoft YaHei UI", sans-serif'
  const cnLines = wrapLines(ctx, metrics.leadCnQuote ? `“${metrics.leadCnQuote.text}”` : tr('common.thereIsCurrentlyNoTraceable'), colW, 3)
  let leftY = drawTextBlock(ctx, cnLines, padX, colTop + 20, 19)

  ctx.fillStyle = palette.inkMuted
  ctx.font = '600 12px Inter, "Microsoft YaHei UI", sans-serif'
  ctx.fillText(tr('common.englishRepresentsTheViewpoint', { v0: metrics.leadEnQuote ? `[${metrics.leadEnQuote.sourceId}]` : '' }), padX, leftY + 14)
  ctx.fillStyle = palette.ink
  ctx.font = 'italic 500 12.5px Newsreader, Georgia, serif'
  const enLines = wrapLines(ctx, metrics.leadEnQuote ? `“${metrics.leadEnQuote.text}”` : tr('common.thereIsCurrentlyNoTraceable'), colW, 3)
  drawTextBlock(ctx, enLines, padX, leftY + 34, 19)

  // Right column: Debate Consensus & 72h Signal
  ctx.fillStyle = palette.ink
  ctx.font = '600 12px Inter, "Microsoft YaHei UI", sans-serif'
  ctx.fillText(analysis ? tr('common.consensusBasedOnMultiParty', { modelUsed: analysis.modelUsed }) : tr('common.thereIsNoResearchResult'), rightX, colTop)
  ctx.fillStyle = palette.inkMuted
  ctx.font = '400 12.5px Inter, "Microsoft YaHei UI", sans-serif'
  const consensusLines = wrapLines(ctx, analysis?.verdict.consensus[0] ?? tr('common.issueSummariesAndReferenceSources'), colW, 3)
  let rightY = drawTextBlock(ctx, consensusLines, rightX, colTop + 20, 19)

  const topBranch = analysis?.verdict.branches72h[0]
  if (topBranch) {
    ctx.fillStyle = palette.ink
    ctx.font = '600 12px Inter, "Microsoft YaHei UI", sans-serif'
    ctx.fillText(tr('common.coreObservationSignalForNext', { probabilityRange: topBranch.probabilityRange }), rightX, rightY + 14)
    ctx.fillStyle = palette.inkMuted
    ctx.font = '400 12.5px Inter, "Microsoft YaHei UI", sans-serif'
    const branchLines = wrapLines(
      ctx,
      `${topBranch.title}：${topBranch.triggerSignal}`,
      colW,
      3,
    )
    drawTextBlock(ctx, branchLines, rightX, rightY + 34, 19)
  }

  // Footer rule & Source Anchor footnote
  const footY = POSTER_LOGICAL_HEIGHT - 56
  ctx.fillStyle = palette.ruleDivider
  ctx.fillRect(padX, footY, contentWidth, 1)

  if (includeSourceFooter) {
    ctx.fillStyle = palette.inkSubtle
    ctx.font = '500 12px Inter, "Microsoft YaHei UI", sans-serif'
    const sourceLabels = cluster.sources.map((s) => `[${s.id}] ${s.title}`).join(' · ')
    const footSourceLines = wrapLines(ctx, tr('common.referenceSource', { sourceLabels }), contentWidth, 1)
    drawTextBlock(ctx, footSourceLines, padX, footY + 18, 16)
  }

  ctx.fillStyle = palette.inkMuted
  // Set the font explicitly: when includeSourceFooter is false the previous
  // fillText may have used a different weight/size (or no font at all).
  ctx.font = '400 12px Inter, "Microsoft YaHei UI", sans-serif'
  ctx.fillText(tr('common.generatedLocallyByGlassnewsData'), padX, POSTER_LOGICAL_HEIGHT - 18)

  return canvas.toDataURL('image/png')
}
