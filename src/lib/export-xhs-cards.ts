import type { DossierEvidencePacket } from '@/contracts/dossier'
import { getPaperPalette, type PaperThemeId } from '@/styles/palette'
import { formatHonestSourceTime } from './creator-briefs'

export const XHS_CARD_WIDTH = 1080
export const XHS_CARD_HEIGHT = 1440

export interface XhsCardSection {
  eyebrow?: string
  heading: string
  body: string
  accent?: 'default' | 'vermilion' | 'pine' | 'amber'
}

export interface XhsCardSpec {
  index: number
  total: number
  kind: 'cover' | 'timeline' | 'contrast' | 'sources'
  kicker: string
  title: string
  subtitle?: string
  rumorBanner?: string
  sections: XhsCardSection[]
  footerLeft: string
  footerRight: string
  filename: string
}

export interface RenderedXhsCard {
  index: number
  total: number
  kind: XhsCardSpec['kind']
  title: string
  filename: string
  dataUrl: string
}

function safeSlug(input: string): string {
  return (
    input
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
      .replace(/\s+/g, '-')
      .slice(0, 32) || 'dossier'
  )
}

/**
 * 纯 TS 构建 3:4（1080×1440）多页信息图卡数据模型（可在 Node 单测中直接验证，零 DOM 依赖）。
 */
