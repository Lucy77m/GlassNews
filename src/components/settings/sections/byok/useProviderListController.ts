import { useUnsavedGuard } from '@/lib/unsaved-guard'
import { useState } from 'react'
import type { ToastFn } from '@/lib/toast-store'
import { parseModelListDraft } from '@/lib/byok-helpers'
import { getPlatformAdapter, type PlatformStorageBackend } from '@/platform'
import { isValidHttpUrl } from '@/settings/defaults'
import type { ModelProviderConfig, DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import {
  removeProviderCredential,
  setProviderCredential,
  updateSettings,
} from '@/settings/store'
import { useI18n } from '@/i18n/useI18n'

export function useProviderListController({
  settings,
  storageBackend,
  onToast,
}: {
  settings: SettingsV1
  storageBackend: PlatformStorageBackend
  onToast: ToastFn
}) {
  const { t } = useI18n()
  const { byok } = settings
  const [editingKeyProviderId, setEditingKeyProviderId] = useState<string | null>(null)
  const [keyDraft, setKeyDraft] = useState('')
  const [keyError, setKeyError] = useState<string | null>(null)
  const [savingKeyProviderId, setSavingKeyProviderId] = useState<string | null>(null)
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
  useUnsavedGuard(t('settings.addModelService'), addingProvider && Boolean(newName || newBaseUrl || newModels))
  useUnsavedGuard(t('settings.configureApiKey'), keyDraft !== '')
  const [addErrors, setAddErrors] = useState<{ name?: string; baseUrl?: string }>({})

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
      onToast(t('settings.theLocalKeyFailedTo'), 'error')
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
    onToast(t('settings.modelServiceConfigurationRemoved'), 'success')
  }

  const handleClearKey = async (providerId: string, providerName: string) => {
    try {
      await removeProviderCredential(providerId)
      onToast(t('settings.localKeyClearedFor', { providerName }), 'success')
    } catch (error) {
      onToast(t('settings.failedToClearKey', { providerName, v1: error instanceof Error ? error.message : t('settings.unknownError') }), 'error')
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
          : t('settings.theApiKeyHasBeen'), 'success',
      )
    } catch (error) {
      setKeyError(error instanceof Error ? error.message : t('settings.saveFailed'))
    } finally {
      setSavingKeyProviderId(null)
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
      onToast(t('settings.ollamaDetectedAvailableModels', { length: res.models.length }), 'success')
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
      onToast(t('settings.modelsSyncedFrom', { name: provider.name, length: res.models.length }), 'success')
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

  const interfaceAddressError = (value: string) => {
    try {
      return ['http:', 'https:'].includes(new URL(value).protocol) ? undefined : t('settings.interfaceAddressMustStartWith')
    } catch {
      return t('settings.pleaseEnterAValidInterface')
    }
  }

  const handleAddProvider = () => {
    const name = newName.trim()
    const baseUrl = newBaseUrl.trim()
    const models = parseModelListDraft(newModels)
    const errors = { name: name ? undefined : t('settings.pleaseFillInTheService'), baseUrl: interfaceAddressError(baseUrl) }
    setAddErrors(errors)
    if (errors.name || errors.baseUrl) return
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
    onToast(t('settings.added', { name }), 'success')
  }

  return {
    t,
    byok,
    editingKeyProviderId,
    setEditingKeyProviderId,
    keyDraft,
    setKeyDraft,
    keyError,
    setKeyError,
    savingKeyProviderId,
    modelsDraftById,
    setModelsDraftById,
    baseUrlDraftById,
    setBaseUrlDraftById,
    baseUrlErrorById,
    setBaseUrlErrorById,
    confirmDeleteProviderId,
    setConfirmDeleteProviderId,
    confirmClearKeyProviderId,
    setConfirmClearKeyProviderId,
    probeBusyById,
    probeStateById,
    addingProvider,
    setAddingProvider,
    newName,
    setNewName,
    newBaseUrl,
    setNewBaseUrl,
    newModels,
    setNewModels,
    newKind,
    setNewKind,
    addErrors,
    setAddErrors,
    patchProvider,
    isProbeBusy,
    commitModelsDraft,
    commitBaseUrlDraft,
    deleteProvider,
    handleClearKey,
    handleSaveKey,
    handleProbeOllama,
    handleProbeCloudModels,
    handleAddProvider,
  }
}

export type ProviderListController = ReturnType<typeof useProviderListController>
