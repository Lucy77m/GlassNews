import type { ToastFn } from '@/lib/toast-store'
import { useRequestScope } from '@/lib/use-request-scope'
import { useCallback, useEffect, useRef, useState } from 'react'
import { RefreshCw, Search, ShieldAlert } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import type { RumorDomain, RumorState, TopicRumorItem } from '@/contracts/provenance'
import { getProvenanceBridge } from '@/platform/provenance-bridge'
import { RumorEvidencePanel } from './RumorEvidencePanel'
import { useI18n } from '@/i18n/useI18n'

const DOMAIN_OPTIONS: Array<RumorDomain | 'all'> = [
  'all', 'tech-ai', 'finance-biz', 'society', 'ent-gossip', 'sports', 'general',
]
const STATE_OPTIONS: Array<Exclude<RumorState, 'none'> | 'all'> = [
  'all', 'unverified', 'confirmed', 'debunked', 'disputed', 'market_signal',
]

export function RumorDeskWorkspace({
  revision,
  onSelectTopic,
  onToast,
}: {
  revision?: number
  onSelectTopic?: (topicId: string) => void
  onToast?: ToastFn
}) {
  const { t } = useI18n()
  const listScrollRef = useRef<HTMLDivElement | null>(null)
  const detailScrollRef = useRef<HTMLDivElement | null>(null)
  const bridge = getProvenanceBridge()
  const [domain, setDomain] = useState<RumorDomain | 'all'>('all')
  const [stateFilter, setStateFilter] = useState<Exclude<RumorState, 'none'> | 'all'>('all')
  const [query, setQuery] = useState('')
  const [items, setItems] = useState<TopicRumorItem[]>([])
  const [selectedId, setSelectedId] = useState<string>('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)

  const [loadFailed, setLoadFailed] = useState(false)
  const requests = useRequestScope(JSON.stringify([domain, stateFilter, query]))
  const load = useCallback(async () => {
    const current = requests.begin()
    if (!bridge) return
    setLoadFailed(false)
    setLoading(true)
    try {
      const res = await bridge.listRumors({
        domain,
        status: stateFilter,
        search: query.trim() || undefined,
        limit: 80,
      })
      if (!current()) return
      setItems(res.items)
      setSelectedId((prev) => (res.items.some((x) => x.topicId === prev) ? prev : res.items[0]?.topicId ?? ''))
    } catch {
      if (current()) {
        setLoadFailed(true)
        setItems([])
      }
    } finally {
      requests.finish(() => setLoading(false), current)
    }
  }, [requests, bridge, domain, stateFilter, query])

  useEffect(() => {
    void load()
  }, [load, revision])

  const saves = useRequestScope()
  const handleOverride = async (topicId: string, state: RumorState | null, note?: string) => {
    if (!bridge) return
    if (saving) return
    setSaving(true)
    try {
      const res = await bridge.setRumorOverride({ topicId, state, note })
      if (!requests.active()) return
      if (res.ok) {
        onToast?.(t('r18.rumor.overrideSaved'), 'success')
        await load()
      } else {
        onToast?.(t('dossier.actionFailed'), 'error')
      }
    } catch {
      if (requests.active()) onToast?.(t('dossier.actionFailed'), 'error')
    } finally {
      saves.finish(setSaving)
    }
  }

  const domainLabel = (d: RumorDomain | 'all'): string => {
    if (d === 'all') return t('r18.rumor.domain.all')
    if (d === 'tech-ai') return t('r18.rumor.domain.techAi')
    if (d === 'finance-biz') return t('r18.rumor.domain.financeBiz')
    if (d === 'society') return t('r18.rumor.domain.society')
    if (d === 'ent-gossip') return t('r18.rumor.domain.entGossip')
    if (d === 'sports') return t('r18.rumor.domain.sports')
    return t('r18.rumor.domain.general')
  }

  const stateLabel = (s: RumorState | 'all'): string => {
    if (s === 'all') return t('r18.rumor.state.all')
    if (s === 'unverified') return t('r18.rumor.state.unverified')
    if (s === 'confirmed') return t('r18.rumor.state.confirmed')
    if (s === 'debunked') return t('r18.rumor.state.debunked')
    if (s === 'disputed') return t('r18.rumor.state.disputed')
    if (s === 'market_signal') return t('r18.rumor.state.marketSignal')
    return t('r18.rumor.state.none')
  }

  const selected = items.find((item) => item.topicId === selectedId) ?? items[0]

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden" data-testid="rumor-desk-workspace">
      <div className="space-y-2.5 border-b border-[var(--rule)] bg-[var(--surface-tint)] px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert size={16} className="text-[var(--accent)]" />
            <h2 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">
              {t('r18.rumor.deskTitle')}
            </h2>
            <span className="gn-meta text-[var(--ink-subtle)]">{items.length}</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search size={13} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[var(--ink-subtle)]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('r18.rumor.searchPlaceholder')}
                className="gn-caption rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--sheet)] py-1 pr-2.5 pl-7 text-[var(--ink)]"
              />
            </div>
            <EditorialButton size="sm" variant="ghost" icon={<RefreshCw size={13} className={loading ? 'animate-spin' : ''} />} onClick={() => void load()}>
              {t('r18.common.refresh')}
            </EditorialButton>
          </div>
        </div>

        {loadFailed && <p role="alert">{t('common.loadingFailedTryAgain')}</p>}
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('r18.rumor.domainFilter')}>
          {DOMAIN_OPTIONS.map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={domain === d}
              onClick={() => setDomain(d)}
              className="gn-meta cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] px-2 py-0.5 text-[var(--ink-muted)] aria-pressed:border-[var(--accent-border)] aria-pressed:bg-[var(--accent-soft)] aria-pressed:text-[var(--accent)]"
            >
              {domainLabel(d)}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('r18.rumor.stateFilter')}>
          {STATE_OPTIONS.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={stateFilter === s}
              onClick={() => setStateFilter(s)}
              className="gn-meta cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] px-2 py-0.5 text-[var(--ink-muted)] aria-pressed:border-[var(--accent-border)] aria-pressed:bg-[var(--accent-soft)] aria-pressed:text-[var(--accent)]"
            >
              {stateLabel(s)}
            </button>
          ))}
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-[var(--rule)] overflow-hidden lg:grid-cols-12 lg:divide-x lg:divide-y-0">
        <div className="relative flex min-h-0 min-w-0 flex-col lg:col-span-5">
        <div ref={listScrollRef} className="min-h-0 flex-1 overflow-y-auto p-3">
          {items.length === 0 ? (
            <div className="gn-body py-12 text-center text-[var(--ink-muted)]">
              {t('r18.rumor.empty')}
            </div>
          ) : (
            <ul className="space-y-1.5">
              {items.map((item) => (
                <li key={item.topicId}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(item.topicId)}
                    aria-current={selected?.topicId === item.topicId ? 'true' : undefined}
                    className="w-full cursor-pointer rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--sheet)] px-3 py-2.5 text-left transition-colors hover:bg-[var(--surface-tint)] aria-[current=true]:border-[var(--accent-border)] aria-[current=true]:bg-[var(--accent-soft)]"
                  >
                    <div className="gn-meta flex items-center justify-between gap-2 text-[var(--ink-subtle)]">
                      <span>{domainLabel(item.rumorDomain)} · {stateLabel(item.effectiveState)}</span>
                      <span>{item.independentSourceCount}</span>
                    </div>
                    <div className="gn-body mt-1 line-clamp-2 font-medium text-[var(--ink)]">{item.headline}</div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <ScrollToTopButton scrollRef={listScrollRef} />
        </div>

        <div className="relative flex min-h-0 min-w-0 flex-col lg:col-span-7">
        <div ref={detailScrollRef} className="min-h-0 flex-1 overflow-y-auto p-4">
          {selected ? (
            <RumorEvidencePanel
              key={selected.topicId}
              item={selected}
              onOverride={handleOverride}
              onOpenTopic={onSelectTopic}
              busy={saving}
            />
          ) : (
            <div className="gn-body py-12 text-center text-[var(--ink-subtle)]">
              {t('r18.rumor.selectPrompt')}
            </div>
          )}
        </div>
        <ScrollToTopButton scrollRef={detailScrollRef} resetKey={selected?.topicId ?? ''} />
        </div>
      </div>
    </div>
  )
}
