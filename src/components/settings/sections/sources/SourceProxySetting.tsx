import { useState } from 'react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { useI18n } from '@/i18n/useI18n'
import { DEFAULT_SETTINGS, isValidProxyUrl } from '@/settings/defaults'
import { updateSettings } from '@/settings/store'
import { SettingRow } from '../../SettingRow'
import { useSourceUrlDraft } from './useSourceUrlDraft'

export function SourceProxySetting({ customProxyUrl }: { customProxyUrl: string }) {
  const { t } = useI18n()
  const [proxyDraft, setProxyDraft] = useSourceUrlDraft(customProxyUrl)
  const [proxyError, setProxyError] = useState<string | null>(null)

  const saveProxy = (url: string) => {
    setProxyError(null)
    updateSettings((prev) => ({ ...prev, sources: { ...prev.sources, customProxyUrl: url } }))
  }
  const commitProxy = () => {
    const trimmed = proxyDraft.trim()
    if (trimmed && !isValidProxyUrl(trimmed)) {
      setProxyError(t('settings.pleaseEnterAValidHttp'))
      return
    }
    saveProxy(trimmed)
  }

  return (
    <SettingRow
      label={t('settings.optionalLocalAgentLeaveBlank')}
      description={t('settings.theSystemNetworkProxyEnvironment')}
      modified={customProxyUrl !== DEFAULT_SETTINGS.sources.customProxyUrl}
      onReset={() => {
        setProxyDraft('')
        saveProxy('')
      }}
    >
      <div className="w-[320px] max-w-full space-y-1">
        <div className="flex gap-1.5">
          <input type="url" aria-label={t('settings.optionalLocalProxyAddress')}
            value={proxyDraft} onChange={(event) => setProxyDraft(event.target.value)} onBlur={commitProxy}
            placeholder={t('settings.http127001')} className="gn-input gn-meta h-8 min-w-0 flex-1 font-mono" />
          <EditorialButton variant="secondary" size="sm" onClick={commitProxy}>{t('settings.application')}</EditorialButton>
        </div>
        {proxyError && <div className="gn-meta text-[var(--vermilion)]">{proxyError}</div>}
      </div>
    </SettingRow>
  )
}
