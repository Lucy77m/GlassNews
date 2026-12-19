import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type {
  WebhookChannelMeta,
  WebhookChannelType,
  WebhookDeliveryRecord,
  WebhookDigest,
  WebhookDigestItem,
  WebhookEventKind,
  WebhookSecretPayload,
} from '../../src/contracts/automation'
import { getDatabase, type DbRow } from './database'
import { isWithinQuietHours } from './alerts'
import { getBackendFetch, type FetchLike } from './net-client'
import { redactSensitiveText } from '../mcp/redaction'
import { readWebhookSecret } from '../settings-service'
import { buildWebhookRequest, GLASSNEWS_WEBHOOK_VERSION } from './webhook-formatters'
import { validateWebhookEndpointUrl } from './webhook-url'

export { validateWebhookEndpointUrl }

export interface WebhookDispatchEvent {
  eventKind: WebhookEventKind
  dedupeKey: string
  title: string
  summary?: string
  markdownBody?: string
  items: WebhookDigestItem[]
  topicId?: string
  /** 仅投递到这些渠道（规则动作使用）；缺省为所有启用且开启对应触发的渠道。 */
  channelIds?: string[]
}

export interface WebhookDispatchGlobalSettings {
  quietHoursEnabled: boolean
  quietHoursStart: string
  quietHoursEnd: string
  mutedUntil?: string
}

export interface WebhookDispatchOptions {
  db?: DatabaseSync
  now?: Date
  fetchImpl?: FetchLike
  force?: boolean
  secrets?: Record<string, WebhookSecretPayload>
  globalSettings?: WebhookDispatchGlobalSettings
  /** R23：是否附带 glassnews:// 回跳链（默认 true，调用方应传入 reading.includeDeepLinkInExports）。 */
  includeDeepLink?: boolean
  cooldownMs?: number
  timeoutMs?: number
  maxRetries?: number
}

export interface WebhookChannelDispatchResult {
  channelId: string
  channelType: WebhookChannelType
  status: 'sent' | 'failed' | 'skipped' | 'blocked'
  eventCount: number
  httpStatus?: number
  error?: string
}

export interface WebhookDispatchResult {
  channelResults: WebhookChannelDispatchResult[]
  sent: number
  skipped: number
  failed: number
  blocked: number
}

const DEFAULT_COOLDOWN_MS = 30_000
const DEFAULT_TIMEOUT_MS = 12_000
const MAX_ERROR_BODY_BYTES = 2_048

async function readBoundedResponseText(response: Response, maxBytes: number): Promise<string> {
  const body = response.body
  if (!body || typeof body.getReader !== 'function') {
    return typeof response.text === 'function' ? (await response.text()).slice(0, maxBytes) : ''
  }
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let total = 0
  let text = ''
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value || value.byteLength === 0) continue
      const remaining = maxBytes - total
      const chunk = value.byteLength > remaining ? value.subarray(0, remaining) : value
      total += chunk.byteLength
      text += decoder.decode(chunk, { stream: true })
      if (total >= maxBytes) break
    }
    text += decoder.decode()
  } finally {
    await reader.cancel().catch(() => undefined)
  }
  return text
}

function triggerEnabled(channel: WebhookChannelMeta, eventKind: WebhookEventKind): boolean {
  if (eventKind === 'test' || eventKind === 'manual') return true
  const triggers = channel.triggers
  if (!triggers) return false
  if (eventKind === 'daily_briefing') return triggers.dailyBriefing === true
  if (eventKind === 'rule_match') return triggers.ruleMatches === true
  if (eventKind === 'watched_topic') return triggers.watchedTopics === true
  if (eventKind === 'github_release') return triggers.githubReleases === true
  return true
}

export function hasSuccessfulDelivery(
  dedupeKey: string,
  channelId: string,
  db: DatabaseSync = getDatabase(),
): boolean {
  if (!dedupeKey) return false
  const row = db.prepare(
    "SELECT 1 FROM webhook_deliveries WHERE dedupe_key = ? AND channel_id = ? AND status = 'sent' LIMIT 1",
  ).get(dedupeKey, channelId)
  return Boolean(row)
}

