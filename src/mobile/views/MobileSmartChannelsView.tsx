import { useCallback, useEffect, useState } from 'react'
import {
  ArrowLeft,
  Pencil,
  Plus,
  RefreshCw,
  Radio,
  Trash2,
  X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  buildMobileSmartChannelStream,
  deleteMobileSmartChannel,
  listMobileSmartChannels,
  saveMobileSmartChannel,
  type MobileSmartChannel,
  type MobileSmartChannelStreamResult,
} from '@/mobile/engine'
import type { MobileRepository, MobileSmartChannelRumorFilter } from '@/mobile/storage'
import { MobileConfirmSheet } from './MobileConfirmSheet'
import { formatShortClock, type MobileTranslateFn } from './time-format'

type ViewMode = 'list' | 'form' | 'stream'

interface ChannelFormState {
  id: string
  name: string
  includeKeywords: string
  excludeKeywords: string
  categories: string
  platforms: string
  minHeat: string
  rumorFilter: MobileSmartChannelRumorFilter
  enabled: boolean
}

const EMPTY_FORM: ChannelFormState = {
  id: '',
  name: '',
  includeKeywords: '',
  excludeKeywords: '',
  categories: '',
  platforms: '',
  minHeat: '0',
  rumorFilter: 'any',
  enabled: true,
}

const RUMOR_FILTERS: MobileSmartChannelRumorFilter[] = ['any', 'exclude_unverified', 'only_unverified']

const RUMOR_FILTER_KEY: Record<MobileSmartChannelRumorFilter, Parameters<MobileTranslateFn>[0]> = {
  any: 'mobile.a4.smartChannels.rumor.any',
  exclude_unverified: 'mobile.a4.smartChannels.rumor.exclude_unverified',
  only_unverified: 'mobile.a4.smartChannels.rumor.only_unverified',
}

const STREAM_RUMOR_KEY: Record<string, Parameters<MobileTranslateFn>[0]> = {
  unverified: 'mobile.a3.rumorDesk.status.unverified',
  confirmed: 'mobile.a3.rumorDesk.status.confirmed',
  debunked: 'mobile.a3.rumorDesk.status.debunked',
  disputed: 'mobile.a3.rumorDesk.status.disputed',
  market_signal: 'mobile.a3.rumorDesk.status.market_signal',
}

function parseList(raw: string): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const part of raw.split(/[,\n]/)) {
    const clean = part.trim()
    if (!clean) continue
    const key = clean.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(clean)
  }
  return out
}

function channelToForm(channel: MobileSmartChannel): ChannelFormState {
  return {
    id: channel.id,
    name: channel.name,
    includeKeywords: channel.includeKeywords.join(', '),
    excludeKeywords: channel.excludeKeywords.join(', '),
    categories: channel.categories.join(', '),
    platforms: channel.platforms.join(', '),
    minHeat: String(channel.minHeatIndex),
    rumorFilter: channel.rumorFilter,
    enabled: channel.enabled,
  }
}

interface MobileSmartChannelsViewProps {
  repo: MobileRepository | null
  t: MobileTranslateFn
  onOpenTopic: (topicId: string) => void
  onShowToast: (msg: string) => void
}

/**
 * Stage A4 W5 — smart channels workspace entered from the Channels tab:
 * channel list, create/edit rules (keywords/categories/platforms/heat/rumor filter)
 * and a deterministic live stream over the local aggregated topics.
 */
