import { ipcMain } from 'electron'
import { showRuleNotification } from '../backend/rule-notifications'
import { extractAlertEvaluationSettings } from '../background-sync'
import { getDatabase } from '../backend/database'
import {
  deleteWebhookSecret,
  readStoredSettings,
  readWebhookSecret,
  saveWebhookSecret,
  writeStoredSettings,
} from '../settings-service'
import { listBackendClusters } from '../backend-service'
import { evaluateAutomationRules, listRuleMatches } from '../backend/rule-engine'
import {
  dispatchWebhookEvents,
  listWebhookDeliveries,
  sendTestWebhook,
  type WebhookDispatchEvent,
} from '../backend/webhook-dispatcher'
import { cacheArticlesOfflineBatch, DEFAULT_OFFLINE_MEDIA_LIMIT_MB } from '../backend/offline-media'
import { isExportDeepLinkEnabled } from '../deep-link-format'
import { sanitizeAutomationSettings } from '../../src/contracts/automation-settings'
import { asRecord } from '../desktop-settings'
import type { WebhookChannelMeta, WebhookSecretPayload } from '../../src/contracts/automation'
import type { MainIpcContext } from './types'

function asString(value: unknown, max = 200): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function patchChannelSecretSummary(channelId: string, patch: { configured: boolean; maskedEndpoint?: string }): void {
  const raw = readStoredSettings()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return
  const root = { ...(raw as Record<string, unknown>) }
  const automation = sanitizeAutomationSettings(root.automation)
  automation.webhooks = automation.webhooks.map((channel) =>
    channel.id === channelId
      ? {
          ...channel,
          hasSecretConfigured: patch.configured,
          ...(patch.maskedEndpoint ? { maskedEndpoint: patch.maskedEndpoint } : {}),
          updatedAt: new Date().toISOString(),
        }
      : channel,
  )
  root.automation = automation
  void writeStoredSettings(root)
}