function lastSentAt(channelId: string, db: DatabaseSync): number | null {
  const row = db.prepare(
    "SELECT delivered_at FROM webhook_deliveries WHERE channel_id = ? AND status = 'sent' ORDER BY delivered_at DESC LIMIT 1",
  ).get(channelId) as DbRow | undefined
  if (!row?.delivered_at) return null
  const parsed = Date.parse(String(row.delivered_at))
  return Number.isFinite(parsed) ? parsed : null
}

function insertDelivery(
  db: DatabaseSync,
  row: {
    dedupeKey: string
    channelId: string
    channelType: WebhookChannelType
    eventKind: WebhookEventKind
    title: string
    status: WebhookDeliveryRecord['status']
    httpStatus?: number
    errorMessage?: string
    deliveredAt: string
  },
): void {
  db.prepare(
    `INSERT INTO webhook_deliveries
      (id, dedupe_key, channel_id, channel_type, event_kind, title, status, http_status, error_message, delivered_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    `whd_${randomUUID()}`,
    row.dedupeKey,
    row.channelId,
    row.channelType,
    row.eventKind,
    row.title.slice(0, 200),
    row.status,
    row.httpStatus ?? null,
    row.errorMessage == null ? null : redactSensitiveText(row.errorMessage).slice(0, 500),
    row.deliveredAt,
  )
}

function resolveGlobalQuiet(options: WebhookDispatchOptions): WebhookDispatchGlobalSettings {
  return options.globalSettings ?? {
    quietHoursEnabled: false,
    quietHoursStart: '22:00',
    quietHoursEnd: '08:00',
    mutedUntil: '',
  }
}

function inQuietWindow(channel: WebhookChannelMeta, options: WebhookDispatchOptions, now: Date): boolean {
  const global = resolveGlobalQuiet(options)
  if (global.mutedUntil) {
    const until = Date.parse(global.mutedUntil)
    if (Number.isFinite(until) && until > now.getTime()) return true
  }
  if (channel.quietHoursMode === 'off') return false
  if (channel.quietHoursMode === 'custom') {
    return isWithinQuietHours(
      now,
      true,
      channel.customQuietStart || '22:00',
      channel.customQuietEnd || '08:00',
    )
  }
  return isWithinQuietHours(now, global.quietHoursEnabled, global.quietHoursStart, global.quietHoursEnd)
}

function resolveSecret(channelId: string, options: WebhookDispatchOptions): WebhookSecretPayload | null {
  if (options.secrets && channelId in options.secrets) return options.secrets[channelId] ?? null
  try {
    return readWebhookSecret(channelId)
  } catch {
    return null
  }
}

async function sendWithRetry(
  request: { url: string; headers: Record<string, string>; body: string },
  options: WebhookDispatchOptions,
): Promise<{ ok: boolean; httpStatus?: number; error?: string }> {
  const fetchImpl = options.fetchImpl ?? getBackendFetch(request.url)
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const maxRetries = Math.max(0, Math.min(2, options.maxRetries ?? 1))
  let lastError = 'Webhook 请求失败'
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetchImpl(request.url, {
        method: 'POST',
        headers: request.headers,
        body: request.body,
        redirect: 'error',
        signal: controller.signal,
      })
      clearTimeout(timer)
      if (response.ok) {
        await response.body?.cancel().catch(() => undefined)
        return { ok: true, httpStatus: response.status }
      }
      let snippet = ''
      try {
        snippet = (await readBoundedResponseText(response, MAX_ERROR_BODY_BYTES)).slice(0, 180)
      } catch {
        snippet = ''
      }
      return {
        ok: false,
        httpStatus: response.status,
        error: `HTTP ${response.status}${snippet ? `: ${snippet}` : ''}`,
      }
    } catch (error) {
      clearTimeout(timer)
      lastError = error instanceof Error ? error.message : 'Webhook 网络错误'
      // 传输层错误最多重试一次；HTTP 非 2xx 不重试
    }
  }
  return { ok: false, error: lastError }
}

function mergeEvents(events: WebhookDispatchEvent[], now: Date): WebhookDigest {
  if (events.length === 1) {
    const only = events[0]!
    return {
      eventKind: only.eventKind,
      title: only.title,
      summary: only.summary,
      markdownBody: only.markdownBody,
      items: only.items,
      generatedAt: now.toISOString(),
      dedupeKey: only.dedupeKey,
      topicId: only.topicId,
    }
  }
  const items: WebhookDigestItem[] = []
  const seen = new Set<string>()
  for (const event of events) {
    for (const item of event.items) {
      const key = `${item.url ?? ''}|${item.title}`
      if (seen.has(key)) continue
      seen.add(key)
      items.push(item)
    }
  }
  const summaries = events.map((event) => event.summary).filter((value): value is string => Boolean(value))
  return {
    eventKind: events[0]!.eventKind,
    title: `${events[0]!.title} 等 ${events.length} 条更新`,
    summary: summaries.join('；').slice(0, 900),
    items: items.slice(0, 20),
    generatedAt: now.toISOString(),
  }
}

function finalizeResult(result: WebhookDispatchResult): WebhookDispatchResult {
  return result
}

export async function dispatchWebhookEvents(
  channels: WebhookChannelMeta[],
  events: WebhookDispatchEvent[],
  options: WebhookDispatchOptions = {},
): Promise<WebhookDispatchResult> {
  const db = options.db ?? getDatabase()
  const now = options.now ?? new Date()
  const nowIso = now.toISOString()
  const cooldownMs = options.cooldownMs ?? DEFAULT_COOLDOWN_MS
  const result: WebhookDispatchResult = { channelResults: [], sent: 0, skipped: 0, failed: 0, blocked: 0 }

  for (const channel of channels) {
    if (!channel?.enabled || !channel.id) continue
    const relevant = events.filter((event) =>
      (!event.channelIds || event.channelIds.includes(channel.id)) &&
      triggerEnabled(channel, event.eventKind),
    )
    if (relevant.length === 0) continue
    const pending = options.force
      ? relevant
      : relevant.filter((event) => !hasSuccessfulDelivery(event.dedupeKey, channel.id, db))
    if (pending.length === 0) {
      result.skipped += 1
      result.channelResults.push({
        channelId: channel.id,
        channelType: channel.type,
        status: 'skipped',
        eventCount: 0,
        error: '已投递去重',
      })
      continue
    }

    const skip = (status: WebhookDeliveryRecord['status'], error: string, httpStatus?: number) => {
      for (const event of pending) {
        insertDelivery(db, {
          dedupeKey: event.dedupeKey,
          channelId: channel.id,
          channelType: channel.type,
          eventKind: event.eventKind,
          title: event.title,
          status,
          httpStatus,
          errorMessage: error,
          deliveredAt: nowIso,
        })
      }
      if (status === 'blocked') result.blocked += 1
      else if (status === 'failed') result.failed += 1
      else result.skipped += 1
      result.channelResults.push({
        channelId: channel.id,
        channelType: channel.type,
        status: status === 'failed' ? 'failed' : status === 'blocked' ? 'blocked' : 'skipped',
        eventCount: pending.length,
        httpStatus,
        error,
      })
    }

    if (!options.force && inQuietWindow(channel, options, now)) {
      skip('skipped', 'quiet_hours')
      continue
    }
    if (!options.force && cooldownMs > 0) {
      const previous = lastSentAt(channel.id, db)
      if (previous != null && now.getTime() - previous < cooldownMs) {
        skip('skipped', 'rate_limited')
        continue
      }
    }

    const secret = resolveSecret(channel.id, options)
    if (!secret) {
      skip('blocked', '未配置 Webhook 凭据')
      continue
    }
    const validation = validateWebhookEndpointUrl(secret.url)
    if (!validation.ok) {
      skip('blocked', validation.error)
      continue
    }
    const normalizedSecret: WebhookSecretPayload = { ...secret, url: validation.url.toString() }
    const digest = mergeEvents(pending, now)
    let request
    try {
      request = buildWebhookRequest(channel, normalizedSecret, digest, now, {
        includeDeepLink: options.includeDeepLink,
      })
    } catch (error) {
      skip('blocked', error instanceof Error ? error.message : 'Webhook 负载构建失败')
      continue
    }
    const outcome = await sendWithRetry(request, options)
    if (outcome.ok) {
      result.sent += 1
      for (const event of pending) {
        insertDelivery(db, {
          dedupeKey: event.dedupeKey,
          channelId: channel.id,
          channelType: channel.type,
          eventKind: event.eventKind,
          title: event.title,
          status: 'sent',
          httpStatus: outcome.httpStatus,
          deliveredAt: nowIso,
        })
      }
      result.channelResults.push({
        channelId: channel.id,
        channelType: channel.type,
        status: 'sent',
        eventCount: pending.length,
        httpStatus: outcome.httpStatus,
      })
    } else {
      result.failed += 1
      const safeError = redactSensitiveText(outcome.error ?? 'Webhook 发送失败')
      for (const event of pending) {
        insertDelivery(db, {
          dedupeKey: event.dedupeKey,
          channelId: channel.id,
          channelType: channel.type,
          eventKind: event.eventKind,
          title: event.title,
          status: 'failed',
          httpStatus: outcome.httpStatus,
          errorMessage: safeError,
          deliveredAt: nowIso,
        })
      }
      result.channelResults.push({
        channelId: channel.id,
        channelType: channel.type,
        status: 'failed',
        eventCount: pending.length,
        httpStatus: outcome.httpStatus,
        error: safeError,
      })
    }
  }
  return finalizeResult(result)
}

export async function sendTestWebhook(
  channel: WebhookChannelMeta,
  secret: WebhookSecretPayload,
  options: WebhookDispatchOptions = {},
): Promise<WebhookDispatchResult> {
  const now = options.now ?? new Date()
  const event: WebhookDispatchEvent = {
    eventKind: 'test',
    dedupeKey: `test:${channel.id}:${now.getTime()}`,
    title: `GlassNews 测试推送 · ${channel.name}`,
    summary: '这是一条来自 GlassNews 本机规则与推送设置的一键测试消息。',
    items: [
      {
        title: '若你收到这条消息，说明渠道地址与凭据已正确接通。',
        url: `https://github.com/Lucy77m/GlassNews`,
        sourceLabel: `GlassNews ${GLASSNEWS_WEBHOOK_VERSION}`,
      },
    ],
  }
  return dispatchWebhookEvents([channel], [event], {
    ...options,
    force: true,
    secrets: { ...(options.secrets ?? {}), [channel.id]: secret },
  })
}

