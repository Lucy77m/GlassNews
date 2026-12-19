import { useMemo, useState } from 'react'
import { BookOpen, ChevronRight, Plus, Rss, SlidersHorizontal, Sparkles, Trash2 } from 'lucide-react'
import {
  DEFAULT_CN_RSS_PRESETS,
  DEFAULT_GLOBAL_RSS_PRESETS,
  SOURCE_PACKS,
  assertSafePublicUrl,
  listRegisteredAdapters,
  normalizeArticleUrl,
  sha256Hex,
} from '@/core'
import { cn } from '@/lib/utils'
import type {
  MobileAdapterStateRow,
  MobileFeedRow,
  MobileRepository,
  MobileSettings,
} from '@/mobile/storage'
import type { MobileTranslateFn } from './time-format'
import { MobileEcosystemCard } from './MobileEcosystemCard'
import { MobileFeedFoldersCard } from './MobileFeedFoldersCard'
import { MobileWatchesSheet } from './MobileWatchesSheet'

interface MobileChannelsTabProps {
  repo: MobileRepository | null
  settings: MobileSettings
  adapterStates: MobileAdapterStateRow[]
  feeds: MobileFeedRow[]
  t: MobileTranslateFn
  onOpenChannel: (channelId: string, title: string) => void
  onOpenDirectory: () => void
  onOpenSmartChannels: () => void
  onOpenRules: () => void
  onToggleSourcePack: (packId: string, requiresGlobal: boolean) => void
  onAddCustomRss: (feed: MobileFeedRow) => Promise<void>
  onDeleteCustomRss: (feedId: string) => Promise<void>
  onReloadSnapshot?: () => Promise<void>
  onShowToast: (msg: string) => void
}

