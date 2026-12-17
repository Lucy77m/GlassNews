import type {
  DossierEvidencePacket,
  DossierPacketSource,
  DossierPlatform,
} from '../contracts/dossier'

export interface WeChatBriefResult {
  markdown: string
  safeHtml: string
  plainText: string
  references: Array<{ refIndex: number; label: string; title: string; url: string; timeText: string }>
}

export interface BilibiliBriefResult {
  markdown: string
  hooks: string[]
  chapters: Array<{ timestamp: string; title: string }>
  pinnedCommentSources: string
  rumorDisclaimer?: string
}

export interface XiaohongshuBriefResult {
  markdown: string
  titleOptions: string[]
  bodyParagraphs: string[]
  hashtags: string[]
  sourceFootnote: string
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function formatHonestSourceTime(src: Pick<DossierPacketSource, 'publishedAt' | 'observedAt' | 'timeBasis'>): string {
  const isTrusted = src.timeBasis === 'source-published' || src.timeBasis === 'source-updated'
  if (isTrusted && src.publishedAt) {
    const dateStr = src.publishedAt.slice(0, 10)
    return src.timeBasis === 'source-updated' ? `更新于 ${dateStr}` : `发布于 ${dateStr}`
  }
  const obs = (src.observedAt || '').slice(0, 10)
  return obs ? `观测于 ${obs}（来源未提供发布时间）` : '来源未提供发布时间'
}

function buildRumorNoticeText(packet: DossierEvidencePacket): string | undefined {
  if (!packet.hasUnverifiedOrDebunked) return undefined
  const flagged = packet.rumorAlerts.filter(
    (r) => r.effectiveState === 'unverified' || r.effectiveState === 'debunked',
  )
  if (flagged.length === 0) return undefined
  const labels = flagged.map((r) => {
    const stateTag = r.effectiveState === 'debunked' ? '已辟谣' : '传闻待证'
    return `「${r.headline}」（${stateTag}）`
  })
  return `风险与辟谣提示：本选题包含未证实或已辟谣线索 ${labels.join('、')}。${packet.disclaimer}，成稿与口播请明确区分“公开传闻”与“官方已核实事实”，切勿将未证实消息写作既定事实。`
}

function buildReferenceRows(packet: DossierEvidencePacket) {
  return packet.sources.map((src) => ({
    refIndex: src.refIndex,
    label: src.sourceLabel || src.platform,
    title: src.title,
    url: src.url,
    timeText: formatHonestSourceTime(src),
  }))
}

/**
 * 构建微信公众号安全内联样式 HTML：
 * - 严格 escapeHtml，仅白名单语义标签；
 * - 禁止输出任何 `<a>` 可点外链；
 * - 正文中的 Markdown 链接与裸 URL 自动转为上标 `[n]`，文末统一列出「参考来源与可核对出处」。
 */
export function buildWeChatSafeHtml(
  packet: DossierEvidencePacket,
  markdownOverride?: string,
): string {
  const baseMarkdown =
    typeof markdownOverride === 'string' && markdownOverride.trim()
      ? markdownOverride
      : buildWeChatMarkdown(packet)

  const urlToRef = new Map<string, number>()
  const extraRefs: Array<{ refIndex: number; label: string; title: string; url: string; timeText: string }> =
    buildReferenceRows(packet)

  for (const r of extraRefs) {
    if (r.url) urlToRef.set(r.url, r.refIndex)
  }

  const registerUrl = (rawUrl: string, label?: string): number => {
    const clean = rawUrl.trim()
    const existing = urlToRef.get(clean)
    if (existing) return existing
    const nextIdx = extraRefs.length + 1
    urlToRef.set(clean, nextIdx)
    extraRefs.push({
      refIndex: nextIdx,
      label: label?.trim() || '外部参考',
      title: label?.trim() || clean,
      url: clean,
      timeText: '来源未提供发布时间',
    })
    return nextIdx
  }

  const formatInlineText = (rawLine: string): string => {
    // 1. Markdown links [label](url) -> label[n] (NO <a> tag!)
    let processed = rawLine.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, text: string, url: string) => {
      const idx = registerUrl(url, text)
      return `${text}[[SUP:${idx}]]`
    })
    // 2. Bare URLs -> [n]
    processed = processed.replace(/https?:\/\/[^\s<>()]+/g, (url) => {
      const idx = registerUrl(url)
      return `[[SUP:${idx}]]`
    })
    // 3. Existing [n] superscript markers
    processed = processed.replace(/\[(\d{1,3})\]/g, (_m, num: string) => `[[SUP:${num}]]`)

