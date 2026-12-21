import { DEFAULT_SETTINGS, DEFAULT_UI_SCALE, UI_SCALE_MAX, UI_SCALE_MIN, UI_SCALE_STEP } from '@/settings/defaults'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { useI18n } from '@/i18n/useI18n'
import { SegmentedControl } from '../../controls/SegmentedControl'
import { SettingRow } from '../../SettingRow'

type AppearanceMotion = 'system' | 'reduce' | 'full'

export function MotionSettingsSection({ settings }: { settings: SettingsV1 }) {
  const { t } = useI18n()
  const motion: AppearanceMotion = settings.appearance.motion ?? 'system'
  const uiScale = settings.appearance.uiScale ?? DEFAULT_UI_SCALE
  const motionDefault: AppearanceMotion = DEFAULT_SETTINGS.appearance.motion ?? 'system'

  const applyMotion = (mode: AppearanceMotion) =>
    updateSettings((prev) => ({
      ...prev,
      appearance: { ...prev.appearance, motion: mode },
      // 与旧 motion.mode 同步，保证回顶滚动等既有消费方语义一致
      motion: { mode: mode === 'reduce' ? 'off' : 'system' },
    }))

  const applyUiScale = (next: number) =>
    updateSettings((prev) => ({
      ...prev,
      appearance: { ...prev.appearance, uiScale: next },
    }))

  return (
    <section data-settings-anchor="diagnostics-motion" aria-label={t('r24.motionTitle')}>
      <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
        {t('r24.motionTitle')}
      </h2>

      <SettingRow
        label={t('r24.motionMode')}
        description={t('r24.motionModeDesc')}
        modified={motion !== motionDefault}
        onReset={() => applyMotion(motionDefault)}
      >
        <SegmentedControl
          ariaLabel={t('r24.motionMode')}
          value={motion}
          onChange={(value) => applyMotion(value as AppearanceMotion)}
          options={[
            { value: 'system', label: t('r24.motionSystem') },
            { value: 'reduce', label: t('r24.motionReduce') },
            { value: 'full', label: t('r24.motionFull') },
          ]}
        />
      </SettingRow>

      <SettingRow
        label={t('r24.uiScale')}
        description={t('r24.uiScaleDesc')}
        modified={uiScale !== DEFAULT_UI_SCALE}
        onReset={() => applyUiScale(DEFAULT_UI_SCALE)}
      >
        <div className="flex items-center gap-2.5">
          <input
            type="range"
            aria-label={t('r24.uiScale')}
            min={UI_SCALE_MIN}
            max={UI_SCALE_MAX}
            step={UI_SCALE_STEP}
            value={uiScale}
            onChange={(event) => applyUiScale(Number(event.target.value))}
            className="h-1.5 w-40 cursor-pointer accent-[var(--accent)]"
          />
          <span className="gn-meta font-medium tabular-nums text-[var(--ink)]" aria-live="polite">
            {uiScale}%
          </span>
        </div>
      </SettingRow>
    </section>
  )
}
