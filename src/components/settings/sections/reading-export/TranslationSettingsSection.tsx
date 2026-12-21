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

export function TranslationSettingsSection({ settings }: { settings: SettingsV1 }) {
  const { t } = useI18n()
  const tr = settings.translation
  const dtr = DEFAULT_SETTINGS.translation
  const [glossaryDraft, setGlossaryDraft] = useState(tr.customGlossary)
  useEffect(() => setGlossaryDraft(tr.customGlossary), [tr.customGlossary])

  const patchTranslation = (patch: Partial<SettingsV1['translation']>) => {
    updateSettings((prev) => ({
      ...prev,
      translation: { ...prev.translation, ...patch },
    }))
  }

  return (
      <section data-settings-anchor="reading-translation" aria-label={t('settings.foreignLanguageNewsTranslation')}>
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
  )
}
