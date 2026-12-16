import { useCallback, useEffect, useState } from 'react'
import { Plus, RotateCw, Send } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type {
  AutomationRule,
  AutomationSettings,
  WebhookChannelMeta,
  WebhookDeliveryRecord,
  WebhookSecretPayload,
} from '@/contracts/automation'
import { emptyRuleActions, emptyRuleConditions } from '@/contracts/automation'
import { BUILTIN_RULE_TEMPLATES, createRuleFromTemplate } from '@/contracts/automation-templates'
import { updateSettings } from '@/settings/store'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { getPlatformAdapter } from '@/platform'
import { RuleEditorModal } from './RuleEditorModal'
import { WebhookChannelModal } from './WebhookChannelModal'

interface AutomationDesktopApi {
  automationListDeliveries?: (limit?: number) => Promise<WebhookDeliveryRecord[]>
  automationSaveWebhookSecret?: (channelId: string, payload: WebhookSecretPayload) => Promise<{ ok: boolean; maskedEndpoint?: string; error?: string }>
  automationDeleteWebhookSecret?: (channelId: string) => Promise<{ ok: boolean }>
  automationTestWebhook?: (channelId: string) => Promise<{ ok: boolean; status?: string; httpStatus?: number; error?: string }>
  automationRunRulesNow?: () => Promise<{ ok: boolean; newMatchCount: number; matchedRuleIds: string[]; matchedTopicIds: string[] }>
}

function emptyAutomation(): AutomationSettings {
  return { rules: [], webhooks: [] }
}

function summarizeRule(rule: AutomationRule): string {
  const cond = rule.conditions ?? emptyRuleConditions()
  const parts: string[] = []
  if (cond.keywords.length) parts.push(`关键词：${cond.keywords.join('、')}`)
  if (cond.excludeKeywords.length) parts.push(`排除：${cond.excludeKeywords.join('、')}`)
  if (cond.categories.length) parts.push(`分类：${cond.categories.join('、')}`)
  if (cond.platforms.length) parts.push(`平台：${cond.platforms.join('、')}`)
  if (cond.minHeatIndex != null) parts.push(`热度 ≥ ${cond.minHeatIndex}`)
  if (cond.minPlatformCount != null) parts.push(`平台数 ≥ ${cond.minPlatformCount}`)
  if (cond.minTempGap != null) parts.push(`温差 ≥ ${cond.minTempGap}`)
  if (cond.lifecycleStates.length) parts.push(`状态：${cond.lifecycleStates.join('、')}`)
  return parts.join(' · ') || '无条件（不会命中）'
}

function summarizeActions(rule: AutomationRule): string {
  const act = rule.actions ?? emptyRuleActions()
  const parts: string[] = []
  if (act.routeToChannel) parts.push('智能频道')
  if (act.promotedToSidebar) parts.push('钉侧栏')
  if (act.pinBoost) parts.push('置顶加亮')
  if (act.mute) parts.push('静默屏蔽')
  if (act.autoBookmark) parts.push('自动收藏')
  if (act.autoOfflineCache) parts.push('自动离线正文')
  if (act.desktopNotify) parts.push('桌面提醒')
  if (act.webhookChannelIds.length) parts.push(`推送 ${act.webhookChannelIds.length} 渠道`)
  return parts.join(' · ') || '无动作'
}

function newRule(): AutomationRule {
  const now = new Date().toISOString()
  return {
    id: `rule-${crypto.randomUUID()}`,
    name: '',
    enabled: true,
    conditions: emptyRuleConditions(),
    actions: emptyRuleActions(),
    createdAt: now,
    updatedAt: now,
  }
}

function newChannel(): WebhookChannelMeta {
  const now = new Date().toISOString()
  return {
    id: `wh-${crypto.randomUUID()}`,
    name: '',
    type: 'generic',
    enabled: true,
    triggers: { dailyBriefing: true, ruleMatches: true, watchedTopics: true, githubReleases: true },
    quietHoursMode: 'global',
    createdAt: now,
    updatedAt: now,
  }
}

