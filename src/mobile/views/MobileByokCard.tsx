import { useEffect, useRef, useState } from 'react'
import { KeyRound, RefreshCw, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { testMobileByokProvider } from '@/mobile/engine'
import { byokApiKeyVaultKey, createMobileVault } from '@/mobile/native/vault-bridge'
import { canEditMobileByokTarget } from '@/mobile/native/webdav-target-policy'
import type { MobileRepository, MobileSettings } from '@/mobile/storage'
import type { MobileTranslateFn } from './time-format'

const PROVIDER_KINDS = ['openai-compatible', 'anthropic', 'ollama'] as const

const KIND_LABEL_KEY: Record<(typeof PROVIDER_KINDS)[number], Parameters<MobileTranslateFn>[0]> = {
  'openai-compatible': 'mobile.a3.settings.byokKinds.openai',
  anthropic: 'mobile.a3.settings.byokKinds.anthropic',
  ollama: 'mobile.a3.settings.byokKinds.ollama',
}

interface MobileByokCardProps {
  repo: MobileRepository | null
  settings: MobileSettings
  t: MobileTranslateFn
  onUpdateSettings: (patch: Partial<MobileSettings>) => Promise<void>
  onShowToast: (msg: string) => void
}

/**
 * Stage A4 W1 — strictly optional BYOK AI card. Keys live ONLY in the hardware vault
 * (`byok-api-key:<providerId>`); adds connectivity test, clear-key, Ollama LAN HTTPS
 * opt-in and copilot/comment token budgets. Free capabilities never require it.
 */
export function MobileByokCard({ repo, settings, t, onUpdateSettings, onShowToast }: MobileByokCardProps) {
  const [apiKey, setApiKey] = useState('')
  const [keySaved, setKeySaved] = useState(false)
  const [testing, setTesting] = useState(false)
  const providerEdits = useRef<Promise<void>>(Promise.resolve())
  const activeProviderId = settings.byokActiveProviderId ?? settings.byokProviders[0]?.id ?? ''
  const activeProvider = settings.byokProviders.find((p) => p.id === activeProviderId)

  useEffect(() => {
    let current = true
    if (!activeProviderId) {
      setKeySaved(false)
      return
    }
    setKeySaved(true)
    void createMobileVault()
      .hasSecret(byokApiKeyVaultKey(activeProviderId))
      .then((stored) => { if (current) setKeySaved(stored) })
      .catch(() => { if (current) setKeySaved(true) })
    return () => { current = false }
  }, [activeProviderId])

  const enqueueProviderEdit = (edit: () => Promise<void>): Promise<void> => {
    const next = providerEdits.current.then(edit)
    providerEdits.current = next.catch(() => {})
    return next
  }

  const saveKey = async () => {
    if (!activeProviderId || !apiKey.trim()) return
    await enqueueProviderEdit(async () => {
      const saved = (await repo?.getSettings())?.byokProviders.find((provider) => provider.id === activeProviderId)
      if (!saved || !activeProvider || saved.kind !== activeProvider.kind ||
          saved.baseUrl.trim() !== activeProvider.baseUrl.trim()) {
        onShowToast(t('mobile.a3.settings.byokClearKeyBeforeTargetChange'))
        return
      }
      await createMobileVault().setSecret(byokApiKeyVaultKey(activeProviderId), apiKey.trim())
      setApiKey('')
      setKeySaved(true)
      onShowToast(t('mobile.a3.settings.byokKeySaved'))
    })
  }

  const clearKey = async () => {
    if (!activeProviderId) return
    await enqueueProviderEdit(async () => {
      await createMobileVault().deleteSecret(byokApiKeyVaultKey(activeProviderId))
      setKeySaved(false)
      onShowToast(t('mobile.a3.settings.byokKeyCleared'))
    })
  }

  const runTest = async () => {
    if (!repo || testing) return
    setTesting(true)
    try {
      const res = await testMobileByokProvider(repo)
      onShowToast(res.ok ? t('mobile.a3.settings.byokTestOk') : t('mobile.a3.settings.byokTestFail'))
    } finally {
      setTesting(false)
    }
  }

  const updateProvider = (patch: Partial<NonNullable<typeof activeProvider>>) => {
    if (!activeProvider) return
    const providerId = activeProvider.id
    void enqueueProviderEdit(async () => {
      const current = repo ? await repo.getSettings() : settings
      const next = [...current.byokProviders]
      const idx = next.findIndex((p) => p.id === providerId)
      if (idx < 0) return
      const provider = next[idx]
      if (!await canEditMobileByokTarget(provider, patch.baseUrl)) {
        onShowToast(t('mobile.a3.settings.byokClearKeyBeforeTargetChange'))
        return
      }
      next[idx] = { ...provider, ...patch }
      await onUpdateSettings({ byokProviders: next })
    })
  }

  const clampBudget = (value: number, fallback: number) =>
    Number.isFinite(value) ? Math.min(32000, Math.max(512, Math.round(value))) : fallback

  return (
    <div className="gn-mobile-card space-y-3 p-4" data-testid="mobile-byok-card">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{t('mobile.a3.settings.byok')}</h2>
        <button
          type="button"
          role="switch"
          aria-checked={settings.byokEnabled}
          onClick={() => void onUpdateSettings({ byokEnabled: !settings.byokEnabled })}
          className={cn(
            'gn-mobile-touch shrink-0 rounded-full border px-3.5 text-xs font-medium',
            settings.byokEnabled
              ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
              : 'border-[var(--rule-strong)] bg-[var(--canvas)] text-[var(--ink)]',
          )}
        >
          {settings.byokEnabled ? t('mobile.a3.common.on') : t('mobile.a3.common.off')}
        </button>
      </div>
      <p className="text-xs text-[var(--muted)]">{t('mobile.a3.settings.byokHint')}</p>

      {settings.byokEnabled ? (
        <div className="space-y-2.5 border-t border-[var(--rule)] pt-3">
          <div className="grid grid-cols-3 gap-1.5">
            {PROVIDER_KINDS.map((kind) => {
              const existing = settings.byokProviders.find((p) => p.kind === kind)
              return (
                <button
                  key={kind}
                  type="button"
                  onClick={() => {
                    if (existing) {
                      void onUpdateSettings({ byokActiveProviderId: existing.id })
                    } else {
                      const id = `${kind}-${Date.now().toString(36)}`
                      void onUpdateSettings({
                        byokProviders: [
                          ...settings.byokProviders,
                          {
                            id,
                            kind,
                            label: kind,
                            baseUrl: kind === 'ollama' ? 'https://ollama.example.com' : '',
                            model: '',
                            allowLanSelfHosted: false,
                          },
                        ],
                        byokActiveProviderId: id,
                      })
                    }
                  }}
                  className={cn(
                    'gn-mobile-touch rounded-lg border text-xs font-medium',
                    activeProvider?.kind === kind
                      ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                      : 'border-[var(--rule)] bg-[var(--canvas)] text-[var(--ink)]',
                  )}
                >
                  {t(KIND_LABEL_KEY[kind])}
                </button>
              )
            })}
          </div>

          {activeProvider ? (
            <>
              <label className="block space-y-1">
                <span className="text-xs text-[var(--muted)]">{t('mobile.a3.settings.byokBaseUrl')}</span>
                <input
                  type="url"
                  value={activeProvider.baseUrl}
                  readOnly={keySaved && activeProvider.kind !== 'ollama'}
                  onChange={(e) => updateProvider({ baseUrl: e.target.value })}
                  placeholder="https://api.example.com"
                  className="gn-mobile-touch w-full rounded-lg border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 text-sm"
                  data-testid="byok-base-url"
                />
                {keySaved && activeProvider.kind !== 'ollama' && (
                  <span className="block text-xs text-[var(--muted)]">
                    {t('mobile.a3.settings.byokClearKeyBeforeTargetChange')}
                  </span>
                )}
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-[var(--muted)]">{t('mobile.a3.settings.byokModel')}</span>
                <input
                  type="text"
                  value={activeProvider.model}
                  onChange={(e) => updateProvider({ model: e.target.value })}
                  placeholder="gpt-4o-mini"
                  className="gn-mobile-touch w-full rounded-lg border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 text-sm"
                  data-testid="byok-model"
                />
              </label>

              {activeProvider.kind === 'ollama' ? (
                <button
                  type="button"
                  role="switch"
                  aria-checked={activeProvider.allowLanSelfHosted === true}
                  onClick={() => updateProvider({ allowLanSelfHosted: !(activeProvider.allowLanSelfHosted === true) })}
                  className="gn-mobile-touch flex w-full items-center justify-between rounded-lg border border-[var(--rule)] px-3 py-2 text-xs text-[var(--ink)]"
                  data-testid="byok-ollama-lan"
                >
                  <span>{t('mobile.a3.settings.byokOllamaLan')}</span>
                  <span className="font-semibold">
                    {activeProvider.allowLanSelfHosted ? t('mobile.a3.common.on') : t('mobile.a3.common.off')}
                  </span>
                </button>
              ) : (
                <div className="space-y-1">
                  <span className="text-xs text-[var(--muted)]">{t('mobile.a3.settings.byokApiKey')}</span>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      value={apiKey}
                      onChange={(e) => setApiKey(e.target.value)}
                      aria-label={t('mobile.a3.settings.byokApiKey')}
                      className="gn-mobile-touch min-w-0 flex-1 rounded-lg border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 text-sm"
                      data-testid="byok-api-key"
                    />
                    <button
                      type="button"
                      disabled={!apiKey.trim()}
                      onClick={() => void saveKey()}
                      className="gn-mobile-touch inline-flex items-center justify-center rounded-lg border border-[var(--rule-strong)] px-3 disabled:opacity-50"
                      aria-label={t('mobile.a3.settings.byokApiKey')}
                    >
                      <KeyRound className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    {keySaved ? (
                      <p className="text-xs font-medium text-[var(--muted)]">
                        {t('mobile.a3.settings.byokKeySaved')}
                      </p>
                    ) : null}
                    <button
                      type="button"
                      disabled={!keySaved}
                      onClick={() => void clearKey()}
                      className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule-strong)] px-3 text-xs font-medium text-[var(--ink)] disabled:opacity-40"
                      data-testid="byok-clear-key"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {t('mobile.a3.settings.byokClearKey')}
                    </button>
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={testing}
                onClick={() => void runTest()}
                className="gn-mobile-capsule gap-1.5"
                data-testid="byok-test-btn"
              >
                <RefreshCw className={cn('h-3.5 w-3.5', testing && 'animate-spin')} />
                {t('mobile.a3.settings.byokTest')}
              </button>
            </>
          ) : null}

          <div className="space-y-2 border-t border-[var(--rule)] pt-2">
            <label className="block space-y-1">
              <span className="text-xs text-[var(--muted)]">
                {t('mobile.a3.settings.byokCopilotBudget')} · {settings.byokCopilotTokenBudget}
              </span>
              <input
                type="range"
                min={512}
                max={16000}
                step={256}
                value={settings.byokCopilotTokenBudget}
                onChange={(e) =>
                  void onUpdateSettings({
                    byokCopilotTokenBudget: clampBudget(Number(e.target.value), settings.byokCopilotTokenBudget),
                  })
                }
                className="gn-mobile-touch w-full"
                data-testid="byok-copilot-budget"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-[var(--muted)]">
                {t('mobile.a3.settings.byokCommentBudget')} · {settings.byokCommentTokenBudget}
              </span>
              <input
                type="range"
                min={512}
                max={12000}
                step={256}
                value={settings.byokCommentTokenBudget}
                onChange={(e) =>
                  void onUpdateSettings({
                    byokCommentTokenBudget: clampBudget(Number(e.target.value), settings.byokCommentTokenBudget),
                  })
                }
                className="gn-mobile-touch w-full"
                data-testid="byok-comment-budget"
              />
            </label>
          </div>
        </div>
      ) : null}
    </div>
  )
}