export function MobileSmartChannelsView({
  repo,
  t,
  onOpenTopic,
  onShowToast,
}: MobileSmartChannelsViewProps) {
  const [channels, setChannels] = useState<MobileSmartChannel[]>([])
  const [mode, setMode] = useState<ViewMode>('list')
  const [form, setForm] = useState<ChannelFormState>(EMPTY_FORM)
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null)
  const [stream, setStream] = useState<MobileSmartChannelStreamResult | null>(null)
  const [streamLoading, setStreamLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<MobileSmartChannel | null>(null)

  const reloadChannels = useCallback(async () => {
    if (!repo) {
      setChannels([])
      return
    }
    setChannels(await listMobileSmartChannels(repo))
  }, [repo])

  useEffect(() => {
    let active = true
    if (!repo) return
    void listMobileSmartChannels(repo).then((rows) => {
      if (active) setChannels(rows)
    })
    return () => {
      active = false
    }
  }, [repo])

  const loadStream = useCallback(
    async (channelId: string) => {
      if (!repo) return
      setStreamLoading(true)
      try {
        const res = await buildMobileSmartChannelStream(repo, channelId)
        setStream(res.result ?? null)
      } finally {
        setStreamLoading(false)
      }
    },
    [repo],
  )

  const openEdit = (channel?: MobileSmartChannel) => {
    setForm(channel ? channelToForm(channel) : { ...EMPTY_FORM })
    setMode('form')
  }

  const openStream = (channel: MobileSmartChannel) => {
    setSelectedChannelId(channel.id)
    setStream(null)
    setMode('stream')
    void loadStream(channel.id)
  }

  const handleSave = async () => {
    if (!repo || busy) return
    const name = form.name.trim()
    if (!name) {
      onShowToast(t('mobile.a4.smartChannels.nameRequired'))
      return
    }
    setBusy(true)
    try {
      const res = await saveMobileSmartChannel(repo, {
        ...(form.id ? { id: form.id } : {}),
        name,
        includeKeywords: parseList(form.includeKeywords),
        excludeKeywords: parseList(form.excludeKeywords),
        categories: parseList(form.categories),
        platforms: parseList(form.platforms),
        minHeatIndex: Number(form.minHeat) || 0,
        rumorFilter: form.rumorFilter,
        enabled: form.enabled,
      })
      if (!res.ok) {
        onShowToast(t('mobile.a4.smartChannels.nameRequired'))
        return
      }
      onShowToast(t('mobile.a4.smartChannels.saved'))
      await reloadChannels()
      setMode('list')
    } finally {
      setBusy(false)
    }
  }

  const handleToggle = async (channel: MobileSmartChannel) => {
    if (!repo || busy) return
    setBusy(true)
    try {
      await saveMobileSmartChannel(repo, {
        id: channel.id,
        name: channel.name,
        includeKeywords: channel.includeKeywords,
        excludeKeywords: channel.excludeKeywords,
        categories: channel.categories,
        platforms: channel.platforms,
        minHeatIndex: channel.minHeatIndex,
        rumorFilter: channel.rumorFilter,
        sortOrder: channel.sortOrder,
        enabled: !channel.enabled,
      })
      await reloadChannels()
    } finally {
      setBusy(false)
    }
  }

  const handleDelete = async () => {
    if (!repo || !pendingDelete || busy) return
    const target = pendingDelete
    setPendingDelete(null)
    setBusy(true)
    try {
      await deleteMobileSmartChannel(repo, target.id)
      onShowToast(t('mobile.a4.smartChannels.deleted'))
      await reloadChannels()
      if (selectedChannelId === target.id) {
        setSelectedChannelId(null)
        setStream(null)
        setMode('list')
      }
    } finally {
      setBusy(false)
    }
  }

  const selectedChannel = channels.find((c) => c.id === selectedChannelId) ?? null

  return (
    <section className="space-y-4" data-testid="mobile-smart-channels-view" aria-label={t('mobile.a4.smartChannels.title')}>
      {renderChannelList({ mode, t, openEdit, channels, openStream, busy, setPendingDelete, handleToggle })}

      {renderChannelForm({ mode, form, t, setMode, setForm, busy, handleSave })}

      {renderChannelStream({ mode, setMode, t, streamLoading, selectedChannelId, loadStream, stream, selectedChannel, onOpenTopic })}

      <MobileConfirmSheet
        open={pendingDelete !== null}
        title={t('mobile.a4.smartChannels.deleteTitle')}
        message={t('mobile.a4.smartChannels.deleteConfirm')}
        danger
        busy={busy}
        t={t}
        onConfirm={() => void handleDelete()}
        onCancel={() => setPendingDelete(null)}
      />
    </section>
  )
}

