import { ModelBudgets } from './ModelBudgets'
import { useState } from 'react'
import { KeyRound, Plus, Radar, ShieldCheck, Trash2 } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { DeepLTier, TranslationEngineKind } from '@/contracts/translation'
import { parseModelListDraft } from '@/lib/byok-helpers'
import { cn } from '@/lib/utils'
import { getPlatformAdapter, type PlatformStorageBackend } from '@/platform'
import { DEFAULT_SETTINGS, isValidHttpUrl } from '@/settings/defaults'
import type { ModelProviderConfig, DesktopSettingsV1 as SettingsV1, SlotKey } from '@/settings/schema'
import {
  type CredentialSummaryView,
  removeProviderCredential,
  setProviderCredential,
  updateSettings,
} from '@/settings/store'
import { EditorialToggle } from '../controls/EditorialToggle'
import { SegmentedControl } from '../controls/SegmentedControl'
import { SettingRow } from '../SettingRow'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'

type ByokSectionProps = {
  settings: SettingsV1
  credentials: Record<string, CredentialSummaryView>
  storageBackend: PlatformStorageBackend
  onToast: (message: string) => void
}

const SLOT_META: Array<{ key: SlotKey; title: string; subtitle: string }> = [
  {
    key: 'clusterModel',
    get title() { return tr('settings.hotSpotClassificationAndTemperature2') },
    get subtitle() { return tr('settings.forCrossLanguageTopicClassification') },
  },
  {
    key: 'translateModel',
    get title() { return tr('settings.foreignLanguageNewsTranslation') },
    get subtitle() { return tr('settings.forForeignLanguageCitationsAnd') },
  },
  {
    key: 'fastDebateModel',
    get title() { return tr('settings.multiPartyResearchAndAnalysis') },
    get subtitle() { return tr('settings.multipleRoundsOfOpinionDiscussions') },
  },
  {
    key: 'swarmAgentModel',
    get title() { return tr('settings.trendDeductionSimulation') },
    get subtitle() { return tr('settings.usedToSimulateMultiGroup') },
  },
  {
    key: 'reportModel',
    get title() { return tr('settings.summaryAndReview2') },
    get subtitle() { return tr('settings.usedToGenerateAnalysisSummaries') },
  },
]