    // Escape everything first so zero raw HTML can survive
    let escaped = escapeHtml(processed)

    // Restore whitelisted inline formatting only
    escaped = escaped.replace(
      /\*\*([^*]+)\*\*/g,
      '<strong style="font-weight:700;color:rgb(17, 18, 20);">$1</strong>',
    )
    escaped = escaped.replace(
      /\[\[SUP:(\d{1,3})\]\]/g,
      '<sup style="color:rgb(27, 84, 198);font-size:12px;font-weight:600;margin-left:1px;">[$1]</sup>',
    )
    return escaped
  }

  const lines = baseMarkdown.split(/\r?\n/)
  const htmlParts: string[] = []
  let inList = false

  const closeList = (): void => {
    if (inList) {
      htmlParts.push('</ul>')
      inList = false
    }
  }

  const rumorNotice = buildRumorNoticeText(packet)
  if (rumorNotice) {
    htmlParts.push(
      `<blockquote style="margin:0 0 18px;padding:12px 14px;background:rgb(253, 240, 238);border-left:3px solid rgb(184, 56, 43);color:rgb(122, 36, 27);font-size:14px;line-height:1.7;">${escapeHtml(rumorNotice)}</blockquote>`,
    )
  }

  let skippingSourceTail = false
  let emittedRumorBanner = Boolean(rumorNotice)
  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (/^##\s*参考来源/.test(trimmed)) {
      closeList()
      skippingSourceTail = true
      continue
    }
    if (skippingSourceTail) {
      if (/^##\s+/.test(trimmed)) {
        skippingSourceTail = false
      } else {
        continue
      }
    }

    if (
      emittedRumorBanner &&
      trimmed.startsWith('> ') &&
      (trimmed.slice(2).trim() === rumorNotice || trimmed.slice(2).trim().startsWith('风险与辟谣提示：'))
    ) {
      emittedRumorBanner = false
      continue
    }

    if (!trimmed) {
      closeList()
      continue
    }
    if (/^---+$/.test(trimmed)) {
      closeList()
      htmlParts.push('<hr style="border:none;border-top:1px solid rgb(226, 228, 233);margin:18px 0;" />')
      continue
    }
    if (trimmed.startsWith('### ')) {
      closeList()
      htmlParts.push(
        `<h3 style="margin:18px 0 8px;font-size:16px;font-weight:700;color:rgb(17, 18, 20);line-height:1.45;">${formatInlineText(trimmed.slice(4))}</h3>`,
      )
      continue
    }
    if (trimmed.startsWith('## ')) {
      closeList()
      htmlParts.push(
        `<h2 style="margin:24px 0 10px;padding-bottom:6px;border-bottom:1px solid rgb(216, 220, 227);font-size:18px;font-weight:700;color:rgb(17, 18, 20);line-height:1.4;">${formatInlineText(trimmed.slice(3))}</h2>`,
      )
      continue
    }
    if (trimmed.startsWith('# ')) {
      closeList()
      htmlParts.push(
        `<h1 style="margin:0 0 14px;font-size:22px;font-weight:700;color:rgb(17, 18, 20);line-height:1.35;">${formatInlineText(trimmed.slice(2))}</h1>`,
      )
      continue
    }
    if (trimmed.startsWith('> ')) {
      closeList()
      htmlParts.push(
        `<blockquote style="margin:12px 0;padding:10px 14px;background:rgb(247, 248, 250);border-left:3px solid rgb(27, 84, 198);color:rgb(58, 62, 71);font-size:14px;line-height:1.75;">${formatInlineText(trimmed.slice(2))}</blockquote>`,
      )
      continue
    }
    if (/^[-*]\s+/.test(trimmed)) {
      if (!inList) {
        htmlParts.push('<ul style="margin:10px 0 14px;padding-left:20px;color:rgb(34, 36, 42);font-size:15px;line-height:1.8;">')
        inList = true
      }
      htmlParts.push(`<li style="margin:4px 0;">${formatInlineText(trimmed.replace(/^[-*]\s+/, ''))}</li>`)
      continue
    }
    closeList()
    htmlParts.push(
      `<p style="margin:0 0 14px;font-size:15px;color:rgb(34, 36, 42);line-height:1.85;letter-spacing:0.01em;">${formatInlineText(trimmed)}</p>`,
    )
  }
  closeList()

  // 文末统一生成「参考来源与可核对出处」（纯文本展示，零 <a> 外链）
  if (extraRefs.length > 0) {
    htmlParts.push(
      '<h2 style="margin:26px 0 10px;padding-top:12px;border-top:2px solid rgb(17, 18, 20);font-size:16px;font-weight:700;color:rgb(17, 18, 20);">参考来源与可核对出处</h2>',
    )
    htmlParts.push('<ol style="margin:0;padding-left:20px;font-size:13px;color:rgb(75, 79, 88);line-height:1.75;">')
    for (const ref of extraRefs) {
      const urlText = ref.url ? ` · ${escapeHtml(ref.url)}` : ''
      htmlParts.push(
        `<li style="margin:4px 0;">[${ref.refIndex}] <strong>${escapeHtml(ref.label)}</strong>：${escapeHtml(ref.title)}（${escapeHtml(ref.timeText)}）${urlText}</li>`,
      )
    }
    htmlParts.push('</ol>')
  }

  return `<section style="font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Noto Sans SC','Microsoft YaHei',sans-serif;color:rgb(17, 18, 20);background:rgb(255, 255, 255);padding:20px 18px;max-width:680px;margin:0 auto;">${htmlParts.join('')}</section>`
}

