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

export function VaultSettingsSection({ settings }: { settings: SettingsV1 }) {
  const { t } = useI18n()
  const v = settings.vault
  const dv = DEFAULT_SETTINGS.vault
  const [articlesDirDraft, setArticlesDirDraft] = useState(v.articlesDir)
  const [briefingsDirDraft, setBriefingsDirDraft] = useState(v.briefingsDir)
  const [topicsDirDraft, setTopicsDirDraft] = useState(v.topicsDir)
  const [pickingVault, setPickingVault] = useState(false)
  const [vaultFeedback, setVaultFeedback] = useState<string | null>(null)
  useEffect(() => setArticlesDirDraft(v.articlesDir), [v.articlesDir])
  useEffect(() => setBriefingsDirDraft(v.briefingsDir), [v.briefingsDir])
  useEffect(() => setTopicsDirDraft(v.topicsDir), [v.topicsDir])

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

  return (
      <section data-settings-anchor="reading-vault-export" aria-label={t('settings.exportLocalNoteLibrary')}>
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
  )
}
