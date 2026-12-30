import type { SearchTimeRange } from '../../src/contracts/r8'

/**
 * R23 确定性高级检索语法解析（纯本地、零 AI、零网络）。
 * 支持：platform:<id> / domain:<host> / tag:<word> / unread:true /
 *       since:24h|7d|30d / has:comment / entity:<name>
 * 剩余关键词交由 SQLite FTS5（或 LIKE 降级）匹配。
 */
export type SearchSinceRange = '24h' | '7d' | '30d'

export interface SearchOperators {
  platform?: string
  domain?: string
  tag?: string
  unread?: boolean
  since?: SearchSinceRange
  has?: 'comment'
  entity?: string
}

export interface ParsedSearchQuery {
  raw: string
  /** 去掉操作符后的纯关键词文本。 */
  text: string
  tokens: string[]
  operators: SearchOperators
  operatorCount: number
}

const OPERATOR_KEYS = new Set([
  'platform',
  'domain',
  'tag',
  'unread',
  'since',
  'has',
  'entity',
])

const SINCE_RANGES: readonly SearchSinceRange[] = ['24h', '7d', '30d']

const PLATFORM_PATTERN = /^[a-z0-9][a-z0-9_-]{0,39}$/
const DOMAIN_PATTERN = /^[a-z0-9][a-z0-9.-]{0,119}[a-z0-9]$|^[a-z0-9]$/

/** True for the host itself and its subdomains. Paths, queries and look-alike hosts never match. */
export function matchesDomain(url: string, domain: string): boolean {
  const host = URL.parse(url)?.hostname.toLowerCase()
  return host !== undefined && (host === domain || host.endsWith('.' + domain))
}

export function sinceRangeToHours(range: SearchSinceRange): number {
  return range === '24h' ? 24 : range === '7d' ? 24 * 7 : 24 * 30
}

export function parseSearchOperators(raw: string): ParsedSearchQuery {
  const input = String(raw ?? '').trim()
  const keywords: string[] = []
  const operators: SearchOperators = {}

  for (const rawToken of input.split(/\s+/).slice(0, 24)) {
    const token = rawToken.trim()
    if (!token) continue
    const match = token.match(/^([A-Za-z]+):(.+)$/)
    if (!match) {
      keywords.push(token)
      continue
    }
    const key = match[1].toLowerCase()
    const value = match[2].trim()
    if (!OPERATOR_KEYS.has(key) || !value) {
      keywords.push(token)
      continue
    }

    if (key === 'platform') {
      const normalized = value.toLowerCase()
      if (PLATFORM_PATTERN.test(normalized)) operators.platform = normalized
      continue
    }
    if (key === 'domain') {
      const normalized = value.toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '')
      if (DOMAIN_PATTERN.test(normalized)) operators.domain = normalized
      continue
    }
    if (key === 'tag') {
      operators.tag = value.slice(0, 40)
      continue
    }
    if (key === 'unread') {
      if (value.toLowerCase() === 'true') operators.unread = true
      continue
    }
    if (key === 'since') {
      const normalized = value.toLowerCase()
      if ((SINCE_RANGES as readonly string[]).includes(normalized)) {
        operators.since = normalized as SearchSinceRange
      }
      continue
    }
    if (key === 'has') {
      if (value.toLowerCase() === 'comment') operators.has = 'comment'
      continue
    }
    if (key === 'entity') {
      operators.entity = value.slice(0, 80)
    }
  }

  const tokens = keywords
  const text = tokens.join(' ').trim()
  const operatorCount = Object.keys(operators).length
  return { raw: input, text, tokens, operators, operatorCount }
}

/** The global parser predates the private scope. It tolerates invalid or
 * repeated modifiers and shortens long values. Refuse lossy plans here so
 * a saved library query never silently widens its filters. */
export function parseLibraryOperators(raw: string): ParsedSearchQuery | null {
  const parsed = parseSearchOperators(raw)
  let filters = 0
  for (const token of raw.trim().split(/\s+/)) {
    const separator = token.indexOf(':')
    if (separator <= 0) continue
    const key = token.slice(0, separator).toLowerCase()
    if (!OPERATOR_KEYS.has(key)) continue
    filters++
    const length = token.length - separator - 1
    if ((key === 'tag' && length > 40) || (key === 'entity' && length > 80)) return null
  }
  return parsed.operatorCount === filters ? parsed : null
}

export function serializeSearchQuery(
  keywords: string,
  operators: SearchOperators,
): string {
  const parts: string[] = []
  const trimmed = keywords.trim()
  if (trimmed) parts.push(trimmed)
  if (operators.platform) parts.push(`platform:${operators.platform}`)
  if (operators.domain) parts.push(`domain:${operators.domain}`)
  if (operators.tag) parts.push(`tag:${operators.tag}`)
  if (operators.unread) parts.push('unread:true')
  if (operators.since) parts.push(`since:${operators.since}`)
  if (operators.has) parts.push(`has:${operators.has}`)
  if (operators.entity) parts.push(`entity:${operators.entity}`)
  return parts.join(' ').trim()
}

/**
 * 合并显式 timeRange 与 since 操作符，返回更严格的截止时间。
 */
export function resolveOperatorCutoff(
  timeRange: SearchTimeRange | undefined,
  since: SearchSinceRange | undefined,
  now: Date,
): string | null {
  const cuts: number[] = []
  if (timeRange && timeRange !== 'all') {
    cuts.push(timeRange === '24h' ? 24 : timeRange === '7d' ? 168 : 720)
  }
  if (since) cuts.push(sinceRangeToHours(since))
  if (cuts.length === 0) return null
  const hours = Math.min(...cuts)
  return new Date(now.getTime() - hours * 3_600_000).toISOString()
}
