import type { CapsuleStatus, SourceItem } from '@/contracts/glassnews'
import { getPlatformAdapter } from '@/platform'
import { PALETTE } from '@/styles/palette'
import { formatRelativeTime as formatI18nRelativeTime, type UiLocale } from '@/i18n'

export type PlatformStyleMeta = {
  label: string
  badgeClass: string
  dotColor: string
}

const NEUTRAL_PLATFORM_BADGE =
  'border-[var(--rule)] bg-[var(--surface-subtle)] text-[var(--ink)]'

export const PLATFORM_META: Record<SourceItem['platform'], PlatformStyleMeta> = {
  cls: {
    label: '财联社',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.amber,
  },
  bilibili: {
    label: 'B站',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.vermilion,
  },
  zhihu: {
    label: '知乎',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.accent,
  },
  weibo: {
    label: '微博',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.vermilion,
  },
  baidu: {
    label: '百度',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.accent,
  },
  toutiao: {
    label: '头条',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.vermilion,
  },
  thepaper: {
    label: '澎湃',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.ink,
  },
  douyin: {
    label: '抖音',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.ink,
  },
  wallstreetcn: {
    label: '华尔街见闻',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.amber,
  },
  kr36: {
    label: '36氪',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.accent,
  },
  ithome: {
    label: 'IT之家',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.vermilion,
  },
  sspai: {
    label: '少数派',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.vermilion,
  },
  juejin: {
    label: '掘金',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.accent,
  },
  qbitai: {
    label: '量子位',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.accent,
  },
  aibase: {
    label: 'AIbase',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.accent,
  },
  jin10: {
    label: '金十数据',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.amber,
  },
  gelonghui: {
    label: '格隆汇',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.amber,
  },
  eastmoney: {
    label: '东方财富',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.vermilion,
  },
  qqnews: {
    label: '腾讯新闻',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.accent,
  },
  netease: {
    label: '网易新闻',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.vermilion,
  },
  ifeng: {
    label: '凤凰网',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.vermilion,
  },
  chinanews: {
    label: '中新网',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.ink,
  },
  v2ex: {
    label: 'V2EX',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.ink,
  },
  geekpark: {
    label: '极客公园',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.accent,
  },
  tieba: {
    label: '贴吧',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.accent,
  },
  dongqiudi: { label: '懂球帝', badgeClass: NEUTRAL_PLATFORM_BADGE, dotColor: PALETTE.vermilion },
  googletrends: { label: 'Google Trends US', badgeClass: NEUTRAL_PLATFORM_BADGE, dotColor: PALETTE.vermilion },
  hupu: {
    label: '虎扑',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.vermilion,
  },
  smzdm: {
    label: '值得买',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.vermilion,
  },
  hn: {
    label: 'Hacker News',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.amber,
  },
  reddit: {
    label: 'Reddit',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.vermilion,
  },
  github: {
    label: 'GitHub',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.ink,
  },
  producthunt: {
    label: 'Product Hunt',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.vermilion,
  },
  anthropic: {
    label: 'Anthropic',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.amber,
  },
  x: {
    label: 'X',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.ink,
  },
  rss: {
    label: 'RSS',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.pine,
  },
  manual: {
    label: '手动导入',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.inkMuted,
  },
  hf_papers: {
    label: 'HF Daily Papers',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.accent,
  },
  polymarket: {
    label: 'Polymarket',
    badgeClass: NEUTRAL_PLATFORM_BADGE,
    dotColor: PALETTE.pine,
  },
}

export function platformName(platform: SourceItem['platform']): string {
  return PLATFORM_META[platform]?.label ?? platform
}

export function formatRelativeTimeZh(isoDate: string): string {
  const diffMs = Date.now() - new Date(isoDate).getTime()
  if (!Number.isFinite(diffMs)) return '时间未知'
  const minutes = Math.max(1, Math.round(diffMs / 60_000))
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  const days = Math.round(hours / 24)
  return `${days} 天前`
}

/** 本地化相对时间：按当前界面语言输出「n 分钟前 / n min ago / n 分前 / n분 전」。 */
export function formatRelativeTime(isoDate: string, locale: UiLocale = 'zh-CN'): string {
  return formatI18nRelativeTime(isoDate, locale)
}

export function formatEditionDateZh(date = new Date()): string {
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日 · ${weekdays[date.getDay()]}`
}

const editionDateFormatter = new Intl.DateTimeFormat('zh-CN', {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

export function formatDateZh(isoDate: string): string {
  const timestamp = Date.parse(isoDate)
  return Number.isFinite(timestamp) ? editionDateFormatter.format(timestamp) : '时间未知'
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

export function statusLabel(status: CapsuleStatus): string {
  return (
    ({
      pending: '待验证',
      verified_true: '符合预期',
      verified_partial: '部分偏差',
      verified_reversed: '未成立',
      verified_unclear: '无法判断',
    })[status]
  )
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
  if (source.platform !== 'rss') return PLATFORM_META[source.platform].label
  if (source.sourceLabel) return source.sourceLabel
  try { return new URL(source.url).hostname || 'RSS' } catch { return 'RSS' }
}
