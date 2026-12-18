import { useEffect, useState } from 'react'
import { KeyRound } from 'lucide-react'
import { cn } from '@/lib/utils'
import { byokApiKeyVaultKey, createMobileVault } from '@/mobile/native/vault-bridge'
import type { MobileRepository, MobileSettings } from '@/mobile/storage'
import type { MobileTranslateFn } from './time-format'

const PROVIDER_KINDS = ['openai-compatible', 'anthropic', 'ollama'] as const

interface MobileByokCardProps {
  repo: MobileRepository | null
  settings: MobileSettings
  t: MobileTranslateFn
  onUpdateSettings: (patch: Partial<MobileSettings>) => Promise<void>
  onShowToast: (msg: string) => void
}

/**
 * Stage A3 D2 — strictly optional BYOK AI card. The API key is stored ONLY in the
 * hardware-backed vault (`byok-api-key:<providerId>`), never in settings/SQLite/backup.
 * BYOK is fully optional — every free capability works without it.
 */
export function MobileByokCard({ repo, settings, t, onUpdateSettings, onShowToast }: MobileByokCardProps) {
  const [apiKey, setApiKey] = useState('')
  const [keySaved, setKeySaved] = useState(false)
  const activeProviderId = settings.byokActiveProviderId ?? settings.byokProviders[0]?.id ?? ''
  const activeProvider = settings.byokProviders.find((p) => p.id === activeProviderId)

  useEffect(() => {
    if (!activeProviderId) return
    void createMobileVault()
      .hasSecret(byokApiKeyVaultKey(activeProviderId))
      .then(setKeySaved)
      .catch(() => setKeySaved(false))
  }, [activeProviderId])

  const saveKey = async () => {
    if (!activeProviderId || !apiKey.trim()) return
    await createMobileVault().setSecret(byokApiKeyVaultKey(activeProviderId), apiKey.trim())
    setApiKey('')
    setKeySaved(true)
    onShowToast(t('mobile.a3.settings.byokKeySaved'))
  }

  const updateProvider = (patch: Partial<NonNullable<typeof activeProvider>>) => {
    if (!activeProvider) return
    const next = [...settings.byokProviders]
    const idx = next.findIndex((p) => p.id === activeProvider.id)
    if (idx < 0) return
    next[idx] = { ...activeProvider, ...patch }
    void onUpdateSettings({ byokProviders: next })
  }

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
          {settings.byokEnabled ? 'ON' : 'OFF'}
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
                          },
                        ],
                        byokActiveProviderId: id,
                      })
                    }
                  }}
                  className={cn(
                    'gn-mobile-touch rounded-lg border text-xs font-medium capitalize',
                    activeProvider?.kind === kind
                      ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                      : 'border-[var(--rule)] bg-[var(--canvas)] text-[var(--ink)]',
                  )}
                >
                  {kind}
                </button>
              )
            })}
          </div>

          {activeProvider ? (
            <>
              <label className="block space-y-1">
                <span className="text-xs text-[var(--muted)]">
                  {t('mobile.a3.settings.byokBaseUrl')}
                </span>
                <input
                  type="url"
                  value={activeProvider.baseUrl}
                  onChange={(e) => updateProvider({ baseUrl: e.target.value })}
                  placeholder="https://api.example.com"
                  className="gn-mobile-touch w-full rounded-lg border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 text-sm"
                  data-testid="byok-base-url"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-[var(--muted)]">
                  {t('mobile.a3.settings.byokModel')}
                </span>
                <input
                  type="text"
                  value={activeProvider.model}
                  onChange={(e) => updateProvider({ model: e.target.value })}
                  placeholder="gpt-4o-mini"
                  className="gn-mobile-touch w-full rounded-lg border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 text-sm"
                  data-testid="byok-model"
                />
              </label>
              {activeProvider.kind !== 'ollama' ? (
                <div className="space-y-1">
                  <span className="text-xs text-[var(--muted)]">
                    {t('mobile.a3.settings.byokApiKey')}
                  </span>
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
                  {keySaved ? (
                    <p className="text-xs font-medium text-[var(--muted)]">
                      {t('mobile.a3.settings.byokKeySaved')}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
