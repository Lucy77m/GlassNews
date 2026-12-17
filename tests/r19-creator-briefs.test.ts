import { describe, expect, it } from 'vitest'
import type { DossierEvidencePacket } from '../src/contracts/dossier'
import {
  buildBilibiliBrief,
  buildCreatorBrief,
  buildResearchBrief,
  buildWeChatBrief,
  buildWeChatSafeHtml,
  buildXiaohongshuBrief,
  escapeHtml,
  formatHonestSourceTime,
} from '../src/lib/creator-briefs'
import { buildXhsCardSpecs, XHS_CARD_HEIGHT, XHS_CARD_WIDTH } from '../src/lib/export-xhs-cards'

const makeUrl = (host: string, path: string) => ['https:', '', host, path].join('/')

function makePacket(withRumor = true): DossierEvidencePacket {
  const sources: DossierEvidencePacket['sources'] = [
      {
        refIndex: 1,
        sourceId: 's1',
        platform: 'reuters',
        sourceLabel: 'Reuters',
        region: 'global',
        title: '官方发布新一代 AI 加速器，能效提升 35%',
        url: makeUrl('reuters.com', 'chip-launch'),
        excerpt: '官方宣布新一代加速器将于 2027 年 Q1 量产，能效比提升 35%。',
        observedAt: '2026-12-17T08:10:00.000Z',
        publishedAt: '2026-12-17T07:30:00.000Z',
        timeBasis: 'source-published',
        provenanceKind: 'primary_clue',
        isReprint: false,
        rumorSignal: 'none',
      },
      {
        refIndex: 2,
        sourceId: 's2',
        platform: 'weibo',
        sourceLabel: '微博热搜',
        region: 'cn',
        title: '网传某代工厂良品率不足 50%',
        url: makeUrl('weibo.com', 'rumor-yield'),
        excerpt: '匿名爆料称试产良品率偏低，尚未获官方证实。',
        observedAt: '2026-12-17T08:20:00.000Z',
        timeBasis: 'unknown',
        provenanceKind: 'earliest_observed',
        isReprint: false,
        rumorSignal: 'rumor',
      },
  ]
  return {
    dossier: {
      id: 'dos-1',
      title: '芯片新架构发布与供应链波动 <script>alert(1)</script>',
      angleNote: '重点对比官方公告与上游晶圆厂口径',
      targetPlatform: 'wechat',
      status: 'drafting',
      tags: ['AI芯片', '供应链'],
      draftMarkdown: '',
      createdAt: '2026-12-17T08:00:00.000Z',
      updatedAt: '2026-12-17T09:00:00.000Z',
    },
    items: [],
    sources,
    reprintCollapsedCount: 3,
    timeline: sources,
    verifiableDifferences: [
      {
        kind: 'number',
        key: '能效提升',
        beforeValue: '35%',
        beforeLabel: 'Reuters',
        beforeSnippet: '能效比提升 35%',
        beforeUrl: makeUrl('reuters.com', 'chip-launch'),
      },
    ],
    multiPerspectiveQuotes: [
      {
        kind: 'perspective',
        key: '供应链看法',
        region: 'global',
        label: 'Reuters',
        quote: '官方宣布新一代加速器将于 2027 年 Q1 量产。',
        url: makeUrl('reuters.com', 'chip-launch'),
      },
    ],
    highlights: [
      {
        id: 'hl-1',
        articleUrl: makeUrl('reuters.com', 'chip-launch'),
        articleTitle: '官方发布新一代 AI 加速器',
        quoteText: '能效比提升 35%，支持 FP4 推理。',
        note: '可作开篇核心数据',
        color: 'amber',
        sourceLabel: 'Reuters',
        createdAt: '2026-12-17T08:30:00.000Z',
      },
    ],
    notes: [
      { id: 'n1', title: '核查提醒', content: '区分官方数据与传闻数据', createdAt: '2026-12-17T08:35:00.000Z' },
    ],
    rumorAlerts: withRumor
      ? [
          {
            topicId: 't1',
            headline: '网传某代工厂良品率不足 50%',
            rumorDomain: 'tech-ai',
            effectiveState: 'unverified',
            disclaimer: '以下状态依据公开报道文本自动整理，仅供信息核对参考，不构成官方事实裁决。',
          },
        ]
      : [],
    hasUnverifiedOrDebunked: withRumor,
    drafts: [],
    generatedAt: '2026-12-17T09:00:00.000Z',
    disclaimer: '以下状态依据公开报道文本自动整理，仅供信息核对参考，不构成官方事实裁决。',
  }
}

