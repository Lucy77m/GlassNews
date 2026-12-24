import { useState } from 'react'
import { Check, Plug, Trash2 } from 'lucide-react'
import type { ToastFn } from '@/lib/toast-store'
import type { SiyuanNotebook } from '@/contracts/dossier'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { useI18n } from '@/i18n/useI18n'
import { getDossierBridge } from '@/platform/dossier-bridge'
import { EditorialButton } from '@/components/common/EditorialButton'

const DEFAULT_SIYUAN_URL = ['http:', '', '127.0.0.1:6806'].join('/')

interface SiyuanExportSettingsProps {
  settings: DesktopSettingsV1
  onPatchVault: (patch: Partial<DesktopSettingsV1['vault']>) => void
  onToast?: ToastFn
}

export function SiyuanExportSettings({
  settings,
  onPatchVault,
  onToast,
}: SiyuanExportSettingsProps) {
  const { t } = useI18n()
  const siyuan = settings.vault.siyuan ?? {
    enabled: false,
    baseUrl: DEFAULT_SIYUAN_URL,
    notebookId: '',
    notebookName: '',
    basePath: '/GlassNews/Dossiers',
    hasTokenConfigured: false,
  }

  const [tokenInput, setTokenInput] = useState('')
  const [testing, setTesting] = useState(false)
  const [notebooks, setNotebooks] = useState<SiyuanNotebook[]>([])
  const [statusMsg, setStatusMsg] = useState('')

  const patchSiyuan = (patch: Partial<NonNullable<DesktopSettingsV1['vault']['siyuan']>>) => {
    onPatchVault({
      siyuan: {
        ...siyuan,
        ...patch,
      },
    })
  }

  const handleSaveToken = async () => {
    const bridge = getDossierBridge()
    if (!bridge || !tokenInput.trim()) return
    const res = await bridge.siyuanSaveToken(tokenInput.trim())
    if (res.ok) {
      setTokenInput('')
      patchSiyuan({ hasTokenConfigured: true })
      setStatusMsg(`${t('dossier.siyuanTokenSaved')} (${res.masked ?? ''})`)
      onToast?.(t('dossier.siyuanTokenSaved'), 'success')
    } else if (res.error) {
      setStatusMsg(res.error)
      onToast?.(res.error, 'error')
    }
  }

  const handleDeleteToken = async () => {
    const bridge = getDossierBridge()
    if (!bridge) return
    await bridge.siyuanDeleteToken()
    patchSiyuan({ hasTokenConfigured: false })
    setStatusMsg(t('dossier.siyuanTokenCleared'))
    onToast?.(t('dossier.siyuanTokenCleared'), 'success')
  }

  const handleTest = async () => {
    const bridge = getDossierBridge()
    if (!bridge) return
    setTesting(true)
    setStatusMsg('')
    try {
      const res = await bridge.siyuanTestConnection(siyuan.baseUrl)
      if (res.ok) {
        const list = res.notebooks ?? []
        setNotebooks(list)
        if (!siyuan.notebookId && list.length > 0) {
          patchSiyuan({ notebookId: list[0].id, notebookName: list[0].name })
        }
        const msg = `${t('dossier.siyuanConnected')} v${res.version ?? ''} (${list.length})`
        setStatusMsg(msg)
        onToast?.(msg, 'success')
      } else {
        const msg = res.error || t('dossier.actionFailed')
        setStatusMsg(msg)
        onToast?.(msg, 'error')
      }
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="mt-4 rounded-[var(--radius-md)] border border-[var(--hairline)] bg-[var(--paper-soft)] p-3.5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="text-sm font-medium text-[var(--ink)]">{t('dossier.siyuanTitle')}</div>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">{t('dossier.siyuanDesc')}</p>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--ink)]">
          <input
            type="checkbox"
            checked={Boolean(siyuan.enabled)}
            onChange={(e) => patchSiyuan({ enabled: e.target.checked })}
          />
          <span>{t('dossier.siyuanEnable')}</span>
        </label>
      </div>

      {siyuan.enabled && (
        <div className="mt-3 space-y-2.5 border-t border-[var(--hairline)] pt-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="block text-xs text-[var(--ink-secondary)]">
              <span className="mb-1 block">{t('dossier.siyuanBaseUrl')}</span>
              <input
                type="text"
                value={siyuan.baseUrl || DEFAULT_SIYUAN_URL}
                onChange={(e) => patchSiyuan({ baseUrl: e.target.value })}
                className="w-full rounded-[var(--radius-sm)] border border-[var(--hairline)] bg-[var(--paper)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
              />
            </label>
            <label className="block text-xs text-[var(--ink-secondary)]">
              <span className="mb-1 block">{t('dossier.siyuanBasePath')}</span>
              <input
                type="text"
                value={siyuan.basePath || '/GlassNews/Dossiers'}
                onChange={(e) => patchSiyuan({ basePath: e.target.value })}
                className="w-full rounded-[var(--radius-sm)] border border-[var(--hairline)] bg-[var(--paper)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <label className="min-w-[200px] flex-1 text-xs text-[var(--ink-secondary)]">
              <span className="mb-1 block">
                {t('dossier.siyuanToken')}
                {siyuan.hasTokenConfigured ? ' ✓' : ''}
              </span>
              <input
                type="password"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder={t('dossier.siyuanTokenPlaceholder')}
                className="w-full rounded-[var(--radius-sm)] border border-[var(--hairline)] bg-[var(--paper)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
              />
            </label>
            <EditorialButton size="sm" onClick={() => void handleSaveToken()} disabled={!tokenInput.trim()}>
              <Check className="h-3.5 w-3.5" />
              <span>{t('dossier.siyuanSaveToken')}</span>
            </EditorialButton>
            {siyuan.hasTokenConfigured && (
              <EditorialButton size="sm" variant="ghost" onClick={() => void handleDeleteToken()}>
                <Trash2 className="h-3.5 w-3.5" />
                <span>{t('dossier.siyuanDeleteToken')}</span>
              </EditorialButton>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <EditorialButton size="sm" onClick={() => void handleTest()} disabled={testing}>
              <Plug className="h-3.5 w-3.5" />
              <span>{t('dossier.siyuanTest')}</span>
            </EditorialButton>
            {notebooks.length > 0 && (
              <select
                aria-label={t('dossier.siyuanNotebook')}
                value={siyuan.notebookId || ''}
                onChange={(e) => {
                  const found = notebooks.find((n) => n.id === e.target.value)
                  patchSiyuan({ notebookId: e.target.value, notebookName: found?.name ?? '' })
                }}
                className="rounded-[var(--radius-sm)] border border-[var(--hairline)] bg-[var(--paper)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
              >
                {notebooks.map((nb) => (
                  <option key={nb.id} value={nb.id}>
                    {nb.name}
                  </option>
                ))}
              </select>
            )}
            {statusMsg && <span className="text-xs text-[var(--ink-muted)]">{statusMsg}</span>}
          </div>
        </div>
      )}
    </div>
  )
}
