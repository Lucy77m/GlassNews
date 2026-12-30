import { randomBytes } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type {
  WebhookChannelMeta,
  WebhookDigest,
  WebhookDigestItem,
  WebhookSecretPayload,
} from '../../src/contracts/automation'
import { sanitizeAutomationSettings } from '../../src/contracts/automation-settings'
import { AGENT_WEBHOOK_PUSH_COOLDOWN_MS, validateAgentWebhookDigestArgs } from '../../src/contracts/webhook-push'
import type { WebhookDispatchResult } from '../backend/webhook-dispatcher'
import { sendManualDigestToChannel } from '../backend/webhook-dispatcher'
import type { FetchLike } from '../backend/net-client'
import type { ToolEnvelope } from './core-service'
import { redactSensitiveText } from './redaction'
import { createPeriodicExpirySweep } from '../stability/expiring-map'

export interface AgentWebhookPushDeps {
  getSettings: () => Record<string, unknown>
  readSecret: (channelId: string) => WebhookSecretPayload | null
  db?: DatabaseSync
  fetchImpl?: FetchLike
  now?: () => number
  cooldownMs?: number
  send?: (input: {
    channel: WebhookChannelMeta
    secret: WebhookSecretPayload
    digest: WebhookDigest
    now: Date
  }) => Promise<WebhookDispatchResult>
}

export interface AgentWebhookPushController {
  push(args: unknown): Promise<ToolEnvelope>
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

/**
 * 桌面端 MCP Webhook 推送执行器：再次校验 allowWebhookPush、渠道存在/启用/凭据、
 * 15 秒速率限制，并把投递记录交给 dispatcher 写入 webhook_deliveries 审计表；
 * 返回值绝不包含渠道 URL、Token 或签名密钥。
 */
export function createAgentWebhookPushController(deps: AgentWebhookPushDeps): AgentWebhookPushController {
  const lastPushAt = new Map<string, number>()
  const cooldownMs = deps.cooldownMs ?? AGENT_WEBHOOK_PUSH_COOLDOWN_MS
  const sweep = createPeriodicExpirySweep(lastPushAt, (at) => at + cooldownMs, Math.max(1, cooldownMs))
  const nowMs = () => (deps.now ? deps.now() : Date.now())
  const fail = (code: string, message: string): ToolEnvelope => ({
    ok: false,
    error: { code, message: redactSensitiveText(message) },
  })

  return {
    async push(rawArgs: unknown): Promise<ToolEnvelope> {
      const settings = deps.getSettings()
      const agent = asRecord(settings.agentApi)
      if (agent.allowWebhookPush !== true) {
        return fail(
          'WEBHOOK_DISABLED',
          'Webhook 推送未授权：请在桌面端「设置 → 效率与连接 → 高级自动化与外部集成」开启「允许 Agent 向已配置的 Webhook 渠道推送摘要」，并由用户明确确认后再执行。',
        )
      }
      const validation = validateAgentWebhookDigestArgs(rawArgs)
      if (!validation.ok) return fail('INVALID_ARGUMENT', validation.message)
      const value = validation.value
      // 仅从已清洗的渠道元数据中查找；绝不读取 settings 里可能残留的额外字段。
      const automation = sanitizeAutomationSettings(settings.automation)
      const channel = automation.webhooks.find((item) => item.id === value.channelId)
      if (!channel) return fail('CHANNEL_NOT_FOUND', `未找到推送渠道：${value.channelId}`)
      if (!channel.enabled) return fail('CHANNEL_DISABLED', `推送渠道未启用：${channel.name}`)
      let secret: WebhookSecretPayload | null = null
      try {
        secret = deps.readSecret(channel.id)
      } catch {
        secret = null
      }
      if (!secret) return fail('CHANNEL_NOT_CONFIGURED', `推送渠道尚未配置凭据：${channel.name}`)
      const now = nowMs()
      sweep(now)
      const last = lastPushAt.get(channel.id)
      if (last !== undefined && now - last < cooldownMs) {
        const waitSeconds = Math.max(1, Math.ceil((cooldownMs - (now - last)) / 1000))
        return fail('WEBHOOK_RATE_LIMITED', `Webhook 推送冷却中，请等待 ${waitSeconds} 秒后再试。`)
      }
      const nowDate = new Date(now)
      const digest: WebhookDigest = {
        eventKind: 'manual',
        title: value.title,
        ...(value.summary ? { summary: value.summary } : {}),
        items: value.items.map((item: WebhookDigestItem) => ({ ...item })),
        generatedAt: nowDate.toISOString(),
        dedupeKey: `agent:${channel.id}:${now}:${randomBytes(4).toString('hex')}`,
      }
      let result: WebhookDispatchResult
      try {
        result = deps.send
          ? await deps.send({ channel, secret, digest, now: nowDate })
          : await sendManualDigestToChannel(channel.id, digest, {
              channels: [channel],
              secrets: { [channel.id]: secret },
              db: deps.db,
              fetchImpl: deps.fetchImpl,
              now: nowDate,
              force: true,
              cooldownMs: 0,
            })
      } catch (error) {
        return fail('WEBHOOK_DELIVERY_FAILED', error instanceof Error ? error.message : 'Webhook 推送失败')
      }
      const first = result.channelResults[0]
      if (!first || first.status !== 'sent') {
        const code = first?.status === 'blocked' ? 'CHANNEL_NOT_CONFIGURED' : 'WEBHOOK_DELIVERY_FAILED'
        return fail(code, first?.error || 'Webhook 推送未成功')
      }
      lastPushAt.set(channel.id, now)
      return {
        ok: true,
        data: {
          channelId: channel.id,
          channelName: channel.name,
          channelType: channel.type,
          eventKind: 'manual',
          status: 'sent',
          ...(first.httpStatus !== undefined ? { httpStatus: first.httpStatus } : {}),
          deliveredAt: nowDate.toISOString(),
          digestTitle: value.title,
          itemCount: value.items.length,
        },
      }
    },
  }
}