function renderChannelForm({
  mode,
  form,
  t,
  setMode,
  setForm,
  busy,
  handleSave,
}: {
  mode: ViewMode
  form: ChannelFormState
  t: MobileTranslateFn
  setMode: React.Dispatch<React.SetStateAction<ViewMode>>
  setForm: React.Dispatch<React.SetStateAction<ChannelFormState>>
  busy: boolean
  handleSave: () => Promise<void>
}) {
  return (
    mode === 'form' ? (
      <div className="gn-mobile-card space-y-3 p-4" data-testid="smart-channel-form">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[var(--ink)]">
            {form.id ? t('mobile.a4.smartChannels.edit') : t('mobile.a4.smartChannels.new')}
          </h2>
          <button
            type="button"
            onClick={() => setMode('list')}
            className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule)] text-[var(--muted)]"
            aria-label={t('mobile.a3.common.close')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <label className="block space-y-1">
          <span className="text-xs text-[var(--muted)]">{t('mobile.a4.smartChannels.name')}</span>
          <input
            type="text"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder={t('mobile.a4.smartChannels.namePlaceholder')}
            className="gn-mobile-touch w-full rounded-lg border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 text-sm text-[var(--ink)] placeholder:text-[var(--muted)]"
            data-testid="smart-channel-name"
          />
        </label>

        <div className="grid grid-cols-1 gap-3">
          <label className="block space-y-1">
            <span className="text-xs text-[var(--muted)]">
              {t('mobile.a4.smartChannels.includeKeywords')}
            </span>
            <input
              type="text"
              value={form.includeKeywords}
              onChange={(e) => setForm({ ...form, includeKeywords: e.target.value })}
              placeholder={t('mobile.a4.smartChannels.keywordsPlaceholder')}
              className="gn-mobile-touch w-full rounded-lg border border-[var(--rule)] bg-[var(--canvas)] px-3 text-sm text-[var(--ink)] placeholder:text-[var(--muted)]"
              data-testid="smart-channel-include"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-[var(--muted)]">
              {t('mobile.a4.smartChannels.excludeKeywords')}
            </span>
            <input
              type="text"
              value={form.excludeKeywords}
              onChange={(e) => setForm({ ...form, excludeKeywords: e.target.value })}
              placeholder={t('mobile.a4.smartChannels.keywordsPlaceholder')}
              className="gn-mobile-touch w-full rounded-lg border border-[var(--rule)] bg-[var(--canvas)] px-3 text-sm text-[var(--ink)] placeholder:text-[var(--muted)]"
              data-testid="smart-channel-exclude"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <span className="text-xs text-[var(--muted)]">
                {t('mobile.a4.smartChannels.categories')}
              </span>
              <input
                type="text"
                value={form.categories}
                onChange={(e) => setForm({ ...form, categories: e.target.value })}
                placeholder={t('mobile.a4.smartChannels.categoriesPlaceholder')}
                className="gn-mobile-touch w-full rounded-lg border border-[var(--rule)] bg-[var(--canvas)] px-3 text-sm text-[var(--ink)] placeholder:text-[var(--muted)]"
                data-testid="smart-channel-categories"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-[var(--muted)]">
                {t('mobile.a4.smartChannels.platforms')}
              </span>
              <input
                type="text"
                value={form.platforms}
                onChange={(e) => setForm({ ...form, platforms: e.target.value })}
                placeholder={t('mobile.a4.smartChannels.platformsPlaceholder')}
                className="gn-mobile-touch w-full rounded-lg border border-[var(--rule)] bg-[var(--canvas)] px-3 text-sm text-[var(--ink)] placeholder:text-[var(--muted)]"
                data-testid="smart-channel-platforms"
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-xs text-[var(--muted)]">
              {t('mobile.a4.smartChannels.minHeat')}
            </span>
            <input
              type="number"
              min={0}
              max={100}
              value={form.minHeat}
              onChange={(e) => setForm({ ...form, minHeat: e.target.value })}
              className="gn-mobile-touch w-full rounded-lg border border-[var(--rule)] bg-[var(--canvas)] px-3 text-sm text-[var(--ink)]"
              data-testid="smart-channel-min-heat"
            />
          </label>
        </div>

        <div className="space-y-1.5">
          <span className="text-xs text-[var(--muted)]">
            {t('mobile.a4.smartChannels.rumorFilter')}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {RUMOR_FILTERS.map((filter) => (
              <button
                key={filter}
                type="button"
                onClick={() => setForm({ ...form, rumorFilter: filter })}
                className={cn(
                  'gn-mobile-touch rounded-full border px-3 text-xs font-medium',
                  form.rumorFilter === filter
                    ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                    : 'border-[var(--rule)] bg-[var(--canvas)] text-[var(--ink)]',
                )}
                data-testid={`smart-channel-rumor-${filter}`}
              >
                {t(RUMOR_FILTER_KEY[filter])}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-[var(--rule)] pt-3">
          <span className="text-xs font-medium text-[var(--ink)]">
            {t('mobile.a4.smartChannels.enabled')}
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={form.enabled}
            onClick={() => setForm({ ...form, enabled: !form.enabled })}
            className={cn(
              'gn-mobile-touch rounded-full border px-3.5 text-xs font-medium',
              form.enabled
                ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                : 'border-[var(--rule-strong)] bg-[var(--canvas)] text-[var(--ink)]',
            )}
            data-testid="smart-channel-enabled"
          >
            {form.enabled ? t('mobile.a3.common.on') : t('mobile.a3.common.off')}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => setMode('list')}
            className="gn-mobile-touch rounded-lg border border-[var(--rule-strong)] px-3 text-xs font-medium text-[var(--ink)] disabled:opacity-50"
          >
            {t('mobile.a3.common.cancel')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSave()}
            className="gn-mobile-touch rounded-lg border border-[var(--ink)] bg-[var(--ink)] px-3 text-xs font-medium text-[var(--canvas)] disabled:opacity-50"
            data-testid="smart-channel-save"
          >
            {t('mobile.a3.common.save')}
          </button>
        </div>
      </div>
    ) : null
  )
}

function renderChannelStream({
  mode,
  setMode,
  t,
  streamLoading,
  selectedChannelId,
  loadStream,
  stream,
  selectedChannel,
  onOpenTopic,
}: {
  mode: ViewMode
  setMode: React.Dispatch<React.SetStateAction<ViewMode>>
  t: MobileTranslateFn
  streamLoading: boolean
  selectedChannelId: string | null
  loadStream: (channelId: string) => Promise<void>
  stream: MobileSmartChannelStreamResult | null
  selectedChannel: MobileSmartChannel | null
  onOpenTopic: (topicId: string) => void
}) {
  return (
    mode === 'stream' ? (
      <div className="space-y-3" data-testid="smart-channel-stream">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setMode('list')}
            className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule-strong)] px-3 text-xs font-medium text-[var(--ink)]"
            data-testid="smart-channel-back"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{t('mobile.a4.smartChannels.back')}</span>
          </button>
          <button
            type="button"
            disabled={streamLoading || !selectedChannelId}
            onClick={() => selectedChannelId && void loadStream(selectedChannelId)}
            className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule-strong)] px-3 text-xs font-medium text-[var(--ink)] disabled:opacity-50"
            data-testid="smart-channel-refresh"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', streamLoading && 'animate-spin')} />
            <span>{t('mobile.a4.smartChannels.refresh')}</span>
          </button>
        </div>

        <div className="gn-mobile-card space-y-1 p-3.5">
          <h2 className="gn-mobile-masthead-title text-base font-semibold text-[var(--ink)]">
            {stream?.channel.name ?? selectedChannel?.name ?? t('mobile.a4.smartChannels.stream')}
          </h2>
          {selectedChannel && !selectedChannel.enabled ? (
            <p className="text-xs text-[var(--muted)]">
              {t('mobile.a4.smartChannels.channelDisabled')}
            </p>
          ) : stream ? (
            <p className="text-xs text-[var(--muted)]" data-testid="smart-channel-stream-meta">
              {t('mobile.a4.smartChannels.streamMeta', {
                matched: stream.totalMatched,
                evaluated: stream.evaluatedCount,
                time: formatShortClock(stream.generatedAt),
              })}
            </p>
          ) : null}
        </div>

        {streamLoading ? (
          <div className="gn-mobile-card p-6 text-center text-sm text-[var(--muted)]">
            {t('mobile.sync.refresh')}
          </div>
        ) : stream && stream.items.length === 0 ? (
          <div className="gn-mobile-card p-6 text-center text-sm text-[var(--muted)]">
            {t('mobile.a4.smartChannels.streamEmpty')}
          </div>
        ) : (
          <div className="space-y-2.5">
            {(stream?.items ?? []).map((item) => {
              const rumorKey = STREAM_RUMOR_KEY[item.rumorState]
              return (
                <article
                  key={item.topicId}
                  className="gn-mobile-card p-3.5"
                  data-testid="smart-channel-stream-item"
                >
                  <button
                    type="button"
                    onClick={() => onOpenTopic(item.topicId)}
                    className="w-full text-left"
                  >
                    <h3 className="gn-mobile-masthead-title text-base font-semibold leading-snug text-[var(--ink)]">
                      {item.headline}
                    </h3>
                    {item.neutralSummary ? (
                      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[var(--muted)]">
                        {item.neutralSummary}
                      </p>
                    ) : null}
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
                      <span>{t('mobile.a4.smartChannels.heat', { value: Math.round(item.heatIndex) })}</span>
                      <span>· {t('mobile.a4.smartChannels.sources', { count: item.sourceCount })}</span>
                      {rumorKey ? (
                        <span className="rounded-full border border-[var(--rule-strong)] bg-[var(--canvas)] px-2 py-0.5 text-xs text-[var(--ink)]">
                          {t(rumorKey)}
                        </span>
                      ) : null}
                    </div>
                  </button>
                </article>
              )
            })}
          </div>
        )}
      </div>
    ) : null
  )
}

