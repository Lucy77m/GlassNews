import { StateLine } from '@/components/common/PaneState'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type {
  SearchApiKeyStatus,
  SearchKeyProvider,
  SearchWatchFeed,
  SearchWatchProviderId,
} from '@/contracts/r20'
import { SEARCH_WATCH_BYOK_PROVIDERS, SEARCH_WATCH_ZERO_KEY_PROVIDERS } from '@/contracts/r20'
import type { TopicCategory } from '@/contracts/glassnews'
import { CATEGORY_LABELS } from '@/lib/workspace-filters'
import { useI18n } from '@/i18n/useI18n'
import { getR20Bridge } from '@/platform/r20-bridge'
import { EditorialButton } from '@/components/common/EditorialButton'
import { SelectField, TextField } from '@/components/common/Field'
import { ListState } from '@/components/common/PaneState'
import { requestConfirm } from '@/lib/confirm-store'
import { useUnsavedGuard } from '@/lib/unsaved-guard'
import { useSettings, updateSettings } from '@/settings/store'

const CATEGORIES: Array<Exclude<TopicCategory, 'all'>> = ['hot', 'ai', 'tech', 'finance', 'society', 'culture', 'sports']
const BYOK_KEYS: SearchKeyProvider[] = ['tavily', 'brave', 'deepseek-web', 'custom-search-api']

