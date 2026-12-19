import { useDialogFocus } from '@/lib/use-dialog-focus'
import { useRef, useState } from 'react'
import {
  WEBHOOK_CHANNEL_TYPES,
  type WebhookChannelMeta,
  type WebhookChannelType,
  type WebhookSecretPayload,
} from '@/contracts/automation'
import { EditorialButton } from '@/components/common/EditorialButton'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'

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

export function WebhookChannelModal({
  channel,
  isNew,
  onClose,
  onSave,
}: {
  channel: WebhookChannelMeta
  isNew: boolean
  onClose: () => void
  onSave: (channel: WebhookChannelMeta, secret?: WebhookSecretPayload) => Promise<boolean>
}) {
  const { t } = useI18n()
  const dialogRef = useRef<HTMLDialogElement>(null)
  useDialogFocus(dialogRef, onClose)
  const [name, setName] = useState(channel.name)
  const [type, setType] = useState<WebhookChannelType>(channel.type)
  const [enabled, setEnabled] = useState(channel.enabled)
  const [url, setUrl] = useState('')
  const [signingSecret, setSigningSecret] = useState('')
  const [authHeader, setAuthHeader] = useState('')
  const [triggers, setTriggers] = useState(channel.triggers)
  const [quietMode, setQuietMode] = useState(channel.quietHoursMode)
  const [quietStart, setQuietStart] = useState(channel.customQuietStart ?? '22:00')
  const [quietEnd, setQuietEnd] = useState(channel.customQuietEnd ?? '08:00')
  const [telegramChatId, setTelegramChatId] = useState(channel.options?.telegramChatId ?? '')
  const [barkGroup, setBarkGroup] = useState(channel.options?.barkGroup ?? '')
  const [barkLevel, setBarkLevel] = useState<'active' | 'timeSensitive' | 'passive'>(channel.options?.barkLevel ?? 'active')
  const [ntfyPriority, setNtfyPriority] = useState<1 | 2 | 3 | 4 | 5>(channel.options?.ntfyPriority ?? 3)
  const [useProxy, setUseProxy] = useState(channel.options?.useProxy === true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const submit = async () => {
    const trimmedName = name.trim()
    if (!trimmedName) {
      setError(t('settings.pleaseFillInTheChannel'))
      return
    }
    const needsSecret = isNew || url.trim().length > 0
    if (needsSecret && !url.trim()) {
      setError(t('settings.pleaseFillInTheWebhook'))
      return
    }
    const options: NonNullable<WebhookChannelMeta['options']> = {}
    if (type === 'telegram' && telegramChatId.trim()) options.telegramChatId = telegramChatId.trim()
    if (type === 'bark') {
      if (barkGroup.trim()) options.barkGroup = barkGroup.trim()
      options.barkLevel = barkLevel
    }
    if (type === 'ntfy') options.ntfyPriority = ntfyPriority
    if (useProxy) options.useProxy = true
    const now = new Date().toISOString()
    const meta: WebhookChannelMeta = {
      ...channel,
      name: trimmedName,
      type,
      enabled,
      triggers,
      quietHoursMode: quietMode,
      ...(quietMode === 'custom' ? { customQuietStart: quietStart, customQuietEnd: quietEnd } : {}),
      ...(Object.keys(options).length > 0 ? { options } : {}),
      updatedAt: now,
    }
    const secret: WebhookSecretPayload | undefined = needsSecret
      ? {
          url: url.trim(),
          ...(signingSecret.trim() ? { signingSecret: signingSecret.trim() } : {}),
          ...(authHeader.trim() ? { authHeader: authHeader.trim() } : {}),
        }
      : undefined
    setSaving(true)
    setError('')
    try {
      const ok = await onSave(meta, secret)
      if (!ok) setError(t('settings.savingFailedPleaseCheckWhether'))
    } finally {
      setSaving(false)
    }
  }

  const renderQuietHours = () => (
    <div className="grid grid-cols-2 gap-3">
      <label className="block">
        <span className="gn-meta text-[var(--ink-muted)]">{t('settings.silentPeriod')}</span>
        <select value={quietMode} onChange={(event) => setQuietMode(event.target.value as 'global' | 'custom' | 'off')}
          className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--input-border)] bg-[var(--surface-tint)] px-2.5 py-1.5 text-[var(--ink)] outline-none">
          <option value="global">{t('settings.followTheGlobalSituationAnd')}</option>
          <option value="custom">{t('settings.customTimePeriod')}</option>
          <option value="off">{t('settings.notSilent')}</option>
        </select>
      </label>
      {quietMode === 'custom' && (
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="gn-meta text-[var(--ink-muted)]">{t('settings.start')}</span>
            <input value={quietStart} onChange={(event) => setQuietStart(event.target.value)} placeholder="22:00"
              className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--input-border)] bg-[var(--surface-tint)] px-2 py-1.5 text-[var(--ink)] outline-none" />
          </label>
          <label className="block">
            <span className="gn-meta text-[var(--ink-muted)]">{t('settings.finish')}</span>
            <input value={quietEnd} onChange={(event) => setQuietEnd(event.target.value)} placeholder="08:00"
              className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--input-border)] bg-[var(--surface-tint)] px-2 py-1.5 text-[var(--ink)] outline-none" />
          </label>
        </div>
      )}
    </div>
  )

  const renderNtfyOptions = () => (
    type === 'ntfy' && (
      <label className="block">
        <span className="gn-meta text-[var(--ink-muted)]">{t('settings.ntfyPriority15')}</span>
        <select value={ntfyPriority} onChange={(event) => setNtfyPriority(Number(event.target.value) as 1 | 2 | 3 | 4 | 5)}
          className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--input-border)] bg-[var(--surface-tint)] px-2.5 py-1.5 text-[var(--ink)] outline-none">
          {[1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
      </label>
    )
  )

  const renderBarkOptions = () => (
    type === 'bark' && (
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="gn-meta text-[var(--ink-muted)]">{t('settings.barkGrouping')}</span>
          <input value={barkGroup} onChange={(event) => setBarkGroup(event.target.value)}
            className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--input-border)] bg-[var(--surface-tint)] px-2.5 py-1.5 text-[var(--ink)] outline-none" />
        </label>
        <label className="block">
          <span className="gn-meta text-[var(--ink-muted)]">{t('settings.notificationLevel')}</span>
          <select value={barkLevel} onChange={(event) => setBarkLevel(event.target.value as 'active' | 'timeSensitive' | 'passive')}
            className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--input-border)] bg-[var(--surface-tint)] px-2.5 py-1.5 text-[var(--ink)] outline-none">
            <option value="active">active</option>
            <option value="timeSensitive">timeSensitive</option>
            <option value="passive">passive</option>
          </select>
        </label>
      </div>
    )
  )

  return (
    <dialog ref={dialogRef} open className="fixed inset-0 z-50 m-0 flex h-full w-full max-h-none max-w-none items-center justify-center border-0 bg-black/35 p-4" aria-modal="true" aria-label={t('settings.pushChannelConfiguration')}>
      <button type="button" tabIndex={-1} aria-label={t('common.close')} onClick={onClose} className="absolute inset-0 cursor-default" />
      <div className="gn-scroll-fade relative max-h-[86vh] w-full max-w-[600px] overflow-y-auto rounded-[18px] border border-[var(--rule)] bg-[var(--surface)] p-5 shadow-[var(--shadow-popover)]">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">
            {isNew ? t('settings.addPushChannel') : t('settings.editPushChannel')}
          </h2>
          <button type="button" onClick={onClose} className="gn-meta cursor-pointer text-[var(--ink-muted)] hover:text-[var(--ink)]">{t('common.close')}</button>
        </div>

        <div className="mt-4 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="gn-meta text-[var(--ink-muted)]">{t('settings.channelName')}</span>
              <input value={name} onChange={(event) => setName(event.target.value)} maxLength={60}
                className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--input-border)] bg-[var(--surface-tint)] px-2.5 py-1.5 text-[var(--ink)] outline-none" />
            </label>
            <label className="block">
              <span className="gn-meta text-[var(--ink-muted)]">{t('settings.channelType')}</span>
              <select value={type} onChange={(event) => setType(event.target.value as WebhookChannelType)}
                className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--input-border)] bg-[var(--surface-tint)] px-2.5 py-1.5 text-[var(--ink)] outline-none">
                {WEBHOOK_CHANNEL_TYPES.map((item) => (
                  <option key={item} value={item}>{CHANNEL_LABELS[item]}</option>
                ))}
              </select>
            </label>
          </div>

          <label className="block">
            <span className="gn-meta text-[var(--ink-muted)]">{t('settings.encryptedAddressBotUrl')}{' '}{channel.hasSecretConfigured && !isNew ? t('settings.configuredLeaveBlankToRemain', { v0: channel.maskedEndpoint ?? t('settings.encrypted2') }) : ''}
            </span>
            <input value={url} onChange={(event) => setUrl(event.target.value)} placeholder={CHANNEL_PLACEHOLDERS[type]}
              autoComplete="off" spellCheck={false}
              className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--input-border)] bg-[var(--surface-tint)] px-2.5 py-1.5 text-[var(--ink)] outline-none" />
            <span className="gn-meta mt-1 block text-[var(--ink-subtle)]">{t('settings.onlyHttpsAndLocalHttp')}</span>
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="gn-meta text-[var(--ink-muted)]">{t('settings.signingKeyOptional')}</span>
              <input value={signingSecret} onChange={(event) => setSigningSecret(event.target.value)}
                type="password" autoComplete="off"
                className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--input-border)] bg-[var(--surface-tint)] px-2.5 py-1.5 text-[var(--ink)] outline-none" />
            </label>
            <label className="block">
              <span className="gn-meta text-[var(--ink-muted)]">{t('settings.customAuthenticationHeaderOptional')}</span>
              <input value={authHeader} onChange={(event) => setAuthHeader(event.target.value)}
                type="password" autoComplete="off" placeholder="Authorization: Bearer …"
                className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--input-border)] bg-[var(--surface-tint)] px-2.5 py-1.5 text-[var(--ink)] outline-none" />
            </label>
          </div>

          {type === 'telegram' && (
            <label className="block">
              <span className="gn-meta text-[var(--ink-muted)]">Telegram chat_id</span>
              <input value={telegramChatId} onChange={(event) => setTelegramChatId(event.target.value)}
                className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--input-border)] bg-[var(--surface-tint)] px-2.5 py-1.5 text-[var(--ink)] outline-none" />
            </label>
          )}
          {renderBarkOptions()}
          {renderNtfyOptions()}

          <fieldset className="rounded-[var(--r-md)] border border-[var(--rule)] p-3">
            <legend className="gn-meta px-1 text-[var(--ink-muted)]">{t('settings.triggerEvent')}</legend>
            <div className="grid grid-cols-2 gap-2">
              {([
                ['dailyBriefing', t('settings.dailyMorningPaper')],
                ['ruleMatches', t('settings.ruleHit')],
                ['watchedTopics', t('settings.payAttentionToChangesIn')],
                ['githubReleases', t('settings.githubNewVersion')],
              ] as const).map(([key, label]) => (
                <label key={key} className="gn-meta flex items-center gap-1.5 text-[var(--ink)]">
                  <input type="checkbox" checked={triggers[key]}
                    onChange={() => setTriggers((prev) => ({ ...prev, [key]: !prev[key] }))} />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>

          {renderQuietHours()}

          <div className="flex flex-wrap items-center gap-4">
            <label className="gn-caption flex items-center gap-2">
              <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />{' '}{t('settings.enableThisChannel')}</label>
            <label className="gn-caption flex items-center gap-2">
              <input type="checkbox" checked={useProxy} onChange={(event) => setUseProxy(event.target.checked)} />{' '}{t('settings.prioritizeProxyRouting')}</label>
          </div>
          {error && <p className="gn-meta text-[var(--vermilion)]">{error}</p>}
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <EditorialButton variant="ghost" size="sm" onClick={onClose}>{t('common.cancel')}</EditorialButton>
          <EditorialButton variant="primary" size="sm" onClick={() => void submit()} disabled={saving}>
            {saving ? t('settings.saving2') : t('settings.saveChannel')}
          </EditorialButton>
        </div>
      </div>
    </dialog>
  )
}
