import { useRequestScope } from '@/lib/use-request-scope'
import { useRef, useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, Eye, EyeOff, ShieldAlert, XCircle } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { RumorDomain, RumorListResult, RumorState, TopicRumorItem } from '@/contracts/provenance'
import { listMobileRumors, setMobileRumorOverride } from '@/mobile/engine'
import type { MobileRepository } from '@/mobile/storage'
import type { I18nKey } from '@/i18n'
import type { MobileTranslateFn } from './time-format'

const RUMOR_DOMAINS: RumorDomain[] = ['tech-ai', 'finance-biz', 'society', 'ent-gossip', 'sports', 'general']
const RUMOR_STATES: Array<Exclude<RumorState, 'none'>> = [
  'unverified',
  'confirmed',
  'debunked',
  'disputed',
  'market_signal',
]

function stateIcon(state: RumorState) {
  if (state === 'confirmed') return CheckCircle2
  if (state === 'debunked') return XCircle
  if (state === 'unverified') return AlertTriangle
  return ShieldAlert
}

interface MobileRumorDeskViewProps {
  repo: MobileRepository | null
  t: MobileTranslateFn
  onOpenTopic: (topicId: string) => void
  onOpenReader: (url: string, title: string) => void
  onShowToast: (message: string) => void
}

/**
 * Stage A3 D4 — R18 rumor desk workspace: 6 domains × 5 states, permanent neutral
 * disclaimer, before/after original-quote evidence cards, and a local manual override
 * that survives recomputation. Zero-AI, fully local.
 */
