import type { WebhookDigestItem } from './automation'

export const AGENT_WEBHOOK_PUSH_COOLDOWN_MS = 15_000
export const AGENT_WEBHOOK_PUSH_MAX_ITEMS = 8

export interface AgentWebhookDigestPayload {
  channelId: string
  title: string
  summary?: string
  items: WebhookDigestItem[]
}

export type AgentWebhookDigestValidation =
  | { ok: true; value: AgentWebhookDigestPayload }
  | { ok: false; message: string }

const ALLOWED_KEYS = new Set(['channelId', 'title', 'summary', 'items'])
const ITEM_KEYS = new Set(['title', 'url', 'summary'])

/**
 * 严格校验 Agent Webhook 推送入参：只接受 channelId / title / summary / items，
 * 绝不接受 URL、Token、签名密钥等字段；条目 URL 仅允许 http/https。
 */
export function validateAgentWebhookDigestArgs(raw: unknown): AgentWebhookDigestValidation {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, message: '参数必须是对象。' }
  const rec = raw as Record<string, unknown>
  for (const key of Object.keys(rec)) {
    if (!ALLOWED_KEYS.has(key)) {
      return {
        ok: false,
        message: `不接受字段 ${key}：Webhook 推送仅接受 channelId/title/summary/items，禁止传入 URL、Token 或签名密钥。`,
      }
    }
  }
  const channelId = typeof rec.channelId === 'string' ? rec.channelId.trim() : ''
  if (!channelId) return { ok: false, message: 'channelId 必填。' }
  if (channelId.length > 80) return { ok: false, message: 'channelId 过长。' }
  const title = typeof rec.title === 'string' ? rec.title.trim() : ''
  if (!title) return { ok: false, message: 'title 必填。' }
  if (title.length > 200) return { ok: false, message: 'title 最长 200 字符。' }
  let summary: string | undefined
  if (rec.summary !== undefined) {
    if (typeof rec.summary !== 'string') return { ok: false, message: 'summary 必须是字符串。' }
    const trimmed = rec.summary.trim()
    if (trimmed.length > 800) return { ok: false, message: 'summary 最长 800 字符。' }
    if (trimmed) summary = trimmed
  }
  const items: WebhookDigestItem[] = []
  if (rec.items !== undefined) {
    if (!Array.isArray(rec.items)) return { ok: false, message: 'items 必须是数组。' }
    if (rec.items.length > AGENT_WEBHOOK_PUSH_MAX_ITEMS) {
      return { ok: false, message: `items 最多 ${AGENT_WEBHOOK_PUSH_MAX_ITEMS} 条。` }
    }
    for (const rawItem of rec.items) {
      if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
        return { ok: false, message: 'items 条目必须是对象。' }
      }
      const entry = rawItem as Record<string, unknown>
      for (const key of Object.keys(entry)) {
        if (!ITEM_KEYS.has(key)) return { ok: false, message: `items 条目不接受字段 ${key}。` }
      }
      const itemTitle = typeof entry.title === 'string' ? entry.title.trim() : ''
      if (!itemTitle) return { ok: false, message: 'items 条目的 title 必填。' }
      if (itemTitle.length > 200) return { ok: false, message: 'items 条目的 title 最长 200 字符。' }
      let url: string | undefined
      if (entry.url !== undefined) {
        if (typeof entry.url !== 'string') return { ok: false, message: 'items 条目的 url 必须是字符串。' }
        const cleanUrl = entry.url.trim()
        if (cleanUrl && !/^https?:\/\//i.test(cleanUrl)) {
          return { ok: false, message: 'items 条目的 url 只允许 http/https 地址。' }
        }
        if (cleanUrl.length > 1000) return { ok: false, message: 'items 条目的 url 过长。' }
        if (cleanUrl) url = cleanUrl
      }
      let itemSummary: string | undefined
      if (entry.summary !== undefined) {
        if (typeof entry.summary !== 'string') return { ok: false, message: 'items 条目的 summary 必须是字符串。' }
        const cleanSummary = entry.summary.trim()
        if (cleanSummary.length > 500) return { ok: false, message: 'items 条目的 summary 最长 500 字符。' }
        if (cleanSummary) itemSummary = cleanSummary
      }
      items.push({
        title: itemTitle,
        ...(url ? { url } : {}),
        ...(itemSummary ? { summary: itemSummary } : {}),
      })
    }
  }
  return { ok: true, value: { channelId, title, ...(summary ? { summary } : {}), items } }
}