function buildWeChatMarkdown(packet: DossierEvidencePacket): string {
  const lines: string[] = []
  lines.push(`# ${packet.dossier.title}`)
  lines.push('')
  if (packet.dossier.angleNote) {
    lines.push(`> 切入角度：${packet.dossier.angleNote}`)
    lines.push('')
  }
  const rumorNotice = buildRumorNoticeText(packet)
  if (rumorNotice) {
    lines.push(`> ${rumorNotice}`)
    lines.push('')
  }

  lines.push('## 一、事件核心脉络与一手线索')
  lines.push('')
  if (packet.timeline.length > 0) {
    for (const src of packet.timeline.slice(0, 8)) {
      const tag =
        src.provenanceKind === 'primary_clue'
          ? '【一手出处线索】'
          : src.provenanceKind === 'earliest_observed'
            ? '【最早观测】'
            : ''
      lines.push(`- ${tag}${src.sourceLabel}（${formatHonestSourceTime(src)}）：${src.title} [${src.refIndex}]`)
    }
  } else {
    lines.push('- 暂无已关联外部信源，请在左侧补充议题或收藏文章。')
  }
  lines.push('')

  if (packet.verifiableDifferences.length > 0) {
    lines.push('## 二、关键数字与可核对进展差异')
    lines.push('')
    for (const diff of packet.verifiableDifferences.slice(0, 6)) {
      lines.push(
        `- **${diff.key}**：由「${diff.beforeValue ?? '—'}」（${diff.beforeLabel ?? '前序来源'}）变化为「${diff.afterValue ?? '—'}」（${diff.afterLabel ?? '后续来源'}）`,
      )
    }
    lines.push('')
  }

  if (packet.rumorAlerts.length > 0) {
    lines.push('## 三、风声传闻与核实对照')
    lines.push('')
    for (const alert of packet.rumorAlerts) {
      const stateLabel =
        alert.effectiveState === 'confirmed'
          ? '已实锤'
          : alert.effectiveState === 'debunked'
            ? '已辟谣'
            : alert.effectiveState === 'disputed'
              ? '说法不一'
              : alert.effectiveState === 'market_signal'
                ? '市场预期'
                : '传闻待证'
      lines.push(`- **${alert.headline}**（当前状态：${stateLabel}）`)
      if (alert.beforeEvidence) {
        lines.push(`  - 传闻侧（${alert.beforeEvidence.label}）：${alert.beforeEvidence.snippet}`)
      }
      if (alert.afterEvidence) {
        lines.push(`  - 核实/辟谣侧（${alert.afterEvidence.label}）：${alert.afterEvidence.snippet}`)
      }
    }
    lines.push('')
  }

  if (packet.highlights.length > 0 || packet.notes.length > 0) {
    lines.push('## 四、精读高亮与编辑笔记')
    lines.push('')
    for (const hl of packet.highlights.slice(0, 8)) {
      lines.push(`> 「${hl.quoteText}」——《${hl.articleTitle}》`)
      if (hl.note) lines.push(`- 批注：${hl.note}`)
    }
    for (const note of packet.notes.slice(0, 8)) {
      lines.push(`- **${note.title}**：${note.content}`)
    }
    lines.push('')
  }

  lines.push('## 参考来源与可核对出处')
  lines.push('')
  for (const ref of buildReferenceRows(packet)) {
    lines.push(`[${ref.refIndex}] ${ref.label}：《${ref.title}》（${ref.timeText}）${ref.url ? ` ${ref.url}` : ''}`)
  }

  return lines.join('\n')
}

