import { Badge } from '@/components/common/Badge'
import { useState } from 'react'
import { ExternalLink, RotateCcw, ShieldAlert } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { AddToDossierButton } from '@/components/dossier/AddToDossierButton'
import type { RumorState, TopicRumorItem } from '@/contracts/provenance'
import { formatRelativeTimeZh, openExternalUrl } from '@/lib/format'
import { useI18n } from '@/i18n/useI18n'

const OVERRIDE_STATES: Array<Exclude<RumorState, 'none'>> = [
  'unverified',
  'confirmed',
  'debunked',
  'disputed',
  'market_signal',
]

export function RumorEvidencePanel({
  item,
  onOverride,
  onOpenTopic,
  busy = false,
}: {
  item: TopicRumorItem
  onOverride: (topicId: string, state: RumorState | null, note?: string) => Promise<void>
  onOpenTopic?: (topicId: string) => void
  busy?: boolean
}) {
  const { t } = useI18n()
  const [note, setNote] = useState(item.userOverrideNote ?? '')

  const stateLabel = (s: RumorState): string => {
    switch (s) {
      case 'unverified': return t('r18.rumor.state.unverified')
      case 'confirmed': return t('r18.rumor.state.confirmed')
      case 'debunked': return t('r18.rumor.state.debunked')
      case 'disputed': return t('r18.rumor.state.disputed')
      case 'market_signal': return t('r18.rumor.state.marketSignal')
      default: return t('r18.rumor.state.none')
    }
  }

  return (
    <div className="space-y-4 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--sheet)] p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="gn-meta flex flex-wrap items-center gap-2 text-[var(--ink-muted)]">
            <Badge className="border-[var(--rule)] bg-[var(--surface-tint)] px-2 text-[var(--ink)]">
              {stateLabel(item.effectiveState)}
            </Badge>
            {item.userOverrideState && (
              <span className="text-[var(--accent)]">{t('r18.rumor.userOverridden')}</span>
            )}
            <span>{formatRelativeTimeZh(item.updatedAt)}</span>
          </div>
          <h3 className="font-editorial gn-section-title mt-1.5 font-semibold text-[var(--ink)]">
            {item.headline}
          </h3>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <AddToDossierButton
            itemKind="topic"
            entityId={item.topicId}
            title={item.headline}
            excerpt={item.summary}
            compact
          />
          {onOpenTopic && (
            <EditorialButton size="sm" variant="secondary" onClick={() => onOpenTopic(item.topicId)}>
              {t('r18.rumor.openTopic')}
            </EditorialButton>
          )}
        </div>
      </div>

      <div className="gn-caption flex items-start gap-2 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] px-3 py-2 text-[var(--ink-muted)]">
        <ShieldAlert size={14} className="mt-0.5 shrink-0 text-[var(--accent)]" />
        <span>{t('r18.rumor.neutralDisclaimer')}</span>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {item.beforeEvidence && (
          <div className="rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-subtle)] p-3">
            <div className="gn-meta font-semibold text-[var(--ink-muted)]">{t('r18.rumor.beforeEvidence')}</div>
            <p className="gn-body mt-1.5 text-[var(--ink)]">“{item.beforeEvidence.snippet}”</p>
            <div className="gn-meta mt-2 flex items-center justify-between gap-2 text-[var(--ink-subtle)]">
              <span className="truncate">{item.beforeEvidence.label}</span>
              <EditorialButton
                type="button"
                onClick={() => void openExternalUrl(item.beforeEvidence!.url)}
                variant="link" className="inline-flex shrink-0 items-center gap-1 text-[var(--accent)] hover:underline"
              >
                <span>{t('r18.rumor.viewSource')}</span>
                <ExternalLink size={14} />
              </EditorialButton>
            </div>
          </div>
        )}
        {item.afterEvidence && (
          <div className="rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-subtle)] p-3">
            <div className="gn-meta font-semibold text-[var(--ink-muted)]">{t('r18.rumor.afterEvidence')}</div>
            <p className="gn-body mt-1.5 text-[var(--ink)]">“{item.afterEvidence.snippet}”</p>
            <div className="gn-meta mt-2 flex items-center justify-between gap-2 text-[var(--ink-subtle)]">
              <span className="truncate">{item.afterEvidence.label}</span>
              <EditorialButton
                type="button"
                onClick={() => void openExternalUrl(item.afterEvidence!.url)}
                variant="link" className="inline-flex shrink-0 items-center gap-1 text-[var(--accent)] hover:underline"
              >
                <span>{t('r18.rumor.viewSource')}</span>
                <ExternalLink size={14} />
              </EditorialButton>
            </div>
          </div>
        )}
      </div>

      <div className="space-y-2 border-t border-[var(--rule)] pt-3">
        <div className="gn-caption font-medium text-[var(--ink-muted)]">{t('r18.rumor.manualOverrideTitle')}</div>
        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t('r18.rumor.overrideNotePlaceholder')}
          className="gn-caption w-full rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--sheet)] px-2.5 py-1.5 text-[var(--ink)]"
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {OVERRIDE_STATES.map((st) => (
            <EditorialButton
              key={st}
              size="sm"
              variant={item.effectiveState === st ? 'primary' : 'secondary'}
              disabled={busy}
              onClick={() => void onOverride(item.topicId, st, note)}
            >
              {stateLabel(st)}
            </EditorialButton>
          ))}
          {item.userOverrideState && (
            <EditorialButton
              size="sm"
              variant="ghost"
              disabled={busy}
              icon={<RotateCcw size={14} />}
              onClick={() => void onOverride(item.topicId, null)}
            >
              {t('r18.rumor.resetOverride')}
            </EditorialButton>
          )}
        </div>
      </div>
    </div>
  )
}
