import { useUnsavedGuard } from '@/lib/unsaved-guard'
import { useState } from 'react'
import { Check, Plug, Trash2 } from 'lucide-react'
import type { ToastFn } from '@/lib/toast-store'
import type { SiyuanNotebook } from '@/contracts/dossier'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { useI18n } from '@/i18n/useI18n'
import { getDossierBridge } from '@/platform/dossier-bridge'
import { EditorialButton } from '@/components/common/EditorialButton'
import { SelectField, TextField } from '@/components/common/Field'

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
  useUnsavedGuard(t('dossier.siyuanToken'), tokenInput !== '')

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
    <div className="mt-4 rounded-[var(--radius-md)] border border-[var(--rule)] bg-[var(--surface-tint)] p-3.5">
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
        <div className="mt-3 space-y-2.5 border-t border-[var(--rule)] pt-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <TextField label={t('dossier.siyuanBaseUrl')} value={siyuan.baseUrl || DEFAULT_SIYUAN_URL}
              onChange={(baseUrl) => patchSiyuan({ baseUrl })} />
            <TextField label={t('dossier.siyuanBasePath')} value={siyuan.basePath || '/GlassNews/Dossiers'}
              onChange={(basePath) => patchSiyuan({ basePath })} />
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <TextField className="min-w-[200px] flex-1" type="password"
              label={t('dossier.siyuanToken') + (siyuan.hasTokenConfigured ? ' ✓' : '')}
              value={tokenInput} onChange={setTokenInput} placeholder={t('dossier.siyuanTokenPlaceholder')} />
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
              <SelectField label={t('dossier.siyuanNotebook')} labelHidden size="sm" value={siyuan.notebookId || ''}
                onChange={(notebookId) => patchSiyuan({
                  notebookId, notebookName: notebooks.find((notebook) => notebook.id === notebookId)?.name ?? '',
                })}
                options={notebooks.map(({ id, name }) => ({ value: id, label: name }))} />
            )}
            {statusMsg && <span className="text-xs text-[var(--ink-muted)]">{statusMsg}</span>}
          </div>
        </div>
      )}
    </div>
  )
}
