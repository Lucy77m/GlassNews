import { useUnsavedGuard } from '@/lib/unsaved-guard'
import { useState } from 'react'
import { KeyRound } from 'lucide-react'
import type { ToastFn } from '@/lib/toast-store'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { DeepLTier, TranslationEngineKind } from '@/contracts/translation'
import type { PlatformStorageBackend } from '@/platform'
import { DEFAULT_SETTINGS } from '@/settings/defaults'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import {
  type CredentialSummaryView,
  removeProviderCredential,
  setProviderCredential,
  updateSettings,
} from '@/settings/store'
import { SegmentedControl } from '../../controls/SegmentedControl'
import { SettingRow } from '../../SettingRow'
import { useI18n } from '@/i18n/useI18n'

export function TranslationEngineSection({
  settings,
  credentials,
  storageBackend,
  onToast,
}: {
  settings: SettingsV1
  credentials: Record<string, CredentialSummaryView>
  storageBackend: PlatformStorageBackend
  onToast: ToastFn
}) {
  const { t } = useI18n()
  const { translation } = settings
  const dTranslation = DEFAULT_SETTINGS.translation
  const deeplCred = credentials.deepl
  const [editingDeepLKey, setEditingDeepLKey] = useState(false)
  const [deeplKeyDraft, setDeeplKeyDraft] = useState('')
  const [deeplKeyError, setDeeplKeyError] = useState<string | null>(null)
  const [confirmClearDeepL, setConfirmClearDeepL] = useState(false)
  const [savingDeepLKey, setSavingDeepLKey] = useState(false)
  useUnsavedGuard(t('settings.deeplApiKey'), deeplKeyDraft !== '')

  const handleSaveDeepLKey = async () => {
    if (savingDeepLKey) return
    setDeeplKeyError(null)
    if (!deeplKeyDraft.trim()) {
      setDeeplKeyError(t('settings.pleasePasteTheDeeplAuth'))
      return
    }
    setSavingDeepLKey(true)
    try {
      const res = await setProviderCredential('deepl', deeplKeyDraft)
      if (!res.ok) {
        setDeeplKeyError(res.error ?? t('settings.saveFailed'))
        return
      }
      setDeeplKeyDraft('')
      setEditingDeepLKey(false)
      onToast(
        storageBackend === 'electron-ipc'
          ? t('settings.deeplKeysAreSavedWith')
          : t('settings.deeplKeySavedToCurrent'), 'success',
      )
    } catch (error) {
      setDeeplKeyError(error instanceof Error ? error.message : t('settings.saveFailed'))
    } finally {
      setSavingDeepLKey(false)
    }
  }

  return (
      <section aria-label={t('settings.translationEngineAndDeeplConfiguration')}>
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.translationEngineAndDeeplConfiguration')}</h2>

        <div>
          <SettingRow
            label={t('settings.foreignLanguageTranslationServiceChannel')}
            description={t('settings.theDefaultFreeLiteralTranslation')}
            modified={translation.engine !== dTranslation.engine}
            onReset={() =>
              updateSettings((prev) => ({
                ...prev,
                translation: { ...prev.translation, engine: dTranslation.engine },
              }))
            }
          >
            <SegmentedControl<TranslationEngineKind>
              ariaLabel={t('settings.foreignLanguageTranslationServiceChannel')}
              compact
              value={translation.engine}
              onChange={(engine) =>
                updateSettings((prev) => ({
                  ...prev,
                  translation: { ...prev.translation, engine },
                }))
              }
              options={[
                { value: 'free-direct', label: t('settings.freeLiteralTranslationKeyless') },
                { value: 'byok-llm', label: t('engine.byok-llm') },
                { value: 'deepl', label: t('settings.deeplOfficial') },
              ]}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.deeplPackageType')}
            description={t('settings.freeVersionApiFreeDeepl')}
            modified={translation.deeplTier !== dTranslation.deeplTier}
            onReset={() =>
              updateSettings((prev) => ({
                ...prev,
                translation: { ...prev.translation, deeplTier: dTranslation.deeplTier },
              }))
            }
          >
            <SegmentedControl<DeepLTier>
              ariaLabel={t('settings.deeplPackageType')}
              value={translation.deeplTier}
              onChange={(deeplTier) =>
                updateSettings((prev) => ({
                  ...prev,
                  translation: { ...prev.translation, deeplTier },
                }))
              }
              options={[
                { value: 'free', label: t('settings.freeVersionFree') },
                { value: 'pro', label: t('settings.professionalEditionPro') },
              ]}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.deeplApiKey')}
            description={
              deeplCred?.configured
                ? t('settings.saved', { masked: deeplCred.masked, v1: deeplCred.storage === 'session-only' ? t('settings.sessionOnly') : t('settings.encrypted') })
                : t('settings.noKeyConfiguredSavedIn')
            }
          >
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <EditorialButton
                  variant="secondary"
                  size="sm"
                  icon={<KeyRound size={14} />}
                  onClick={() => {
                    setDeeplKeyError(null)
                    setDeeplKeyDraft('')
                    setConfirmClearDeepL(false)
                    setEditingDeepLKey((v) => !v)
                  }}
                >
                  {deeplCred?.configured ? t('settings.replacingTheDeeplKey') : t('settings.configureDeeplKey')}
                </EditorialButton>

                {deeplCred?.configured &&
                  (confirmClearDeepL ? (
                    <div className="flex items-center gap-1.5">
                      <EditorialButton
                        variant="danger"
                        size="sm"
                        onClick={() => {
                          void removeProviderCredential('deepl')
                            .then(() => onToast(t('settings.deeplLocalKeyCleared'), 'success'))
                            .catch((error: unknown) =>
                              onToast(
                                t('settings.failedToClearDeeplKey', { v0: error instanceof Error ? error.message : t('settings.unknownError') }), 'error',
                              ),
                            )
                            .finally(() => setConfirmClearDeepL(false))
                        }}
                      >{t('settings.confirmClear')}</EditorialButton>
                      <EditorialButton
                        variant="ghost"
                        size="sm"
                        onClick={() => setConfirmClearDeepL(false)}
                      >{t('common.cancel')}</EditorialButton>
                    </div>
                  ) : (
                    <EditorialButton
                      variant="danger"
                      size="sm"
                      onClick={() => setConfirmClearDeepL(true)}
                    >{t('settings.clearKey')}</EditorialButton>
                  ))}
              </div>

              {editingDeepLKey && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    type="password"
                    aria-label={t('settings.deeplApiKey')}
                    value={deeplKeyDraft}
                    onChange={(e) => setDeeplKeyDraft(e.target.value)}
                    placeholder={t('settings.pasteTheDeeplAuthKey')}
                    autoComplete="off"
                    className="gn-input gn-meta h-8 min-w-[240px] flex-1 border-[var(--accent)] font-mono"
                  />
                  <EditorialButton
                    variant="primary"
                    size="sm"
                    disabled={savingDeepLKey}
                    onClick={() => void handleSaveDeepLKey()}
                  >
                    {savingDeepLKey ? t('settings.saving') : t('settings.encryptedSave')}
                  </EditorialButton>
                  <EditorialButton
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setEditingDeepLKey(false)
                      setDeeplKeyDraft('')
                      setDeeplKeyError(null)
                    }}
                  >{t('common.cancel')}</EditorialButton>
                  {deeplKeyError && (
                    <div role="alert" className="gn-meta w-full text-[var(--vermilion)]">
                      {deeplKeyError}
                    </div>
                  )}
                </div>
              )}
            </div>
          </SettingRow>
        </div>
      </section>
  )
}