export function buildWeChatBrief(
  packet: DossierEvidencePacket,
  markdownOverride?: string,
): WeChatBriefResult {
  const markdown =
    typeof markdownOverride === 'string' && markdownOverride.trim()
      ? markdownOverride
      : buildWeChatMarkdown(packet)
  const safeHtml = buildWeChatSafeHtml(packet, markdown)
  return {
    markdown,
    safeHtml,
    plainText: markdown,
    references: buildReferenceRows(packet),
  }
}

export function buildBilibiliBrief(packet: DossierEvidencePacket): BilibiliBriefResult {
  const title = packet.dossier.title
  const srcCount = packet.sources.length
  const rumorDisclaimer = buildRumorNoticeText(packet)

  const hooks = [
    `【反差切入】关于「${title}」，全网都在传，但把 ${srcCount} 条原始信源摊开后，真正的关键细节其实在这里。`,
    `【数据/变化切入】${packet.verifiableDifferences[0] ? `${packet.verifiableDifferences[0].key}从 ${packet.verifiableDifferences[0].beforeValue ?? ''} 变到 ${packet.verifiableDifferences[0].afterValue ?? ''}，今天用 3 分钟把「${title}」来龙去脉讲清楚。` : `拆解「${title}」背后的时间线与多方信源，一条视频看懂来龙去脉。`}`,
    `【研究者视角】${packet.dossier.angleNote || `不站队、只看证据：复盘「${title}」的一手线索与各方回应。`}`,
  ]

  const chapters: Array<{ timestamp: string; title: string }> = [
    { timestamp: '00:00', title: '开场抛出核心问题与切入角度' },
    { timestamp: '00:20', title: '事件时间线与一手出处梳理' },
    { timestamp: '01:30', title: packet.verifiableDifferences.length > 0 ? '关键数据与报道差异对照' : '多方视角与核心引语拆解' },
  ]
  if (packet.rumorAlerts.length > 0) {
    chapters.push({ timestamp: '02:30', title: '传闻风险提示与实锤/辟谣核对' })
  }
  chapters.push({ timestamp: '03:20', title: '总结观察与后续跟踪点' })

  const lines: string[] = []
  lines.push(`# B站视频脚本骨架：${title}`)
  lines.push('')
  if (rumorDisclaimer) {
    lines.push(`> ⚠️ 口播免责提醒：${rumorDisclaimer}`)
    lines.push('')
  }

  lines.push('## 1. 开场 15 秒钩子候选')
  lines.push('')
  hooks.forEach((h, i) => lines.push(`${i + 1}. ${h}`))
  lines.push('')

  lines.push('## 2. 口播 / 画面双栏分镜脚本')
  lines.push('')
  lines.push('| 时间段 | 口播文案骨架 | 画面/素材建议 | 出处编号 |')
  lines.push('|---|---|---|---|')
  lines.push(`| 00:00-00:20 | ${hooks[0]} | 封面大字标题 + 关键信源截图快切 | ${packet.sources[0] ? `[${packet.sources[0].refIndex}]` : '—'} |`)

  const keySources = packet.timeline.slice(0, 4)
  if (keySources.length > 0) {
    keySources.forEach((src, idx) => {
      const startSec = 20 + idx * 25
      const endSec = startSec + 25
      const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
      lines.push(
        `| ${fmt(startSec)}-${fmt(endSec)} | 来看${src.sourceLabel}（${formatHonestSourceTime(src)}）的记录：${src.title.replace(/\|/g, '｜')} | 展示原文截图并高亮关键句 | [${src.refIndex}] |`,
      )
    })
  } else {
    lines.push('| 00:20-01:30 | 按时间线梳理核心公开报道与关键节点 | 时间轴卡片 + 原文节选 | — |')
  }

  if (packet.verifiableDifferences.length > 0) {
    const d = packet.verifiableDifferences[0]
    lines.push(
      `| 02:00-02:40 | 注意这处可核对变化：${d.key} 从「${d.beforeValue ?? ''}」调整为「${d.afterValue ?? ''}」 | 左右分屏对比两版报道原句 | 差异对照 |`,
    )
  }

  if (rumorDisclaimer) {
    lines.push(
      '| 02:40-03:15 | 特别提醒：以下信息目前属于公开传闻/待证或已辟谣内容，请大家理性区分，切勿直接当作官宣结论。 | 屏幕底部常驻「公开线索 · 尚未独立核实」提示条 | 传闻核对 |',
    )
  }
  lines.push('| 03:15-03:50 | 总结核心判断与下一阶段值得继续关注的信号，完整出处放在简介与置顶评论。 | 结尾清单卡片 + 引导三连关注 | 全部来源 |')
  lines.push('')

  lines.push('## 3. 章节时间戳（可直接贴入视频简介）')
  lines.push('')
  for (const ch of chapters) {
    lines.push(`${ch.timestamp} ${ch.title}`)
  }
  lines.push('')

  const pinnedLines: string[] = ['【参考来源与可核对出处】']
  if (rumorDisclaimer) {
    pinnedLines.push(`提示：${packet.disclaimer}，含未证实或已辟谣传闻线索。`)
  }
  for (const ref of buildReferenceRows(packet)) {
    pinnedLines.push(`[${ref.refIndex}] ${ref.label}｜${ref.title}（${ref.timeText}）${ref.url ? ` ${ref.url}` : ''}`)
  }
  const pinnedCommentSources = pinnedLines.join('\n')

  lines.push('## 4. 简介 / 置顶评论参考来源清单')
  lines.push('')
  lines.push(pinnedCommentSources)

  return {
    markdown: lines.join('\n'),
    hooks,
    chapters,
    pinnedCommentSources,
    rumorDisclaimer,
  }
}

