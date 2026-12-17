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
import { EditorialToggle } from '../controls/EditorialToggle'
import { SegmentedControl } from '../controls/SegmentedControl'
import { SettingRow } from '../SettingRow'
import { SiyuanExportSettings } from './SiyuanExportSettings'
import { TtsAudioSettings } from './TtsAudioSettings'
import { useI18n } from '@/i18n/useI18n'

const TEMPLATE_TOKENS = ['{id}', '{date}', '{domain}', '{format}']

export function ReadingExportSection({ settings }: { settings: SettingsV1 }) {
  const { t } = useI18n()
  const r = settings.reading
  const dr = DEFAULT_SETTINGS.reading
  const tr = settings.translation
  const dtr = DEFAULT_SETTINGS.translation
  const e = settings.export
  const de = DEFAULT_SETTINGS.export
  const v = settings.vault
  const dv = DEFAULT_SETTINGS.vault
  const [glossaryDraft, setGlossaryDraft] = useState(tr.customGlossary)
  const [filenameDraft, setFilenameDraft] = useState(e.filenameTemplate)
  const [articlesDirDraft, setArticlesDirDraft] = useState(v.articlesDir)
  const [briefingsDirDraft, setBriefingsDirDraft] = useState(v.briefingsDir)
  const [topicsDirDraft, setTopicsDirDraft] = useState(v.topicsDir)
  const [pickingVault, setPickingVault] = useState(false)
  const [vaultFeedback, setVaultFeedback] = useState<string | null>(null)
  useEffect(() => setGlossaryDraft(tr.customGlossary), [tr.customGlossary])
  useEffect(() => setFilenameDraft(e.filenameTemplate), [e.filenameTemplate])
  useEffect(() => setArticlesDirDraft(v.articlesDir), [v.articlesDir])
  useEffect(() => setBriefingsDirDraft(v.briefingsDir), [v.briefingsDir])
  useEffect(() => setTopicsDirDraft(v.topicsDir), [v.topicsDir])
  const rem = settings.reminders
  const drem = DEFAULT_SETTINGS.reminders
  const b = settings.briefing
  const db = DEFAULT_SETTINGS.briefing
  const isMuted = isReminderMuted(rem.mutedUntil)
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

  const patchTranslation = (patch: Partial<SettingsV1['translation']>) => {
    updateSettings((prev) => ({
      ...prev,
      translation: { ...prev.translation, ...patch },
    }))
  }

  const patchExport = (patch: Partial<SettingsV1['export']>) => {
    updateSettings((prev) => ({
      ...prev,
      export: { ...prev.export, ...patch },
    }))
  }

  const patchVault = (patch: Partial<SettingsV1['vault']>) => {
    updateSettings((prev) => ({
      ...prev,
      vault: { ...prev.vault, ...patch },
    }))
  }

  const handlePickVaultDirectory = async () => {
    if (pickingVault) return
    setPickingVault(true)
    setVaultFeedback(null)
    try {
      const res = await getPlatformAdapter().vault.pickDirectory()
      if (res.ok && res.directory) {
        patchVault({ directory: res.directory })
        setVaultFeedback(t('settings.bindedLocalNoteLibraryDirectory', { directory: res.directory }))
      } else if (!res.canceled && res.error) {
        setVaultFeedback(res.error)
      }
    } finally {
      setPickingVault(false)
    }
  }

  const patchReminders = (patch: Partial<SettingsV1['reminders']>) => {
    updateSettings((prev) => ({
      ...prev,
      reminders: { ...prev.reminders, ...patch },
    }))
  }

  const patchBriefing = (patch: Partial<SettingsV1['briefing']>) => {
    updateSettings((prev) => ({
      ...prev,
      briefing: { ...prev.briefing, ...patch },
    }))
  }

  const filenamePreview = formatExportFilename(filenameDraft, {
    id: 'cluster-ai-compute',
    domain: 'ai',
    ext: e.defaultFormat === 'markdown' ? 'md' : 'png',
  })

  return (
    <div className="space-y-7">
      <TtsAudioSettings />
      <section aria-label={t('settings.readingAndViewDefault')}>
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.readingAndViewDefaults')}</h2>

        <div>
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

      <section aria-label={t('settings.foreignLanguageNewsTranslation')}>
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.foreignLanguageNewsTranslation')}</h2>

        <div>
          <SettingRow
            label={t('settings.defaultTranslationEngine')}
            description={t('settings.freeLiteralTranslationIsAvailable')}
            modified={tr.engine !== dtr.engine}
            onReset={() => patchTranslation({ engine: dtr.engine })}
          >
            <SegmentedControl<TranslationEngineKind>
              ariaLabel={t('settings.defaultTranslationEngine')}
              compact
              value={tr.engine}
              onChange={(engine) => patchTranslation({ engine })}
              options={[
                { value: 'free-direct', label: t('settings.freeLiteralTranslationKeyless') },
                { value: 'byok-llm', label: t('engine.byok-llm') },
                { value: 'deepl', label: t('settings.deeplOfficial') },
              ]}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.defaultTranslationDisplayMethod')}
            description={t('settings.controlTheDefaultFormattingOf')}
            modified={tr.displayMode !== dtr.displayMode}
            onReset={() => {
              patchTranslation({ displayMode: dtr.displayMode })
              setSessionDisplayMode(dtr.displayMode)
            }}
          >
            <SegmentedControl<TranslationDisplayMode>
              ariaLabel={t('settings.defaultTranslationDisplayMethod')}
              compact
              value={tr.displayMode}
              onChange={(displayMode) => {
                patchTranslation({ displayMode })
                setSessionDisplayMode(displayMode)
              }}
              options={[
                { value: 'bilingual', label: t('reader.bilingual') },
                { value: 'translated', label: t('settings.seeTranslationOnly') },
                { value: 'original', label: t('common.onlyReadTheOriginalText') },
              ]}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.targetTranslationLanguage')}
            description={t('settings.foreignNewsAndImportedMaterials')}
            modified={tr.targetLang !== dtr.targetLang}
            onReset={() => patchTranslation({ targetLang: dtr.targetLang })}
          >
            <select
              aria-label={t('settings.targetTranslationLanguage')}
              value={tr.targetLang}
              onChange={(ev) =>
                patchTranslation({
                  targetLang: ev.target.value as TranslationTargetLang,
                })
              }
              className="gn-input gn-caption h-9 min-w-[180px] cursor-pointer font-medium"
            >
              {TRANSLATION_TARGET_LANG_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </SettingRow>

          <SettingRow
            label={t('settings.translationStyle')}
            description={t('settings.theNewsIsRefinedAnd')}
            modified={tr.style !== dtr.style}
            onReset={() => patchTranslation({ style: dtr.style })}
          >
            <SegmentedControl<TranslationStyle>
              ariaLabel={t('settings.translationStyle')}
              value={tr.style}
              onChange={(style) => patchTranslation({ style })}
              options={[
                { value: 'editorial', label: t('settings.newsRefinement') },
                { value: 'literal', label: t('settings.faithfulTranslation') },
              ]}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.automaticallyTranslateWhenOpeningAn')}
            description={t('settings.itIsEnabledByDefault')}
            modified={tr.autoTranslateOnOpen !== dtr.autoTranslateOnOpen}
            onReset={() => patchTranslation({ autoTranslateOnOpen: dtr.autoTranslateOnOpen })}
          >
            <EditorialToggle
              ariaLabel={t('settings.automaticallyTranslateWhenOpeningAn')}
              checked={tr.engine === 'free-direct' && tr.autoTranslateOnOpen}
              disabled={tr.engine !== 'free-direct'}
              onChange={(autoTranslateOnOpen) => patchTranslation({ autoTranslateOnOpen })}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.automaticallyTranslateForeignLanguageTitles')}
            description={t('settings.whenUsingFreeTranslationForeign')}
            modified={tr.autoTranslateListTitles !== dtr.autoTranslateListTitles}
            onReset={() => patchTranslation({ autoTranslateListTitles: dtr.autoTranslateListTitles })}
          >
            <EditorialToggle
              ariaLabel={t('settings.automaticallyTranslateForeignLanguageTitles')}
              checked={tr.engine === 'free-direct' && tr.autoTranslateListTitles}
              disabled={tr.engine !== 'free-direct'}
              onChange={(autoTranslateListTitles) => patchTranslation({ autoTranslateListTitles })}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.exportMarkdownWithTranslation')}
            description={t('settings.whenExportingAReportWith')}
            modified={tr.includeInMarkdownExport !== dtr.includeInMarkdownExport}
            onReset={() =>
              patchTranslation({ includeInMarkdownExport: dtr.includeInMarkdownExport })
            }
          >
            <EditorialToggle
              ariaLabel={t('settings.exportMarkdownWithTranslation')}
              checked={tr.includeInMarkdownExport}
              onChange={(includeInMarkdownExport) => patchTranslation({ includeInMarkdownExport })}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.customGlossary')}
            description={t('settings.oneEntryPerLineWriting')}
            modified={tr.customGlossary !== dtr.customGlossary}
            onReset={() => { setGlossaryDraft(dtr.customGlossary); patchTranslation({ customGlossary: dtr.customGlossary }) }}
          >
            <div className="w-[310px] max-w-full space-y-2">
            <textarea
              aria-label={t('settings.customGlossary')}
              value={glossaryDraft}
              onChange={(ev) => setGlossaryDraft(ev.target.value)}
              placeholder={t('settings.vllmTtftPricedInAlready')}
              rows={3}
              className="gn-input gn-meta w-[310px] max-w-full resize-y py-2 font-mono leading-[1.5]"
            />
            <EditorialButton size="sm" disabled={glossaryDraft === tr.customGlossary} onClick={() => patchTranslation({ customGlossary: glossaryDraft })}>{t('settings.glossaryOfAppliedTerms')}</EditorialButton>
            </div>
          </SettingRow>
        </div>
      </section>

      <section aria-label={t('settings.exportAndArchiveDefaults')}>
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.exportAndArchiveDefaults')}</h2>

        <div>
          <SettingRow
            label={t('settings.defaultExportFormat')}
            description={t('settings.theFormatSelectedByDefault')}
            modified={e.defaultFormat !== de.defaultFormat}
            onReset={() => patchExport({ defaultFormat: de.defaultFormat })}
          >
            <SegmentedControl
              ariaLabel={t('settings.defaultExportFormat')}
              value={e.defaultFormat}
              onChange={(defaultFormat) => patchExport({ defaultFormat })}
              options={[
                { value: 'poster', label: t('settings.featuredImagePng') },
                { value: 'markdown', label: t('modals.markdownDocumentMd') },
              ]}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.exportImageClarity')}
            description={t('settings.theResolutionMagnificationOfThe')}
            modified={e.posterScale !== de.posterScale}
            onReset={() => patchExport({ posterScale: de.posterScale })}
          >
            <SegmentedControl
              ariaLabel={t('settings.exportImageClarity')}
              value={e.posterScale}
              onChange={(posterScale) => patchExport({ posterScale })}
              options={[
                { value: 2, label: t('settings.2x16001180') },
                { value: 3, label: t('settings.3x24001770') },
              ]}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.exportAccompanyingReferenceSources')}
            description={t('settings.keepANumberedReferenceSource')}
            modified={e.includeSourceFooter !== de.includeSourceFooter}
            onReset={() => patchExport({ includeSourceFooter: de.includeSourceFooter })}
          >
            <EditorialToggle
              ariaLabel={t('settings.exportAccompanyingReferenceSources')}
              checked={e.includeSourceFooter}
              onChange={(includeSourceFooter) => patchExport({ includeSourceFooter })}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.exportFilenameTemplate')}
            description={t('settings.automaticallyCleanUpUnsupportedFilename')}
            modified={e.filenameTemplate !== de.filenameTemplate}
            onReset={() => { setFilenameDraft(de.filenameTemplate); patchExport({ filenameTemplate: de.filenameTemplate }) }}
          >
            <div className="w-[310px] max-w-full space-y-2">
              <input
                type="text"
                aria-label={t('settings.exportFilenameTemplate')}
                value={filenameDraft}
                onChange={(ev) => setFilenameDraft(ev.target.value)}
                placeholder="{id}-glassnews-{date}"
                className="gn-input gn-caption h-8 w-full font-mono"
              />
              <div className="gn-meta flex flex-wrap items-center gap-1.5">
                <span className="text-[var(--ink-subtle)]">{t('settings.variable')}</span>
                {TEMPLATE_TOKENS.map((tok) => (
                  <EditorialButton
                    key={tok}
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      setFilenameDraft((draft) => draft.includes(tok) ? draft : `${draft}-${tok}`)
                    }
                    className="!h-6 px-2 font-mono text-[var(--ink-muted)]"
                  >
                    {tok}
                  </EditorialButton>
                ))}
              </div>
              <EditorialButton size="sm" disabled={filenameDraft === e.filenameTemplate} onClick={() => patchExport({ filenameTemplate: filenameDraft })}>{t('settings.applyFilenameTemplate')}</EditorialButton>
              <div className="gn-meta truncate text-[var(--ink-subtle)] tabular-nums">{t('settings.preview2')}<span className="font-mono text-[var(--ink)]">{filenamePreview}</span>
              </div>
            </div>
          </SettingRow>
        </div>
      </section>

      <section aria-label={t('settings.exportLocalNoteLibrary')}>
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.exportLocalNoteLibrary')}</h2>

        <div>
          <SettingRow
            label={t('settings.bindLocalNoteLibraryFolder')}
            description={t('settings.selectAnyLocalFolderCompatible')}
            modified={Boolean(v.directory)}
            onReset={() => {
              patchVault({ directory: '' })
              setVaultFeedback(t('settings.theLocalNoteLibraryFolder'))
            }}
          >
            <div className="w-[340px] max-w-full space-y-2">
              <div className="gn-caption truncate rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] px-2.5 py-1.5 font-mono text-[var(--ink)]">
                {v.directory || t('settings.notYetBoundJustUse')}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <EditorialButton
                  variant="secondary"
                  size="sm"
                  disabled={pickingVault}
                  onClick={() => void handlePickVaultDirectory()}
                >
                  {pickingVault ? t('settings.selecting') : v.directory ? t('settings.changeFolder') : t('settings.selectFolder')}
                </EditorialButton>
                {v.directory && (
                  <EditorialButton
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      patchVault({ directory: '' })
                      setVaultFeedback(t('settings.theLocalNoteLibraryFolder'))
                    }}
                  >{t('settings.unbundle')}</EditorialButton>
                )}
              </div>
              {vaultFeedback && (
                <p className="gn-meta text-[var(--ink-muted)]">{vaultFeedback}</p>
              )}
            </div>
          </SettingRow>

          <SettingRow
            label={t('settings.directoryOrganization')}
            description={t('settings.storeThemInDirectoriesBy')}
            modified={v.layout !== dv.layout}
            onReset={() => patchVault({ layout: dv.layout })}
          >
            <SegmentedControl
              ariaLabel={t('settings.directoryOrganization')}
              value={v.layout}
              onChange={(layout) => patchVault({ layout })}
              options={[
                { value: 'subfolders', label: t('settings.catalogByType') },
                { value: 'flat', label: t('settings.tileInRootDirectory') },
              ]}
            />
          </SettingRow>

          {v.layout === 'subfolders' && (
            <SettingRow
              label={t('settings.subdirectoryName')}
              description={t('settings.specifyTheSubdirectoryNamesOf')}
              modified={
                v.articlesDir !== dv.articlesDir ||
                v.briefingsDir !== dv.briefingsDir ||
                v.topicsDir !== dv.topicsDir
              }
              onReset={() => {
                setArticlesDirDraft(dv.articlesDir)
                setBriefingsDirDraft(dv.briefingsDir)
                setTopicsDirDraft(dv.topicsDir)
                patchVault({
                  articlesDir: dv.articlesDir,
                  briefingsDir: dv.briefingsDir,
                  topicsDir: dv.topicsDir,
                })
              }}
            >
              <div className="w-[340px] max-w-full space-y-2">
                <div className="grid grid-cols-3 gap-2">
                  <label className="space-y-1">
                    <span className="gn-meta block text-[var(--ink-subtle)]">{t('common.articleDirectory')}</span>
                    <input
                      type="text"
                      value={articlesDirDraft}
                      onChange={(ev) => setArticlesDirDraft(ev.target.value)}
                      className="gn-input gn-caption h-8 w-full font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="gn-meta block text-[var(--ink-subtle)]">{t('settings.quickGlanceTableOfContents')}</span>
                    <input
                      type="text"
                      value={briefingsDirDraft}
                      onChange={(ev) => setBriefingsDirDraft(ev.target.value)}
                      className="gn-input gn-caption h-8 w-full font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="gn-meta block text-[var(--ink-subtle)]">{t('settings.topicDirectory')}</span>
                    <input
                      type="text"
                      value={topicsDirDraft}
                      onChange={(ev) => setTopicsDirDraft(ev.target.value)}
                      className="gn-input gn-caption h-8 w-full font-mono"
                    />
                  </label>
                </div>
                <EditorialButton
                  size="sm"
                  disabled={
                    articlesDirDraft === v.articlesDir &&
                    briefingsDirDraft === v.briefingsDir &&
                    topicsDirDraft === v.topicsDir
                  }
                  onClick={() =>
                    patchVault({
                      articlesDir: articlesDirDraft.trim() || dv.articlesDir,
                      briefingsDir: briefingsDirDraft.trim() || dv.briefingsDir,
                      topicsDir: topicsDirDraft.trim() || dv.topicsDir,
                    })
                  }
                >{t('settings.applicationSubdirectoryName')}</EditorialButton>
              </div>
            </SettingRow>
          )}

          <SettingRow
            label={t('settings.conflictPolicyForFilesWith')}
            description={t('settings.overridesAreUpdatedOnlyIf')}
            modified={v.conflictPolicy !== dv.conflictPolicy}
            onReset={() => patchVault({ conflictPolicy: dv.conflictPolicy })}
          >
            <SegmentedControl
              ariaLabel={t('settings.conflictPolicyForFilesWith')}
              value={v.conflictPolicy}
              onChange={(conflictPolicy) => patchVault({ conflictPolicy })}
              options={[
                { value: 'update-owned', label: t('settings.sameSourceUpdateCoverage') },
                { value: 'suffix', label: t('settings.alwaysAppendSerialNumber') },
              ]}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.exportArticlesWithCompleteText')}
            description={t('settings.whenTurnedOnWhenExporting')}
            modified={v.includeBodyInExport !== dv.includeBodyInExport}
            onReset={() => patchVault({ includeBodyInExport: dv.includeBodyInExport })}
          >
            <EditorialToggle
              ariaLabel={t('settings.exportArticlesWithCompleteText')}
              checked={v.includeBodyInExport}
              onChange={(includeBodyInExport) => patchVault({ includeBodyInExport })}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.exportArticlesWithCachedTranslations')}
            description={t('settings.ifTheForeignLanguageArticle')}
            modified={v.includeTranslationInExport !== dv.includeTranslationInExport}
            onReset={() => patchVault({ includeTranslationInExport: dv.includeTranslationInExport })}
          >
            <EditorialToggle
              ariaLabel={t('settings.exportArticlesWithCachedTranslations')}
              checked={v.includeTranslationInExport}
              onChange={(includeTranslationInExport) => patchVault({ includeTranslationInExport })}
            />
          </SettingRow>
          <SiyuanExportSettings settings={settings} onPatchVault={patchVault} />
        </div>
      </section>

      <section aria-label={t('settings.todaySQuickViewSettings')}>
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.todaySQuickViewSettings')}</h2>

        <div>
          <SettingRow
            label={t('settings.automaticallyGenerateTodaySQuick')}
            description={t('settings.afterReachingTheSetTime')}
            modified={b.enabled !== db.enabled}
            onReset={() => patchBriefing({ enabled: db.enabled })}
          >
            <EditorialToggle
              ariaLabel={t('settings.automaticallyGenerateTodaySQuick')}
              checked={b.enabled}
              onChange={(enabled) => patchBriefing({ enabled })}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.dailyGenerationTime')}
            description={t('settings.afterReachingTheLocalTime')}
            modified={b.scheduleTime !== db.scheduleTime}
            onReset={() => patchBriefing({ scheduleTime: db.scheduleTime })}
          >
            <input
              type="time"
              aria-label={t('settings.dailyGenerationTime')}
              value={b.scheduleTime}
              onChange={(ev) => patchBriefing({ scheduleTime: ev.target.value || db.scheduleTime })}
              className="gn-input gn-caption h-8 w-28 font-mono"
            />
          </SettingRow>

          <SettingRow
            label={t('settings.frontPageInclusionLimit')}
            description={t('settings.theMostPopularTopicsIncluded')}
            modified={b.maxTopics !== db.maxTopics}
            onReset={() => patchBriefing({ maxTopics: db.maxTopics })}
          >
            <SegmentedControl
              ariaLabel={t('settings.frontPageInclusionLimit')}
              value={b.maxTopics}
              onChange={(maxTopics) => patchBriefing({ maxTopics })}
              options={[
                { value: 5, label: t('settings.5Items') },
                { value: 8, label: t('settings.8Items') },
                { value: 12, label: t('settings.12Items') },
              ]}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.automaticOfflineCachingWhenGenerating')}
            description={t('settings.afterTheQuickGlanceIs')}
            modified={b.autoOfflineOnGenerate !== db.autoOfflineOnGenerate}
            onReset={() => patchBriefing({ autoOfflineOnGenerate: db.autoOfflineOnGenerate })}
          >
            <EditorialToggle
              ariaLabel={t('settings.automaticOfflineCachingWhenGenerating')}
              checked={b.autoOfflineOnGenerate}
              onChange={(autoOfflineOnGenerate) => patchBriefing({ autoOfflineOnGenerate })}
            />
          </SettingRow>
        </div>
      </section>

      <section aria-label={t('settings.localReminderSettings')}>
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.localReminderSettings')}</h2>

        <div>
          <SettingRow
            label={t('settings.inAppExpirationReminder')}
            description={t('settings.whenEnteringTheForecastReview')}
            modified={rem.inAppDueBanner !== drem.inAppDueBanner}
            onReset={() => patchReminders({ inAppDueBanner: drem.inAppDueBanner })}
          >
            <EditorialToggle
              ariaLabel={t('settings.inAppExpirationReminder')}
              checked={rem.inAppDueBanner}
              onChange={(inAppDueBanner) => patchReminders({ inAppDueBanner })}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.systemDesktopNotificationExpiryPrediction')}
            description={t('settings.desktopRemindersAreOnlyTriggered')}
            modified={rem.desktopNotifications !== drem.desktopNotifications}
            onReset={() => patchReminders({ desktopNotifications: drem.desktopNotifications })}
          >
            <EditorialToggle
              ariaLabel={t('settings.systemDesktopNotificationExpiryPrediction')}
              checked={rem.desktopNotifications}
              onChange={(desktopNotifications) => patchReminders({ desktopNotifications })}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.aggregateExpirationForecastsAtStartup')}
            description={t('settings.afterTurningOnTheSystem')}
            modified={rem.notifyOnStartup !== drem.notifyOnStartup}
            onReset={() => patchReminders({ notifyOnStartup: drem.notifyOnStartup })}
          >
            <EditorialToggle
              ariaLabel={t('settings.aggregateExpirationForecastsAtStartup')}
              checked={rem.notifyOnStartup}
              onChange={(notifyOnStartup) => patchReminders({ notifyOnStartup })}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.onlyRemindRelevantPredictionsOf')}
            description={t('settings.systemDesktopNotificationsAreOnly')}
            modified={rem.onlyPinnedTopics !== drem.onlyPinnedTopics}
            onReset={() => patchReminders({ onlyPinnedTopics: drem.onlyPinnedTopics })}
          >
            <EditorialToggle
              ariaLabel={t('settings.onlyRemindRelevantPredictionsOf')}
              checked={rem.onlyPinnedTopics}
              onChange={(onlyPinnedTopics) => patchReminders({ onlyPinnedTopics })}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.payAttentionToKeywordHit')}
            description={t('settings.whenTheBackgroundSynchronizationCaptures')}
            modified={rem.boostKeywordAlerts !== drem.boostKeywordAlerts}
            onReset={() => patchReminders({ boostKeywordAlerts: drem.boostKeywordAlerts })}
          >
            <EditorialToggle
              ariaLabel={t('settings.payAttentionToKeywordHit')}
              checked={rem.boostKeywordAlerts}
              onChange={(boostKeywordAlerts) => patchReminders({ boostKeywordAlerts })}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.payAttentionToTopicUpdate')}
            description={t('settings.mergeRemindersWhenNewInformation')}
            modified={rem.watchedTopicAlerts !== drem.watchedTopicAlerts}
            onReset={() => patchReminders({ watchedTopicAlerts: drem.watchedTopicAlerts })}
          >
            <EditorialToggle
              ariaLabel={t('settings.payAttentionToTopicUpdate')}
              checked={rem.watchedTopicAlerts}
              onChange={(watchedTopicAlerts) => patchReminders({ watchedTopicAlerts })}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.githubTrackingWarehouseNewVersion')}
            description={t('settings.whenRefreshingTheTrackingWarehouse')}
            modified={rem.githubReleaseAlerts !== drem.githubReleaseAlerts}
            onReset={() => patchReminders({ githubReleaseAlerts: drem.githubReleaseAlerts })}
          >
            <EditorialToggle
              ariaLabel={t('settings.githubTrackingWarehouseNewVersion')}
              checked={rem.githubReleaseAlerts}
              onChange={(githubReleaseAlerts) => patchReminders({ githubReleaseAlerts })}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.todaySQuickGlanceReady')}
            description={t('settings.aLightweightReminderIsSent')}
            modified={rem.dailyBriefingAlerts !== drem.dailyBriefingAlerts}
            onReset={() => patchReminders({ dailyBriefingAlerts: drem.dailyBriefingAlerts })}
          >
            <EditorialToggle
              ariaLabel={t('settings.todaySQuickGlanceReady')}
              checked={rem.dailyBriefingAlerts}
              onChange={(dailyBriefingAlerts) => patchReminders({ dailyBriefingAlerts })}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.doNotDisturbPeriod')}
            description={t('settings.suspendSystemDesktopNotificationsDuring')}
            modified={
              rem.quietHoursEnabled !== drem.quietHoursEnabled ||
              rem.quietHoursStart !== drem.quietHoursStart ||
              rem.quietHoursEnd !== drem.quietHoursEnd
            }
            onReset={() =>
              patchReminders({
                quietHoursEnabled: drem.quietHoursEnabled,
                quietHoursStart: drem.quietHoursStart,
                quietHoursEnd: drem.quietHoursEnd,
              })
            }
          >
            <div className="flex flex-wrap items-center gap-2">
              <EditorialToggle
                ariaLabel={t('settings.turnOnDoNotDisturb')}
                checked={rem.quietHoursEnabled}
                onChange={(quietHoursEnabled) => patchReminders({ quietHoursEnabled })}
              />
              {rem.quietHoursEnabled && (
                <>
                  <input
                    type="time"
                    aria-label={t('settings.doNotDisturbStartTime')}
                    value={rem.quietHoursStart}
                    onChange={(ev) => patchReminders({ quietHoursStart: ev.target.value || drem.quietHoursStart })}
                    className="gn-input gn-caption h-8 w-24 font-mono"
                  />
                  <span className="gn-meta text-[var(--ink-subtle)]">{t('settings.to')}</span>
                  <input
                    type="time"
                    aria-label={t('settings.doNotDisturbEndTime')}
                    value={rem.quietHoursEnd}
                    onChange={(ev) => patchReminders({ quietHoursEnd: ev.target.value || drem.quietHoursEnd })}
                    className="gn-input gn-caption h-8 w-24 font-mono"
                  />
                </>
              )}
            </div>
          </SettingRow>

          <SettingRow
            label={t('settings.reminderSilentControl')}
            description={
              isMuted
                ? t('settings.inAppAndDesktopExpiry', { v0: formatDateZh(rem.mutedUntil) })
                : t('settings.whenTemporarilyReducingRemindersYou')
            }
            modified={isMuted}
            onReset={() => patchReminders({ mutedUntil: '' })}
          >
            {isMuted ? (
              <EditorialButton
                variant="secondary"
                size="sm"
                onClick={() => patchReminders({ mutedUntil: '' })}
              >{t('settings.restoreReminderNow')}</EditorialButton>
            ) : (
              <EditorialButton
                variant="secondary"
                size="sm"
                onClick={() =>
                  patchReminders({
                    mutedUntil: new Date(Date.now() + 7 * 24 * 3_600_000).toISOString(),
                  })
                }
              >{t('settings.snoozeRemindersFor7Days')}</EditorialButton>
            )}
          </SettingRow>
        </div>
      </section>
    </div>
  )
}