const inRange = (raw: string, max: number) => Number.isInteger(Number(raw)) && Number(raw) >= 1 && Number(raw) <= max
type FieldName = 'name' | 'query' | 'templateUrl' | 'freshnessDays' | 'quota'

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
  const [freshnessDays, setFreshnessDays] = useState('7')
  const [quota, setQuota] = useState('20')
  const [category, setCategory] = useState<Exclude<TopicCategory, 'all'>>('hot')
  const [region, setRegion] = useState<'cn' | 'global'>('cn')
  const [keyInputs, setKeyInputs] = useState<Record<string, string>>({})
  const [busyId, setBusyId] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({})
  const [loadFailed, setLoadFailed] = useState(false)
  const savedEndpoint = settings.sources.searchProviders?.customSearchEndpoint ?? ''
  const drafting = [name, query, excludeText, templateUrl, ...Object.values(keyInputs)].some((value) => value.trim())
  useUnsavedGuard(t('r20.searchWatch.title'), drafting || customEndpoint.trim() !== savedEndpoint)
  const edit = (field: FieldName, set: (value: string) => void) => (value: string) => {
    set(value)
    setErrors((prev) => ({ ...prev, [field]: undefined }))
  }

  const refresh = useCallback(async () => {
    if (!bridge) return
    try {
      const [list, statuses] = await Promise.all([
        bridge.searchWatch.list(),
        bridge.searchWatch.listApiKeyStatus(),
      ])
      setFeeds(list)
      setKeyStatus(statuses)
      setLoadFailed(false)
    } catch {
      setLoadFailed(true)
    }
  }, [bridge])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const create = async () => {
    if (!bridge) return
    const found = {
      name: name.trim() ? undefined : t('r31.form.needed'),
      query: query.trim() ? undefined : t('r31.form.needed'),
      templateUrl: provider !== 'custom-rss-template' || (/^https?:\/\//i.test(templateUrl.trim()) && templateUrl.includes('{query}')) ? undefined : t('r31.form.searchTemplate'),
      freshnessDays: inRange(freshnessDays, 30) ? undefined : t('r31.form.wholeNumber', { max: 30 }),
      quota: inRange(quota, 200) ? undefined : t('r31.form.wholeNumber', { max: 200 }),
    }
    setErrors(found)
    if (Object.values(found).some(Boolean)) return
    const result = await bridge.searchWatch.create({
      name: name.trim(),
      query: query.trim(),
      excludeTerms: excludeText.split(',').map((item) => item.trim()).filter(Boolean),
      provider,
      customTemplateUrl: provider === 'custom-rss-template' ? templateUrl.trim() : '',
      freshnessDays: Number(freshnessDays),
      dailyQuotaLimit: Number(quota),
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

  const remove = async ({ id, name }: SearchWatchFeed) => {
    if (!bridge || !await requestConfirm({
      title: t('r31.confirm.deleteWatchTitle', { name }), body: t('r31.confirm.deleteWatchBody'), confirmLabel: t('r20.searchWatch.delete'), danger: true,
    })) return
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
        {loadFailed ? (
          <ListState kind="error" title={t('r31.sources.watchesFailed')} action={<EditorialButton onClick={() => void refresh()}>{t('common.retry')}</EditorialButton>}>
            {t('r31.state.localReadHint')}
          </ListState>
        ) : feeds.length === 0 ? (
          <StateLine kind="empty" title={t('r20.searchWatch.empty')} />
        ) : (
          <ul className="space-y-1.5">
            {feeds.map((feed) => (
              <li key={feed.id} className="flex flex-wrap items-center gap-2 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper)] px-2.5 py-1.5">
                <div className="min-w-0 flex-1">
                  <p className="gn-caption truncate font-medium text-[var(--ink)]">{feed.name}</p>
                  <p className="gn-meta text-[var(--ink-subtle)]">
                    {feed.provider} · {feed.query} · {t('r20.searchWatch.quotaUsed', { used: feed.dailyRequestsUsed, limit: feed.dailyQuotaLimit })} · {t('r20.searchWatch.itemsCount', { count: feed.itemCount })}
                  </p>
                  {feed.lastError && <p className="gn-meta text-[var(--vermilion)]">{feed.lastError}</p>}
                </div>
                <EditorialButton disabled={busyId === feed.id} onClick={() => void syncNow(feed.id)}>
                  {busyId === feed.id ? t('r20.searchWatch.syncing') : t('r20.searchWatch.syncNow')}
                </EditorialButton>
                <EditorialButton variant="ghost" onClick={() => void remove(feed)}>{t('r20.searchWatch.delete')}</EditorialButton>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="grid items-start gap-3 sm:grid-cols-2">
        <TextField label={t('r20.searchWatch.name')} value={name} error={errors.name} onChange={edit('name', setName)} />
        <TextField label={t('r20.searchWatch.keyword')} value={query} error={errors.query} onChange={edit('query', setQuery)} />
        <SelectField label={t('r20.searchWatch.provider')} value={provider} onChange={setProvider} options={[
          ...SEARCH_WATCH_ZERO_KEY_PROVIDERS.map((value) => ({ value, label: `${value} · ${t('r20.searchWatch.zeroKey')}` })),
          ...SEARCH_WATCH_BYOK_PROVIDERS.map((value) => ({ value, label: `${value} · ${t('r20.searchWatch.byok')}` })),
        ]} />
        <TextField label={t('r20.searchWatch.excludeTerms')} value={excludeText} onChange={setExcludeText} />
        {provider === 'custom-rss-template' && (
          <TextField className="sm:col-span-2" label={t('r20.searchWatch.customTemplateUrl')} value={templateUrl} error={errors.templateUrl} onChange={edit('templateUrl', setTemplateUrl)} />
        )}
        <TextField inputMode="numeric" label={t('r20.searchWatch.freshnessDays')} value={freshnessDays} error={errors.freshnessDays} onChange={edit('freshnessDays', setFreshnessDays)} />
        <TextField inputMode="numeric" label={t('r20.searchWatch.dailyQuota')} value={quota} error={errors.quota} onChange={edit('quota', setQuota)} />
        <SelectField label={t('r20.searchWatch.category')} value={category} onChange={setCategory} options={CATEGORIES.map((value) => ({ value, label: CATEGORY_LABELS[value] }))} />
        <SelectField label={t('r20.searchWatch.region')} value={region} onChange={setRegion}
          options={[{ value: 'cn', label: t('r20.webWatch.regionCn') }, { value: 'global', label: t('r20.webWatch.regionGlobal') }]} />
      </div>
      <EditorialButton size="md" onClick={() => void create()}>{t('r20.searchWatch.add')}</EditorialButton>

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
                <TextField type="password" autoComplete="off" className="min-w-0 flex-1" labelHidden label={`${keyProvider} ${t('r20.searchWatch.apiKey')}`}
                  placeholder={t('r20.searchWatch.apiKey')} value={keyInputs[keyProvider] ?? ''} onChange={(value) => setKeyInputs((prev) => ({ ...prev, [keyProvider]: value }))} />
                <EditorialButton size="md" disabled={!keyInputs[keyProvider]?.trim()} onClick={() => void saveKey(keyProvider)}>{t('r20.searchWatch.saveKey')}</EditorialButton>
                <EditorialButton size="md" variant="ghost" disabled={!status?.configured} onClick={() => void deleteKey(keyProvider)}>{t('r20.searchWatch.deleteKey')}</EditorialButton>
              </div>
            </div>
          )
        })}
        <div className="space-y-1 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper)] p-2">
          <span className="gn-caption font-medium text-[var(--ink)]">{t('r20.searchWatch.customSearchEndpoint')}</span>
          <div className="flex flex-wrap items-center gap-2">
            <TextField className="min-w-0 flex-1" labelHidden label={t('r20.searchWatch.customSearchEndpoint')} placeholder="https://..." value={customEndpoint} onChange={setCustomEndpoint} />
            <EditorialButton size="md" onClick={saveCustomEndpoint}>{t('r20.searchWatch.saveEndpoint')}</EditorialButton>
          </div>
        </div>
      </div>
      {message && <p className="gn-meta text-[var(--ink-muted)]" role="status">{message}</p>}
    </section>
  )
}
