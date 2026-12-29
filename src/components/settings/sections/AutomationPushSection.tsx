import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { Plus, RotateCw, Send } from 'lucide-react'
import type { ToastFn } from '@/lib/toast-store'
import { EditorialButton } from '@/components/common/EditorialButton'
import { ListState, StateLine } from '@/components/common/PaneState'
import { requestConfirm } from '@/lib/confirm-store'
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
import { ScheduleTimelineEditor, SmtpDeliveryCard } from './r21/R21AutomationPanels'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'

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
  if (cond.keywords.length) parts.push(tr('settings.keywords', { v0: cond.keywords.join('、') }))
  if (cond.excludeKeywords.length) parts.push(tr('settings.exclude', { v0: cond.excludeKeywords.join('、') }))
  if (cond.categories.length) parts.push(tr('settings.category', { v0: cond.categories.join('、') }))
  if (cond.platforms.length) parts.push(tr('settings.platform', { v0: cond.platforms.join('、') }))
  if (cond.minHeatIndex != null) parts.push(tr('settings.heat', { minHeatIndex: cond.minHeatIndex }))
  if (cond.minPlatformCount != null) parts.push(tr('settings.numberOfPlatforms', { minPlatformCount: cond.minPlatformCount }))
  if (cond.minTempGap != null) parts.push(tr('settings.temperatureDifference', { minTempGap: cond.minTempGap }))
  if (cond.lifecycleStates.length) parts.push(tr('settings.status', { v0: cond.lifecycleStates.join('、') }))
  return parts.join(' · ') || tr('settings.unconditionalWillNotHit')
}