export function AutomationPushSection({
  settings,
  onToast,
}: {
  settings: SettingsV1
  onToast?: (message: string) => void
}) {
  const automation = settings.automation ?? emptyAutomation()
  const desktop = getPlatformAdapter().desktop as AutomationDesktopApi | undefined
  const [ruleModal, setRuleModal] = useState<{ rule: AutomationRule; isNew: boolean } | null>(null)
  const [channelModal, setChannelModal] = useState<{ channel: WebhookChannelMeta; isNew: boolean } | null>(null)
  const [deliveries, setDeliveries] = useState<WebhookDeliveryRecord[]>([])
  const [busyChannelId, setBusyChannelId] = useState<string | null>(null)
  const [running, setRunning] = useState(false)

  const refreshDeliveries = useCallback(async () => {
    try {
      const rows = await desktop?.automationListDeliveries?.(50)
      if (Array.isArray(rows)) setDeliveries(rows)
    } catch {
      // 忽略读取失败
    }
  }, [desktop])

  useEffect(() => {
    void refreshDeliveries()
  }, [refreshDeliveries, channelModal, ruleModal])

  const patchAutomation = (updater: (current: AutomationSettings) => AutomationSettings) => {
    updateSettings((prev) => ({ ...prev, automation: updater(prev.automation ?? emptyAutomation()) }))
  }

  const toggleTemplate = (templateId: string) => {
    const existing = automation.rules.find((rule) => rule.templateId === templateId)
    if (existing) {
      patchAutomation((current) => ({
        ...current,
        rules: current.rules.map((rule) =>
          rule.id === existing.id ? { ...rule, enabled: !rule.enabled, updatedAt: new Date().toISOString() } : rule),
      }))
      onToast?.(existing.enabled ? '已停用内置模板规则' : '已启用内置模板规则')
      return
    }
    const created = createRuleFromTemplate(templateId)
    if (!created) return
    patchAutomation((current) => ({ ...current, rules: [...current.rules, created] }))
    onToast?.('已添加内置模板规则')
  }

  const saveRule = (rule: AutomationRule) => {
    const isNew = ruleModal?.isNew === true
    patchAutomation((current) => ({
      ...current,
      rules: isNew ? [...current.rules, rule] : current.rules.map((item) => item.id === rule.id ? rule : item),
    }))
    setRuleModal(null)
    onToast?.('规则已保存')
  }

  const deleteRule = (id: string) => {
    patchAutomation((current) => ({ ...current, rules: current.rules.filter((rule) => rule.id !== id) }))
    onToast?.('规则已删除')
  }

  const saveChannel = async (meta: WebhookChannelMeta, secret?: WebhookSecretPayload): Promise<boolean> => {
    let nextMeta = meta
    if (secret) {
      const api = desktop?.automationSaveWebhookSecret
      if (!api) {
        onToast?.('仅桌面端支持加密凭据存储')
        return false
      }
      try {
        const result = await api(meta.id, secret)
        if (!result?.ok) {
          onToast?.(result?.error ?? '保存推送凭据失败')
          return false
        }
        nextMeta = { ...meta, hasSecretConfigured: true, maskedEndpoint: result.maskedEndpoint }
      } catch {
        onToast?.('保存推送凭据失败')
        return false
      }
    }
    const isNew = channelModal?.isNew === true
    patchAutomation((current) => ({
      ...current,
      webhooks: isNew
        ? [...current.webhooks, nextMeta]
        : current.webhooks.map((item) => item.id === nextMeta.id ? nextMeta : item),
    }))
    setChannelModal(null)
    onToast?.('推送渠道已保存')
    return true
  }

  const deleteChannel = async (channel: WebhookChannelMeta) => {
    patchAutomation((current) => ({ ...current, webhooks: current.webhooks.filter((item) => item.id !== channel.id) }))
    try {
      await desktop?.automationDeleteWebhookSecret?.(channel.id)
    } catch {
      // 忽略清理失败
    }
    onToast?.('推送渠道已删除')
    void refreshDeliveries()
  }

  const testChannel = async (channel: WebhookChannelMeta) => {
    if (!desktop?.automationTestWebhook) {
      onToast?.('仅桌面端支持测试推送')
      return
    }
    setBusyChannelId(channel.id)
    try {
      const result = await desktop.automationTestWebhook(channel.id)
      onToast?.(result?.ok ? `测试推送已发送：${channel.name}` : `测试推送失败：${result?.error ?? '未知错误'}`)
    } catch {
      onToast?.('测试推送失败')
    } finally {
      setBusyChannelId(null)
      void refreshDeliveries()
    }
  }

  const runRulesNow = async () => {
    if (!desktop?.automationRunRulesNow) {
      onToast?.('仅桌面端支持立即运行规则')
      return
    }
    setRunning(true)
    try {
      const result = await desktop.automationRunRulesNow()
      onToast?.(`规则评估完成：新命中 ${result?.newMatchCount ?? 0} 条，命中规则 ${result?.matchedRuleIds?.length ?? 0} 条`)
    } catch {
      onToast?.('规则评估失败')
    } finally {
      setRunning(false)
      void refreshDeliveries()
    }
  }

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h2 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">规则与推送</h2>
        <p className="gn-body text-[var(--ink-muted)]">
          If-Then 自动化规则与 9 通道 Webhook 推送，100% 本地零 API Key 运行；完整地址与签名密钥只存入系统安全存储。
        </p>
      </header>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="gn-caption font-semibold text-[var(--ink)]">内置模板</h3>
          <span className="gn-meta text-[var(--ink-subtle)]">一键启停，可继续编辑条件与动作</span>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {BUILTIN_RULE_TEMPLATES.map((template) => {
            const existing = automation.rules.find((rule) => rule.templateId === template.id)
            return (
              <div key={template.id} className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="gn-caption font-semibold text-[var(--ink)]">{template.name}</div>
                    <p className="gn-meta mt-1 text-[var(--ink-muted)]">{template.description}</p>
                  </div>
                  <EditorialButton
                    variant={existing?.enabled ? 'secondary' : 'ghost'}
                    size="sm"
                    onClick={() => toggleTemplate(template.id)}
                  >
                    {existing ? (existing.enabled ? '已启用 · 停用' : '启用') : '启用模板'}
                  </EditorialButton>
                </div>
              </div>
            )
          })}
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="gn-caption font-semibold text-[var(--ink)]">自动化规则</h3>
          <div className="flex items-center gap-2">
            <EditorialButton variant="ghost" size="sm" icon={<RotateCw size={13} />} onClick={() => void runRulesNow()} disabled={running}>
              {running ? '评估中…' : '立即运行规则'}
            </EditorialButton>
            <EditorialButton variant="primary" size="sm" icon={<Plus size={13} />}
              onClick={() => setRuleModal({ rule: newRule(), isNew: true })}>
              新建规则
            </EditorialButton>
          </div>
        </div>
        {automation.rules.length === 0 ? (
          <p className="gn-meta rounded-[var(--r-md)] border border-dashed border-[var(--rule)] p-3 text-[var(--ink-muted)]">
            尚未创建自动化规则。可从上方模板一键启用，或新建 If-Then 规则。
          </p>
        ) : (
          <ul className="divide-y divide-[var(--rule)] rounded-[var(--r-md)] border border-[var(--rule)]">
            {automation.rules.map((rule) => (
              <li key={rule.id} className="flex items-start gap-3 p-3">
                <input type="checkbox" checked={rule.enabled} aria-label={`启用 ${rule.name}`}
                  onChange={() => patchAutomation((current) => ({
                    ...current,
                    rules: current.rules.map((item) => item.id === rule.id
                      ? { ...item, enabled: !item.enabled, updatedAt: new Date().toISOString() } : item),
                  }))} className="mt-1" />
                <div className="min-w-0 flex-1">
                  <div className="gn-caption font-semibold text-[var(--ink)]">{rule.name}</div>
                  <div className="gn-meta mt-1 text-[var(--ink-muted)]">条件：{summarizeRule(rule)}</div>
                  <div className="gn-meta mt-0.5 text-[var(--ink-subtle)]">动作：{summarizeActions(rule)}</div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <EditorialButton variant="ghost" size="sm" onClick={() => setRuleModal({ rule, isNew: false })}>编辑</EditorialButton>
                  <EditorialButton variant="ghost" size="sm" onClick={() => deleteRule(rule.id)}>删除</EditorialButton>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="gn-caption font-semibold text-[var(--ink)]">Webhook 推送渠道（9 通道）</h3>
          <EditorialButton variant="primary" size="sm" icon={<Plus size={13} />}
            onClick={() => setChannelModal({ channel: newChannel(), isNew: true })}>
            添加推送渠道
          </EditorialButton>
        </div>
        {automation.webhooks.length === 0 ? (
          <p className="gn-meta rounded-[var(--r-md)] border border-dashed border-[var(--rule)] p-3 text-[var(--ink-muted)]">
            尚未配置推送渠道。支持飞书、钉钉、企业微信、Telegram、Bark、ntfy、Discord、Slack 与通用 Webhook。
          </p>
        ) : (
          <ul className="divide-y divide-[var(--rule)] rounded-[var(--r-md)] border border-[var(--rule)]">
            {automation.webhooks.map((channel) => (
              <li key={channel.id} className="flex flex-wrap items-center gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <div className="gn-caption font-semibold text-[var(--ink)]">
                    {channel.name}
                    <span className="gn-meta ml-2 font-normal text-[var(--ink-subtle)]">{channel.type}</span>
                    {!channel.enabled && <span className="gn-meta ml-2 text-[var(--ink-subtle)]">已停用</span>}
                  </div>
                  <div className="gn-meta mt-1 text-[var(--ink-muted)]">
                    {channel.hasSecretConfigured
                      ? `凭据已加密 · ${channel.maskedEndpoint ?? '已配置'}`
                      : '尚未配置加密凭据'}
                    {' · '}静默：{channel.quietHoursMode === 'global' ? '跟随全局' : channel.quietHoursMode === 'custom' ? '自定义' : '关闭'}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <EditorialButton variant="ghost" size="sm" icon={<Send size={13} />}
                    disabled={busyChannelId === channel.id}
                    onClick={() => void testChannel(channel)}>
                    {busyChannelId === channel.id ? '发送中…' : '测试推送'}
                  </EditorialButton>
                  <EditorialButton variant="ghost" size="sm"
                    onClick={() => setChannelModal({ channel, isNew: false })}>编辑</EditorialButton>
                  <EditorialButton variant="ghost" size="sm" onClick={() => void deleteChannel(channel)}>删除</EditorialButton>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="gn-caption font-semibold text-[var(--ink)]">最近投递日志（50 条）</h3>
          <EditorialButton variant="ghost" size="sm" icon={<RotateCw size={13} />} onClick={() => void refreshDeliveries()}>
            刷新日志
          </EditorialButton>
        </div>
        {deliveries.length === 0 ? (
          <p className="gn-meta rounded-[var(--r-md)] border border-dashed border-[var(--rule)] p-3 text-[var(--ink-muted)]">
            暂无投递记录。配置渠道后可点击「测试推送」验证连通性。
          </p>
        ) : (
          <div className="gn-scroll-fade max-h-[280px] overflow-y-auto rounded-[var(--r-md)] border border-[var(--rule)]">
            <table className="w-full border-collapse text-left">
              <thead className="sticky top-0 bg-[var(--surface-tint)]">
                <tr className="gn-meta text-[var(--ink-muted)]">
                  <th className="px-2 py-1.5 font-medium">时间</th>
                  <th className="px-2 py-1.5 font-medium">渠道</th>
                  <th className="px-2 py-1.5 font-medium">事件</th>
                  <th className="px-2 py-1.5 font-medium">状态</th>
                  <th className="px-2 py-1.5 font-medium">标题 / 错误</th>
                </tr>
              </thead>
              <tbody>
                {deliveries.map((record) => (
                  <tr key={record.id} className="border-t border-[var(--rule)] align-top">
                    <td className="gn-meta px-2 py-1.5 tabular-nums text-[var(--ink-subtle)]">{record.deliveredAt.slice(5, 16).replace('T', ' ')}</td>
                    <td className="gn-meta px-2 py-1.5 text-[var(--ink)]">{record.channelId}</td>
                    <td className="gn-meta px-2 py-1.5 text-[var(--ink-muted)]">{record.eventKind}</td>
                    <td className="gn-meta px-2 py-1.5 text-[var(--ink)]">
                      {record.status}{record.httpStatus ? ` · ${record.httpStatus}` : ''}
                    </td>
                    <td className="gn-meta px-2 py-1.5 text-[var(--ink-muted)]">
                      {record.title}
                      {record.errorMessage ? ` — ${record.errorMessage}` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {ruleModal && (
        <RuleEditorModal
          rule={ruleModal.rule}
          isNew={ruleModal.isNew}
          channels={automation.webhooks}
          onClose={() => setRuleModal(null)}
          onSave={saveRule}
        />
      )}
      {channelModal && (
        <WebhookChannelModal
          channel={channelModal.channel}
          isNew={channelModal.isNew}
          onClose={() => setChannelModal(null)}
          onSave={saveChannel}
        />
      )}
    </div>
  )
}