describe('R19 Wave W2 · Zero-AI 3-platform creator briefs & 3:4 XHS info cards', () => {
  it('builds WeChat safe HTML with strict XSS escaping, zero <a> tags, [n] refs and rumor banner', () => {
    const packet = makePacket(true)
    const wx = buildWeChatBrief(packet)
    expect(wx.markdown).toContain('[1]')
    expect(wx.markdown).toContain('未证实')
    expect(wx.safeHtml).not.toContain('<script>')
    expect(wx.safeHtml).toContain('&lt;script&gt;')
    expect(wx.safeHtml).not.toMatch(/<a\b/i)
    expect(wx.safeHtml).toContain('[1]</sup>')
    expect(escapeHtml(`"a" & <b'>`)).toBe('&quot;a&quot; &amp; &lt;b&#39;&gt;')

    const customHtml = buildWeChatSafeHtml(packet, '标题 [1](https://example.com) <img src=x onerror=alert(1)>')
    expect(customHtml).not.toMatch(/<a\b/i)
    expect(customHtml).not.toContain('<img')

    // Rumor banner should appear exactly once (not duplicated between markdown & safeHtml)
    const rumorNoticeMatches = wx.safeHtml.match(/风险与辟谣提示：/g) ?? []
    expect(rumorNoticeMatches).toHaveLength(1)

    // Custom section placed after `## 参考来源` must not be silently truncated
    const tailResumeHtml = buildWeChatSafeHtml(
      packet,
      [
        '# 标题',
        '正文段落 [1]',
        '## 参考来源与可核对出处',
        '- [1] 旧尾注',
        '## 附记与后续观察',
        '保留下来的后置章节内容。',
      ].join('\n'),
    )
    expect(tailResumeHtml).toContain('附记与后续观察')
    expect(tailResumeHtml).toContain('保留下来的后置章节内容。')
  })

  it('builds Bilibili script (hooks, 2-col storyboard, 00:00 chapters, pinned sources) & XHS brief', () => {
    const packet = makePacket(true)
    const bili = buildBilibiliBrief(packet)
    expect(bili.hooks.length).toBeGreaterThanOrEqual(2)
    expect(bili.markdown).toContain('00:00')
    expect(bili.markdown).toContain('置顶评论')
    expect(bili.markdown).toContain('Reuters')
    expect(bili.markdown).toContain('风险提示')

    const xhs = buildXiaohongshuBrief(packet)
    expect(xhs.titleOptions.length).toBeGreaterThanOrEqual(3)
    expect(xhs.hashtags.length).toBeGreaterThanOrEqual(1)
    expect(xhs.markdown).toContain('#')
    expect(xhs.markdown).toContain('来源')

    const unified = buildCreatorBrief(packet, 'wechat', 'wechat-html')
    expect(unified.safeHtml).toBeTruthy()
    expect(buildResearchBrief(packet)).toContain('芯片新架构发布与供应链波动')
  })

  it('enforces R17 time honesty and generates 3:4 XHS card specs with rumor warning card', () => {
    const packet = makePacket(true)
    expect(formatHonestSourceTime(packet.sources[0])).toContain('2026-12-17')
    expect(formatHonestSourceTime(packet.sources[1])).toContain('观测')
    expect(formatHonestSourceTime(packet.sources[1])).not.toContain('发布于')

    expect(XHS_CARD_WIDTH).toBe(1080)
    expect(XHS_CARD_HEIGHT).toBe(1440)
    const specs = buildXhsCardSpecs(packet)
    expect(specs.length).toBeGreaterThanOrEqual(3)
    expect(specs[0].kind).toBe('cover')
    expect(specs.some((c) => Boolean(c.rumorBanner))).toBe(true)
  })
})
