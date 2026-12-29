import { useEffect, useState } from 'react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type {
  TranslationDisplayMode,
  TranslationEngineKind,
  TranslationStyle,
  TranslationTargetLang,
} from '@/contracts/translation'
import { formatDateZh } from '@/lib/format'
import { isReminderMuted } from '@/lib/review-queue'
import { TRANSLATION_TARGET_LANG_OPTIONS } from '@/lib/translation-lang'
import { setSessionDisplayMode } from '@/lib/translation-store'
import { CATEGORY_LABELS, CATEGORY_ORDER } from '@/lib/workspace-filters'
import { getPlatformAdapter } from '@/platform'
import { DEFAULT_SETTINGS, formatExportFilename } from '@/settings/defaults'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { EditorialToggle } from '../../controls/EditorialToggle'
import { SegmentedControl } from '../../controls/SegmentedControl'
import { SettingRow } from '../../SettingRow'
import { SiyuanExportSettings } from '../SiyuanExportSettings'
import { TtsAudioSettings } from '../TtsAudioSettings'
import { useI18n } from '@/i18n/useI18n'

const TEMPLATE_TOKENS = ['{id}', '{date}', '{domain}', '{format}']

export function ReadingDefaultsSection({ settings }: { settings: SettingsV1 }) {
  const { t } = useI18n()
  const r = settings.reading
  const dr = DEFAULT_SETTINGS.reading
  const readerWebApi = getPlatformAdapter().desktop?.readerWeb
  const [clearingWebSession, setClearingWebSession] = useState(false)
  const [webSessionStatus, setWebSessionStatus] = useState<string | null>(null)

  const handleClearWebSession = async () => {
    if (!readerWebApi || clearingWebSession) return
    setClearingWebSession(true)
    setWebSessionStatus(null)
    try {
      const ok = await readerWebApi.clearSession()
      setWebSessionStatus(ok ? t('settings.theEmbeddedWebpageLoginStatus') : t('settings.failedToClearCachePlease'))
    } finally {
      setClearingWebSession(false)
    }
  }

  const patchReading = (patch: Partial<SettingsV1['reading']>) => {
    updateSettings((prev) => ({
      ...prev,
      reading: { ...prev.reading, ...patch },
    }))
  }

  return (
    <>
      <section data-settings-anchor="reading-defaults" aria-label={t('settings.readingAndViewDefault')}>
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.readingAndViewDefaults')}</h2>

        <div>
          <SettingRow anchor="reading-calm-mode" label={t('r33.calm')} description={t('r33.calmHelp')}
            modified={r.calmMode} onReset={() => patchReading({ calmMode: false })}>
            <EditorialToggle ariaLabel={t('r33.calm')} checked={Boolean(r.calmMode)}
              onChange={calmMode => patchReading({ calmMode })} />
          </SettingRow>
          <SettingRow label={t('r41.depth')} description={t('r41.settings.depthHint')}
            modified={r.preferEditorialOverHotboard} onReset={() => patchReading({ preferEditorialOverHotboard: false })}>
            <EditorialToggle ariaLabel={t('r41.depth')} checked={Boolean(r.preferEditorialOverHotboard)}
              onChange={preferEditorialOverHotboard => patchReading({ preferEditorialOverHotboard })} />
          </SettingRow>
          <SettingRow
            label={t('r34.review.settingLabel')}
            description={t('r34.review.settingDesc')}
            modified={r.showDailyReviewInBriefing === false}
            onReset={() => patchReading({ showDailyReviewInBriefing: true })}
          >
            <EditorialToggle
              ariaLabel={t('r34.review.settingLabel')}
              checked={r.showDailyReviewInBriefing !== false}
              onChange={(showDailyReviewInBriefing) => patchReading({ showDailyReviewInBriefing })}
            />
          </SettingRow>
          <SettingRow
            label={t('settings.realTimeHotspotDefaultPerspective')}
            description={t('settings.theComparisonTabThatIs')}
            modified={r.defaultLens !== dr.defaultLens}
            onReset={() => patchReading({ defaultLens: dr.defaultLens })}
          >
            <SegmentedControl
              ariaLabel={t('settings.realTimeHotspotDefaultPerspective')}
              compact
              value={r.defaultLens}
              onChange={(defaultLens) => patchReading({ defaultLens })}
              options={[
                { value: 'dual', label: t('reader.bilingual') },
                { value: 'cn', label: t('settings.chinesePerspective2') },
                { value: 'en', label: t('settings.englishPointOfView') },
                { value: 'facts', label: t('settings.sourceText') },
              ]}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.hotspotListIsSortedBy')}
            description={t('settings.theDefaultSortingMethodOf')}
            modified={r.liveWireSort !== dr.liveWireSort}
            onReset={() => patchReading({ liveWireSort: dr.liveWireSort })}
          >
            <SegmentedControl
              ariaLabel={t('settings.hotspotListIsSortedBy')}
              value={r.liveWireSort}
              onChange={(liveWireSort) => patchReading({ liveWireSort })}
              options={[
                { value: 'heat', label: t('settings.pressHeat') },
                { value: 'latest', label: t('settings.pressLatest') },
                { value: 'gap', label: t('settings.accordingToTemperatureDifference') },
              ]}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.defaultContentCategories')}
            description={t('settings.theContentClassificationTagsPre')}
            modified={r.defaultDomain !== dr.defaultDomain}
            onReset={() => patchReading({ defaultDomain: dr.defaultDomain })}
          >
            <select
              aria-label={t('settings.defaultContentCategories')}
              value={r.defaultDomain}
              onChange={(ev) =>
                patchReading({
                  defaultDomain: ev.target.value as SettingsV1['reading']['defaultDomain'],
                })
              }
              className="gn-input gn-caption h-9 min-w-[180px] cursor-pointer font-medium"
            >
              {CATEGORY_ORDER.map((cat) => (
                <option key={cat} value={cat}>
                  {CATEGORY_LABELS[cat]}
                </option>
              ))}
              <option value="last">{t('settings.rememberLastClassification')}</option>
            </select>
          </SettingRow>

          <SettingRow
            label={t('settings.trendDeductionTimeStep')}
            description={t('settings.controlsTheTrendDerivationTimeline')}
            modified={r.swarmStepHour !== dr.swarmStepHour}
            onReset={() => patchReading({ swarmStepHour: dr.swarmStepHour })}
          >
            <SegmentedControl
              ariaLabel={t('settings.trendDeductionTimeStep')}
              value={r.swarmStepHour}
              onChange={(swarmStepHour) => patchReading({ swarmStepHour })}
              options={[
                { value: 6, label: t('settings.6HoursOfFineTuning') },
                { value: 12, label: t('settings.fastForward12Hours') },
              ]}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.theTextExtractionFailsOr')}
            description={t('settings.afterTurningItOnWhen')}
            modified={r.autoWebViewOnFallback !== dr.autoWebViewOnFallback}
            onReset={() => patchReading({ autoWebViewOnFallback: dr.autoWebViewOnFallback })}
          >
            <EditorialToggle
              ariaLabel={t('settings.theTextExtractionFailsOr')}
              checked={r.autoWebViewOnFallback}
              onChange={(autoWebViewOnFallback) => patchReading({ autoWebViewOnFallback })}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.frontPageTitle')}
            description={t('settings.frontPageDescription')}
            modified={(r.frontPageDefault ?? 'overview') !== dr.frontPageDefault}
            onReset={() => patchReading({ frontPageDefault: dr.frontPageDefault })}
          >
            <SegmentedControl
              ariaLabel={t('settings.frontPageTitle')}
              value={r.frontPageDefault ?? 'overview'}
              onChange={(frontPageDefault) => patchReading({ frontPageDefault })}
              options={[
                { value: 'overview', label: t('settings.frontPageOverview') },
                { value: 'article', label: t('settings.frontPageArticle') },
              ]}
            />
          </SettingRow>

          {readerWebApi && (
            <SettingRow
              label={t('settings.embeddedWebPageLoginStatus')}
              description={t('settings.anIndependentSandboxPartitionSaves')}
            >
              <div className="space-y-1.5">
                <EditorialButton
                  variant="secondary"
                  size="sm"
                  disabled={clearingWebSession}
                  onClick={() => void handleClearWebSession()}
                >
                  {clearingWebSession ? t('settings.cleaningUp2') : t('settings.clearEmbeddedWebPageCache')}
                </EditorialButton>
                {webSessionStatus && (
                  <div className="gn-meta text-[var(--pine)]">{webSessionStatus}</div>
                )}
              </div>
            </SettingRow>
          )}
        </div>
      </section>
    </>
  )
}