export function ByokSection({
  settings,
  credentials,
  storageBackend,
  onToast,
}: ByokSectionProps) {
  const { t } = useI18n()
  
  const { byok, translation } = settings
  const dByok = DEFAULT_SETTINGS.byok
  const dTranslation = DEFAULT_SETTINGS.translation
  const deeplCred = credentials.deepl
  const [editingDeepLKey, setEditingDeepLKey] = useState(false)
  const [deeplKeyDraft, setDeeplKeyDraft] = useState('')
  const [deeplKeyError, setDeeplKeyError] = useState<string | null>(null)
  const [confirmClearDeepL, setConfirmClearDeepL] = useState(false)

  const [editingKeyProviderId, setEditingKeyProviderId] = useState<string | null>(null)
  const [keyDraft, setKeyDraft] = useState('')
  const [keyError, setKeyError] = useState<string | null>(null)
  const [savingKeyProviderId, setSavingKeyProviderId] = useState<string | null>(null)
  const [savingDeepLKey, setSavingDeepLKey] = useState(false)
  const [modelsDraftById, setModelsDraftById] = useState<Record<string, string>>({})
  const [baseUrlDraftById, setBaseUrlDraftById] = useState<Record<string, string>>({})
  const [baseUrlErrorById, setBaseUrlErrorById] = useState<Record<string, string>>({})
  const [confirmDeleteProviderId, setConfirmDeleteProviderId] = useState<string | null>(null)
  const [confirmClearKeyProviderId, setConfirmClearKeyProviderId] = useState<string | null>(null)
  const [probeBusyById, setProbeBusyById] = useState<Record<string, boolean>>({})
  const [probeStateById, setProbeStateById] = useState<
    Record<string, { ok: boolean; message: string }>
  >({})

  const [addingProvider, setAddingProvider] = useState(false)
  const [newName, setNewName] = useState('')
  const [newBaseUrl, setNewBaseUrl] = useState('')
  const [newModels, setNewModels] = useState('')
  const [newKind, setNewKind] = useState<'openai-compatible' | 'anthropic'>('openai-compatible')
  const [addError, setAddError] = useState<string | null>(null)

  const patchProvider = (id: string, patch: Partial<ModelProviderConfig>) => {
    updateSettings((prev) => ({
      ...prev,
      byok: {
        ...prev.byok,
        providers: prev.byok.providers.map((p) => (p.id === id ? { ...p, ...patch } : p)),
      },
    }))
  }

  const isProbeBusy = (id: string) => probeBusyById[id] === true

  const setProbeBusy = (id: string, busy: boolean) => {
    setProbeBusyById((prev) => {
      const next = { ...prev }
      if (busy) next[id] = true
      else delete next[id]
      return next
    })
  }

  const setProbeState = (id: string, ok: boolean, message: string) => {
    setProbeStateById((prev) => ({ ...prev, [id]: { ok, message } }))
  }

  const commitModelsDraft = (provider: ModelProviderConfig) => {
    const raw = modelsDraftById[provider.id]
    if (raw === undefined) return
    const parsed = parseModelListDraft(raw)
    setModelsDraftById((prev) => {
      const next = { ...prev }
      delete next[provider.id]
      return next
    })
    patchProvider(provider.id, {
      models: parsed.length > 0 ? parsed : provider.models.length > 0 ? provider.models : ['default-model'],
    })
  }

  const commitBaseUrlDraft = (provider: ModelProviderConfig) => {
    const raw = baseUrlDraftById[provider.id]
    if (raw === undefined) return
    const trimmed = raw.trim()
    if (!isValidHttpUrl(trimmed)) {
      setBaseUrlErrorById((prev) => ({
        ...prev,
        [provider.id]: t('settings.theInterfaceAddressMustStart'),
      }))
      return
    }
    setBaseUrlErrorById((prev) => {
      const next = { ...prev }
      delete next[provider.id]
      return next
    })
    setBaseUrlDraftById((prev) => {
      const next = { ...prev }
      delete next[provider.id]
      return next
    })
    if (trimmed !== provider.baseUrl) patchProvider(provider.id, { baseUrl: trimmed })
  }

  const deleteProvider = async (id: string) => {
    if (byok.providers.length <= 1) return
    try {
      await removeProviderCredential(id)
    } catch {
      setConfirmDeleteProviderId(null)
      onToast(t('settings.theLocalKeyFailedTo'))
      return
    }
    updateSettings((prev) => ({
      ...prev,
      byok: {
        ...prev.byok,
        providers: prev.byok.providers.filter((p) => p.id !== id),
      },
    }))
    setConfirmDeleteProviderId(null)
    onToast(t('settings.modelServiceConfigurationRemoved'))
  }

  const handleClearKey = async (providerId: string, providerName: string) => {
    try {
      await removeProviderCredential(providerId)
      onToast(t('settings.localKeyClearedFor', { providerName }))
    } catch (error) {
      onToast(t('settings.failedToClearKey', { providerName, v1: error instanceof Error ? error.message : t('settings.unknownError') }))
    } finally {
      setConfirmClearKeyProviderId(null)
    }
  }

  const handleSaveKey = async (providerId: string) => {
    if (savingKeyProviderId) return
    setKeyError(null)
    if (!keyDraft.trim()) {
      setKeyError(t('settings.pleasePasteTheApiKey'))
      return
    }
    setSavingKeyProviderId(providerId)
    try {
      const res = await setProviderCredential(providerId, keyDraft)
      if (!res.ok) {
        setKeyError(res.error ?? t('settings.saveFailed'))
        return
      }
      setKeyDraft('')
      setEditingKeyProviderId(null)
      onToast(
        storageBackend === 'electron-ipc'
          ? t('settings.apiKeysAreSavedWith')
          : t('settings.theApiKeyHasBeen'),
      )
    } catch (error) {
      setKeyError(error instanceof Error ? error.message : t('settings.saveFailed'))
    } finally {
      setSavingKeyProviderId(null)
    }
  }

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
          : t('settings.deeplKeySavedToCurrent'),
      )
    } catch (error) {
      setDeeplKeyError(error instanceof Error ? error.message : t('settings.saveFailed'))
    } finally {
      setSavingDeepLKey(false)
    }
  }

  const handleProbeOllama = async (provider: ModelProviderConfig) => {
    if (isProbeBusy(provider.id)) return
    const desktop = getPlatformAdapter().desktop
    if (!desktop?.probeOllama) {
      setProbeState(
        provider.id,
        false,
        t('settings.itIsCurrentlyInBrowser'),
      )
      return
    }
    setProbeBusy(provider.id, true)
    try {
      const res = await desktop.probeOllama(provider.baseUrl)
      if (!res.ok) {
        setProbeState(
          provider.id,
          false,
          t('settings.pleaseConfirmThatTheService', { v0: res.error ?? t('settings.nativeOllamaNotDetected') }),
        )
        return
      }
      if (res.models.length === 0) {
        setProbeState(
          provider.id,
          true,
          t('settings.nativeOllamaIsConnectedMs', { latencyMs: res.latencyMs }),
        )
        return
      }
      const merged = Array.from(new Set([...res.models, ...provider.models]))
      setModelsDraftById((prev) => {
        const next = { ...prev }
        delete next[provider.id]
        return next
      })
      patchProvider(provider.id, { models: merged })
      setProbeState(
        provider.id,
        true,
        t('settings.detectionSuccessfulMsLocalModels', { latencyMs: res.latencyMs, length: res.models.length }),
      )
      onToast(t('settings.ollamaDetectedAvailableModels', { length: res.models.length }))
    } catch (error) {
      setProbeState(
        provider.id,
        false,
        t('settings.probingNativeOllamaFailed', { v0: error instanceof Error ? error.message : t('settings.unknownError') }),
      )
    } finally {
      setProbeBusy(provider.id, false)
    }
  }

  const handleProbeCloudModels = async (provider: ModelProviderConfig) => {
    if (isProbeBusy(provider.id)) return
    const desktop = getPlatformAdapter().desktop
    if (!desktop?.probeProviderModels) {
      setProbeState(
        provider.id,
        false,
        t('settings.subjectToCrossDomainAnd'),
      )
      return
    }
    setProbeBusy(provider.id, true)
    try {
      const res = await desktop.probeProviderModels({
        providerId: provider.id,
        kind: provider.kind === 'anthropic' ? 'anthropic' : 'openai-compatible',
        baseUrl: provider.baseUrl,
      })
      if (!res.ok) {
        setProbeState(provider.id, false, res.error ?? t('settings.failedToPullPleaseCheck'))
        return
      }
      const merged = Array.from(new Set([...res.models, ...provider.models]))
      setModelsDraftById((prev) => {
        const next = { ...prev }
        delete next[provider.id]
        return next
      })
      patchProvider(provider.id, { models: merged })
      setProbeState(provider.id, true, t('settings.pullSuccessfulMsModelsSynchronized', { latencyMs: res.latencyMs, length: res.models.length }))
      onToast(t('settings.modelsSyncedFrom', { name: provider.name, length: res.models.length }))
    } catch (error) {
      setProbeState(
        provider.id,
        false,
        t('settings.failedToPullModel', { v0: error instanceof Error ? error.message : t('settings.unknownError') }),
      )
    } finally {
      setProbeBusy(provider.id, false)
    }
  }

  const handleAddProvider = () => {
    setAddError(null)
    const name = newName.trim()
    const baseUrl = newBaseUrl.trim()
    const models = parseModelListDraft(newModels)
    if (!name) {
      setAddError(t('settings.pleaseFillInTheService'))
      return
    }
    try {
      const u = new URL(baseUrl)
      if (u.protocol !== 'http:' && u.protocol !== 'https:') {
        setAddError(t('settings.interfaceAddressMustStartWith'))
        return
      }
    } catch {
      setAddError(t('settings.pleaseEnterAValidInterface'))
      return
    }
    const id = `custom-${Date.now()}`
    updateSettings((prev) => ({
      ...prev,
      byok: {
        ...prev.byok,
        providers: [
          ...prev.byok.providers,
          {
            id,
            name,
            kind: newKind,
            baseUrl,
            models: models.length > 0 ? models : ['gpt-6-luna'],
            enabled: true,
          },
        ],
      },
    }))
    setNewName('')
    setNewBaseUrl('')
    setNewModels('')
    setNewKind('openai-compatible')
    setAddingProvider(false)
    onToast(t('settings.added', { name }))
  }

  return (
    <div className="space-y-7">
      <div className="gn-caption flex items-start gap-2.5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-4 py-3 leading-[1.6] text-[var(--ink-muted)]">
        <ShieldCheck size={16} className="mt-0.5 shrink-0 text-[var(--pine)]" />
        <div>
          <strong className="font-semibold text-[var(--ink)]">{t('settings.theKeyIsOnlySaved')}</strong>
          {storageBackend === 'electron-ipc'
            ? t('settings.apiKeysAreStoredEncrypted')
            : t('settings.currentlyInBrowserPreviewMode')}
        </div>
      </div>

      <section aria-label={t('settings.modelServiceList')}>
        <div className="flex items-center justify-between border-b border-[var(--rule-strong)] pb-2">
          <h2 className="gn-caption font-semibold text-[var(--ink-muted)]">{t('settings.modelServiceList2')}{byok.providers.length})
          </h2>
          <EditorialButton
            variant="secondary"
            size="sm"
            icon={<Plus size={13} />}
            onClick={() => {
              setAddError(null)
              setAddingProvider((v) => !v)
            }}
            className="text-[var(--accent)]"
          >{t('settings.addModelService')}</EditorialButton>
        </div>

        {addingProvider && (
          <div className="mt-3 space-y-2.5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] p-4">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <input
                type="text"
                aria-label={t('settings.newModelServiceName')}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={t('settings.nameEGSiliconFlow')}
                className="gn-input gn-caption h-8"
              />
              <input
                type="url"
                aria-label={t('settings.newModelServiceInterfaceAddress')}
                value={newBaseUrl}
                onChange={(e) => setNewBaseUrl(e.target.value)}
                placeholder="https://api.example.com/v1"
                className="gn-input gn-meta h-8 font-mono"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="gn-meta flex items-center gap-1.5 text-[var(--ink-subtle)]">{t('settings.protocol')}<select
                  aria-label={t('settings.newModelServiceAgreement')}
                  value={newKind}
                  onChange={(e) => setNewKind(e.target.value as 'openai-compatible' | 'anthropic')}
                  className="gn-input gn-meta h-8 cursor-pointer"
                >
                  <option value="openai-compatible">{t('settings.openaiCompatible')}</option>
                  <option value="anthropic">{t('settings.claudeNative')}</option>
                </select>
              </label>
              <input
                type="text"
                aria-label={t('settings.modelList')}
                value={newModels}
                onChange={(e) => setNewModels(e.target.value)}
                placeholder={t('settings.availableModelIdsSeparatedBy')}
                className="gn-input gn-meta h-8 min-w-[240px] flex-1 font-mono"
              />
              <EditorialButton variant="primary" size="sm" onClick={handleAddProvider}>{t('settings.confirmToAdd')}</EditorialButton>
              <EditorialButton
                variant="secondary"
                size="sm"
                onClick={() => setAddingProvider(false)}
              >{t('common.cancel')}</EditorialButton>
            </div>
            {addError && (
              <div role="alert" className="gn-meta text-[var(--vermilion)]">
                {addError}
              </div>
            )}
          </div>
        )}

        <div className="divide-y divide-[var(--rule)]">
          {byok.providers.map((provider) => {
            const cred = credentials[provider.id]
            const isEditingKey = editingKeyProviderId === provider.id
            const isConfirmingDelete = confirmDeleteProviderId === provider.id
            const isConfirmingClearKey = confirmClearKeyProviderId === provider.id
            const probeState = probeStateById[provider.id]
            const modelDraftValue = modelsDraftById[provider.id] ?? provider.models.join(', ')
            const baseUrlDraftValue = baseUrlDraftById[provider.id] ?? provider.baseUrl
            const baseUrlError = baseUrlErrorById[provider.id]

            return (
              <div key={provider.id} className="space-y-3 overflow-visible py-4">
                <div className="flex flex-wrap items-center justify-between gap-3 overflow-visible">
                  <div className="flex items-center gap-2.5">
                    <span className="gn-ui font-semibold text-[var(--ink)]">
                      {provider.name}
                    </span>
                    <span className="gn-meta rounded-full border border-[var(--rule)] bg-[var(--surface-subtle)] px-2.5 py-0.5 font-medium text-[var(--ink-muted)]">
                      {provider.kind === 'ollama'
                        ? t('settings.nativeOllama')
                        : provider.kind === 'anthropic'
                          ? t('settings.claudeNative')
                          : t('settings.openaiCompatible')}
                    </span>
                    {provider.kind !== 'ollama' && (
                      <span
                        className={cn(
                          'gn-meta font-medium tabular-nums',
                          cred?.configured ? 'text-[var(--pine)]' : 'text-[var(--ink-subtle)]',
                        )}
                      >
                        {cred?.configured
                          ? t('settings.configured2', { masked: cred.masked, v1: cred.storage === 'session-only' ? t('settings.sessionOnly') : t('settings.encrypted') })
                          : t('settings.noKeyConfigured')}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2.5 overflow-visible">
                    {byok.providers.length > 1 && (
                      isConfirmingDelete ? (
                        <div className="flex items-center gap-1.5">
                          <span className="gn-meta text-[var(--vermilion)]">
                            {cred?.configured ? t('settings.removeAlongWithTheKey') : t('settings.confirmRemoval')}
                          </span>
                          <EditorialButton
                            variant="danger"
                            size="sm"
                            onClick={() => void deleteProvider(provider.id)}
                          >{t('settings.confirmRemoval2')}</EditorialButton>
                          <EditorialButton
                            variant="ghost"
                            size="sm"
                            onClick={() => setConfirmDeleteProviderId(null)}
                          >{t('common.cancel')}</EditorialButton>
                        </div>
                      ) : (
                        <EditorialButton
                          variant="ghost"
                          size="sm"
                          aria-label={t('settings.remove', { name: provider.name })}
                          icon={<Trash2 size={13} />}
                          onClick={() => setConfirmDeleteProviderId(provider.id)}
                          className="hover:bg-[var(--vermilion-soft)] hover:text-[var(--vermilion)]"
                        >{t('settings.remove2')}</EditorialButton>
                      )
                    )}
                    <EditorialToggle
                      ariaLabel={t('settings.enable2', { name: provider.name })}
                      checked={provider.enabled}
                      onChange={(enabled) => patchProvider(provider.id, { enabled })}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label htmlFor={`provider-url-${provider.id}`} className="gn-meta block text-[var(--ink-subtle)]">{t('settings.interfaceAddressOutOfFocus')}</label>
                    <input
                      id={`provider-url-${provider.id}`}
                      type="url"
                      aria-label={t('settings.interfaceAddress', { name: provider.name })}
                      aria-invalid={baseUrlError ? true : undefined}
                      value={baseUrlDraftValue}
                      onChange={(e) => {
                        const value = e.target.value
                        setBaseUrlDraftById((prev) => ({ ...prev, [provider.id]: value }))
                        if (baseUrlError) {
                          setBaseUrlErrorById((prev) => {
                            const next = { ...prev }
                            delete next[provider.id]
                            return next
                          })
                        }
                      }}
                      onBlur={() => commitBaseUrlDraft(provider)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          commitBaseUrlDraft(provider)
                          e.currentTarget.blur()
                        }
                      }}
                      className="gn-input gn-meta mt-1 h-8 w-full font-mono"
                    />
                    {baseUrlError && (
                      <div role="alert" className="gn-meta mt-1 text-[var(--vermilion)]">
                        {baseUrlError}
                      </div>
                    )}
                  </div>
                  <div>
                    <label htmlFor={`provider-models-${provider.id}`} className="gn-meta block text-[var(--ink-subtle)]">{t('settings.availableModelsSeparatedByEnglish')}</label>
                    <input
                      id={`provider-models-${provider.id}`}
                      type="text"
                      aria-label={t('settings.modelList2', { name: provider.name })}
                      value={modelDraftValue}
                      onChange={(e) =>
                        setModelsDraftById((prev) => ({
                          ...prev,
                          [provider.id]: e.target.value,
                        }))
                      }
                      onBlur={() => commitModelsDraft(provider)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          commitModelsDraft(provider)
                          e.currentTarget.blur()
                        }
                      }}
                      className="gn-input gn-meta mt-1 h-8 w-full font-mono"
                    />
                  </div>
                </div>

                {provider.kind !== 'ollama' ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <EditorialButton
                        variant="secondary"
                        size="sm"
                        icon={<KeyRound size={13} />}
                        onClick={() => {
                          setKeyError(null)
                          setKeyDraft('')
                          setConfirmClearKeyProviderId(null)
                          setEditingKeyProviderId(isEditingKey ? null : provider.id)
                        }}
                      >
                        {cred?.configured ? t('settings.changeApiKey') : t('settings.configureApiKey')}
                      </EditorialButton>

                      {cred?.configured && (
                        isConfirmingClearKey ? (
                          <div className="flex items-center gap-1.5">
                            <span className="gn-meta text-[var(--vermilion)]">{t('settings.clearSavedKeys')}</span>
                            <EditorialButton
                              variant="danger"
                              size="sm"
                              onClick={() => void handleClearKey(provider.id, provider.name)}
                            >{t('settings.confirmClear')}</EditorialButton>
                            <EditorialButton
                              variant="ghost"
                              size="sm"
                              onClick={() => setConfirmClearKeyProviderId(null)}
                            >{t('common.cancel')}</EditorialButton>
                          </div>
                        ) : (
                          <EditorialButton
                            variant="danger"
                            size="sm"
                            onClick={() => setConfirmClearKeyProviderId(provider.id)}
                          >{t('settings.clearKey')}</EditorialButton>
                        )
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <EditorialButton
                        variant="secondary"
                        size="sm"
                        disabled={isProbeBusy(provider.id)}
                        icon={<Radar size={13} />}
                        onClick={() => void handleProbeCloudModels(provider)}
                      >
                        {isProbeBusy(provider.id) ? t('settings.retrieving') : t('settings.pullAvailableModels')}
                      </EditorialButton>
                      {probeState && (
                        <span
                          className={cn(
                            'gn-meta rounded-full px-2.5 py-0.5 font-medium',
                            probeState.ok
                              ? 'bg-[var(--pine-soft)] text-[var(--pine)]'
                              : 'bg-[var(--vermilion-soft)] text-[var(--vermilion)]',
                          )}
                        >
                          {probeState.message}
                        </span>
                      )}
                    </div>

                    {isEditingKey && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <input
                          type="password"
                          aria-label={t('settings.apiKey', { name: provider.name })}
                          value={keyDraft}
                          onChange={(e) => setKeyDraft(e.target.value)}
                          placeholder={t('settings.pasteTheSkKeyOnly')}
                          autoComplete="off"
                          className="gn-input gn-meta h-8 min-w-[240px] flex-1 border-[var(--accent)] font-mono"
                        />
                        <EditorialButton
                          variant="primary"
                          size="sm"
                          disabled={savingKeyProviderId === provider.id}
                          onClick={() => void handleSaveKey(provider.id)}
                        >
                          {savingKeyProviderId === provider.id ? t('settings.saving') : t('settings.encryptedSave')}
                        </EditorialButton>
                        <EditorialButton
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setEditingKeyProviderId(null)
                            setKeyDraft('')
                            setKeyError(null)
                          }}
                        >{t('common.cancel')}</EditorialButton>
                        {keyError && (
                          <div role="alert" className="gn-meta w-full text-[var(--vermilion)]">
                            {keyError}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-3">
                    <EditorialButton
                      variant="secondary"
                      size="sm"
                      disabled={isProbeBusy(provider.id)}
                      icon={<Radar size={13} />}
                      onClick={() => void handleProbeOllama(provider)}
                    >
                      {isProbeBusy(provider.id) ? t('settings.detecting') : t('settings.probingNativeModels')}
                    </EditorialButton>
                    {probeState && (
                      <span
                        className={cn(
                          'gn-meta rounded-full px-2.5 py-0.5 font-medium',
                          probeState.ok
                            ? 'bg-[var(--pine-soft)] text-[var(--pine)]'
                            : 'bg-[var(--vermilion-soft)] text-[var(--vermilion)]',
                        )}
                      >
                        {probeState.message}
                      </span>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </section>

      <section aria-label={t('settings.modelSettingsForEachLink')}>
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.modelSettingsForEachLink')}</h2>

        <div>
          {SLOT_META.map((slot) => {
            const current = byok.slots[slot.key]
            const def = dByok.slots[slot.key]
            const activeProvider =
              byok.providers.find((p) => p.id === current.providerId) ?? byok.providers[0]
            const isModified =
              current.providerId !== def.providerId || current.model !== def.model

            return (
              <SettingRow
                key={slot.key}
                label={slot.title}
                description={slot.subtitle}
                modified={isModified}
                onReset={() =>
                  updateSettings((prev) => ({
                    ...prev,
                    byok: {
                      ...prev.byok,
                      slots: { ...prev.byok.slots, [slot.key]: def },
                    },
                  }))
                }
              >
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label={t('settings.services', { title: slot.title })}
                    value={activeProvider.id}
                    onChange={(ev) => {
                      const nextProv =
                        byok.providers.find((p) => p.id === ev.target.value) ?? byok.providers[0]
                      updateSettings((prev) => ({
                        ...prev,
                        byok: {
                          ...prev.byok,
                          slots: {
                            ...prev.byok.slots,
                            [slot.key]: {
                              providerId: nextProv.id,
                              model: nextProv.models[0] ?? 'default-model',
                            },
                          },
                        },
                      }))
                    }}
                    className="gn-input gn-caption h-8 cursor-pointer font-medium"
                  >
                    {byok.providers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label={t('settings.model', { title: slot.title })}
                    value={current.model}
                    onChange={(ev) =>
                      updateSettings((prev) => ({
                        ...prev,
                        byok: {
                          ...prev.byok,
                          slots: {
                            ...prev.byok.slots,
                            [slot.key]: {
                              providerId: activeProvider.id,
                              model: ev.target.value,
                            },
                          },
                        },
                      }))
                    }
                    className="gn-input gn-meta h-8 min-w-[160px] cursor-pointer font-mono"
                  >
                    {activeProvider.models.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </SettingRow>
            )
          })}
        </div>
      </section>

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
                  icon={<KeyRound size={13} />}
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
                            .then(() => onToast(t('settings.deeplLocalKeyCleared')))
                            .catch((error: unknown) =>
                              onToast(
                                t('settings.failedToClearDeeplKey', { v0: error instanceof Error ? error.message : t('settings.unknownError') }),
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

      <ModelBudgets byok={byok} />
    </div>
  )
}
