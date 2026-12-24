import { useState } from 'react'
import {
  WEBHOOK_CHANNEL_TYPES,
  type WebhookChannelMeta,
  type WebhookChannelType,
  type WebhookSecretPayload,
} from '@/contracts/automation'
import { EditorialButton } from '@/components/common/EditorialButton'
import { SelectField, TextField } from '@/components/common/Field'
import { isClockTime, isWebhookAddress } from '@/lib/form-checks'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'
import { CheckField, CheckGroup, SettingsDialog } from '../SettingsDialog'

const CHANNEL_LABELS: Record<WebhookChannelType, string> = {
  get feishu() { return tr('settings.feishuCustomRobot') },
  get dingtalk() { return tr('settings.dingtalkCustomRobot') },
  get wecom() { return tr('settings.enterpriseWechatGroupRobot') },
  telegram: 'Telegram Bot',
  get bark() { return tr('settings.barkIosPush') },
  ntfy: 'ntfy',
  discord: 'Discord Webhook',
  slack: 'Slack Incoming Webhook',
  get generic() { return tr('settings.genericWebhookJson') },
}

const CHANNEL_PLACEHOLDERS: Record<WebhookChannelType, string> = {
  feishu: 'https://open.feishu.cn/open-apis/bot/v2/hook/…',
  dingtalk: 'https://oapi.dingtalk.com/robot/send?access_token=…',
  wecom: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=…',
  telegram: 'https://api.telegram.org/bot<token>/sendMessage',
  bark: 'https://api.day.app/<device-key>',
  get ntfy() { return tr('settings.httpsNtfyShTopicOr') },
  discord: 'https://discord.com/api/webhooks/…',
  slack: 'https://hooks.slack.com/services/…',
  generic: 'https://your-webhook.example.com/glassnews',
}

const NTFY_PRIORITIES = ['1', '2', '3', '4', '5'] as const
type NtfyPriority = typeof NTFY_PRIORITIES[number]
type BarkLevel = 'active' | 'timeSensitive' | 'passive'

const formOf = (channel: WebhookChannelMeta) => ({
  name: channel.name,
  type: channel.type,
  enabled: channel.enabled,
  url: '',
  signingSecret: '',
  authHeader: '',
  triggers: channel.triggers,
  quietMode: channel.quietHoursMode,
  quietStart: channel.customQuietStart ?? '22:00',
  quietEnd: channel.customQuietEnd ?? '08:00',
  telegramChatId: channel.options?.telegramChatId ?? '',
  barkGroup: channel.options?.barkGroup ?? '',
  barkLevel: (channel.options?.barkLevel ?? 'active') as BarkLevel,
  ntfyPriority: String(channel.options?.ntfyPriority ?? 3) as NtfyPriority,
  useProxy: channel.options?.useProxy === true,
})
type ChannelForm = ReturnType<typeof formOf>

function optionsOf(form: ChannelForm) {
  const options: NonNullable<WebhookChannelMeta['options']> = {}
  if (form.type === 'telegram' && form.telegramChatId.trim()) options.telegramChatId = form.telegramChatId.trim()
  if (form.type === 'bark') {
    if (form.barkGroup.trim()) options.barkGroup = form.barkGroup.trim()
    options.barkLevel = form.barkLevel
  }
  if (form.type === 'ntfy') options.ntfyPriority = Number(form.ntfyPriority) as 1 | 2 | 3 | 4 | 5
  if (form.useProxy) options.useProxy = true
  return Object.keys(options).length > 0 ? { options } : {}
}

