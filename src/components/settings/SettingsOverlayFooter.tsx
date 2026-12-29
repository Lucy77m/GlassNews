import { RotateCcw } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { SETTINGS_SECTION_I18N_KEYS } from '@/i18n'
import { useI18n } from '@/i18n/useI18n'
import { resetScope } from '@/settings/reset-scope'
import type { SettingsSectionId } from '@/settings/schema'
import { useSettingsSaveStatus } from '@/settings/store'

export function SettingsOverlayFooter({
  section, centered, confirmReset, onConfirmResetChange, onReset, onClose,
}: {
  section: SettingsSectionId
  centered: boolean
  confirmReset: boolean
  onConfirmResetChange: (confirm: boolean) => void
  onReset: () => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const { saveStatus, saveError } = useSettingsSaveStatus()
  const scope = resetScope(section)
  const resetLabel = t(scope.label ?? SETTINGS_SECTION_I18N_KEYS[section])

  return (
    <div data-centered={centered || undefined} className="gn-settings-bar gn-meta flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-[var(--rule)] bg-[var(--surface-tint)]/75 py-3 text-[var(--ink-muted)]">
      <span role="status">
        {saveStatus === 'saving' ? t('settings.savingSettings') : saveStatus === 'error' ? t('settings.saveFailed2', { v0: saveError ?? t('settings.pleaseTryAgain') }) : saveStatus === 'saved' ? t('settings.settingsHaveBeenSavedTo') : t('settings.settingsLoaded')}
      </span>

      <div className="flex flex-wrap items-center gap-2.5">
        {confirmReset ? (
          <div className="flex items-center gap-1.5">
            <span className="gn-meta text-[var(--vermilion)]">{t('common.recover')}{resetLabel}{t('settings.default')}{scope.kept && <> · {t(scope.kept)}</>}</span>
            <EditorialButton
              variant="danger"
              size="sm"
              onClick={onReset}
            >{t('settings.confirmRecovery')}</EditorialButton>
            <EditorialButton
              variant="ghost"
              size="sm"
              onClick={() => onConfirmResetChange(false)}
            >{t('common.cancel')}</EditorialButton>
          </div>
        ) : (
          <EditorialButton
            variant="secondary"
            size="sm"
            icon={<RotateCcw size={14} />}
            onClick={() => onConfirmResetChange(true)}
          >{t('settings.restoreTheDefaultOfThis')}</EditorialButton>
        )}

        <EditorialButton variant="primary" size="sm" onClick={onClose}>{t('settings.doneEsc')}</EditorialButton>
      </div>
    </div>
  )
}