function summarizeActions(rule: AutomationRule): string {
  const act = rule.actions ?? emptyRuleActions()
  const parts: string[] = []
  if (act.routeToChannel) parts.push(tr('settings.smartChannel'))
  if (act.promotedToSidebar) parts.push(tr('settings.nailSidebar'))
  if (act.pinBoost) parts.push(tr('settings.highlight'))
  if (act.mute) parts.push(tr('settings.silentBlocking'))
  if (act.autoBookmark) parts.push(tr('settings.automaticCollection'))
  if (act.autoOfflineCache) parts.push(tr('settings.automaticOfflineText'))
  if (act.desktopNotify) parts.push(tr('settings.desktopReminder'))
  if (act.webhookChannelIds.length) parts.push(tr('settings.pushChannels', { length: act.webhookChannelIds.length }))
  return parts.join(' · ') || tr('settings.noAction')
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

const RuleEditorModal = lazy(() => import('./RuleEditorModal').then((m) => ({ default: m.RuleEditorModal })))
const WebhookChannelModal = lazy(() => import('./WebhookChannelModal').then((m) => ({ default: m.WebhookChannelModal })))

export function AutomationPushSection({
  settings,
  onToast,
}: {
  settings: SettingsV1
  onToast?: ToastFn
}) {
  const { t, locale } = useI18n()
  const automation = settings.automation ?? emptyAutomation()
  const desktop = getPlatformAdapter().desktop as AutomationDesktopApi | undefined
  const [ruleModal, setRuleModal] = useState<{ rule: AutomationRule; isNew: boolean } | null>(null)
  const [channelModal, setChannelModal] = useState<{ channel: WebhookChannelMeta; isNew: boolean } | null>(null)
  const [deliveries, setDeliveries] = useState<WebhookDeliveryRecord[]>([])
  const [deliveriesFailed, setDeliveriesFailed] = useState(false)
  const [busyChannelId, setBusyChannelId] = useState<string | null>(null)
  const [running, setRunning] = useState(false)

  const refreshDeliveries = useCallback(async () => {
    try {
      const rows = await desktop?.automationListDeliveries?.(50)
      if (Array.isArray(rows)) setDeliveries(rows)
      setDeliveriesFailed(false)
    } catch {
      setDeliveriesFailed(true)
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
      onToast?.(existing.enabled ? t('settings.builtInTemplateRulesDisabled') : t('settings.builtInTemplateRulesEnabled'), 'success')
      return
    }
    const created = createRuleFromTemplate(templateId)
    if (!created) return
    patchAutomation((current) => ({ ...current, rules: [...current.rules, created] }))
    onToast?.(t('settings.builtInTemplateRulesAdded'), 'success')
  }

  const saveRule = (rule: AutomationRule) => {
    const isNew = ruleModal?.isNew === true
    patchAutomation((current) => ({
      ...current,
      rules: isNew ? [...current.rules, rule] : current.rules.map((item) => item.id === rule.id ? rule : item),
    }))
    setRuleModal(null)
    onToast?.(t('settings.ruleSaved'), 'success')
  }

  const deleteRule = async (rule: AutomationRule) => {
    if (!await requestConfirm({
      title: t('r31.confirm.deleteRuleTitle', { name: rule.name }), body: t('r31.confirm.deleteRuleBody'),
      confirmLabel: t('settings.delete'), danger: true,
    })) return
    patchAutomation((current) => ({ ...current, rules: current.rules.filter(({ id }) => id !== rule.id) }))
    onToast?.(t('settings.ruleDeleted'), 'success')
  }

  const saveChannel = async (meta: WebhookChannelMeta, secret?: WebhookSecretPayload): Promise<boolean> => {
    let nextMeta = meta
    if (secret) {
      const api = desktop?.automationSaveWebhookSecret
      if (!api) {
        onToast?.(t('settings.encryptedCredentialStorageIsOnly'), 'warning')
        return false
      }
      try {
        const result = await api(meta.id, secret)
        if (!result?.ok) {
          onToast?.(result?.error ?? t('settings.failedToSavePushCredentials'), 'error')
          return false
        }
        nextMeta = { ...meta, hasSecretConfigured: true, maskedEndpoint: result.maskedEndpoint }
      } catch {
        onToast?.(t('settings.failedToSavePushCredentials'), 'error')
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
    onToast?.(t('settings.pushChannelHasBeenSaved'), 'success')
    return true
  }

  const deleteChannel = async (channel: WebhookChannelMeta) => {
    if (!await requestConfirm({
      title: t('r31.confirm.deleteChannelTitle', { name: channel.name }), body: t('r31.confirm.deleteChannelBody'),
      confirmLabel: t('settings.delete'), danger: true,
    })) return
    patchAutomation((current) => ({ ...current, webhooks: current.webhooks.filter((item) => item.id !== channel.id) }))
    try {
      await desktop?.automationDeleteWebhookSecret?.(channel.id)
    } catch {
      // 忽略清理失败
    }
    onToast?.(t('settings.pushChannelHasBeenDeleted'), 'success')
    void refreshDeliveries()
  }

  const testChannel = async (channel: WebhookChannelMeta) => {
    if (!desktop?.automationTestWebhook) {
      onToast?.(t('settings.onlyDesktopVersionSupportsTest'), 'warning')
      return
    }
    setBusyChannelId(channel.id)
    try {
      const result = await desktop.automationTestWebhook(channel.id)
      onToast?.(result?.ok ? t('settings.testPushSent', { name: channel.name }) : t('settings.testPushFailed', { v0: result?.error ?? t('settings.unknownError') }), result?.ok ? 'success' : 'error')
    } catch {
      onToast?.(t('settings.testPushFailed2'), 'error')
    } finally {
      setBusyChannelId(null)
      void refreshDeliveries()
    }
  }

  /** 原来由整栏「恢复默认」清空，合并后单独给出，免得恢复快捷键时误删规则。 */
  const clearAll = async () => {
    if (!await requestConfirm({
      title: t('r41.settings.clearRulesTitle'),
      body: t('r41.settings.clearRulesBody', { rules: automation.rules.length, channels: automation.webhooks.length }),
      confirmLabel: t('r41.settings.clearRules'), danger: true,
    })) return
    patchAutomation(emptyAutomation)
  }

  const runRulesNow = async () => {
    if (!desktop?.automationRunRulesNow) {
      onToast?.(t('settings.onlyDesktopSupportsRunningRules'), 'warning')
      return
    }
    setRunning(true)
    try {
      const result = await desktop.automationRunRulesNow()
      onToast?.(t('settings.ruleEvaluationCompletedNewHits', { v0: result?.newMatchCount ?? 0, v1: result?.matchedRuleIds?.length ?? 0 }), 'success')
    } catch {
      onToast?.(t('settings.ruleEvaluationFailed'), 'error')
    } finally {
      setRunning(false)
      void refreshDeliveries()
    }
  }

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h2 className="gn-ui font-semibold text-[var(--ink)]">{t('section.automation')}</h2>
        <p className="gn-meta text-[var(--ink-muted)]">{t('settings.ifThenAutomatedRulesAnd')}</p>
      </header>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="gn-caption font-semibold text-[var(--ink)]">{t('settings.builtInTemplates')}</h3>
          <span className="gn-meta text-[var(--ink-subtle)]">{t('settings.startAndStopWithOne')}</span>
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
                    {existing ? (existing.enabled ? t('settings.enabledDisabled') : t('settings.enable')) : t('settings.enableTemplate')}
                  </EditorialButton>
                </div>
              </div>
            )
          })}
        </div>
      </section>

      <section data-settings-anchor="automation-rules" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="gn-caption font-semibold text-[var(--ink)]">{t('settings.automationRules')}</h3>
          <div className="flex items-center gap-2">
            <EditorialButton variant="ghost" size="sm" icon={<RotateCw size={14} />} onClick={() => void runRulesNow()} disabled={running}>
              {running ? t('settings.underEvaluation') : t('settings.runRulesNow')}
            </EditorialButton>
            <EditorialButton variant="primary" size="sm" icon={<Plus size={14} />}
              onClick={() => setRuleModal({ rule: newRule(), isNew: true })}>{t('settings.newRule')}</EditorialButton>
          </div>
        </div>
        {automation.rules.length === 0 ? (
          <ListState kind="empty" title={t('settings.noAutomationRulesHaveBeen')} />
        ) : (
          <ul className="divide-y divide-[var(--rule)] rounded-[var(--r-md)] border border-[var(--rule)]">
            {automation.rules.map((rule) => (
              <li key={rule.id} className="flex items-start gap-3 p-3">
                <input type="checkbox" checked={rule.enabled} aria-label={t('settings.enable2', { name: rule.name })}
                  onChange={() => patchAutomation((current) => ({
                    ...current,
                    rules: current.rules.map((item) => item.id === rule.id
                      ? { ...item, enabled: !item.enabled, updatedAt: new Date().toISOString() } : item),
                  }))} className="mt-1" />
                <div className="min-w-0 flex-1">
                  <div className="gn-caption font-semibold text-[var(--ink)]">{rule.name}</div>
                  <div className="gn-meta mt-1 text-[var(--ink-muted)]">{t('settings.condition')}{summarizeRule(rule)}</div>
                  <div className="gn-meta mt-0.5 text-[var(--ink-subtle)]">{t('settings.action')}{summarizeActions(rule)}</div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <EditorialButton variant="ghost" size="sm" onClick={() => setRuleModal({ rule, isNew: false })}>{t('settings.edit')}</EditorialButton>
                  <EditorialButton variant="ghost" size="sm" onClick={() => void deleteRule(rule)}>{t('settings.delete')}</EditorialButton>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {renderWebhookChannels({ t, setChannelModal, automation, busyChannelId, testChannel, deleteChannel })}

      {renderDeliveryHistory({ t, locale, refreshDeliveries, deliveries, failed: deliveriesFailed, channels: automation.webhooks })}

      {automation.rules.length + automation.webhooks.length > 0 && (
        <div className="flex justify-end">
          <EditorialButton variant="ghost" size="sm" onClick={() => void clearAll()}>{t('r41.settings.clearRules')}</EditorialButton>
        </div>
      )}

      <ScheduleTimelineEditor />
      <SmtpDeliveryCard />

      <Suspense fallback={null}>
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
      </Suspense>
    </div>
  )
}

function renderDeliveryHistory({
  t,
  locale,
  refreshDeliveries,
  deliveries,
  failed,
  channels,
}: {
  t: ReturnType<typeof useI18n>['t']
  locale: string
  refreshDeliveries: () => Promise<void>
  deliveries: WebhookDeliveryRecord[]
  failed: boolean
  channels: WebhookChannelMeta[]
}) {
  const failure = {
    kind: 'error', title: t('r31.automation.logFailed'), children: t('r31.state.localReadHint'),
    action: <EditorialButton size="sm" onClick={() => void refreshDeliveries()}>{t('common.retry')}</EditorialButton>,
  } as const
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="gn-caption font-semibold text-[var(--ink)]">{t('settings.recentDeliveryLogs50Items')}</h3>
        <EditorialButton variant="ghost" size="sm" icon={<RotateCw size={14} />} onClick={() => void refreshDeliveries()}>{t('settings.refreshLog')}</EditorialButton>
      </div>
      {failed && deliveries.length > 0 && <StateLine {...failure} />}
      {deliveries.length === 0 && failed ? <ListState {...failure} /> : deliveries.length === 0 ? (
        <ListState kind="empty" title={t('settings.thereIsNoDeliveryRecord')} />
      ) : (
        <div className="max-h-[280px] overflow-y-auto rounded-[var(--r-md)] border border-[var(--rule)]">
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 bg-[var(--surface-tint)]">
              <tr className="gn-meta text-[var(--ink-muted)]">
                <th className="px-2 py-1.5 font-medium">{t('settings.time')}</th>
                <th className="px-2 py-1.5 font-medium">{t('settings.channel')}</th>
                <th className="px-2 py-1.5 font-medium">{t('settings.event')}</th>
                <th className="px-2 py-1.5 font-medium">{t('settings.state')}</th>
                <th className="px-2 py-1.5 font-medium">{t('settings.titleError')}</th>
              </tr>
            </thead>
            <tbody>
              {deliveries.map((record) => (
                <tr key={record.id} className="border-t border-[var(--rule)] align-top">
                  <td className="gn-meta px-2 py-1.5 tabular-nums text-[var(--ink-subtle)]">{new Date(record.deliveredAt).toLocaleString(locale, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</td>
                  <td className="gn-meta px-2 py-1.5 text-[var(--ink)]">{channels.find(({ id }) => id === record.channelId)?.name ?? record.channelId}</td>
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
  )
}

function renderWebhookChannels({
  t,
  setChannelModal,
  automation,
  busyChannelId,
  testChannel,
  deleteChannel,
}: {
  t: ReturnType<typeof useI18n>['t']
  setChannelModal: React.Dispatch<React.SetStateAction<{ channel: WebhookChannelMeta; isNew: boolean; } | null>>
  automation: AutomationSettings
  busyChannelId: string | null
  testChannel: (channel: WebhookChannelMeta) => Promise<void>
  deleteChannel: (channel: WebhookChannelMeta) => Promise<void>
}) {
  return (
    <section data-settings-anchor="automation-webhooks" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="gn-caption font-semibold text-[var(--ink)]">{t('settings.webhookPushChannels9Channels')}</h3>
        <EditorialButton variant="primary" size="sm" icon={<Plus size={14} />}
          onClick={() => setChannelModal({ channel: newChannel(), isNew: true })}>{t('settings.addPushChannel')}</EditorialButton>
      </div>
      {automation.webhooks.length === 0 ? (
        <ListState kind="empty" title={t('settings.thePushChannelHasNot')} />
      ) : (
        <ul className="divide-y divide-[var(--rule)] rounded-[var(--r-md)] border border-[var(--rule)]">
          {automation.webhooks.map((channel) => (
            <li key={channel.id} className="flex flex-wrap items-center gap-3 p-3">
              <div className="min-w-0 flex-1">
                <div className="gn-caption font-semibold text-[var(--ink)]">
                  {channel.name}
                  <span className="gn-meta ml-2 font-normal text-[var(--ink-subtle)]">{channel.type}</span>
                  {!channel.enabled && <span className="gn-meta ml-2 text-[var(--ink-subtle)]">{t('settings.deactivated')}</span>}
                </div>
                <div className="gn-meta mt-1 text-[var(--ink-muted)]">
                  {channel.hasSecretConfigured
                    ? t('settings.credentialsAreEncrypted', { v0: channel.maskedEndpoint ?? t('settings.configured') })
                    : t('settings.encryptionCredentialsHaveNotBeen')}
                  {' · '}{t('settings.silence')}{channel.quietHoursMode === 'global' ? t('settings.followTheBigPicture') : channel.quietHoursMode === 'custom' ? t('common.customize') : t('common.close')}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <EditorialButton variant="ghost" size="sm" icon={<Send size={14} />}
                  disabled={busyChannelId === channel.id}
                  onClick={() => void testChannel(channel)}>
                  {busyChannelId === channel.id ? t('settings.sending') : t('settings.testPush')}
                </EditorialButton>
                <EditorialButton variant="ghost" size="sm"
                  onClick={() => setChannelModal({ channel, isNew: false })}>{t('settings.edit')}</EditorialButton>
                <EditorialButton variant="ghost" size="sm" onClick={() => void deleteChannel(channel)}>{t('settings.delete')}</EditorialButton>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
