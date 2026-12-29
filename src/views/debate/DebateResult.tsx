import { Badge } from '@/components/common/Badge'
import { EditorialButton } from '@/components/common/EditorialButton'
import { ExternalLink } from 'lucide-react'
import { PlatformBadge } from '@/components/common/PlatformBadge'
import { formatCitationLabel } from '@/lib/editorial-display'
import type { DebateSession } from '@/contracts/glassnews'
import { openExternalUrl } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useI18n } from '@/i18n/useI18n'
import type { DebateViewProps, RightPanelTab } from './debate-types'
import { renderCitations } from './debate-citations'

export function DebateResult({
  rightTab,
  debate,
  cluster,
  jumpToSource,
  safeCapsuleIdx,
  capsuleOptionRefs,
  setSelectedCapsuleIdx,
  highlightedSourceId,
  anchorRefs,
}: {
  rightTab: RightPanelTab
  debate: DebateSession
  cluster: DebateViewProps['cluster']
  jumpToSource: (sourceId: string) => void
  safeCapsuleIdx: number
  capsuleOptionRefs: React.RefObject<(HTMLButtonElement | null)[]>
  setSelectedCapsuleIdx: React.Dispatch<React.SetStateAction<number>>
  highlightedSourceId: string | null
  anchorRefs: React.RefObject<Record<string, HTMLElement | null>>
}) {
  const { t } = useI18n()
  return (
    rightTab === 'verdict' ? (
      <div className="divide-y divide-[var(--rule)]">
        <section className="py-3.5 first:pt-1">
          <h2 className="gn-caption font-semibold text-[var(--ink)]">{t('aiDesk.basicConsensus')}</h2>
          <ul className="gn-ui mt-2 space-y-1.5 leading-[1.6] text-[var(--ink)]">
            {debate.verdict.consensus.map((item) => (
              <li key={item} className="flex gap-2">
                <span aria-hidden className="text-[var(--ink-subtle)]">•</span>
                <span>{renderCitations(item, cluster.sources, jumpToSource)}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="py-3.5">
          <h2 className="gn-caption font-semibold text-[var(--ink)]">{t('aiDesk.coreDifferencesAndRisks')}</h2>
          <ul className="gn-ui mt-2 space-y-1.5 leading-[1.6] text-[var(--ink)]">
            {debate.verdict.coreDivergences.map((item) => (
              <li key={item} className="flex gap-2">
                <span aria-hidden className="text-[var(--ink-subtle)]">•</span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="py-3.5">
          <h2 className="gn-caption font-semibold text-[var(--ink)]">{t('aiDesk.whereTheNext72Hours')}</h2>
          <div className="mt-2 divide-y divide-[var(--rule)]">
            {debate.verdict.branches72h.map((branch) => (
              <div key={branch.title} className="py-2.5 first:pt-1 last:pb-0">
                <div className="gn-ui flex items-center justify-between gap-2 font-semibold text-[var(--ink)]">
                  <span>{renderCitations(branch.title, cluster.sources, jumpToSource)}</span>
                  <Badge className="shrink-0 bg-[var(--surface-subtle)] text-[var(--ink-muted)] tabular-nums">
                    {branch.probabilityRange}
                  </Badge>
                </div>
                <p className="gn-caption mt-1 leading-[1.55] text-[var(--ink-muted)]">{t('aiDesk.observeTheSignal')}{renderCitations(branch.triggerSignal, cluster.sources, jumpToSource)}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section className="pt-3.5 pb-1">
          <h2 className="gn-caption font-semibold text-[var(--ink)]">{t('aiDesk.selectForecastsToRecord')}</h2>
          <div className="mt-2 space-y-1.5">
            {debate.suggestedCapsules.map((cap, idx) => {
              const checked = idx === safeCapsuleIdx
              return (
                <button
                  key={cap.claim}
                  ref={(el) => {
                    capsuleOptionRefs.current[idx] = el
                  }}
                  type="button"
                  aria-pressed={checked}
                  onClick={() => setSelectedCapsuleIdx(idx)}
                  className="gn-pick-row"
                >
                  <div className="gn-ui font-medium leading-[1.5] text-[var(--ink)]">{cap.claim}</div>
                  <div className="gn-meta mt-1 text-[var(--ink-subtle)]">{t('aiDesk.verificationStandards')}{cap.checkCriteria}
                  </div>
                </button>
              )
            })}
          </div>
        </section>
      </div>
    ) : (
      <div className="divide-y divide-[var(--rule)]">
        {cluster.sources.map((src) => {
          const highlighted = highlightedSourceId === src.id
          return (
            <article
              key={src.id}
              data-source-id={src.id}
              ref={(el) => {
                anchorRefs.current[src.id] = el
              }}
              className={cn(
                'py-3.5 first:pt-1 transition-[border-color,background-color,box-shadow]',
                highlighted &&
                  '-mx-1 rounded-[var(--r-sm)] bg-[var(--accent-soft)]/70 px-3 ring-1 ring-[var(--accent-border)]',
              )}
            >
              <div className="gn-meta flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-[var(--accent)] tabular-nums">{formatCitationLabel(src.id, cluster.sources)}</span>
                  <PlatformBadge platform={src.platform} label={src.platform === 'rss' ? src.sourceLabel : undefined} size="sm" />
                </div>
                <EditorialButton
                  type="button"
                  onClick={() => void openExternalUrl(src.url)}
                  variant="plain" className="inline-flex min-h-6 items-center gap-1 px-2 py-0.5 text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--accent)]"
                >
                  <span>{t('common.original')}</span>
                  <ExternalLink size={14} />
                </EditorialButton>
              </div>
              <h3 className="gn-ui mt-1.5 font-semibold text-[var(--ink)]">{src.title}</h3>
              <p className="gn-caption mt-1 leading-[1.6] text-[var(--ink-muted)]">{src.excerpt}</p>
            </article>
          )
        })}
      </div>
    )
  )
}
