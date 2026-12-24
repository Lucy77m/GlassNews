import { Copy, Download, Trash2 } from 'lucide-react'
import type { ToastFn } from '@/lib/toast-store'
import { EditorialButton } from '@/components/common/EditorialButton'
import { getR23Bridge } from '@/platform/r23-bridge'
import type { DesktopDiagnosticsMeta } from '@/env'
import type { LiquidGlassProbe } from '@/lib/liquid-glass-probe'
import { clearTranslationCache, useTranslationState } from '@/lib/translation-store'
import type { PlatformStorageBackend } from '@/platform'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { useI18n } from '@/i18n/useI18n'
import { SettingRow } from '../../SettingRow'

export function DiagnosticsInfoSection({
  settings,
  meta,
  probe,
  storageBackend,
  onToast,
}: {
  settings: SettingsV1
  meta: DesktopDiagnosticsMeta | null
  probe: LiquidGlassProbe | null
  storageBackend: PlatformStorageBackend
  onToast: ToastFn
}) {
  const { t } = useI18n()
  const translationState = useTranslationState()
  const cachedTranslationCount = Object.keys(translationState.cache.entries).length

  const handleCopyDiagnostics = async () => {
    const report = {
      app: 'GlassNews',
      version: meta?.appVersion ?? '0.1.0',
      license: 'MIT',
      storageBackend,
      safeStorageAvailable: meta?.safeStorageAvailable ?? false,
      electron: meta?.electronVersion ?? 'browser-preview',
      chrome: meta?.chromeVersion ?? navigator.userAgent,
      platform: meta?.platform ?? navigator.platform,
      liquidGlass: probe ?? 'unavailable',
      typography: {
        fontScale: settings.appearance.fontScale,
        density: settings.appearance.density,
        motion: settings.motion.mode,
      },
    }
    await navigator.clipboard?.writeText(JSON.stringify(report, null, 2))
    onToast(t('settings.diagnosticInformationCopiedToClipboard'), 'success')
  }

  const handleExportBundle = async () => {
    const bridge = getR23Bridge()
    if (!bridge?.diagnostics?.exportBundle) {
      onToast(t('r23.diagnostics.unavailable'), 'warning')
      return
    }
    try {
      const result = await bridge.diagnostics.exportBundle()
      if (result.ok) onToast(t('r23.diagnostics.exported'), 'success')
      else if (result.error !== 'canceled') onToast(t('r23.diagnostics.failed'), 'error')
    } catch {
      onToast(t('r23.diagnostics.failed'), 'error')
    }
  }

  return (
      <section aria-label={t('settings.operatingEnvironmentAndDiagnostics')}>
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.operatingEnvironmentAndDiagnostics')}</h2>

        <SettingRow
          label={t('settings.glassnewsVMitOpenSource', { v0: meta?.appVersion ?? '0.1.0' })}
          description={t('settings.storageMethod', { v0: storageBackend === 'electron-ipc'
              ? t('settings.nativeConfigurationIsEnabled', { v0: meta?.safeStorageAvailable ? t('settings.systemKeychainEncryptionAvailable') : t('settings.systemKeychainEncryptionIsNot') })
              : t('settings.browserPreviewStorage') })}
        >
          <EditorialButton
            variant="secondary"
            size="sm"
            icon={<Copy size={13} />}
            onClick={() => void handleCopyDiagnostics()}
          >{t('settings.copyDiagnosticInformation')}</EditorialButton>
        </SettingRow>

        <SettingRow
          anchor="diagnostics-bundle"
          label={t('r23.diagnostics.exportBundleTitle')}
          description={t('r23.diagnostics.exportBundleDesc')}
        >
          <EditorialButton
            variant="secondary"
            size="sm"
            icon={<Download size={13} />}
            onClick={() => void handleExportBundle()}
          >{t('r23.diagnostics.exportBundle')}</EditorialButton>
        </SettingRow>

        <SettingRow
          label={t('settings.localTranslationCacheCurrentlyItems', { cachedTranslationCount })}
          description={t('settings.translatedForeignLanguageNewsItems')}
        >
          <EditorialButton
            variant="secondary"
            size="sm"
            disabled={cachedTranslationCount === 0}
            icon={<Trash2 size={13} />}
            onClick={() => {
              void clearTranslationCache().then(() => {
                onToast(t('settings.localTranslationCacheCleared'), 'success')
              })
            }}
          >{t('settings.clearTranslationCache')}</EditorialButton>
        </SettingRow>
      </section>
  )
}
