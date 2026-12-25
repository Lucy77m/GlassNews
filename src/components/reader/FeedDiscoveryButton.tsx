import { useState } from 'react'
import { Plus, Rss, Check } from 'lucide-react'
import type { ToastFn } from '@/lib/toast-store'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { DiscoveredFeedCandidate } from '@/contracts/provenance'
import { getProvenanceBridge } from '@/platform/provenance-bridge'
import { updateSettings } from '@/settings/store'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { useI18n } from '@/i18n/useI18n'

export function FeedDiscoveryButton({
  articleUrl,
  settings,
  onToast,
}: {
  articleUrl: string
  settings?: SettingsV1
  onToast?: ToastFn
}) {
  const { t } = useI18n()
  const bridge = getProvenanceBridge()
  const [probing, setProbing] = useState(false)
  const [open, setOpen] = useState(false)
  const [candidates, setCandidates] = useState<DiscoveredFeedCandidate[]>([])
  const [error, setError] = useState<string | null>(null)

  if (!bridge || !/^https?:\/\//i.test(articleUrl)) return null

  const customUrls = new Set((settings?.sources.customRssUrls ?? []).map((u) => u.trim()))

  const handleDiscover = async () => {
    setProbing(true)
    setError(null)
    setOpen(true)
    try {
      const res = await bridge.discoverFeeds(articleUrl)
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
    <div data-keep-menu-open="" className="relative inline-flex items-center">
      <EditorialButton
        role="menuitem"
        size="sm"
        variant="ghost"
        icon={<Rss size={14} />}
        disabled={probing}
        onClick={() => void handleDiscover()}
      >
        {probing ? t('r18.discovery.probing') : t('r18.discovery.discoverSite')}
      </EditorialButton>

      {open && (
        <dialog
          open
          aria-label={t('r18.discovery.dialogTitle')}
          className="absolute top-full right-0 z-30 mt-1.5 m-0 w-80 max-w-none rounded-[var(--r-md)] border border-[var(--rule-strong)] bg-[var(--sheet)] p-3 shadow-lg"
        >
          <div className="flex items-center justify-between gap-2 pb-2">
            <span className="gn-caption font-semibold text-[var(--ink)]">{t('r18.discovery.dialogTitle')}</span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="gn-meta cursor-pointer text-[var(--ink-subtle)] hover:text-[var(--ink)]"
            >
              {t('common.close')}
            </button>
          </div>
          {probing ? (
            <div className="gn-caption py-3 text-[var(--ink-muted)]">{t('r18.discovery.probing')}</div>
          ) : error ? (
            <div className="gn-caption py-2 text-[var(--ink-muted)]">{error}</div>
          ) : (
            <ul className="space-y-2">
              {candidates.map((cand) => {
                const already = customUrls.has(cand.url)
                return (
                  <li key={cand.url} className="rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] p-2">
                    <div className="gn-caption font-medium text-[var(--ink)]">{cand.title}</div>
                    <div className="gn-meta truncate text-[var(--ink-subtle)]">{cand.format.toUpperCase()} · {cand.itemCount}</div>
                    <div className="mt-1.5 flex justify-end">
                      <EditorialButton
                        size="sm"
                        variant={already ? 'ghost' : 'secondary'}
                        disabled={already}
                        icon={already ? <Check size={14} /> : <Plus size={14} />}
                        onClick={() => handleSubscribe(cand)}
                      >
                        {already ? t('r18.discovery.alreadySubscribed') : t('r18.discovery.subscribe')}
                      </EditorialButton>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </dialog>
      )}
    </div>
  )
}
