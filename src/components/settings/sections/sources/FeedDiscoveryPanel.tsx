import { useState } from 'react'
import { Check, Plus, Rss, Search } from 'lucide-react'
import type { ToastFn } from '@/lib/toast-store'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { DiscoveredFeedCandidate } from '@/contracts/provenance'
import { getProvenanceBridge } from '@/platform/provenance-bridge'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { useI18n } from '@/i18n/useI18n'

export function FeedDiscoveryPanel({
  settings,
  initialUrl = '',
  onToast,
}: {
  settings: SettingsV1
  initialUrl?: string
  onToast?: ToastFn
}) {
  const { t } = useI18n()
  const bridge = getProvenanceBridge()
  const [urlInput, setUrlInput] = useState(initialUrl)
  const [probing, setProbing] = useState(false)
  const [candidates, setCandidates] = useState<DiscoveredFeedCandidate[]>([])
  const [error, setError] = useState<string | null>(null)
  const [searched, setSearched] = useState(false)

  if (!bridge) return null

  const subscribedSet = new Set(settings.sources.customRssUrls.map((u) => u.trim()))

  const runDiscover = async (overrideUrl?: string) => {
    const target = (overrideUrl ?? urlInput).trim()
    if (!target) return
    setProbing(true)
    setError(null)
    setSearched(true)
    try {
      const res = await bridge.discoverFeeds(target)
      setCandidates(res.candidates)
      if (!res.ok && res.candidates.length === 0) {
        setError(res.error || t('r18.discovery.noneFound'))
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('r18.discovery.failed'))
    } finally {
      setProbing(false)
    }
  }

  const handleSubscribe = (candidate: DiscoveredFeedCandidate) => {
    updateSettings((prev) => {
      if (prev.sources.customRssUrls.includes(candidate.url)) return prev
      return {
        ...prev,
        sources: {
          ...prev.sources,
          customRssUrls: [...prev.sources.customRssUrls, candidate.url],
        },
      }
    })
    onToast?.(t('r18.discovery.subscribed', { title: candidate.title }), 'success')
  }

  return (
    <section aria-label={t('r18.discovery.panelTitle')} className="space-y-3" data-testid="feed-discovery-panel">
      <div className="flex items-center gap-2 border-b border-[var(--rule-strong)] pb-1.5">
        <Rss size={14} className="text-[var(--accent)]" />
        <h2 className="gn-caption font-semibold text-[var(--ink-muted)]">{t('r18.discovery.panelTitle')}</h2>
      </div>
      <p className="gn-caption text-[var(--ink-muted)]">{t('r18.discovery.panelDesc')}</p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="url"
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void runDiscover() }}
          placeholder={t('r18.discovery.urlPlaceholder')}
          className="gn-caption min-w-0 flex-1 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--sheet)] px-3 py-1.5 text-[var(--ink)]"
        />
        <EditorialButton
          size="sm"
          variant="secondary"
          icon={<Search size={14} />}
          disabled={probing || !urlInput.trim()}
          onClick={() => void runDiscover()}
        >
          {probing ? t('r18.discovery.probing') : t('r18.discovery.discoverAction')}
        </EditorialButton>
      </div>

      {error && (
        <div className="gn-caption rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] px-3 py-2 text-[var(--ink-muted)]">
          {error}
        </div>
      )}

      {searched && !probing && candidates.length > 0 && (
        <ul className="space-y-2">
          {candidates.map((cand) => {
            const already = subscribedSet.has(cand.url)
            return (
              <li key={cand.url} className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="gn-caption font-medium text-[var(--ink)]">{cand.title}</div>
                  <div className="gn-meta truncate text-[var(--ink-subtle)]">
                    {cand.format.toUpperCase()} · {cand.itemCount} · {cand.url}
                  </div>
                </div>
                <EditorialButton
                  size="sm"
                  variant={already ? 'ghost' : 'secondary'}
                  disabled={already}
                  icon={already ? <Check size={14} /> : <Plus size={14} />}
                  onClick={() => handleSubscribe(cand)}
                >
                  {already ? t('r18.discovery.alreadySubscribed') : t('r18.discovery.subscribe')}
                </EditorialButton>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
