import type { ToastFn } from '@/lib/toast-store'
import { useI18n } from '@/i18n/useI18n'
import { DEFAULT_SETTINGS } from '@/settings/defaults'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { SettingRow } from '../../SettingRow'
import { SegmentedControl } from '../../controls/SegmentedControl'
import { ReclusterButton } from './ReclusterButton'
import { SourceProxySetting } from './SourceProxySetting'
import { SourceRssHubSettings } from './SourceRssHubSettings'

export function SourceRefreshTools({
  sources: s, onRefresh, onToast,
}: {
  sources: DesktopSettingsV1['sources']
  onRefresh?: () => Promise<unknown>
  onToast: ToastFn
}) {
  const { t } = useI18n()
  const ds = DEFAULT_SETTINGS.sources
  return (
    <section aria-label={t('settings.updateFrequencyAndTopicMerging')}>
      <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.updateFrequencyAndTopicMerging')}</h2>

      <div>
        <SettingRow
          label={t('settings.automaticUpdateFrequency')}
          description={t('settings.determineTheFrequencyWithWhich')}
          modified={s.refreshIntervalMin !== ds.refreshIntervalMin}
          onReset={() =>
            updateSettings((prev) => ({
              ...prev,
              sources: { ...prev.sources, refreshIntervalMin: ds.refreshIntervalMin },
            }))
          }
        >
          <SegmentedControl
            ariaLabel={t('settings.automaticUpdateFrequency')}
            value={s.refreshIntervalMin}
            onChange={(refreshIntervalMin) =>
              updateSettings((prev) => ({
                ...prev,
                sources: { ...prev.sources, refreshIntervalMin },
              }))
            }
            options={[
              { value: 0, label: t('settings.manualOnly') },
              { value: 30, label: t('settings.every30Minutes') },
              { value: 60, label: t('settings.every1Hour') },
            ]}
          />
        </SettingRow>

        <SettingRow
          label={t('settings.aggregationSensitivityForTheSame')}
          description={t('settings.controlHowLooselySimilarHot')}
          modified={s.clusterSensitivity !== ds.clusterSensitivity}
          onReset={() =>
            updateSettings((prev) => ({
              ...prev,
              sources: { ...prev.sources, clusterSensitivity: ds.clusterSensitivity },
            }))
          }
        >
          <SegmentedControl
            ariaLabel={t('settings.aggregationSensitivityForTheSame')}
            value={s.clusterSensitivity}
            onChange={(clusterSensitivity) =>
              updateSettings((prev) => ({
                ...prev,
                sources: { ...prev.sources, clusterSensitivity },
              }))
            }
            options={[
              { value: 'conservative', label: t('settings.conservativeAggregation') },
              { value: 'balanced', label: t('settings.balance') },
              { value: 'sensitive', label: t('settings.sensitiveCapture') },
            ]}
          />
        </SettingRow>

        <SettingRow label={t('settings.localHotspotRecalculation')} description={t('settings.reorganizeRecentHotTopicsAccording')}>
          <ReclusterButton sensitivity={s.clusterSensitivity} onRefresh={onRefresh} onToast={onToast} />
        </SettingRow>

        <SourceProxySetting customProxyUrl={s.customProxyUrl} />
        <SourceRssHubSettings sources={s} />
      </div>
    </section>
  )
}
