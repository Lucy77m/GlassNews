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

export function ExportDefaultsSection({ settings }: { settings: SettingsV1 }) {
  const { t } = useI18n()
  const e = settings.export
  const de = DEFAULT_SETTINGS.export
  const [filenameDraft, setFilenameDraft] = useState(e.filenameTemplate)
  useEffect(() => setFilenameDraft(e.filenameTemplate), [e.filenameTemplate])

  const patchExport = (patch: Partial<SettingsV1['export']>) => {
    updateSettings((prev) => ({
      ...prev,
      export: { ...prev.export, ...patch },
    }))
  }

  const filenamePreview = formatExportFilename(filenameDraft, {
    id: 'cluster-ai-compute',
    domain: 'ai',
    ext: e.defaultFormat === 'markdown' ? 'md' : 'png',
  })

  return (
      <section data-settings-anchor="reading-export" aria-label={t('settings.exportAndArchiveDefaults')}>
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
              <div className="gn-meta break-all text-[var(--ink-subtle)] tabular-nums">{t('settings.preview2')}<span className="font-mono text-[var(--ink)]">{filenamePreview}</span>
              </div>
            </div>
          </SettingRow>
        </div>
      </section>
  )
}
