import type { CapsuleStatus, SourceItem } from '@/contracts/glassnews'
import { getPlatformAdapter } from '@/platform'
import { PALETTE } from '@/styles/palette'
import type { UiLocale } from '@/i18n/types'
import { formatRelativeTime as formatRuntimeRelativeTime, getRuntimeLocale, tr } from '@/i18n/runtime'

export type PlatformStyleMeta = {
  label: string
  badgeClass: string
  dotColor: string
  dotVar: string
}

const NEUTRAL_PLATFORM_BADGE =
  'border-[var(--rule)] bg-[var(--surface-subtle)] text-[var(--ink)]'

export const PLATFORM_META: Record<SourceItem['platform'], PlatformStyleMeta> = {
  cls: {
    label: '财联社',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.amber,
    dotVar: 'var(--amber)',
  },
  bilibili: {
    label: 'B站',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.vermilion,
    dotVar: 'var(--vermilion)',
  },
  zhihu: {
    label: '知乎',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.accent,
    dotVar: 'var(--accent)',
  },
  weibo: {
    label: '微博',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.vermilion,
    dotVar: 'var(--vermilion)',
  },
  baidu: {
    label: '百度',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.accent,
    dotVar: 'var(--accent)',
  },
  toutiao: {
    label: '头条',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.vermilion,
    dotVar: 'var(--vermilion)',
  },
  thepaper: {
    label: '澎湃',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.ink,
    dotVar: 'var(--ink-muted)',
  },
  douyin: {
    label: '抖音',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.ink,
    dotVar: 'var(--ink-muted)',
  },
  wallstreetcn: {
    label: '华尔街见闻',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.amber,
    dotVar: 'var(--amber)',
  },
  kr36: {
    label: '36氪',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.accent,
    dotVar: 'var(--accent)',
  },
  ithome: {
    label: 'IT之家',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.vermilion,
    dotVar: 'var(--vermilion)',
  },
  sspai: {
    label: '少数派',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.vermilion,
    dotVar: 'var(--vermilion)',
  },
  juejin: {
    label: '掘金',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.accent,
    dotVar: 'var(--accent)',
  },
  qbitai: {
    label: '量子位',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.accent,
    dotVar: 'var(--accent)',
  },
  aibase: {
    label: 'AIbase',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.accent,
    dotVar: 'var(--accent)',
  },
  jin10: {
    label: '金十数据',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.amber,
    dotVar: 'var(--amber)',
  },
  gelonghui: {
    label: '格隆汇',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.amber,
    dotVar: 'var(--amber)',
  },
  eastmoney: {
    label: '东方财富',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.vermilion,
    dotVar: 'var(--vermilion)',
  },
  qqnews: {
    label: '腾讯新闻',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.accent,
    dotVar: 'var(--accent)',
  },
  netease: {
    label: '网易新闻',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.vermilion,
    dotVar: 'var(--vermilion)',
  },
  ifeng: {
    label: '凤凰网',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.vermilion,
    dotVar: 'var(--vermilion)',
  },
  chinanews: {
    label: '中新网',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.ink,
    dotVar: 'var(--ink-muted)',
  },
  v2ex: {
    label: 'V2EX',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.ink,
    dotVar: 'var(--ink-muted)',
  },
  geekpark: {
    label: '极客公园',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.accent,
    dotVar: 'var(--accent)',
  },
  tieba: {
    label: '贴吧',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.accent,
    dotVar: 'var(--accent)',
  },
  dongqiudi: { label: '懂球帝', badgeClass: NEUTRAL_PLATFORM_BADGE, dotColor: PALETTE.vermilion, dotVar: 'var(--vermilion)' },
  googletrends: { label: 'Google Trends US', badgeClass: NEUTRAL_PLATFORM_BADGE, dotColor: PALETTE.vermilion, dotVar: 'var(--vermilion)' },
  hupu: {
    label: '虎扑',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.vermilion,
    dotVar: 'var(--vermilion)',
  },
  smzdm: {
    label: '值得买',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.vermilion,
    dotVar: 'var(--vermilion)',
  },
  hn: {
    label: 'Hacker News',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.amber,
    dotVar: 'var(--amber)',
  },
  reddit: {
    label: 'Reddit',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.vermilion,
    dotVar: 'var(--vermilion)',
  },
  github: {
    label: 'GitHub',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.ink,
    dotVar: 'var(--ink-muted)',
  },
  producthunt: {
    label: 'Product Hunt',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.vermilion,
    dotVar: 'var(--vermilion)',
  },
  anthropic: {
    label: 'Anthropic',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.amber,
    dotVar: 'var(--amber)',
  },
  x: {
    label: 'X',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.ink,
    dotVar: 'var(--ink-muted)',
  },
  rss: {
    label: 'RSS',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.pine,
    dotVar: 'var(--accent)',
  },
  manual: {
    label: '手动导入',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.inkMuted,
    dotVar: 'var(--ink-muted)',
  },
  hf_papers: {
    label: 'HF Daily Papers',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.accent,
    dotVar: 'var(--accent)',
  },
  polymarket: {
    label: 'Polymarket',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.pine,
    dotVar: 'var(--accent)',
  },
  zhihu_daily: {
    label: '知乎日报',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.accent,
    dotVar: 'var(--accent)',
  },
}

