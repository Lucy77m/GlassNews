import { useState } from 'react'
import { ShieldOff } from 'lucide-react'
import type { ToastFn } from '@/lib/toast-store'
import { EditorialButton } from '@/components/common/EditorialButton'
import { GlassSlideToConfirm } from '@/components/liquid-glass'
import { clearAllCredentials, resetAllSettings } from '@/settings/store'
import { useI18n } from '@/i18n/useI18n'
import { SettingRow } from '../../SettingRow'

export function DangerZoneSection({
  credentialCount,
  unlistedVault,
  onVaultCleared,
  onToast,
}: {
  credentialCount: number
  unlistedVault: boolean
  onVaultCleared: () => void
  onToast: ToastFn
}) {
  const { t } = useI18n()
  const [confirmClearKeys, setConfirmClearKeys] = useState(false)
  const [clearingKeys, setClearingKeys] = useState(false)

  return (
      <section aria-label={t('settings.dangerousOperationsAndReset')}>
        <h2 className="gn-caption border-b border-[var(--vermilion-border)] pb-1.5 font-semibold text-[var(--vermilion)]">{t('settings.resetAndKeyCleanup')}</h2>

        <div>
          <SettingRow
            label={t('settings.clearAllSavedKeys')}
            description={unlistedVault
              ? t('settings.keyFileDetectedButFailed')
              : t('settings.groupKeysHaveBeenRead', { credentialCount })}
          >
            {!confirmClearKeys ? (
              <EditorialButton
                variant="danger"
                size="sm"
                disabled={credentialCount === 0 && !unlistedVault}
                icon={<ShieldOff size={13} />}
                onClick={() => setConfirmClearKeys(true)}
              >{t('settings.clearAllKeys')}</EditorialButton>
            ) : (
              <div className="flex items-center gap-2">
                <EditorialButton
                  variant="danger"
                  size="sm"
                  disabled={clearingKeys}
                  onClick={async () => {
                    setClearingKeys(true)
                    try {
                      await clearAllCredentials()
                      onVaultCleared()
                      onToast(t('settings.allSavedKeysCleared'), 'success')
                    } catch {
                      onToast(t('settings.clearingFailedPleaseCheckThe2'), 'error')
                    } finally {
                      setClearingKeys(false)
                      setConfirmClearKeys(false)
                    }
                  }}
                >
                  {clearingKeys ? t('settings.clearing') : t('settings.confirmPermanentErasure')}
                </EditorialButton>
                <EditorialButton
                  variant="secondary"
                  size="sm"
                  disabled={clearingKeys}
                  onClick={() => setConfirmClearKeys(false)}
                >{t('common.cancel')}</EditorialButton>
              </div>
            )}
          </SettingRow>

          <SettingRow
            label={t('settings.restoreAllDefaultSettings')}
            description={t('settings.restoreAllAppearanceReadingExport')}
          >
            <div className="w-[270px] max-w-full">
              <GlassSlideToConfirm
                size="sm"
                fillClassName="bg-[var(--vermilion)] text-[var(--surface)]"
                pendingLabel={t('settings.restoring')}
                successLabel={t('settings.restoredToDefault')}
                resetAfter={1200}
                onConfirm={async () => {
                  await resetAllSettings()
                  onToast(t('settings.allDefaultSettingsRestoredLocal'), 'success')
                }}
              >{t('settings.slideToConfirmRestoreAll')}</GlassSlideToConfirm>
            </div>
          </SettingRow>
        </div>
      </section>
  )
}
