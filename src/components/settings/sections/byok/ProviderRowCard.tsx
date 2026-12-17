import { KeyRound, Radar, Trash2 } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { cn } from '@/lib/utils'
import type { ModelProviderConfig } from '@/settings/schema'
import type { CredentialSummaryView } from '@/settings/store'
import { EditorialToggle } from '../../controls/EditorialToggle'
import type { ProviderListController } from './useProviderListController'

export function ProviderRowCard({
  provider,
  cred,
  c,
}: {
  provider: ModelProviderConfig
  cred?: CredentialSummaryView
  c: ProviderListController
}) {
  const {
    t,
    byok,
    editingKeyProviderId,
    confirmDeleteProviderId,
    confirmClearKeyProviderId,
    probeStateById,
    modelsDraftById,
    baseUrlDraftById,
    baseUrlErrorById,
    patchProvider,
    deleteProvider,
    setConfirmDeleteProviderId,
    setBaseUrlDraftById,
    setBaseUrlErrorById,
    commitBaseUrlDraft,
    setModelsDraftById,
    commitModelsDraft,
    setKeyError,
    setKeyDraft,
    setConfirmClearKeyProviderId,
    setEditingKeyProviderId,
    keyDraft,
    keyError,
    savingKeyProviderId,
    handleClearKey,
    handleProbeCloudModels,
    handleProbeOllama,
    handleSaveKey,
    isProbeBusy,
  } = c
  const isEditingKey = editingKeyProviderId === provider.id
  const isConfirmingDelete = confirmDeleteProviderId === provider.id
  const isConfirmingClearKey = confirmClearKeyProviderId === provider.id
  const probeState = probeStateById[provider.id]
  const modelDraftValue = modelsDraftById[provider.id] ?? provider.models.join(', ')
  const baseUrlDraftValue = baseUrlDraftById[provider.id] ?? provider.baseUrl
  const baseUrlError = baseUrlErrorById[provider.id]

  return (
    <div className="space-y-3 overflow-visible py-4">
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
}