export function WebhookChannelModal({ channel, isNew, onClose, onSave }: {
  channel: WebhookChannelMeta
  isNew: boolean
  onClose: () => void
  onSave: (channel: WebhookChannelMeta, secret?: WebhookSecretPayload) => Promise<boolean>
}) {
  const { t } = useI18n()
  const [saved] = useState(() => formOf(channel))
  const [form, setForm] = useState(saved)
  const [errors, setErrors] = useState<Partial<Record<'name' | 'url' | 'quietStart' | 'quietEnd', string>>>({})
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string>()
  const dirty = JSON.stringify(form) !== JSON.stringify(saved)

  /** Editing a field clears only its own message. */
  const edit = <K extends keyof ChannelForm>(key: K, value: ChannelForm[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }))
    setErrors((prev) => ({ ...prev, [key]: undefined }))
  }

  const check = () => {
    const url = form.url.trim()
    const time = (value: string) => form.quietMode === 'custom' && !isClockTime(value) ? t('r31.form.time') : undefined
    const found = {
      name: form.name.trim() ? undefined : t('settings.pleaseFillInTheChannel'),
      url: !url ? (isNew ? t('settings.pleaseFillInTheWebhook') : undefined) : isWebhookAddress(url) ? undefined : t('r31.form.webhookUrl'),
      quietStart: time(form.quietStart),
      quietEnd: time(form.quietEnd),
    }
    setErrors(found)
    return !Object.values(found).some(Boolean)
  }

  const submit = async () => {
    setFailure(undefined)
    if (!check()) return
    const url = form.url.trim()
    const secret: WebhookSecretPayload | undefined = url ? {
      url,
      ...(form.signingSecret.trim() ? { signingSecret: form.signingSecret.trim() } : {}),
      ...(form.authHeader.trim() ? { authHeader: form.authHeader.trim() } : {}),
    } : undefined
    setSaving(true)
    try {
      const ok = await onSave({
        ...channel,
        name: form.name.trim(),
        type: form.type,
        enabled: form.enabled,
        triggers: form.triggers,
        quietHoursMode: form.quietMode,
        ...(form.quietMode === 'custom' ? { customQuietStart: form.quietStart, customQuietEnd: form.quietEnd } : {}),
        ...optionsOf(form),
        updatedAt: new Date().toISOString(),
      }, secret)
      if (!ok) setFailure(t('settings.savingFailedPleaseCheckWhether'))
    } catch {
      setFailure(t('settings.savingFailedPleaseCheckWhether'))
    } finally {
      setSaving(false)
    }
  }

  const keepsAddress = channel.hasSecretConfigured && !isNew
  const renderTypeOptions = () => {
    if (form.type === 'telegram') return <TextField label="Telegram chat_id" value={form.telegramChatId} onChange={(value) => edit('telegramChatId', value)} />
    if (form.type === 'bark') return (
      <div className="grid grid-cols-2 gap-3">
        <TextField label={t('settings.barkGrouping')} value={form.barkGroup} onChange={(value) => edit('barkGroup', value)} />
        <SelectField label={t('settings.notificationLevel')} value={form.barkLevel} onChange={(value) => edit('barkLevel', value)}
          options={(['active', 'timeSensitive', 'passive'] as const).map((value) => ({ value, label: value }))} />
      </div>
    )
    if (form.type === 'ntfy') return (
      <SelectField label={t('settings.ntfyPriority15')} value={form.ntfyPriority} onChange={(value) => edit('ntfyPriority', value)}
        options={NTFY_PRIORITIES.map((value) => ({ value, label: value }))} />
    )
    return null
  }

  return (
    <SettingsDialog label={t('settings.pushChannelConfiguration')} title={isNew ? t('settings.addPushChannel') : t('settings.editPushChannel')}
      dirty={dirty} error={failure} onClose={onClose}
      action={<EditorialButton size="md" variant="primary" onClick={() => void submit()} disabled={saving}>
        {saving ? t('settings.saving2') : t('settings.saveChannel')}
      </EditorialButton>}>
      <div className="grid grid-cols-2 gap-3">
        <TextField label={t('settings.channelName')} value={form.name} error={errors.name} maxLength={60} onChange={(value) => edit('name', value)} />
        <SelectField label={t('settings.channelType')} value={form.type} onChange={(value) => edit('type', value)}
          options={WEBHOOK_CHANNEL_TYPES.map((value) => ({ value, label: CHANNEL_LABELS[value] }))} />
      </div>
      <TextField value={form.url} error={errors.url} onChange={(value) => edit('url', value)} placeholder={CHANNEL_PLACEHOLDERS[form.type]}
        autoComplete="off" spellCheck={false} hint={t('settings.onlyHttpsAndLocalHttp')}
        label={[t('settings.encryptedAddressBotUrl'), keepsAddress && t('settings.configuredLeaveBlankToRemain', { v0: channel.maskedEndpoint ?? t('settings.encrypted2') })].filter(Boolean).join(' ')} />
      <div className="grid grid-cols-2 items-end gap-3">
        <TextField type="password" autoComplete="off" label={t('settings.signingKeyOptional')} value={form.signingSecret} onChange={(value) => edit('signingSecret', value)} />
        <TextField type="password" autoComplete="off" label={t('settings.customAuthenticationHeaderOptional')} value={form.authHeader}
          onChange={(value) => edit('authHeader', value)} placeholder="Authorization: Bearer …" />
      </div>
      {renderTypeOptions()}
      <CheckGroup label={t('settings.triggerEvent')}>
        {([
          ['dailyBriefing', t('settings.dailyMorningPaper')],
          ['ruleMatches', t('settings.ruleHit')],
          ['watchedTopics', t('settings.payAttentionToChangesIn')],
          ['githubReleases', t('settings.githubNewVersion')],
        ] as const).map(([key, label]) => (
          <CheckField key={key} checked={form.triggers[key]} onChange={(value) => edit('triggers', { ...form.triggers, [key]: value })}>{label}</CheckField>
        ))}
      </CheckGroup>
      <div className="grid grid-cols-2 items-start gap-3">
        <SelectField label={t('settings.silentPeriod')} value={form.quietMode} onChange={(value) => edit('quietMode', value)}
          options={[
            { value: 'global', label: t('settings.followTheGlobalSituationAnd') },
            { value: 'custom', label: t('settings.customTimePeriod') },
            { value: 'off', label: t('settings.notSilent') },
          ]} />
        {form.quietMode === 'custom' && (
          <div className="grid grid-cols-2 gap-3">
            <TextField type="time" label={t('settings.start')} value={form.quietStart} error={errors.quietStart} onChange={(value) => edit('quietStart', value)} />
            <TextField type="time" label={t('settings.finish')} value={form.quietEnd} error={errors.quietEnd} onChange={(value) => edit('quietEnd', value)} />
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-1">
        <CheckField checked={form.enabled} onChange={(value) => edit('enabled', value)}>{t('settings.enableThisChannel')}</CheckField>
        <CheckField checked={form.useProxy} onChange={(value) => edit('useProxy', value)}>{t('settings.prioritizeProxyRouting')}</CheckField>
      </div>
    </SettingsDialog>
  )
}
