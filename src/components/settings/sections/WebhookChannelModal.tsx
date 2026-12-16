import { useState } from 'react'
import {
  WEBHOOK_CHANNEL_TYPES,
  type WebhookChannelMeta,
  type WebhookChannelType,
  type WebhookSecretPayload,
} from '@/contracts/automation'
import { EditorialButton } from '@/components/common/EditorialButton'

const CHANNEL_LABELS: Record<WebhookChannelType, string> = {
  feishu: '飞书自定义机器人',
  dingtalk: '钉钉自定义机器人',
  wecom: '企业微信群机器人',
  telegram: 'Telegram Bot',
  bark: 'Bark（iOS 推送）',
  ntfy: 'ntfy',
  discord: 'Discord Webhook',
  slack: 'Slack Incoming Webhook',
  generic: '通用 Webhook（JSON）',
}

const CHANNEL_PLACEHOLDERS: Record<WebhookChannelType, string> = {
  feishu: 'https://open.feishu.cn/open-apis/bot/v2/hook/…',
  dingtalk: 'https://oapi.dingtalk.com/robot/send?access_token=…',
  wecom: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=…',
  telegram: 'https://api.telegram.org/bot<token>/sendMessage',
  bark: 'https://api.day.app/<device-key>',
  ntfy: 'https://ntfy.sh/<topic> 或 http://127.0.0.1:8080/<topic>',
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
      setError('请填写渠道名称')
      return
    }
    const needsSecret = isNew || url.trim().length > 0
    if (needsSecret && !url.trim()) {
      setError('请填写 Webhook 地址')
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
    const ok = await onSave(meta, secret)
    setSaving(false)
    if (!ok) setError('保存失败，请检查地址是否符合 https 或本机回环要求以及系统安全存储是否可用')
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4" role="dialog" aria-modal="true" aria-label="推送渠道配置">
      <div className="gn-scroll-fade max-h-[86vh] w-full max-w-[600px] overflow-y-auto rounded-[18px] border border-[var(--rule)] bg-[var(--surface)] p-5 shadow-[var(--shadow-popover)]">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">
            {isNew ? '添加推送渠道' : '编辑推送渠道'}
          </h2>
          <button type="button" onClick={onClose} className="gn-meta cursor-pointer text-[var(--ink-muted)] hover:text-[var(--ink)]">关闭</button>
        </div>

        <div className="mt-4 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="gn-meta text-[var(--ink-muted)]">渠道名称</span>
              <input value={name} onChange={(event) => setName(event.target.value)} maxLength={60}
                className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--input-border)] bg-[var(--surface-tint)] px-2.5 py-1.5 text-[var(--ink)] outline-none" />
            </label>
            <label className="block">
              <span className="gn-meta text-[var(--ink-muted)]">通道类型</span>
              <select value={type} onChange={(event) => setType(event.target.value as WebhookChannelType)}
                className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--input-border)] bg-[var(--surface-tint)] px-2.5 py-1.5 text-[var(--ink)] outline-none">
                {WEBHOOK_CHANNEL_TYPES.map((item) => (
                  <option key={item} value={item}>{CHANNEL_LABELS[item]}</option>
                ))}
              </select>
            </label>
          </div>

          <label className="block">
            <span className="gn-meta text-[var(--ink-muted)]">
              加密地址 / Bot URL {channel.hasSecretConfigured && !isNew ? `（已配置：${channel.maskedEndpoint ?? '已加密'}，留空保持不变）` : ''}
            </span>
            <input value={url} onChange={(event) => setUrl(event.target.value)} placeholder={CHANNEL_PLACEHOLDERS[type]}
              autoComplete="off" spellCheck={false}
              className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--input-border)] bg-[var(--surface-tint)] px-2.5 py-1.5 text-[var(--ink)] outline-none" />
            <span className="gn-meta mt-1 block text-[var(--ink-subtle)]">
              仅允许 https:// 与本机 http://127.0.0.1 / localhost / [::1]；完整地址与密钥只写入系统安全存储，不落盘到设置文件或备份。
            </span>
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="gn-meta text-[var(--ink-muted)]">签名密钥（可选）</span>
              <input value={signingSecret} onChange={(event) => setSigningSecret(event.target.value)}
                type="password" autoComplete="off"
                className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--input-border)] bg-[var(--surface-tint)] px-2.5 py-1.5 text-[var(--ink)] outline-none" />
            </label>
            <label className="block">
              <span className="gn-meta text-[var(--ink-muted)]">自定义认证头（可选）</span>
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
          {type === 'bark' && (
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="gn-meta text-[var(--ink-muted)]">Bark 分组</span>
                <input value={barkGroup} onChange={(event) => setBarkGroup(event.target.value)}
                  className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--input-border)] bg-[var(--surface-tint)] px-2.5 py-1.5 text-[var(--ink)] outline-none" />
              </label>
              <label className="block">
                <span className="gn-meta text-[var(--ink-muted)]">通知级别</span>
                <select value={barkLevel} onChange={(event) => setBarkLevel(event.target.value as 'active' | 'timeSensitive' | 'passive')}
                  className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--input-border)] bg-[var(--surface-tint)] px-2.5 py-1.5 text-[var(--ink)] outline-none">
                  <option value="active">active</option>
                  <option value="timeSensitive">timeSensitive</option>
                  <option value="passive">passive</option>
                </select>
              </label>
            </div>
          )}
          {type === 'ntfy' && (
            <label className="block">
              <span className="gn-meta text-[var(--ink-muted)]">ntfy 优先级（1–5）</span>
              <select value={ntfyPriority} onChange={(event) => setNtfyPriority(Number(event.target.value) as 1 | 2 | 3 | 4 | 5)}
                className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--input-border)] bg-[var(--surface-tint)] px-2.5 py-1.5 text-[var(--ink)] outline-none">
                {[1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
          )}

          <fieldset className="rounded-[var(--r-md)] border border-[var(--rule)] p-3">
            <legend className="gn-meta px-1 text-[var(--ink-muted)]">触发事件</legend>
            <div className="grid grid-cols-2 gap-2">
              {([
                ['dailyBriefing', '每日晨报'],
                ['ruleMatches', '规则命中'],
                ['watchedTopics', '关注议题异动'],
                ['githubReleases', 'GitHub 新版'],
              ] as const).map(([key, label]) => (
                <label key={key} className="gn-meta flex items-center gap-1.5 text-[var(--ink)]">
                  <input type="checkbox" checked={triggers[key]}
                    onChange={() => setTriggers((prev) => ({ ...prev, [key]: !prev[key] }))} />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="gn-meta text-[var(--ink-muted)]">静默时段</span>
              <select value={quietMode} onChange={(event) => setQuietMode(event.target.value as 'global' | 'custom' | 'off')}
                className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--input-border)] bg-[var(--surface-tint)] px-2.5 py-1.5 text-[var(--ink)] outline-none">
                <option value="global">跟随全局免打扰</option>
                <option value="custom">自定义时段</option>
                <option value="off">不静默</option>
              </select>
            </label>
            {quietMode === 'custom' && (
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="gn-meta text-[var(--ink-muted)]">开始</span>
                  <input value={quietStart} onChange={(event) => setQuietStart(event.target.value)} placeholder="22:00"
                    className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--input-border)] bg-[var(--surface-tint)] px-2 py-1.5 text-[var(--ink)] outline-none" />
                </label>
                <label className="block">
                  <span className="gn-meta text-[var(--ink-muted)]">结束</span>
                  <input value={quietEnd} onChange={(event) => setQuietEnd(event.target.value)} placeholder="08:00"
                    className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--input-border)] bg-[var(--surface-tint)] px-2 py-1.5 text-[var(--ink)] outline-none" />
                </label>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <label className="gn-caption flex items-center gap-2">
              <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} /> 启用该渠道
            </label>
            <label className="gn-caption flex items-center gap-2">
              <input type="checkbox" checked={useProxy} onChange={(event) => setUseProxy(event.target.checked)} /> 优先走代理路由
            </label>
          </div>
          {error && <p className="gn-meta text-[var(--vermilion)]">{error}</p>}
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <EditorialButton variant="ghost" size="sm" onClick={onClose}>取消</EditorialButton>
          <EditorialButton variant="primary" size="sm" onClick={() => void submit()} disabled={saving}>
            {saving ? '正在保存…' : '保存渠道'}
          </EditorialButton>
        </div>
      </div>
    </div>
  )
}