export function buildXhsCardSpecs(packet: DossierEvidencePacket): XhsCardSpec[] {
  const slug = safeSlug(packet.dossier.title)
  const rumorBanner = packet.hasUnverifiedOrDebunked
    ? `风险与辟谣提示：含未证实或已辟谣传闻线索 · ${packet.disclaimer}`
    : undefined

  const cards: Array<Omit<XhsCardSpec, 'index' | 'total' | 'filename'>> = []

  // Card 1: 封面核心角度
  cards.push({
    kind: 'cover',
    kicker: 'GLASSNEWS · 选题卡片 01',
    title: packet.dossier.title,
    subtitle: packet.dossier.angleNote || '基于本地多信源核对整理的编辑大报信息卡',
    rumorBanner,
    sections: [
      {
        eyebrow: '信源概览',
        heading: `${packet.sources.length} 条独立信源 · 折叠 ${packet.reprintCollapsedCount} 条相似转载`,
        body:
          packet.dossier.tags.length > 0
            ? `标签：${packet.dossier.tags.map((t) => `#${t}`).join('  ')}`
            : '零 AI 确定性证据包 · 每条要点均可回溯原始出处',
      },
      ...(packet.notes[0]
        ? [
            {
              eyebrow: '编辑角度',
              heading: packet.notes[0].title,
              body: packet.notes[0].content.slice(0, 220),
            },
          ]
        : []),
    ],
    footerLeft: 'GLASSNEWS EDITORIAL CARD',
    footerRight: packet.generatedAt.slice(0, 10),
  })

  // Card 2: 可信时间线与关键数字
  const timelineSections: XhsCardSection[] = packet.timeline.slice(0, 4).map((src) => ({
    eyebrow: `[${src.refIndex}] ${src.sourceLabel} · ${formatHonestSourceTime(src)}`,
    heading: src.title,
    body: src.excerpt ? src.excerpt.slice(0, 140) : '详见文末参考出处列表',
    accent: src.provenanceKind === 'primary_clue' ? 'pine' : 'default',
  }))
  if (packet.verifiableDifferences.length > 0) {
    const diffSummary = packet.verifiableDifferences
      .slice(0, 3)
      .map((d) => `${d.key}：${d.beforeValue ?? '—'} → ${d.afterValue ?? '—'}`)
      .join('；')
    timelineSections.push({
      eyebrow: '可核对关键变化',
      heading: '报道数字与状态演进',
      body: diffSummary,
      accent: 'amber',
    })
  }
  cards.push({
    kind: 'timeline',
    kicker: 'GLASSNEWS · 时间线与关键数字 02',
    title: '事件脉络与可核对变化',
    rumorBanner,
    sections:
      timelineSections.length > 0
        ? timelineSections
        : [
            {
              heading: '暂未关联外部信源',
              body: '请先在选题单中加入事件或收藏文章后再导出图卡。',
            },
          ],
    footerLeft: '时间诚实标注：未知时间不伪造发布日期',
    footerRight: packet.generatedAt.slice(0, 10),
  })

  // Card 3: 多方观点 / 传闻实锤辟谣对照 / 划词摘录
  const contrastSections: XhsCardSection[] = []
  for (const alert of packet.rumorAlerts.slice(0, 2)) {
    const stateLabel =
      alert.effectiveState === 'debunked'
        ? '已辟谣'
        : alert.effectiveState === 'confirmed'
          ? '已实锤'
          : '传闻待证'
    contrastSections.push({
      eyebrow: `传闻状态：${stateLabel}`,
      heading: alert.headline,
      body: [
        alert.beforeEvidence ? `传闻侧（${alert.beforeEvidence.label}）：${alert.beforeEvidence.snippet}` : '',
        alert.afterEvidence ? `核实侧（${alert.afterEvidence.label}）：${alert.afterEvidence.snippet}` : '',
      ]
        .filter(Boolean)
        .join('\n') || alert.disclaimer,
      accent: alert.effectiveState === 'debunked' || alert.effectiveState === 'unverified' ? 'vermilion' : 'pine',
    })
  }
  for (const q of packet.multiPerspectiveQuotes.slice(0, 3)) {
    contrastSections.push({
      eyebrow: `${q.label ?? '信源'} · ${q.region === 'en' ? '海外视角' : '国内视角'}`,
      heading: q.quote ?? '',
      body: q.url ?? '',
    })
  }
  for (const hl of packet.highlights.slice(0, 2)) {
    contrastSections.push({
      eyebrow: `精读摘录 · ${hl.articleTitle}`,
      heading: `「${hl.quoteText.slice(0, 90)}」`,
      body: hl.note || '来自本地正文阅读器划词高亮',
      accent: 'amber',
    })
  }
  if (contrastSections.length > 0) {
    cards.push({
      kind: 'contrast',
      kicker: 'GLASSNEWS · 观点与核对对照 03',
      title: packet.rumorAlerts.length > 0 ? '传闻核对与多方视角' : '多方视角与原文摘录',
      rumorBanner,
      sections: contrastSections.slice(0, 4),
      footerLeft: packet.disclaimer,
      footerRight: packet.generatedAt.slice(0, 10),
    })
  }

  // Card 4: 独立出处参考
  cards.push({
    kind: 'sources',
    kicker: `GLASSNEWS · 独立出处参考 0${cards.length + 1}`,
    title: '参考来源与可核对清单',
    rumorBanner,
    sections:
      packet.sources.length > 0
        ? packet.sources.slice(0, 6).map((src) => ({
            eyebrow: `[${src.refIndex}] ${src.sourceLabel} · ${formatHonestSourceTime(src)}`,
            heading: src.title,
            body: src.url || '本地记录',
          }))
        : [
            {
              heading: '暂无来源列表',
              body: '加入议题或收藏文章后将自动生成独立出处参考。',
            },
          ],
    footerLeft: '零 AI 确定性导出 · GlassNews',
    footerRight: packet.generatedAt.slice(0, 10),
  })

  const total = cards.length
  return cards.map((card, i) => ({
    ...card,
    index: i + 1,
    total,
    filename: `${slug}-card-${String(i + 1).padStart(2, '0')}.png`,
  }))
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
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

  const normalized = text.replace(/\r\n/g, '\n').replace(/\n+/g, ' ')
  const tokens = (normalized.match(/[A-Za-z0-9.,;:!?'"-]+|\s+|./g) ?? []).flatMap((token) =>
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
    let last = lines[maxLines - 1].trimEnd()
    while (last.length > 1 && !fits(`${last}…`)) last = last.slice(0, -1)
    lines[maxLines - 1] = `${last}…`
  }
  return lines
}

function drawLines(
  ctx: CanvasRenderingContext2D,
  lines: string[],
  x: number,
  y: number,
  lineHeight: number,
): number {
  let cursor = y
  for (const line of lines) {
    ctx.fillText(line, x, cursor)
    cursor += lineHeight
  }
  return cursor
}

/**
 * 纯 HTML5 2D Canvas 渲染单张 3:4（1080×1440）编辑大报风 PNG 图卡（零 WebGL、零新依赖）。
 */
export function renderXhsCardDataUrl(
  spec: XhsCardSpec,
  paperTheme: PaperThemeId = 'studio-white',
): string | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = XHS_CARD_WIDTH
  canvas.height = XHS_CARD_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  const palette = getPaperPalette(paperTheme)
  const padX = 72
  const contentWidth = XHS_CARD_WIDTH - padX * 2

  // Paper background
  ctx.fillStyle = palette.sheet
  ctx.fillRect(0, 0, XHS_CARD_WIDTH, XHS_CARD_HEIGHT)

  // Editorial double rule at top
  ctx.fillStyle = palette.ink
  ctx.fillRect(padX, 56, contentWidth, 4)
  ctx.fillStyle = palette.ruleStrong
  ctx.fillRect(padX, 64, contentWidth, 2)

  // Kicker & Page badge
  ctx.fillStyle = palette.inkMuted
  ctx.font = '600 22px Inter, "PingFang SC", "Noto Sans SC", "Microsoft YaHei UI", sans-serif'
  ctx.fillText(spec.kicker, padX, 108)
  const pageText = `${spec.index} / ${spec.total}`
  const pageWidth = ctx.measureText(pageText).width
  ctx.fillText(pageText, XHS_CARD_WIDTH - padX - pageWidth, 108)

  ctx.fillStyle = palette.ruleDivider
  ctx.fillRect(padX, 126, contentWidth, 2)

  let y = 196

  // Main Headline
  ctx.fillStyle = palette.ink
  ctx.font =
    spec.kind === 'cover'
      ? '700 54px Inter, "PingFang SC", "Noto Sans SC", "Microsoft YaHei UI", sans-serif'
      : '700 42px Inter, "PingFang SC", "Noto Sans SC", "Microsoft YaHei UI", sans-serif'
  const titleLines = wrapLines(ctx, spec.title, contentWidth, spec.kind === 'cover' ? 4 : 2)
  y = drawLines(ctx, titleLines, padX, y, spec.kind === 'cover' ? 72 : 56)

  if (spec.subtitle) {
    y += 14
    ctx.fillStyle = palette.inkMuted
    ctx.font = '400 28px Inter, "PingFang SC", "Noto Sans SC", "Microsoft YaHei UI", sans-serif'
    const subLines = wrapLines(ctx, spec.subtitle, contentWidth, 3)
    y = drawLines(ctx, subLines, padX, y, 42)
  }

  // Neutral rumor risk banner (required whenever unverified/debunked present)
  if (spec.rumorBanner) {
    y += 20
    ctx.font = '600 22px Inter, "PingFang SC", "Noto Sans SC", "Microsoft YaHei UI", sans-serif'
    const bannerLines = wrapLines(ctx, spec.rumorBanner, contentWidth - 40, 3)
    const bannerH = bannerLines.length * 34 + 32
    ctx.fillStyle = palette.vermilionSoft
    ctx.fillRect(padX, y, contentWidth, bannerH)
    ctx.fillStyle = palette.vermilion
    ctx.fillRect(padX, y, 6, bannerH)
    ctx.fillStyle = palette.vermilion
    drawLines(ctx, bannerLines, padX + 24, y + 36, 34)
    y += bannerH + 24
  } else {
    y += 28
  }

  ctx.fillStyle = palette.ruleDivider
  ctx.fillRect(padX, y, contentWidth, 2)
  y += 38

  // Sections
  const footerTop = XHS_CARD_HEIGHT - 110
  for (const section of spec.sections) {
    if (y > footerTop - 120) break
    const barColor =
      section.accent === 'vermilion'
        ? palette.vermilion
        : section.accent === 'pine'
          ? palette.pine
          : section.accent === 'amber'
            ? palette.amber
            : palette.accent

    const blockStartY = y
    if (section.eyebrow) {
      ctx.fillStyle = barColor
      ctx.font = '600 20px Inter, "PingFang SC", "Noto Sans SC", "Microsoft YaHei UI", sans-serif'
      const eyeLines = wrapLines(ctx, section.eyebrow, contentWidth - 28, 1)
      y = drawLines(ctx, eyeLines, padX + 24, y, 28)
      y += 6
    }

    ctx.fillStyle = palette.ink
    ctx.font = '700 28px Inter, "PingFang SC", "Noto Sans SC", "Microsoft YaHei UI", sans-serif'
    const headLines = wrapLines(ctx, section.heading, contentWidth - 28, 2)
    y = drawLines(ctx, headLines, padX + 24, y, 38)

    if (section.body) {
      y += 6
      ctx.fillStyle = palette.inkMuted
      ctx.font = '400 22px Inter, "PingFang SC", "Noto Sans SC", "Microsoft YaHei UI", sans-serif'
      const bodyLines = wrapLines(ctx, section.body, contentWidth - 28, 3)
      y = drawLines(ctx, bodyLines, padX + 24, y, 32)
    }

    // Left vertical editorial accent bar
    ctx.fillStyle = barColor
    ctx.fillRect(padX, blockStartY - 22, 5, Math.max(48, y - blockStartY + 14))
    y += 30
  }

  // Footer
  ctx.fillStyle = palette.ruleStrong
  ctx.fillRect(padX, footerTop, contentWidth, 2)
  ctx.fillStyle = palette.inkSubtle
  ctx.font = '500 20px Inter, "PingFang SC", "Noto Sans SC", "Microsoft YaHei UI", sans-serif'
  ctx.fillText(spec.footerLeft, padX, footerTop + 44)
  const rightW = ctx.measureText(spec.footerRight).width
  ctx.fillText(spec.footerRight, XHS_CARD_WIDTH - padX - rightW, footerTop + 44)

  return canvas.toDataURL('image/png')
}

export function renderAllXhsCards(
  packet: DossierEvidencePacket,
  paperTheme: PaperThemeId = 'studio-white',
): RenderedXhsCard[] {
  const specs = buildXhsCardSpecs(packet)
  const out: RenderedXhsCard[] = []
  for (const spec of specs) {
    const dataUrl = renderXhsCardDataUrl(spec, paperTheme)
    if (!dataUrl) continue
    out.push({
      index: spec.index,
      total: spec.total,
      kind: spec.kind,
      title: spec.title,
      filename: spec.filename,
      dataUrl,
    })
  }
  return out
}