export function buildXiaohongshuBrief(packet: DossierEvidencePacket): XiaohongshuBriefResult {
  const title = packet.dossier.title
  const rumorNotice = buildRumorNoticeText(packet)
  const titleOptions = [
    `${title}｜${packet.sources.length}条信源核对后的关键事实`,
    `一图看懂「${title}」：时间线、关键变化与出处整理`,
    packet.hasUnverifiedOrDebunked
      ? `理性吃瓜｜关于「${title}」，哪些已实锤、哪些仍在传闻期？`
      : `${title}：核心脉络与多方观点速览`,
  ]

  const bodyParagraphs: string[] = []
  if (rumorNotice) {
    bodyParagraphs.push(`⚠️ ${rumorNotice}`)
  }
  if (packet.dossier.angleNote) {
    bodyParagraphs.push(`📌 核心切入：${packet.dossier.angleNote}`)
  }
  if (packet.timeline.length > 0) {
    bodyParagraphs.push(
      '🧭 关键脉络：\n' +
        packet.timeline
          .slice(0, 5)
          .map((s) => `· ${s.sourceLabel}（${formatHonestSourceTime(s)}）：${s.title} [${s.refIndex}]`)
          .join('\n'),
    )
  }
  if (packet.verifiableDifferences.length > 0) {
    bodyParagraphs.push(
      '🔢 关键数字/进展变化：\n' +
        packet.verifiableDifferences
          .slice(0, 3)
          .map((d) => `· ${d.key}：${d.beforeValue ?? '—'} → ${d.afterValue ?? '—'}`)
          .join('\n'),
    )
  }
  if (packet.highlights.length > 0) {
    bodyParagraphs.push(
      '✍️ 原文摘录：\n' +
        packet.highlights
          .slice(0, 3)
          .map((h) => `· 「${h.quoteText.slice(0, 80)}」`)
          .join('\n'),
    )
  }

  const baseTags = ['信息整理', '事实核查', '深度阅读']
  const customTags = packet.dossier.tags.slice(0, 4)
  const hashtags = Array.from(new Set([...customTags, ...baseTags])).map((t) => `#${t.replace(/^#/, '')}`)

  const sourceFootnote = [
    '—— 透明来源尾注 ——',
    ...(rumorNotice ? [`说明：${packet.disclaimer}`] : []),
    ...buildReferenceRows(packet)
      .slice(0, 8)
      .map((r) => `[${r.refIndex}] ${r.label}：${r.title}（${r.timeText}）`),
  ].join('\n')

  const markdown = [
    `# 小红书图文底稿：${title}`,
    '',
    '## 备选标题（克制版）',
    ...titleOptions.map((t, i) => `${i + 1}. ${t}`),
    '',
    '## 正文短句分段',
    ...bodyParagraphs.flatMap((p) => [p, '']),
    '## 推荐标签',
    hashtags.join(' '),
    '',
    '## 透明来源尾注',
    sourceFootnote,
  ].join('\n')

  return {
    markdown,
    titleOptions,
    bodyParagraphs,
    hashtags,
    sourceFootnote,
  }
}