export function platformName(platform: SourceItem['platform']): string {
  return PLATFORM_META[platform]?.label ?? platform
}

/** 本地化相对时间（沿用历史函数名，渲染时跟随当前界面语言）。 */
export function formatRelativeTimeZh(isoDate: string): string {
  const timestamp = Date.parse(isoDate)
  if (!Number.isFinite(timestamp)) return tr('common.timeUnknown')
  return formatRuntimeRelativeTime(isoDate, getRuntimeLocale())
}

/** 本地化相对时间：按当前界面语言输出「n 分钟前 / n min ago / n 分前 / n분 전」。 */
export function formatRelativeTime(isoDate: string, locale: UiLocale = 'zh-CN'): string {
  return formatRuntimeRelativeTime(isoDate, locale)
}

const editionDateFormatters = new Map<string, Intl.DateTimeFormat>()

function getEditionDateFormatter(locale: string): Intl.DateTimeFormat {
  let formatter = editionDateFormatters.get(locale)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' })
    editionDateFormatters.set(locale, formatter)
  }
  return formatter
}

export function formatEditionDateZh(date = new Date()): string {
  const locale = getRuntimeLocale()
  if (locale !== 'zh-CN') {
    return getEditionDateFormatter(locale).format(date)
  }
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日 · ${weekdays[date.getDay()]}`
}

const shortDateFormatters = new Map<string, Intl.DateTimeFormat>()

function getShortDateFormatter(locale: string): Intl.DateTimeFormat {
  let formatter = shortDateFormatters.get(locale)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    shortDateFormatters.set(locale, formatter)
  }
  return formatter
}

export function formatDateZh(isoDate: string): string {
  const timestamp = Date.parse(isoDate)
  return Number.isFinite(timestamp) ? getShortDateFormatter(getRuntimeLocale()).format(timestamp) : tr('common.timeUnknown')
}

export function observerInitial(role: string): string {
  return (
    ({
      insider: '业',
      public: '用',
      skeptic: '审',
      historian: '史',
      viral_analyst: '观',
    })[role] ?? '?'
  )
}

const CAPSULE_STATUS_KEYS = {
  pending: 'common.status.pending',
  verified_true: 'common.status.verifiedTrue',
  verified_partial: 'common.status.verifiedPartial',
  verified_reversed: 'common.status.verifiedReversed',
  verified_unclear: 'common.status.verifiedUnclear',
} as const

export function statusLabel(status: CapsuleStatus): string {
  return tr(CAPSULE_STATUS_KEYS[status])
}

export function capsuleTone(status: CapsuleStatus): string {
  return (
    ({
      pending: 'tone-muted',
      verified_true: 'tone-positive',
      verified_partial: 'tone-warning',
      verified_reversed: 'tone-alert',
      verified_unclear: 'tone-warning',
    })[status]
  )
}

export function formatTopicTabTitle(clusterId: string, fallbackHeadline: string): string {
  const shortTitles: Record<string, string> = {
    'cluster-open-model': 'AI · 开源模型降本',
    'cluster-supply-chain': '财经 · 供应链拐点',
    'cluster-defaults': '治理 · 默认权限边界',
    'cluster-creator-tools': '创作 · 本地工作流',
  }
  return shortTitles[clusterId] ?? fallbackHeadline
}

export function formatTopicTabShortTitle(clusterId: string, fallbackHeadline: string): string {
  const compactTitles: Record<string, string> = {
    'cluster-open-model': 'AI · 开源降本',
    'cluster-supply-chain': '财经 · 供应链',
    'cluster-defaults': '治理 · 权限边界',
    'cluster-creator-tools': '创作 · 本地流',
  }
  return compactTitles[clusterId] ?? fallbackHeadline
}

export function formatShortcutBadgeCompact(displayLabel: string): string {
  return displayLabel.replace(/\s*\+\s*/g, '').replace('Ctrl', 'Ctrl ')
}

export async function openExternalUrl(url: string): Promise<void> {
  if (!/^https?:\/\//i.test(url)) return
  await getPlatformAdapter().external.openUrl(url)
}

export function displaySourceName(source: Pick<SourceItem, 'platform' | 'sourceLabel' | 'authorHandle' | 'url'>): string {
  if (source.url?.startsWith('local-doc://')) return source.sourceLabel || tr('r23.kind.localDoc')
  if (source.platform !== 'rss') return PLATFORM_META[source.platform]?.label ?? source.sourceLabel ?? source.platform
  if (source.sourceLabel) return source.sourceLabel
  try { return new URL(source.url).hostname || 'RSS' } catch { return 'RSS' }
}