function renderChannelList({
  mode,
  t,
  openEdit,
  channels,
  openStream,
  busy,
  setPendingDelete,
  handleToggle,
}: {
  mode: ViewMode
  t: MobileTranslateFn
  openEdit: (channel?: MobileSmartChannel) => void
  channels: MobileSmartChannel[]
  openStream: (channel: MobileSmartChannel) => void
  busy: boolean
  setPendingDelete: React.Dispatch<React.SetStateAction<MobileSmartChannel | null>>
  handleToggle: (channel: MobileSmartChannel) => Promise<void>
}) {
  return (
    mode === 'list' ? (
      <>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[var(--ink)]">
              {t('mobile.a4.smartChannels.title')}
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-[var(--muted)]">
              {t('mobile.a4.smartChannels.desc')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => openEdit()}
            className="gn-mobile-touch inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--ink)] bg-[var(--ink)] px-3.5 text-xs font-medium text-[var(--canvas)]"
            data-testid="smart-channel-new"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('mobile.a4.smartChannels.new')}</span>
          </button>
        </div>

        {channels.length === 0 ? (
          <div className="gn-mobile-card p-6 text-center text-sm text-[var(--muted)]">
            {t('mobile.a4.smartChannels.empty')}
          </div>
        ) : (
          <div className="space-y-2.5" data-testid="smart-channel-list">
            {channels.map((channel) => {
              const hasRules =
                channel.includeKeywords.length > 0 ||
                channel.excludeKeywords.length > 0 ||
                channel.categories.length > 0 ||
                channel.platforms.length > 0 ||
                channel.minHeatIndex > 0 ||
                channel.rumorFilter !== 'any'
              return (
                <article
                  key={channel.id}
                  className={cn('gn-mobile-card space-y-2.5 p-3.5', !channel.enabled && 'opacity-70')}
                  data-testid="smart-channel-card"
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => openStream(channel)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <h3 className="truncate text-sm font-semibold text-[var(--ink)]">
                        {channel.name}
                      </h3>
                      <span className="mt-0.5 inline-flex flex-wrap items-center gap-1.5 text-xs text-[var(--muted)]">
                        <span>
                          {channel.enabled
                            ? t('mobile.a4.smartChannels.enableAction')
                            : t('mobile.a4.smartChannels.disableAction')}
                        </span>
                        <span>· {t(RUMOR_FILTER_KEY[channel.rumorFilter])}</span>
                        {channel.minHeatIndex > 0 ? (
                          <span>
                            · {t('mobile.a4.smartChannels.heat', { value: channel.minHeatIndex })}
                          </span>
                        ) : null}
                      </span>
                    </button>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => openEdit(channel)}
                        className="gn-mobile-touch inline-flex items-center justify-center rounded-full text-[var(--muted)] disabled:opacity-40"
                        aria-label={t('mobile.a4.smartChannels.edit')}
                        data-testid="smart-channel-card-edit"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setPendingDelete(channel)}
                        className="gn-mobile-touch inline-flex items-center justify-center rounded-full text-[var(--muted)] disabled:opacity-40"
                        aria-label={t('mobile.a4.smartChannels.deleteTitle')}
                        data-testid="smart-channel-card-delete"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {hasRules ? (
                    <div className="flex flex-wrap gap-1.5">
                      {channel.includeKeywords.map((kw) => (
                        <span
                          key={`inc-${kw}`}
                          className="rounded-full border border-[var(--rule-strong)] bg-[var(--canvas)] px-2 py-0.5 text-xs text-[var(--ink)]"
                        >
                          {kw}
                        </span>
                      ))}
                      {channel.excludeKeywords.map((kw) => (
                        <span
                          key={`exc-${kw}`}
                          className="rounded-full border border-[var(--rule)] bg-[var(--canvas)] px-2 py-0.5 text-xs text-[var(--muted)]"
                        >
                          {kw}
                        </span>
                      ))}
                      {channel.categories.map((cat) => (
                        <span
                          key={`cat-${cat}`}
                          className="rounded-full border border-[var(--rule)] bg-[var(--sheet)] px-2 py-0.5 text-xs text-[var(--muted)]"
                        >
                          {cat}
                        </span>
                      ))}
                      {channel.platforms.map((platform) => (
                        <span
                          key={`plat-${platform}`}
                          className="rounded-full border border-[var(--rule)] bg-[var(--sheet)] px-2 py-0.5 text-xs text-[var(--muted)]"
                        >
                          {platform}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-[var(--muted)]">
                      {t('mobile.a4.smartChannels.noRules')}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openStream(channel)}
                      className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule-strong)] px-3 text-xs font-medium text-[var(--ink)]"
                      data-testid="smart-channel-card-stream"
                    >
                      <Radio className="h-3.5 w-3.5" />
                      <span>{t('mobile.a4.smartChannels.stream')}</span>
                    </button>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={channel.enabled}
                      disabled={busy}
                      onClick={() => void handleToggle(channel)}
                      className={cn(
                        'gn-mobile-touch rounded-full border px-3.5 text-xs font-medium disabled:opacity-50',
                        channel.enabled
                          ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                          : 'border-[var(--rule-strong)] bg-[var(--canvas)] text-[var(--ink)]',
                      )}
                      data-testid="smart-channel-card-toggle"
                    >
                      {channel.enabled
                        ? t('mobile.a4.smartChannels.disableAction')
                        : t('mobile.a4.smartChannels.enableAction')}
                    </button>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </>
    ) : null
  )
}