export function buildResearchBrief(packet: DossierEvidencePacket): string {
  const lines: string[] = []
  lines.push(`# 研究选题简报：${packet.dossier.title}`)
  lines.push('')
  lines.push(`- **目标方向**：${packet.dossier.angleNote || '（未填写）'}`)
  lines.push(`- **状态**：${packet.dossier.status} · **独立去重信源**：${packet.sources.length}（折叠相似转载 ${packet.reprintCollapsedCount} 条）`)
  lines.push('')
  const rumorNotice = buildRumorNoticeText(packet)
  if (rumorNotice) {
    lines.push(`> ${rumorNotice}`)
    lines.push('')
  }
  lines.push('## 一手线索与可信时间线')
  lines.push('')
  for (const s of packet.timeline) {
    lines.push(`- [${s.refIndex}] **${s.sourceLabel}**（${formatHonestSourceTime(s)} · ${s.provenanceKind}）：${s.title} ${s.url}`)
  }
  lines.push('')
  if (packet.verifiableDifferences.length > 0) {
    lines.push('## 可核对报道差异')
    lines.push('')
    for (const d of packet.verifiableDifferences) {
      lines.push(`- **${d.key}**：${d.beforeValue ?? '—'}（${d.beforeLabel ?? ''}）→ ${d.afterValue ?? '—'}（${d.afterLabel ?? ''}）`)
    }
    lines.push('')
  }
  if (packet.highlights.length > 0) {
    lines.push('## 划词摘录')
    lines.push('')
    for (const h of packet.highlights) {
      lines.push(`- 「${h.quoteText}」——《${h.articleTitle}》${h.note ? `（批注：${h.note}）` : ''}`)
    }
    lines.push('')
  }
  if (packet.notes.length > 0) {
    lines.push('## 研究笔记')
    lines.push('')
    for (const n of packet.notes) {
      lines.push(`- **${n.title}**：${n.content}`)
    }
  }
  return lines.join('\n')
}

export function buildCreatorBrief(
  packet: DossierEvidencePacket,
  platform: DossierPlatform = packet.dossier.targetPlatform,
  format: 'markdown' | 'wechat-html' = 'markdown',
): { platform: DossierPlatform; format: 'markdown' | 'wechat-html'; content: string; safeHtml?: string } {
  if (format === 'wechat-html') {
    const wechat = buildWeChatBrief(packet)
    return { platform: 'wechat', format: 'wechat-html', content: wechat.safeHtml, safeHtml: wechat.safeHtml }
  }
  switch (platform) {
    case 'wechat': {
      const res = buildWeChatBrief(packet)
      return { platform, format: 'markdown', content: res.markdown, safeHtml: res.safeHtml }
    }
    case 'bilibili': {
      const res = buildBilibiliBrief(packet)
      return { platform, format: 'markdown', content: res.markdown }
    }
    case 'xiaohongshu': {
      const res = buildXiaohongshuBrief(packet)
      return { platform, format: 'markdown', content: res.markdown }
    }
    case 'research':
    default: {
      return { platform: 'research', format: 'markdown', content: buildResearchBrief(packet) }
    }
  }
}
