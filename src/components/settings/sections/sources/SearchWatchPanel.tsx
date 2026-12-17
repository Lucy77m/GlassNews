import { useCallback, useEffect, useMemo, useState } from 'react'
import type {
  SearchApiKeyStatus,
  SearchKeyProvider,
  SearchWatchFeed,
  SearchWatchProviderId,
} from '@/contracts/r20'
import { SEARCH_WATCH_BYOK_PROVIDERS, SEARCH_WATCH_ZERO_KEY_PROVIDERS } from '@/contracts/r20'
import type { TopicCategory } from '@/contracts/glassnews'
import { useI18n } from '@/i18n/useI18n'
import { getR20Bridge } from '@/platform/r20-bridge'
import { useSettings, updateSettings } from '@/settings/store'

const CATEGORIES: Array<Exclude<TopicCategory, 'all'>> = ['hot', 'ai', 'tech', 'finance', 'society', 'culture', 'sports']
const BYOK_KEYS: SearchKeyProvider[] = ['tavily', 'brave', 'deepseek-web', 'custom-search-api']

function clampIntInput(raw: string, min: number, max: number, fallback: number): number {
  const parsed = Number(raw)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, Math.floor(parsed)))
}

export function SearchWatchPanel() {
  const { t } = useI18n()
  const { settings } = useSettings()
  const bridge = useMemo(() => getR20Bridge(), [])
  const [feeds, setFeeds] = useState<SearchWatchFeed[]>([])
  const [keyStatus, setKeyStatus] = useState<SearchApiKeyStatus[]>([])
  const [customEndpoint, setCustomEndpoint] = useState(settings.sources.searchProviders?.customSearchEndpoint ?? '')
  const [name, setName] = useState('')
  const [query, setQuery] = useState('')
  const [excludeText, setExcludeText] = useState('')
  const [provider, setProvider] = useState<SearchWatchProviderId>('bing-news-rss')
  const [templateUrl, setTemplateUrl] = useState('')
  const [freshnessDays, setFreshnessDays] = useState(7)
  const [quota, setQuota] = useState(20)
  const [category, setCategory] = useState<Exclude<TopicCategory, 'all'>>('hot')
  const [region, setRegion] = useState<'cn' | 'global'>('cn')
  const [keyInputs, setKeyInputs] = useState<Record<string, string>>({})
  const [busyId, setBusyId] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    if (!bridge) return
    try {
      const [list, statuses] = await Promise.all([
        bridge.searchWatch.list(),
        bridge.searchWatch.listApiKeyStatus(),
      ])
      setFeeds(list)
      setKeyStatus(statuses)
    } catch {
      // ignore refresh failure
    }
  }, [bridge])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const create = async () => {
    if (!bridge) return
    const result = await bridge.searchWatch.create({
      name: name.trim(),
      query: query.trim(),
      excludeTerms: excludeText.split(',').map((item) => item.trim()).filter(Boolean),
      provider,
      customTemplateUrl: provider === 'custom-rss-template' ? templateUrl.trim() : '',
      freshnessDays,
      dailyQuotaLimit: quota,
      category,
      region,
    })
    if (!result.ok) {
      setMessage(t('r20.searchWatch.error', { error: result.error ?? '' }))
      return
    }
    setName('')
    setQuery('')
    setExcludeText('')
    setTemplateUrl('')
    setMessage(null)
    await refresh()
  }

  const syncNow = async (id: string) => {
    if (!bridge) return
    setBusyId(id)
    try {
      const result = await bridge.searchWatch.syncNow(id)
      if (!result.ok) setMessage(t('r20.searchWatch.error', { error: result.error ?? result.skippedReason ?? '' }))
      else setMessage(null)
      await refresh()
    } finally {
      setBusyId(null)
    }
  }

  const remove = async (id: string) => {
    if (!bridge) return
    await bridge.searchWatch.remove(id)
    await refresh()
  }

  const saveKey = async (keyProvider: SearchKeyProvider) => {
    if (!bridge) return
    const raw = keyInputs[keyProvider] ?? ''
    const result = await bridge.searchWatch.saveApiKey(keyProvider, raw)
    if (!result.ok) {
      setMessage(t('r20.searchWatch.error', { error: result.error ?? '' }))
      return
    }
    setKeyInputs((prev) => ({ ...prev, [keyProvider]: '' }))
    await refresh()
  }

  const deleteKey = async (keyProvider: SearchKeyProvider) => {
    if (!bridge) return
    await bridge.searchWatch.deleteApiKey(keyProvider)
    await refresh()
  }

  const saveCustomEndpoint = () => {
    const endpoint = customEndpoint.trim().slice(0, 512)
    updateSettings((prev) => ({
      ...prev,
      sources: {
        ...prev.sources,
        searchProviders: {
          ...prev.sources.searchProviders,
          customSearchEndpoint: endpoint,
          customSearchEnabled: Boolean(endpoint),
        },
      },
    }))
    setCustomEndpoint(endpoint)
    setMessage(t('r20.searchWatch.endpointSaved'))
  }

  if (!bridge) return null

  return (
    <section aria-label={t('r20.searchWatch.title')} data-search-watch-panel="" className="space-y-3 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)] p-3">
      <div>
        <h3 className="gn-caption font-semibold text-[var(--ink)]">{t('r20.searchWatch.title')}</h3>
        <p className="gn-meta mt-0.5 text-[var(--ink-muted)]">{t('r20.searchWatch.description')}</p>
      </div>

      <div className="space-y-1.5">
        <p className="gn-meta font-semibold text-[var(--ink-muted)]">{t('r20.searchWatch.existing')}</p>
        {feeds.length === 0 ? (
          <p className="gn-meta text-[var(--ink-subtle)]">{t('r20.searchWatch.empty')}</p>
        ) : (
          <ul className="space-y-1.5">
            {feeds.map((feed) => (
              <li key={feed.id} className="flex flex-wrap items-center gap-2 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper)] px-2.5 py-1.5">
                <div className="min-w-0 flex-1">
                  <p className="gn-caption truncate font-medium text-[var(--ink)]">{feed.name}</p>
                  <p className="gn-meta text-[var(--ink-subtle)]">
                    {feed.provider} · {feed.query} · {t('r20.searchWatch.quotaUsed', { used: feed.dailyRequestsUsed, limit: feed.dailyQuotaLimit })} · {t('r20.searchWatch.itemsCount', { count: feed.itemCount })}
                  </p>
                  {feed.lastError && <p className="gn-meta text-[var(--accent)]">{feed.lastError}</p>}
                </div>
                <button
                  type="button"
                  disabled={busyId === feed.id}
                  className="gn-meta cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] px-2 py-0.5 text-[var(--ink-muted)] disabled:opacity-50"
                  onClick={() => void syncNow(feed.id)}
                >
                  {busyId === feed.id ? t('r20.searchWatch.syncing') : t('r20.searchWatch.syncNow')}
                </button>
                <button
                  type="button"
                  className="gn-meta cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] px-2 py-0.5 text-[var(--ink-muted)]"
                  onClick={() => void remove(feed.id)}
                >
                  {t('r20.searchWatch.delete')}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <label className="gn-meta block text-[var(--ink-muted)]">
          <span>{t('r20.searchWatch.name')}</span>
          <input value={name} onChange={(event) => setName(event.target.value)} className="gn-caption mt-1 w-full rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--paper)] px-2 py-1 text-[var(--ink)]" />
        </label>
        <label className="gn-meta block text-[var(--ink-muted)]">
          <span>{t('r20.searchWatch.keyword')}</span>
          <input value={query} onChange={(event) => setQuery(event.target.value)} className="gn-caption mt-1 w-full rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--paper)] px-2 py-1 text-[var(--ink)]" />
        </label>
        <label className="gn-meta block text-[var(--ink-muted)]">
          <span>{t('r20.searchWatch.provider')}</span>
          <select value={provider} onChange={(event) => setProvider(event.target.value as SearchWatchProviderId)} className="gn-caption mt-1 w-full cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--paper)] px-2 py-1 text-[var(--ink)]">
            <optgroup label={t('r20.searchWatch.zeroKey')}>
              {SEARCH_WATCH_ZERO_KEY_PROVIDERS.map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </optgroup>
            <optgroup label={t('r20.searchWatch.byok')}>
              {SEARCH_WATCH_BYOK_PROVIDERS.map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </optgroup>
          </select>
        </label>
        <label className="gn-meta block text-[var(--ink-muted)]">
          <span>{t('r20.searchWatch.excludeTerms')}</span>
          <input value={excludeText} onChange={(event) => setExcludeText(event.target.value)} className="gn-caption mt-1 w-full rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--paper)] px-2 py-1 text-[var(--ink)]" />
        </label>
        {provider === 'custom-rss-template' && (
          <label className="gn-meta block text-[var(--ink-muted)] sm:col-span-2">
            <span>{t('r20.searchWatch.customTemplateUrl')}</span>
            <input value={templateUrl} onChange={(event) => setTemplateUrl(event.target.value)} className="gn-caption mt-1 w-full rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--paper)] px-2 py-1 text-[var(--ink)]" />
          </label>
        )}
        <label className="gn-meta block text-[var(--ink-muted)]">
          <span>{t('r20.searchWatch.freshnessDays')}</span>
          <input type="number" min={1} max={30} value={freshnessDays} onChange={(event) => setFreshnessDays(clampIntInput(event.target.value, 1, 30, freshnessDays))} className="gn-caption mt-1 w-full rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--paper)] px-2 py-1 text-[var(--ink)]" />
        </label>
        <label className="gn-meta block text-[var(--ink-muted)]">
          <span>{t('r20.searchWatch.dailyQuota')}</span>
          <input type="number" min={1} max={200} value={quota} onChange={(event) => setQuota(clampIntInput(event.target.value, 1, 200, quota))} className="gn-caption mt-1 w-full rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--paper)] px-2 py-1 text-[var(--ink)]" />
        </label>
        <label className="gn-meta block text-[var(--ink-muted)]">
          <span>{t('r20.searchWatch.category')}</span>
          <select value={category} onChange={(event) => setCategory(event.target.value as Exclude<TopicCategory, 'all'>)} className="gn-caption mt-1 w-full cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--paper)] px-2 py-1 text-[var(--ink)]">
            {CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        <label className="gn-meta block text-[var(--ink-muted)]">
          <span>{t('r20.searchWatch.region')}</span>
          <select value={region} onChange={(event) => setRegion(event.target.value === 'global' ? 'global' : 'cn')} className="gn-caption mt-1 w-full cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--paper)] px-2 py-1 text-[var(--ink)]">
            <option value="cn">{t('r20.webWatch.regionCn')}</option>
            <option value="global">{t('r20.webWatch.regionGlobal')}</option>
          </select>
        </label>
      </div>
      <button
        type="button"
        className="gn-caption cursor-pointer rounded-[var(--r-xs)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1.5 font-medium text-[var(--accent)]"
        onClick={() => void create()}
      >
        {t('r20.searchWatch.add')}
      </button>

      <div className="space-y-2 border-t border-[var(--rule)] pt-2.5">
        <p className="gn-meta font-semibold text-[var(--ink-muted)]">{t('r20.searchWatch.byok')}</p>
        {BYOK_KEYS.map((keyProvider) => {
          const status = keyStatus.find((item) => item.provider === keyProvider)
          return (
            <div key={keyProvider} className="space-y-1 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper)] p-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="gn-caption font-medium text-[var(--ink)]">{keyProvider}</span>
                <span className="gn-meta text-[var(--ink-subtle)]">
                  {status?.configured && status.masked
                    ? t('r20.searchWatch.keyConfigured', { masked: status.masked })
                    : t('r20.searchWatch.keyMissing')}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="password"
                  aria-label={`${keyProvider} ${t('r20.searchWatch.apiKey')}`}
                  placeholder={t('r20.searchWatch.apiKey')}
                  value={keyInputs[keyProvider] ?? ''}
                  onChange={(event) => setKeyInputs((prev) => ({ ...prev, [keyProvider]: event.target.value }))}
                  className="gn-caption min-w-0 flex-1 rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface)] px-2 py-1 text-[var(--ink)]"
                />
                <button type="button" className="gn-meta cursor-pointer rounded-[var(--r-xs)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-1 text-[var(--accent)]" onClick={() => void saveKey(keyProvider)}>
                  {t('r20.searchWatch.saveKey')}
                </button>
                <button type="button" className="gn-meta cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] px-2 py-1 text-[var(--ink-muted)]" onClick={() => void deleteKey(keyProvider)}>
                  {t('r20.searchWatch.deleteKey')}
                </button>
              </div>
            </div>
          )
        })}
        <div className="space-y-1 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper)] p-2">
          <span className="gn-caption font-medium text-[var(--ink)]">{t('r20.searchWatch.customSearchEndpoint')}</span>
          <div className="flex flex-wrap items-center gap-2">
            <input
              aria-label={t('r20.searchWatch.customSearchEndpoint')}
              placeholder="https://..."
              value={customEndpoint}
              onChange={(event) => setCustomEndpoint(event.target.value)}
              className="gn-caption min-w-0 flex-1 rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface)] px-2 py-1 text-[var(--ink)]"
            />
            <button type="button" className="gn-meta cursor-pointer rounded-[var(--r-xs)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-1 text-[var(--accent)]" onClick={saveCustomEndpoint}>
              {t('r20.searchWatch.saveEndpoint')}
            </button>
          </div>
        </div>
      </div>
      {message && <p className="gn-meta text-[var(--accent)]" role="status">{message}</p>}
    </section>
  )
}
