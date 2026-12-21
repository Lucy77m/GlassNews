import type { ReadingPresetId } from '@/settings/schema'
import { cn } from '@/lib/utils'
import { applyPreviewAppearance, applySettingsToDocument, resolveEffectivePaperTheme } from '@/settings/apply'
import { DEFAULT_SETTINGS, detectActivePreset } from '@/settings/defaults'
import { READING_PRESETS, type DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { getPaperTheme } from '@/styles/palette'
import { EditorialButton } from '@/components/common/EditorialButton'
import { useI18n } from '@/i18n/useI18n'
import type { I18nKey } from '@/i18n'
import type { LanguagePreference } from '@/i18n/types'
import { FontScaleRuler } from '../controls/FontScaleRuler'
import { EditorialToggle } from '../controls/EditorialToggle'
import { PaperSwatchBook } from '../controls/PaperSwatchBook'
import { SegmentedControl } from '../controls/SegmentedControl'
import { SettingRow } from '../SettingRow'

type AppearanceSectionProps = {
  settings: SettingsV1
  onPreviewChange: (override: Partial<SettingsV1['appearance']> | null) => void
}

const LANGUAGE_PREFS: LanguagePreference[] = ['system', 'zh-CN', 'en-US', 'ja-JP', 'ko-KR']

export function AppearanceSection({ settings, onPreviewChange }: AppearanceSectionProps) {
  const { t } = useI18n()
  const a = settings.appearance
  const d = DEFAULT_SETTINGS.appearance
  const activePreset = detectActivePreset(a)

  const patchAppearance = (patch: Partial<SettingsV1['appearance']>) => {
    onPreviewChange(null)
    updateSettings((prev) => ({
      ...prev,
      appearance: {
        ...prev.appearance,
        ...patch,
      },
    }))
  }

  const startPreview = (patch: Partial<SettingsV1['appearance']>) => {
    applyPreviewAppearance(settings, patch)
    onPreviewChange(patch)
  }

  const stopPreview = () => {
    applySettingsToDocument(settings)
    onPreviewChange(null)
  }

  const effectivePaperTheme = resolveEffectivePaperTheme(settings)
  const activePaper = getPaperTheme(effectivePaperTheme)

  return (
    <div className="space-y-6">
      <section data-settings-anchor="appearance-language" aria-label={t('appearance.language')} className="rounded-[var(--r-md)] border border-[var(--rule)] px-3">
        <SettingRow
          label={t('appearance.language')}
          description={t('appearance.languageDesc')}
          modified={(a.language ?? 'system') !== (d.language ?? 'system')}
          onReset={() => patchAppearance({ language: d.language ?? 'system' })}
        >
          <select
            aria-label={t('appearance.languageAria')}
            className="gn-select h-8 rounded border border-[var(--rule)] bg-[var(--sheet)] px-2 text-[13px]"
            value={a.language ?? 'system'}
            onChange={(event) => patchAppearance({ language: event.target.value as LanguagePreference })}
          >
            {LANGUAGE_PREFS.map((pref) => (
              <option key={pref} value={pref}>{t(`language.${pref}` as I18nKey)}</option>
            ))}
          </select>
        </SettingRow>
      </section>

      <section data-settings-anchor="appearance-paper" aria-label={t('modals.paperAndInk')}>
        <div className="flex items-baseline justify-between gap-3 border-b border-[var(--rule-strong)] pb-2">
          <div>
            <h2 className="gn-caption font-semibold text-[var(--ink)]">{t('modals.paperAndInk')}</h2>
            <p className="gn-meta mt-0.5 text-[var(--ink-subtle)]">{t('settings.pressAndHoldThePattern')}</p>
          </div>
          <div className="flex items-center gap-2.5">
            <span className="gn-meta font-medium text-[var(--accent)]">{t('settings.current')}{activePaper.label} · {activePaper.inkLabel}
            </span>
            {a.paperTheme !== d.paperTheme && (
              <EditorialButton
                variant="ghost"
                size="sm"
                onClick={() => patchAppearance({ paperTheme: d.paperTheme })}
              >{t('common.restoreDefault')}</EditorialButton>
            )}
          </div>
        </div>

        <PaperSwatchBook
          value={effectivePaperTheme}
          onChange={(paperTheme) =>
            patchAppearance({
              paperTheme,
              ...(paperTheme !== 'charcoal-ink' ? { preferredLightTheme: paperTheme } : {}),
              ...(a.followSystemDark ? { followSystemDark: false } : {}),
            })
          }
          onPreviewStart={(paperTheme) => startPreview({ paperTheme, ...(a.followSystemDark ? { followSystemDark: false } : {}) })}
          onPreviewEnd={stopPreview}
        />
        <div className="mt-3 rounded-[var(--r-md)] border border-[var(--rule)] px-3">
          <SettingRow
            label={t('settings.automaticallySwitchBetweenDarkAnd')}
            description={t('settings.offByDefaultAfterTurning')}
            modified={a.followSystemDark === true}
            onReset={() => patchAppearance({ followSystemDark: false })}
          >
            <EditorialToggle
              checked={a.followSystemDark === true}
              ariaLabel={t('settings.automaticallySwitchBetweenDarkAnd')}
              onChange={(checked) => {
                const preferredLightTheme =
                  a.paperTheme === 'charcoal-ink' ? (a.preferredLightTheme ?? 'studio-white') : a.paperTheme
                patchAppearance({
                  followSystemDark: checked,
                  preferredLightTheme,
                  paperTheme: a.paperTheme === 'charcoal-ink' ? 'studio-white' : a.paperTheme,
                })
              }}
            />
          </SettingRow>
        </div>
      </section>

      {renderReadingPresets({ t, activePreset, patchAppearance, startPreview, stopPreview })}

      <section data-settings-anchor="appearance-typography" aria-label={t('settings.fontsAndTypographyScales')}>
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.fontAndTypesettingScale')}</h2>

        <div>
          <SettingRow
            label={t('settings.bodyFont')}
            description={t('settings.onlyUseLocalFontsAnd')}
            modified={a.sansFont !== d.sansFont}
            onReset={() => patchAppearance({ sansFont: d.sansFont })}
          >
            <SegmentedControl
              ariaLabel={t('settings.bodyFont')}
              value={a.sansFont}
              onChange={(sansFont) => patchAppearance({ sansFont })}
              onPreviewStart={(sansFont) => startPreview({ sansFont })}
              onPreviewEnd={stopPreview}
              options={[
                { value: 'inter', label: t('settings.interChinese') },
                { value: 'system-sans', label: t('settings.systemSansSerif') },
              ]}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.titleFont')}
            description={t('settings.usedForFocusTopicTitles')}
            modified={a.serifFont !== d.serifFont}
            onReset={() => patchAppearance({ serifFont: d.serifFont })}
          >
            <SegmentedControl
              ariaLabel={t('settings.titleFont')}
              value={a.serifFont}
              onChange={(serifFont) => patchAppearance({ serifFont })}
              onPreviewStart={(serifFont) => startPreview({ serifFont })}
              onPreviewEnd={stopPreview}
              options={[
                { value: 'same-as-sans', label: t('settings.swissSansSerif') },
                { value: 'newsreader', label: t('settings.newsreaderShuffle') },
                { value: 'system-serif', label: t('settings.systemSerif') },
              ]}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.interfaceFontSizeScaling')}
            description={t('settings.adjustTheInterfaceTextSize')}
            modified={a.fontScale !== d.fontScale}
            onReset={() => patchAppearance({ fontScale: d.fontScale })}
          >
            <FontScaleRuler
              value={a.fontScale}
              onChange={(fontScale) => patchAppearance({ fontScale })}
              onPreviewStart={(fontScale) => startPreview({ fontScale })}
              onPreviewEnd={stopPreview}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.textLineHeight')}
            description={t('settings.adjustTheLineSpacingBetween')}
            modified={a.bodyLeading !== d.bodyLeading}
            onReset={() => patchAppearance({ bodyLeading: d.bodyLeading })}
          >
            <SegmentedControl
              ariaLabel={t('settings.textLineHeight')}
              value={a.bodyLeading}
              onChange={(bodyLeading) => patchAppearance({ bodyLeading })}
              onPreviewStart={(bodyLeading) => startPreview({ bodyLeading })}
              onPreviewEnd={stopPreview}
              options={[
                { value: 1.6, label: '1.6' },
                { value: 1.7, label: t('settings.17Standard') },
                { value: 1.85, label: t('settings.185Stretch') },
              ]}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.maximumLineWidthOfReading')}
            description={t('settings.limitTheNumberOfCharacters')}
            modified={a.measureCh !== d.measureCh}
            onReset={() => patchAppearance({ measureCh: d.measureCh })}
          >
            <SegmentedControl
              ariaLabel={t('settings.maximumLineWidthOfReading')}
              value={a.measureCh}
              onChange={(measureCh) => patchAppearance({ measureCh })}
              onPreviewStart={(measureCh) => startPreview({ measureCh })}
              onPreviewEnd={stopPreview}
              options={[
                { value: 60, label: t('settings.60chNarrowVersion') },
                { value: 66, label: t('settings.66chStandard') },
                { value: 72, label: t('settings.72chWideVersion') },
              ]}
            />
          </SettingRow>
        </div>
      </section>

      <section aria-label={t('settings.densityAndPrimingBehavior')}>
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.densityAndPrimingBehavior')}</h2>

        <div>
          <SettingRow
            label={t('settings.itemDensity')}
            description={t('settings.onlyAdjustTheSpacingBetween')}
            modified={a.density !== d.density}
            onReset={() => patchAppearance({ density: d.density })}
          >
            <SegmentedControl
              ariaLabel={t('settings.itemDensity')}
              value={a.density}
              onChange={(density) => patchAppearance({ density })}
              onPreviewStart={(density) => startPreview({ density })}
              onPreviewEnd={stopPreview}
              options={[
                { value: 'compact', label: t('settings.compact') },
                { value: 'standard', label: t('settings.standard') },
                { value: 'relaxed', label: t('settings.stretch') },
              ]}
            />
          </SettingRow>

          <SettingRow
            anchor="appearance-sidebar"
            label={t('settings.defaultStateOfLeftNavigation')}
            description={t('settings.decideWhetherTheLeftNavigation')}
            modified={a.sidebarDefault !== d.sidebarDefault}
            onReset={() => patchAppearance({ sidebarDefault: d.sidebarDefault })}
          >
            <SegmentedControl
              ariaLabel={t('settings.defaultStateOfLeftNavigation')}
              value={a.sidebarDefault}
              onChange={(sidebarDefault) => patchAppearance({ sidebarDefault })}
              options={[
                { value: 'expanded', label: t('shell.expand') },
                { value: 'collapsed', label: t('shell.collapse') },
                { value: 'remember', label: t('settings.rememberLastTime') },
              ]}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.theDefaultStateOfThe')}
            description={t('settings.decideWhetherTheAuxiliaryBar')}
            modified={a.rightRailDefault !== d.rightRailDefault}
            onReset={() => patchAppearance({ rightRailDefault: d.rightRailDefault })}
          >
            <SegmentedControl
              ariaLabel={t('settings.theDefaultStateOfThe')}
              value={a.rightRailDefault}
              onChange={(rightRailDefault) => patchAppearance({ rightRailDefault })}
              options={[
                { value: 'expanded', label: t('shell.expand') },
                { value: 'collapsed', label: t('shell.collapse') },
                { value: 'remember', label: t('settings.rememberLastTime') },
              ]}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.startDefaultView')}
            description={t('settings.eachTimeYouOpenThe')}
            modified={a.startupView !== d.startupView}
            onReset={() => patchAppearance({ startupView: d.startupView })}
          >
            <SegmentedControl
              ariaLabel={t('settings.startDefaultView')}
              value={a.startupView}
              onChange={(startupView) => patchAppearance({ startupView })}
              options={[
                { value: 'realtime', label: t('nav.realtime') },
                { value: 'last', label: t('settings.rememberLastTime') },
              ]}
            />
          </SettingRow>
        </div>
      </section>
    </div>
  )
}

function renderReadingPresets({
  t,
  activePreset,
  patchAppearance,
  startPreview,
  stopPreview,
}: {
  t: ReturnType<typeof useI18n>['t']
  activePreset: ReadingPresetId | null
  patchAppearance: (patch: Partial<SettingsV1["appearance"]>) => void
  startPreview: (patch: Partial<SettingsV1["appearance"]>) => void
  stopPreview: () => void
}) {
  return (
    <section aria-label={t('settings.layoutDefaults')}>
      <div className="flex items-baseline justify-between gap-3 border-b border-[var(--rule-strong)] pb-2">
        <div>
          <h2 className="gn-caption font-semibold text-[var(--ink)]">{t('settings.layoutDefaults')}</h2>
          <p className="gn-meta mt-0.5 text-[var(--ink-subtle)]">{t('settings.pressAndHoldToPreview')}</p>
        </div>
        {activePreset && (
          <span className="gn-meta font-medium text-[var(--accent)]">{t('settings.current')}{READING_PRESETS.find((p) => p.id === activePreset)?.label}
          </span>
        )}
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2.5">
        {READING_PRESETS.map((preset) => {
          const active = activePreset === preset.id
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={active}
              onClick={() => patchAppearance(preset.patch)}
              onPointerDown={() => {
                if (!active) startPreview(preset.patch)
              }}
              onPointerUp={stopPreview}
              onPointerLeave={stopPreview}
              onPointerCancel={stopPreview}
              className={cn(
                'relative cursor-pointer rounded-[var(--r-md)] border px-3.5 py-2.5 text-left transition-[background-color,border-color,box-shadow,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.99]',
                active
                  ? 'border-[var(--accent)] bg-[var(--surface)] text-[var(--ink)] shadow-[var(--segment-shadow)] ring-1 ring-[var(--accent-border)]'
                  : 'border-[var(--rule)] bg-[var(--surface)]/75 text-[var(--ink-muted)] hover:border-[var(--rule-strong)] hover:bg-[var(--surface)] hover:text-[var(--ink)]',
              )}
            >
              <div className="gn-caption flex items-center justify-between gap-2 font-semibold">
                <span>{preset.label}</span>
                {active && <span aria-hidden className="size-2 rounded-full bg-[var(--accent)]" />}
              </div>
              <div className="gn-meta mt-0.5 text-[var(--ink-subtle)]">{preset.subtitle}</div>
            </button>
          )
        })}
      </div>
    </section>
  )
}