export async function sendManualDigestToChannel(
  channelId: string,
  digest: WebhookDigest,
  options: WebhookDispatchOptions & { channels?: WebhookChannelMeta[] } = {},
): Promise<WebhookDispatchResult> {
  const channels = options.channels ?? []
  const channel = channels.find((item) => item.id === channelId)
  const now = options.now ?? new Date()
  if (!channel || !channel.enabled) {
    return {
      channelResults: [{
        channelId,
        channelType: channel?.type ?? 'generic',
        status: 'blocked',
        eventCount: 0,
        error: '未找到已启用的推送渠道',
      }],
      sent: 0,
      skipped: 0,
      failed: 0,
      blocked: 1,
    }
  }
  const event: WebhookDispatchEvent = {
    eventKind: digest.eventKind ?? 'manual',
    dedupeKey: digest.dedupeKey || `manual:${channelId}:${now.getTime()}`,
    title: digest.title,
    summary: digest.summary,
    markdownBody: digest.markdownBody,
    items: digest.items,
  }
  return dispatchWebhookEvents([channel], [event], { ...options, channels: undefined } as WebhookDispatchOptions)
}

export function listWebhookDeliveries(
  limit = 50,
  db: DatabaseSync = getDatabase(),
): WebhookDeliveryRecord[] {
  const rows = db.prepare(
    `SELECT id, dedupe_key, channel_id, channel_type, event_kind, title, status,
            http_status, error_message, delivered_at
     FROM webhook_deliveries ORDER BY delivered_at DESC, id DESC LIMIT ?`,
  ).all(Math.max(1, Math.min(200, Math.round(limit)))) as DbRow[]
  return rows.map((row) => ({
    id: String(row.id),
    dedupeKey: String(row.dedupe_key ?? ''),
    channelId: String(row.channel_id ?? ''),
    channelType: String(row.channel_type ?? 'generic') as WebhookChannelType,
    eventKind: String(row.event_kind ?? 'manual') as WebhookEventKind,
    title: String(row.title ?? ''),
    status: String(row.status ?? 'failed') as WebhookDeliveryRecord['status'],
    ...(row.http_status == null ? {} : { httpStatus: Number(row.http_status) }),
    ...(row.error_message ? { errorMessage: redactSensitiveText(String(row.error_message)) } : {}),
    deliveredAt: String(row.delivered_at ?? ''),
  }))
}
