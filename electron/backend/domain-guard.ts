import type { Platform } from '../../src/contracts/glassnews'
import { isLocalOrPrivateUrl } from './source-routing'

export interface ExpectedDomainRule {
  /** 允许的注册域（精确匹配或子域后缀匹配）。 */
  domains: string[]
  /** 合法外链聚合源：条目正文链接可指向外部站点（如 Hacker News 的 story URL）。 */
  allowExternal?: boolean
  /** 对允许外链来源的简短说明（写入文档/诊断时使用）。 */
  openRedirect?: boolean
  note?: string
}

/**
 * 公开热榜适配器的期望域名白名单（防链接劫持 / 误导外链）。
 * 每一条均为对该适配器实际生成或解析出的条目 URL 主机的收窄约束；
 * 合法外链聚合源（Hacker News）以 allowExternal + openRedirect 显式标记，
 * 仍强制校验协议与拒绝本机/私网主机。
 */
export const EXPECTED_SOURCE_DOMAINS: Partial<Record<Platform, ExpectedDomainRule>> = {
  cls: { domains: ['cls.cn'] },
  bilibili: { domains: ['bilibili.com'] },
  zhihu: { domains: ['zhihu.com'] },
  weibo: { domains: ['weibo.com'] },
  baidu: { domains: ['baidu.com'] },
  toutiao: { domains: ['toutiao.com'] },
  thepaper: { domains: ['thepaper.cn'] },
  douyin: { domains: ['douyin.com', 'iesdouyin.com'] },
  wallstreetcn: { domains: ['wallstreetcn.com', 'awtmt.com'] },
  kr36: { domains: ['36kr.com'] },
  ithome: { domains: ['ithome.com'] },
  sspai: { domains: ['sspai.com'] },
  juejin: { domains: ['juejin.cn'] },
  qbitai: { domains: ['qbitai.com'] },
  aibase: { domains: ['aibase.com'] },
  jin10: { domains: ['jin10.com'] },
  gelonghui: { domains: ['gelonghui.com'] },
  eastmoney: { domains: ['eastmoney.com'] },
  qqnews: { domains: ['qq.com'] },
  netease: { domains: ['163.com'] },
  ifeng: { domains: ['ifeng.com'] },
  chinanews: { domains: ['chinanews.com.cn', 'chinanews.com'] },
  v2ex: { domains: ['v2ex.com'] },
  geekpark: { domains: ['geekpark.net'] },
  tieba: { domains: ['tieba.baidu.com', 'baidu.com'] },
  dongqiudi: { domains: ['dongqiudi.com'] },
  hupu: { domains: ['hupu.com'] },
  smzdm: { domains: ['smzdm.com'] },
  googletrends: { domains: ['google.com'], allowExternal: true }, // Linked publisher articles
  hn: {
    domains: ['news.ycombinator.com', 'ycombinator.com'],
    allowExternal: true,
    openRedirect: true,
    note: 'Hacker News 条目链接合法指向外部原文，讨论页仍应在 news.ycombinator.com。',
  },
  github: { domains: ['github.com'] },
  producthunt: { domains: ['producthunt.com'] },
  anthropic: { domains: ['anthropic.com'] },
  reddit: { domains: ['reddit.com'] },
  hf_papers: { domains: ['huggingface.co'] },
  polymarket: { domains: ['polymarket.com'] },
  zhihu_daily: { domains: ['zhihu.com'] },
}

const DEFAULT_EXTERNAL_RULE: ExpectedDomainRule = {
  domains: [],
  allowExternal: true,
  openRedirect: true,
}

export type DomainViolationReason = 'invalid_url' | 'protocol' | 'private_host' | 'unexpected_domain'

export type DomainCheckResult =
  | { ok: true; host: string }
  | { ok: false; reason: DomainViolationReason }

function matchesDomain(host: string, domains: string[]): boolean {
  return domains.some((domain) => host === domain || host.endsWith(`.${domain}`))
}

export function getExpectedDomainRule(platform: Platform): ExpectedDomainRule {
  return EXPECTED_SOURCE_DOMAINS[platform] ?? DEFAULT_EXTERNAL_RULE
}

/** 校验单条来源 URL 是否符合该平台的协议与域名约束。 */
export function checkSourceItemUrl(platform: Platform, rawUrl: unknown): DomainCheckResult {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return { ok: false, reason: 'invalid_url' }
  let parsed: URL
  try {
    parsed = new URL(rawUrl.trim())
  } catch {
    return { ok: false, reason: 'invalid_url' }
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return { ok: false, reason: 'protocol' }
  const host = parsed.hostname.toLowerCase()
  if (!host) return { ok: false, reason: 'invalid_url' }
  if (parsed.username || parsed.password) return { ok: false, reason: 'invalid_url' }
  const rule = getExpectedDomainRule(platform)
  if (isLocalOrPrivateUrl(parsed.toString())) return { ok: false, reason: 'private_host' }
  if (rule.allowExternal) return { ok: true, host }
  if (matchesDomain(host, rule.domains)) return { ok: true, host }
  return { ok: false, reason: 'unexpected_domain' }
}

export interface DomainGuardResult<T extends { url?: string }> {
  items: T[]
  blockedDomainCount: number
  blocked: Array<{ url?: string; reason: DomainViolationReason }>
}

/**
 * 过滤公开热榜适配器的异常/劫持条目：
 * 仅保留 http(s)、非本机私网且命中 expectedDomains（或显式允许外链来源）的条目，
 * 丢弃条目统一计入 blockedDomainCount。
 */
export function guardRawItems<T extends { url?: string }>(platform: Platform, items: T[]): DomainGuardResult<T> {
  const kept: T[] = []
  const blocked: Array<{ url?: string; reason: DomainViolationReason }> = []
  for (const item of items) {
    const check = checkSourceItemUrl(platform, item.url)
    if (check.ok) {
      kept.push(item)
    } else {
      blocked.push({ url: typeof item.url === 'string' ? item.url : undefined, reason: check.reason })
    }
  }
  return { items: kept, blockedDomainCount: blocked.length, blocked }
}