export function MobileChannelsTab({
  repo,
  settings,
  adapterStates,
  feeds,
  t,
  onOpenChannel,
  onOpenDirectory,
  onOpenSmartChannels,
  onOpenRules,
  onToggleSourcePack,
  onAddCustomRss,
  onDeleteCustomRss,
  onReloadSnapshot,
  onShowToast,
}: MobileChannelsTabProps) {
  const [rssUrl, setRssUrl] = useState('')
  const [addingRss, setAddingRss] = useState(false)
  const [watchesOpen, setWatchesOpen] = useState(false)

  const stateMap = useMemo(
    () => new Map(adapterStates.map((s) => [s.adapter_id, s])),
    [adapterStates],
  )

  const builtInChannels = useMemo(() => {
    const adapters = listRegisteredAdapters(settings.networkMode)
      .filter((a) => a.defaultEnabled !== false)
      .map((a) => ({
        id: a.id,
        label: a.label,
        category: a.defaultCategory,
      }))
    const presets = (
      settings.networkMode === 'global'
        ? [...DEFAULT_CN_RSS_PRESETS, ...DEFAULT_GLOBAL_RSS_PRESETS]
        : [...DEFAULT_CN_RSS_PRESETS]
    )
      .filter((p) => p.enabled)
      .map((p) => ({
        id: `rss-preset:${p.id}`,
        label: p.label,
        category: p.category,
      }))
    return [...adapters, ...presets]
  }, [settings.networkMode])

  const enabledPackSet = useMemo(
    () => new Set(settings.enabledSourcePacks),
    [settings.enabledSourcePacks],
  )

  const handleAddRss = async () => {
    const trimmed = rssUrl.trim()
    if (!trimmed) return
    let parsed: URL
    try {
      parsed = assertSafePublicUrl(trimmed, { requireHttps: true })
      if (parsed.protocol !== 'https:') {
        throw new Error('https-required')
      }
    } catch {
      onShowToast(t('mobile.channels.rssInvalid'))
      return
    }
    setAddingRss(true)
    try {
      const normalized = normalizeArticleUrl(parsed.toString())
      const id = `feed-${sha256Hex(normalized).slice(0, 16)}`
      await onAddCustomRss({
        id,
        url: parsed.toString(),
        title: parsed.hostname,
        category: 'general',
        enabled: 1,
        last_synced_at: null,
        last_error: null,
        created_at: new Date().toISOString(),
      })
      setRssUrl('')
      onShowToast(t('mobile.channels.rssAdded'))
    } finally {
      setAddingRss(false)
    }
  }

  return (
    <section className="space-y-5" aria-label={t('mobile.nav.channels')}>
      <div className="grid grid-cols-2 gap-2" data-testid="channels-a4-entries">
        <button
          type="button"
          onClick={onOpenSmartChannels}
          className="gn-mobile-touch flex flex-col items-start gap-1 rounded-xl border border-[var(--rule)] bg-[var(--sheet)] p-3 text-left"
          data-testid="mobile-open-smart-channels"
        >
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--ink)]">
            <Sparkles className="h-4 w-4 shrink-0" />
            <span>{t('mobile.a4.smartChannels.title')}</span>
          </span>
          <span className="text-xs leading-relaxed text-[var(--muted)]">
            {t('mobile.a4.smartChannels.desc')}
          </span>
        </button>
        <button
          type="button"
          onClick={onOpenRules}
          className="gn-mobile-touch flex flex-col items-start gap-1 rounded-xl border border-[var(--rule)] bg-[var(--sheet)] p-3 text-left"
          data-testid="mobile-open-rules"
        >
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--ink)]">
            <SlidersHorizontal className="h-4 w-4 shrink-0" />
            <span>{t('mobile.a4.rules.title')}</span>
          </span>
          <span className="text-xs leading-relaxed text-[var(--muted)]">
            {t('mobile.a4.rules.desc')}
          </span>
        </button>
      </div>

      <MobileEcosystemCard
        repo={repo}
        t={t}
        onReloadSnapshot={onReloadSnapshot}
        onShowToast={onShowToast}
      />

      <MobileFeedFoldersCard repo={repo} feeds={feeds} t={t} onShowToast={onShowToast} />

      <button
        type="button"
        onClick={() => setWatchesOpen(true)}
        className="gn-mobile-card gn-mobile-touch flex w-full items-center justify-between gap-3 p-4 text-left"
        data-testid="mobile-open-watches"
      >
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[var(--ink)]">{t('mobile.a3.channels.watchesTitle')}</p>
          <p className="text-xs text-[var(--muted)]">{t('mobile.a3.channels.openWatches')}</p>
        </div>
        <ChevronRight className="h-4 w-4 shrink-0 text-[var(--muted)]" />
      </button>

      <button
        type="button"
        onClick={onOpenDirectory}
        className="gn-mobile-card gn-mobile-touch flex w-full items-center justify-between gap-3 p-4 text-left"
        data-testid="mobile-open-directory"
      >
        <div className="flex items-center gap-3">
          <BookOpen className="h-5 w-5 shrink-0 text-[var(--ink)]" />
          <div>
            <p className="gn-mobile-masthead-title text-base font-semibold">
              {t('mobile.channels.directory')}
            </p>
            <p className="text-xs text-[var(--muted)]">{t('mobile.channels.directorySearch')}</p>
          </div>
        </div>
        <ChevronRight className="h-4 w-4 shrink-0 text-[var(--muted)]" />
      </button>

      <div className="gn-mobile-card space-y-3 p-4">
        <div className="flex items-center gap-2">
          <Rss className="h-4 w-4 text-[var(--ink)]" />
          <h2 className="text-sm font-semibold">{t('mobile.channels.customRss')}</h2>
        </div>
        <div className="flex gap-2">
          <input
            type="url"
            value={rssUrl}
            onChange={(e) => setRssUrl(e.target.value)}
            placeholder={t('mobile.channels.addRssPlaceholder')}
            data-testid="mobile-custom-rss-input"
            className="gn-mobile-touch min-w-0 flex-1 rounded-lg border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 text-sm text-[var(--ink)] placeholder:text-[var(--muted)]"
          />
          <button
            type="button"
            disabled={addingRss}
            onClick={() => void handleAddRss()}
            data-testid="mobile-custom-rss-add"
            className="gn-mobile-touch inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--ink)] bg-[var(--ink)] px-3.5 text-xs font-medium text-[var(--canvas)] disabled:opacity-60"
          >
            <Plus className="h-4 w-4" />
            <span>{t('mobile.channels.addRssAction')}</span>
          </button>
        </div>

        {feeds.length > 0 ? (
          <div className="divide-y divide-[var(--rule)] pt-1">
            {feeds.map((feed) => (
              <div key={feed.id} className="flex items-center justify-between gap-2 py-2">
                <button
                  type="button"
                  onClick={() => onOpenChannel(`custom-feed:${feed.id}`, feed.title || feed.url)}
                  className="gn-mobile-touch min-w-0 flex-1 text-left"
                >
                  <p className="truncate text-sm font-medium text-[var(--ink)]">{feed.title}</p>
                  <p className="truncate text-xs text-[var(--muted)]">{feed.url}</p>
                </button>
                <button
                  type="button"
                  onClick={() => void onDeleteCustomRss(feed.id)}
                  className="gn-mobile-touch inline-flex shrink-0 items-center justify-center rounded-full p-2 text-[var(--muted)]"
                  aria-label={t('mobile.channels.removeFeed')}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {renderSourcePacks({ t, enabledPackSet, onToggleSourcePack })}

      {renderBuiltInChannels({ t, builtInChannels, stateMap, onOpenChannel })}

      <MobileWatchesSheet
        repo={repo}
        open={watchesOpen}
        t={t}
        onClose={() => setWatchesOpen(false)}
        onShowToast={onShowToast}
      />
    </section>
  )
}

function renderSourcePacks({
  t,
  enabledPackSet,
  onToggleSourcePack,
}: {
  t: MobileTranslateFn
  enabledPackSet: Set<string>
  onToggleSourcePack: (packId: string, requiresGlobal: boolean) => void
}) {
  return (
    <div className="space-y-2.5">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
        {t('mobile.channels.packs', { count: SOURCE_PACKS.length })}
      </h2>
      <div className="space-y-2">
        {SOURCE_PACKS.map((pack) => {
          const enabled = enabledPackSet.has(pack.id)
          const requiresGlobal = pack.networkMode === 'global'
          return (
            <div
              key={pack.id}
              className="gn-mobile-card flex items-center justify-between gap-3 p-3.5"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="text-sm font-semibold text-[var(--ink)]">{pack.name}</p>
                  <span className="rounded-full border border-[var(--rule)] px-2 py-0.5 text-xs text-[var(--muted)]">
                    {requiresGlobal
                      ? t('mobile.channels.packGlobalOnly')
                      : t('mobile.channels.packCnReady')}
                  </span>
                </div>
                <p className="mt-0.5 line-clamp-2 text-xs text-[var(--muted)]">
                  {pack.description}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                onClick={() => onToggleSourcePack(pack.id, requiresGlobal)}
                className={cn(
                  'gn-mobile-touch shrink-0 rounded-full border px-3.5 text-xs font-medium',
                  enabled
                    ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                    : 'border-[var(--rule-strong)] bg-[var(--canvas)] text-[var(--ink)]',
                )}
              >
                {enabled ? t('mobile.channels.subscribed') : t('mobile.channels.subscribe')}
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function renderBuiltInChannels({
  t,
  builtInChannels,
  stateMap,
  onOpenChannel,
}: {
  t: MobileTranslateFn
  builtInChannels: { id: string; label: string; category: "ai" | "finance" | "hot" | "tech" | "society" | "culture" | "sports"; }[]
  stateMap: Map<string, MobileAdapterStateRow>
  onOpenChannel: (channelId: string, title: string) => void
}) {
  return (
    <div className="space-y-2.5">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
        {t('mobile.channels.builtIn', { count: builtInChannels.length })}
      </h2>
      <div className="gn-mobile-card divide-y divide-[var(--rule)] overflow-hidden">
        {builtInChannels.map((ch) => {
          const st = stateMap.get(ch.id)
          const hasError = (st?.consecutive_failures ?? 0) > 0
          return (
            <button
              key={ch.id}
              type="button"
              onClick={() => onOpenChannel(ch.id, ch.label)}
              className="gn-mobile-touch flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left"
            >
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className={cn(
                    'h-2 w-2 shrink-0 rounded-full',
                    hasError
                      ? 'bg-red-600'
                      : st?.last_success_at
                        ? 'bg-emerald-600'
                        : 'bg-[var(--rule-strong)]',
                  )}
                />
                <span className="truncate text-sm font-medium text-[var(--ink)]">{ch.label}</span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5 text-xs text-[var(--muted)]">
                <span>{t('mobile.channels.itemsCount', { count: st?.item_count ?? 0 })}</span>
                <ChevronRight className="h-4 w-4" />
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}
