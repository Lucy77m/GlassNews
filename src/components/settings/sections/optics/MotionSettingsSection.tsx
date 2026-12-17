import { DEFAULT_SETTINGS } from '@/settings/defaults'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { useI18n } from '@/i18n/useI18n'
import { SegmentedControl } from '../../controls/SegmentedControl'
import { SettingRow } from '../../SettingRow'

export function MotionSettingsSection({ settings }: { settings: SettingsV1 }) {
  const { t } = useI18n()
  return (
      <section aria-label={t('settings.animationAndDisplayEffects')}>
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.animationAndDisplayEffects')}</h2>

        <SettingRow
          label={t('settings.reduceInterfaceAnimation')}
          description={t('settings.turnOffDisplacementAndScale')}
          modified={settings.motion.mode !== DEFAULT_SETTINGS.motion.mode}
          onReset={() =>
            updateSettings((prev) => ({
              ...prev,
              motion: { mode: DEFAULT_SETTINGS.motion.mode },
            }))
          }
        >
          <SegmentedControl
            ariaLabel={t('settings.reduceInterfaceAnimation')}
            value={settings.motion.mode}
            onChange={(mode) =>
              updateSettings((prev) => ({
                ...prev,
                motion: { mode },
              }))
            }
            options={[
              { value: 'system', label: t('language.system') },
              { value: 'off', label: t('settings.forcedWeakening') },
            ]}
          />
        </SettingRow>
      </section>
  )
}