export function MobileRumorDeskView({ repo, t, onOpenTopic, onOpenReader, onShowToast }: MobileRumorDeskViewProps) {
  const [result, setResult] = useState<RumorListResult | null>(null)
  const [domain, setDomain] = useState<RumorDomain | 'all'>('all')
  const [status, setStatus] = useState<Exclude<RumorState, 'none'> | 'all'>('all')
  const [loading, setLoading] = useState(true)

  const [loadFailed, setLoadFailed] = useState(false)
  const requests = useRequestScope(domain + ':' + status)
  const saving = useRef(false)
  const reload = useCallback(async () => {
    if (!repo) return
    const current = requests.begin()
    setLoadFailed(false)
    setLoading(true)
    try {
      const res = await listMobileRumors(repo, { domain, status })
      if (current()) setResult(res)
    } catch {
      if (current()) {
        setLoadFailed(true)
        setResult(null)
      }
    } finally {
      requests.finish(() => setLoading(false), current)
    }
  }, [repo, domain, status, requests])

  useEffect(() => {
    void reload()
  }, [reload])

  const items = useMemo(() => result?.items ?? [], [result])

  const applyOverride = useCallback(
    async (topicId: string, next: RumorState | null) => {
      if (!repo || saving.current) return
      saving.current = true
      try {
        await setMobileRumorOverride(repo, topicId, next)
        if (requests.active()) await reload()
      } catch {
        if (requests.active()) onShowToast(t('mobile.operationFailed'))
      } finally {
        saving.current = false
      }
    },
    [repo, reload, requests, onShowToast, t],
  )

  return (
    <div className="space-y-4 pb-6" data-testid="mobile-rumor-desk">
      <p className="rounded-lg border border-[var(--rule)] bg-[var(--sheet)] px-3 py-2 text-xs text-[var(--muted)]">
        {t('mobile.a3.rumorDesk.disclaimer')}
      </p>

      <div className="gn-mobile-no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        <button
          type="button"
          onClick={() => setDomain('all')}
          className={cn(
            'gn-mobile-capsule shrink-0 whitespace-nowrap',
            domain === 'all' && 'border-[var(--ink)] font-semibold',
          )}
        >
          {t('mobile.a3.rumorDesk.filter.all')}
        </button>
        {RUMOR_DOMAINS.map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => setDomain(d)}
            className={cn(
              'gn-mobile-capsule shrink-0 whitespace-nowrap',
              domain === d && 'border-[var(--ink)] font-semibold',
            )}
          >
            {t(`mobile.a3.rumorDesk.domain.${d}` as const)}
          </button>
        ))}
      </div>

      <div className="gn-mobile-no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        <button
          type="button"
          onClick={() => setStatus('all')}
          className={cn(
            'gn-mobile-capsule shrink-0 whitespace-nowrap',
            status === 'all' && 'border-[var(--ink)] font-semibold',
          )}
        >
          {t('mobile.a3.rumorDesk.filter.all')}
        </button>
        {RUMOR_STATES.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStatus(s)}
            className={cn(
              'gn-mobile-capsule shrink-0 whitespace-nowrap',
              status === s && 'border-[var(--ink)] font-semibold',
            )}
          >
            {t(`mobile.a3.rumorDesk.status.${s}` as const)}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="py-8 text-center text-sm text-[var(--muted)]">{t('mobile.a3.copilot.running')}</p>
      ) : loadFailed ? (
        <p role="alert">{t('mobile.operationFailed')} <button type="button" onClick={() => void reload()}>{t('common.retry')}</button></p>
      ) : items.length === 0 ? (
        <p className="py-8 text-center text-sm text-[var(--muted)]">{t('mobile.a3.rumorDesk.empty')}</p>
      ) : (
        <ul className="space-y-3">
          {items.map((item) => (
            <RumorItemCard
              key={item.topicId}
              item={item}
              t={t}
              onOpenTopic={onOpenTopic}
              onOpenReader={onOpenReader}
              onOverride={applyOverride}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

function RumorItemCard({
  item,
  t,
  onOpenTopic,
  onOpenReader,
  onOverride,
}: {
  item: TopicRumorItem
  t: MobileTranslateFn
  onOpenTopic: (topicId: string) => void
  onOpenReader: (url: string, title: string) => void
  onOverride: (topicId: string, state: RumorState | null) => Promise<void>
}) {
  const [expanded, setExpanded] = useState(false)
  const stateKey: I18nKey | null =
    item.effectiveState === 'none'
      ? null
      : (`mobile.a3.rumorDesk.status.${item.effectiveState}` as I18nKey)
  const StateIcon = stateIcon(item.effectiveState)
  return (
    <li className="gn-mobile-card p-3" data-testid="mobile-rumor-item">
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={() => onOpenTopic(item.topicId)}
          className="min-w-0 flex-1 text-left"
        >
          <h3 className="line-clamp-2 text-sm font-semibold text-[var(--ink)]">{item.headline}</h3>
        </button>
        <span className="gn-mobile-capsule shrink-0 gap-1 text-xs">
          <StateIcon className="h-3.5 w-3.5" />
          {stateKey ? t(stateKey) : ''}
        </span>
      </div>

      <p className="mt-1 text-xs text-[var(--muted)]">
        {t('mobile.a3.rumorDesk.sources', { count: item.independentSourceCount })} ·{' '}
        {t(`mobile.a3.rumorDesk.domain.${item.rumorDomain}` as const)}
      </p>

      {item.userOverrideState ? (
        <p className="mt-1 text-xs font-medium text-[var(--muted)]">
          ⚑ {t('mobile.a3.rumorDesk.override')}
          {item.userOverrideNote ? ` · ${item.userOverrideNote}` : ''}
        </p>
      ) : null}

      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="gn-mobile-touch mt-1 inline-flex items-center gap-1 text-xs font-medium text-[var(--ink)]"
      >
        {expanded ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        <span>{expanded ? t('mobile.a2.comments.collapse') : t('mobile.a2.comments.expand')}</span>
      </button>

      {expanded ? (
        <div className="mt-2 space-y-2 border-t border-[var(--rule)] pt-2">
          {item.beforeEvidence ? (
            <blockquote className="rounded-md bg-[var(--canvas)] p-2 text-xs">
              <p className="mb-1 font-semibold text-[var(--muted)]">{t('mobile.a3.rumorDesk.before')}</p>
              <p className="line-clamp-4">{item.beforeEvidence.snippet}</p>
              <button
                type="button"
                onClick={() => onOpenReader(item.beforeEvidence!.url, item.beforeEvidence!.label)}
                className="gn-mobile-touch mt-1 inline-block text-left text-xs underline"
              >
                {item.beforeEvidence.label}
              </button>
            </blockquote>
          ) : null}
          {item.afterEvidence ? (
            <blockquote className="rounded-md bg-[var(--canvas)] p-2 text-xs">
              <p className="mb-1 font-semibold text-[var(--muted)]">{t('mobile.a3.rumorDesk.after')}</p>
              <p className="line-clamp-4">{item.afterEvidence.snippet}</p>
              <button
                type="button"
                onClick={() => onOpenReader(item.afterEvidence!.url, item.afterEvidence!.label)}
                className="gn-mobile-touch mt-1 inline-block text-left text-xs underline"
              >
                {item.afterEvidence.label}
              </button>
            </blockquote>
          ) : null}

          <div className="flex flex-wrap gap-1.5">
            {RUMOR_STATES.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => void onOverride(item.topicId, s)}
                className="gn-mobile-capsule text-xs"
              >
                {t(`mobile.a3.rumorDesk.status.${s}` as const)}
              </button>
            ))}
            {item.userOverrideState ? (
              <button
                type="button"
                onClick={() => void onOverride(item.topicId, null)}
                className="gn-mobile-capsule border-[var(--ink)] text-xs font-semibold"
              >
                {t('mobile.a3.rumorDesk.clearOverride')}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </li>
  )
}