export function registerAutomationIpc(ctx: MainIpcContext): void {
  const ensureWritable = () => {
    if (ctx.backupRestoreInFlight) throw new Error('正在恢复工作台，请稍后重试')
  }

  ipcMain.handle('automation:list-rule-matches', (_event, request: unknown) => {
    const record = request && typeof request === 'object' ? (request as { ruleId?: unknown; limit?: unknown }) : {}
    const limit = typeof record.limit === 'number' && Number.isFinite(record.limit) ? record.limit : 100
    const rows = listRuleMatches(getDatabase(), limit)
    const ruleId = asString(record.ruleId, 80)
    return ruleId ? rows.filter((row) => row.ruleId === ruleId) : rows
  })

  ipcMain.handle('automation:save-webhook-secret', async (_event, channelId: unknown, payload: unknown) => {
    ensureWritable()
    const id = asString(channelId, 80)
    const rec = asRecord(payload)
    const secretPayload: WebhookSecretPayload = {
      url: asString(rec.url, 2048),
      ...(asString(rec.signingSecret, 512) ? { signingSecret: asString(rec.signingSecret, 512) } : {}),
      ...(asString(rec.authHeader, 512) ? { authHeader: asString(rec.authHeader, 512) } : {}),
    }
    const result = saveWebhookSecret(id, secretPayload)
    if (!result.ok) return result
    patchChannelSecretSummary(id, { configured: true, maskedEndpoint: result.maskedEndpoint })
    return { ok: true, maskedEndpoint: result.maskedEndpoint }
  })

  ipcMain.handle('automation:delete-webhook-secret', async (_event, channelId: unknown) => {
    ensureWritable()
    const id = asString(channelId, 80)
    const result = deleteWebhookSecret(id)
    if (result.ok) patchChannelSecretSummary(id, { configured: false })
    return result
  })

  ipcMain.handle('automation:test-webhook', async (_event, channelId: unknown) => {
    ensureWritable()
    const id = asString(channelId, 80)
    const settings = asRecord(readStoredSettings())
    const automation = sanitizeAutomationSettings(settings.automation)
    const channel = automation.webhooks.find((item) => item.id === id)
    if (!channel) return { ok: false, error: '未找到该推送渠道' }
    const secret = readWebhookSecret(id)
    if (!secret) return { ok: false, error: '该渠道尚未配置加密凭据' }
    const reminders = asRecord(settings.reminders)
    const result = await sendTestWebhook(channel, secret, {
      db: getDatabase(),
      globalSettings: {
        quietHoursEnabled: reminders.quietHoursEnabled !== false,
        quietHoursStart: typeof reminders.quietHoursStart === 'string' ? reminders.quietHoursStart : '22:00',
        quietHoursEnd: typeof reminders.quietHoursEnd === 'string' ? reminders.quietHoursEnd : '08:00',
        mutedUntil: typeof reminders.mutedUntil === 'string' ? reminders.mutedUntil : '',
      },
    })
    const channelResult = result.channelResults[0]
    return {
      ok: result.sent > 0,
      status: channelResult?.status,
      httpStatus: channelResult?.httpStatus,
      error: channelResult?.error,
      result,
    }
  })

  ipcMain.handle('automation:list-deliveries', (_event, limit: unknown) => {
    const safeLimit = typeof limit === 'number' && Number.isFinite(limit) ? limit : 50
    return listWebhookDeliveries(safeLimit, getDatabase())
  })

  ipcMain.handle('automation:run-rules-now', async () => {
    ensureWritable()
    const settings = asRecord(readStoredSettings())
    const automation = sanitizeAutomationSettings(settings.automation)
    const db = getDatabase()
    const clusters = listBackendClusters()
    const evaluation = evaluateAutomationRules(clusters, automation.rules, { db })
    const events: WebhookDispatchEvent[] = []
    for (const hit of evaluation.webhookHits) {
      for (const channelId of hit.channelIds) {
        events.push({
          eventKind: 'rule_match',
          dedupeKey: `${hit.dedupeBase}:${channelId}`,
          title: hit.title,
          summary: hit.summary,
          items: hit.items,
          topicId: hit.topicId,
          channelIds: [channelId],
        })
      }
    }
    let webhookResult: Awaited<ReturnType<typeof dispatchWebhookEvents>> | null = null
    if (events.length > 0 && automation.webhooks.length > 0) {
      const reminders = asRecord(settings.reminders)
      webhookResult = await dispatchWebhookEvents(automation.webhooks, events, {
        db,
        includeDeepLink: isExportDeepLinkEnabled(settings),
        globalSettings: {
          quietHoursEnabled: reminders.quietHoursEnabled !== false,
          quietHoursStart: typeof reminders.quietHoursStart === 'string' ? reminders.quietHoursStart : '22:00',
          quietHoursEnd: typeof reminders.quietHoursEnd === 'string' ? reminders.quietHoursEnd : '08:00',
          mutedUntil: typeof reminders.mutedUntil === 'string' ? reminders.mutedUntil : '',
        },
      })
    }
    if (evaluation.autoOfflineUrls.length > 0) {
      const storage = asRecord(settings.storage)
      const limitMb = typeof storage.offlineMediaLimitMb === 'number' && Number.isFinite(storage.offlineMediaLimitMb)
        ? storage.offlineMediaLimitMb
        : DEFAULT_OFFLINE_MEDIA_LIMIT_MB
      void cacheArticlesOfflineBatch(
        evaluation.autoOfflineUrls.map((url) => ({ url })),
        { limitMb, shouldCancel: () => ctx.isQuitting || ctx.backupRestoreInFlight },
      ).catch((error) => {
        ctx.logger?.warn('automation auto-offline article cache failed', error)
      })
    }
    return {
      ok: true,
      evaluatedRules: automation.rules.filter((rule) => rule.enabled).length,
      newMatchCount: evaluation.newMatchCount,
      matchedRuleIds: evaluation.matchedRuleIds,
      matchedTopicIds: evaluation.matchedTopicIds,
      pinBoostTopicIds: evaluation.pinBoostTopicIds,
      mutedTopicIds: evaluation.mutedTopicIds,
      autoBookmarkTopicIds: evaluation.autoBookmarkTopicIds,
      autoOfflineUrls: evaluation.autoOfflineUrls,
      desktopNotificationCount: showRuleNotification(evaluation.desktopNotifications, extractAlertEvaluationSettings(settings).reminders),
      webhookResult,
    }
  })
}

export type { WebhookChannelMeta }
