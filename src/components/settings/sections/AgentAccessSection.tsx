import { useCallback, useEffect, useState } from 'react'
import { Bot, Copy, KeyRound, RefreshCw, ShieldCheck } from 'lucide-react'
import type { ToastFn } from '@/lib/toast-store'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { AgentApiPatch, AgentClientKind } from './AgentAccessTypes'
import type { AgentApiStatus } from '@/contracts/agent'
import { useI18n } from '@/i18n/useI18n'
import type { I18nKey } from '@/i18n'
import { getPlatformAdapter } from '@/platform'
import { updateSettings } from '@/settings/store'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'

const CLIENT_KINDS: AgentClientKind[] = ['claude-desktop', 'cursor', 'codex', 'openclaw']

function defaultStatus(port: number): AgentApiStatus {
  return {
    enabled: false,
    running: false,
    port,
    url: `http://127.0.0.1:${port}`,
    tokenConfigured: false,
    allowWrites: false,
    allowAiExecution: false,
    allowWebhookPush: false,
  }
}

export function AgentAccessSection({
  settings,
  onToast,
}: {
  settings: SettingsV1
  onToast?: ToastFn
}) {
  const { t } = useI18n()
  const adapter = getPlatformAdapter()
  const desktop = adapter.desktop
  const canUse = adapter.runtime === 'electron' && typeof desktop?.mcpSetConfig === 'function'
  const agent = settings.agentApi ?? {}
  const enabled = agent.enabled === true
  const allowWrites = agent.allowWrites === true
  const allowAiExecution = agent.allowAiExecution === true
  const allowWebhookPush = agent.allowWebhookPush === true
  const configuredPort = agent.port ?? 18421
  const [portInput, setPortInput] = useState(String(configuredPort))
  const [status, setStatus] = useState<AgentApiStatus>(() => defaultStatus(configuredPort))
  const [busy, setBusy] = useState(false)
  const [clientKind, setClientKind] = useState<AgentClientKind>('claude-desktop')

  const refreshStatus = useCallback(async () => {
    if (!desktop?.mcpGetStatus) return
    try {
      const next = await desktop.mcpGetStatus()
      if (next) setStatus(next)
    } catch {
      // ignore status polling failure
    }
  }, [desktop])

  useEffect(() => {
    void refreshStatus()
  }, [refreshStatus])

  const patchLocalSettings = (patch: AgentApiPatch) => {
    updateSettings((prev) => ({
      ...prev,
      agentApi: {
        enabled: patch.enabled ?? prev.agentApi?.enabled ?? false,
        port: patch.port ?? prev.agentApi?.port ?? 18421,
        allowWrites: patch.allowWrites ?? prev.agentApi?.allowWrites ?? false,
        allowAiExecution: patch.allowAiExecution ?? prev.agentApi?.allowAiExecution ?? false,
        allowWebhookPush: patch.allowWebhookPush ?? prev.agentApi?.allowWebhookPush ?? false,
      },
    }))
  }

  const applyPatch = useCallback(async (patch: AgentApiPatch) => {
    if (!canUse || busy) return
    setBusy(true)
    try {
      patchLocalSettings(patch)
      const result = await desktop?.mcpSetConfig?.(patch)
      if (result?.status) setStatus(result.status)
      if (result && !result.ok) onToast?.(result.error ?? t('settings.saveFailed'), 'error')
      else onToast?.(t('agent.saved'), 'success')
    } catch {
      onToast?.(t('agent.noDesktop'), 'warning')
    } finally {
      setBusy(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, canUse, desktop, onToast, t])

  async function rotateToken() {
    if (!canUse || busy || !desktop?.mcpRotateToken) return
    setBusy(true)
    try {
      const result = await desktop.mcpRotateToken()
      if (result.status) setStatus(result.status)
      if (result.ok) onToast?.(t('agent.rotated'), 'success')
      else if (result.error) onToast?.(result.error, 'error')
    } catch {
      onToast?.(t('agent.noDesktop'), 'warning')
    } finally {
      setBusy(false)
    }
  }

  async function copyClientConfig() {
    if (!canUse || !desktop?.mcpGetClientConfig) return
    try {
      const result = await desktop.mcpGetClientConfig(clientKind)
      if (!result.ok || !result.text) {
        onToast?.(result.error ?? t('agent.noDesktop'), 'error')
        return
      }
      await navigator.clipboard.writeText(result.text)
      onToast?.(t('agent.copied', { client: t(`agent.client.${clientKind}` as I18nKey) }), 'success')
    } catch {
      onToast?.(t('agent.noDesktop'), 'warning')
    }
  }

  const parsedPort = Number(portInput)
  const portValid = Number.isInteger(parsedPort) && parsedPort >= 1024 && parsedPort <= 65535
  const portChanged = portValid && parsedPort !== configuredPort

  const renderClientConfig = () => (
    <div data-settings-anchor="agent-clients" className="gn-caption space-y-2 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--ink)]">
          <ShieldCheck size={14} className="text-[var(--pine)]" aria-hidden />
          {t('agent.token')}
        </span>
        <code className="rounded bg-[var(--sheet)] px-1.5 py-0.5 font-mono text-[12px]" data-agent-token-mask="true">
          {status.maskedToken ?? (status.tokenConfigured ? '••••••••' : '—')}
        </code>
        <EditorialButton variant="secondary" size="sm" icon={<KeyRound size={13} />}
          disabled={!canUse || busy || !enabled} onClick={() => void rotateToken()}>
          {t('agent.rotateToken')}
        </EditorialButton>
      </div>
      {status.error && <p className="text-[var(--vermilion)]">{status.error}</p>}
      <div className="flex flex-wrap items-center gap-2 border-t border-[var(--rule)] pt-2">
        <select aria-label={t('settings.clientType')} className="gn-select h-8 rounded border border-[var(--rule)] bg-[var(--sheet)] px-2 text-[12px]"
          value={clientKind} onChange={(event) => setClientKind(event.target.value as AgentClientKind)}>
          {CLIENT_KINDS.map((kind) => (
            <option key={kind} value={kind}>{t(`agent.client.${kind}` as I18nKey)}</option>
          ))}
        </select>
        <EditorialButton variant="primary" size="sm" icon={<Copy size={13} />}
          disabled={!canUse || !status.tokenConfigured} onClick={() => void copyClientConfig()}>
          {t('agent.copyConfig')}
        </EditorialButton>
        <EditorialButton variant="ghost" size="sm" icon={<RefreshCw size={13} />}
          disabled={!canUse} onClick={() => void refreshStatus()}>
          {t('common.retry')}
        </EditorialButton>
      </div>
      <p className="gn-meta text-[var(--ink-muted)]">{t('agent.copyConfigHint')}</p>
    </div>
  )

  const renderAgentStatus = () => (
    <div className="gn-ui space-y-3 text-[13px]">
      <label className="flex items-start justify-between gap-3">
        <span className="min-w-0 flex-1">
          <span className="block font-medium text-[var(--ink)]">{t('agent.enabled')}</span>
          <span className="gn-meta block text-[var(--ink-muted)]">{status.url}</span>
        </span>
        <input type="checkbox" checked={enabled} disabled={!canUse || busy}
          onChange={(event) => void applyPatch({ enabled: event.target.checked })} />
      </label>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="min-w-0 flex-1" htmlFor="agent-port-input">
          <span className="block font-medium text-[var(--ink)]">{t('agent.port')}</span>
        </label>
        <div className="flex items-center gap-1.5">
          <input id="agent-port-input" inputMode="numeric" value={portInput}
            onChange={(event) => setPortInput(event.target.value.replace(/[^\d]/g, '').slice(0, 5))}
            className="h-8 w-24 rounded border border-[var(--rule)] bg-[var(--sheet)] px-2 text-[13px] tabular-nums" />
          <EditorialButton variant="secondary" size="sm" disabled={!canUse || busy || !portChanged}
            onClick={() => void applyPatch({ port: parsedPort })}>
            {t('agent.saved')}
          </EditorialButton>
        </div>
      </div>

      <label data-settings-anchor="agent-gates" className="flex items-start justify-between gap-3">
        <span className="min-w-0 flex-1 font-medium text-[var(--ink)]">{t('agent.allowWrites')}</span>
        <input type="checkbox" checked={allowWrites} disabled={!canUse || busy}
          onChange={(event) => void applyPatch({ allowWrites: event.target.checked })} />
      </label>

      <label className="flex items-start justify-between gap-3">
        <span className="min-w-0 flex-1 font-medium text-[var(--ink)]">{t('agent.allowAiExecution')}</span>
        <input type="checkbox" checked={allowAiExecution} disabled={!canUse || busy}
          onChange={(event) => void applyPatch({ allowAiExecution: event.target.checked })} />
      </label>

      <label className="flex items-start justify-between gap-3">
        <span className="min-w-0 flex-1">
          <span className="block font-medium text-[var(--ink)]">{t('agent.allowWebhookPush')}</span>
          <span className="gn-meta mt-0.5 block text-[var(--ink-muted)]">{t('agent.allowWebhookPushWarning')}</span>
        </span>
        <input type="checkbox" checked={allowWebhookPush} disabled={!canUse || busy}
          onChange={(event) => void applyPatch({ allowWebhookPush: event.target.checked })} />
      </label>
    </div>
  )

  return (
    <div className="space-y-6">
      <div className="gn-caption flex items-start gap-2.5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-4 py-3 leading-[1.6] text-[var(--ink-muted)]">
        <Bot size={16} className="mt-0.5 shrink-0 text-[var(--accent)]" aria-hidden />
        <div>
          <strong className="font-semibold text-[var(--ink)]">{t('agent.title')}</strong>
          <p className="mt-1">{t('agent.desc')}</p>
          {!canUse && <p className="mt-1 text-[var(--vermilion)]">{t('agent.noDesktop')}</p>}
        </div>
      </div>

      <section data-settings-anchor="agent-mcp" aria-label={t('settings.agentAndMcpControl')} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--rule-strong)] pb-1.5">
          <h2 className="gn-caption font-semibold text-[var(--ink-muted)]">Agent &amp; MCP</h2>
          <span className="gn-meta inline-flex items-center gap-1.5 rounded border border-[var(--rule)] px-2 py-0.5" data-agent-running={status.running ? 'true' : 'false'}>
            <span className={status.running ? 'size-1.5 rounded-full bg-[var(--pine)]' : 'size-1.5 rounded-full bg-[var(--rule-strong)]'} aria-hidden />
            {status.running ? t('agent.running') : t('agent.stopped')}
          </span>
        </div>

        {renderAgentStatus()}

        {renderClientConfig()}
      </section>
    </div>
  )
}
