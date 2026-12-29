import { Badge } from '@/components/common/Badge'
import { EditorialButton } from '@/components/common/EditorialButton'
import { useEffect, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import type { ProvenanceKind, TopicProvenancePacket } from '@/contracts/provenance'
import { getProvenanceBridge } from '@/platform/provenance-bridge'
import { useI18n } from '@/i18n/useI18n'

export function useTopicProvenance(topicId: string): TopicProvenancePacket | null {
  const [packet, setPacket] = useState<TopicProvenancePacket | null>(null)
  useEffect(() => {
    const bridge = getProvenanceBridge()
    if (!bridge || !topicId) {
      setPacket(null)
      return
    }
    let active = true
    void bridge.getTopicProvenance(topicId).then((res) => {
      if (active) setPacket(res)
    }).catch(() => {
      if (active) setPacket(null)
    })
    return () => { active = false }
  }, [topicId])
  return packet
}

export function ProvenanceBadge({ kind }: { kind?: ProvenanceKind }) {
  const { t } = useI18n()
  if (!kind || kind === 'unknown') return null
  const label =
    kind === 'earliest_observed'
      ? t('pulse.earlyReport')
      : kind === 'primary_clue'
        ? t('r18.provenance.officialDomain')
        : kind === 'secondary_attribution'
          ? t('r18.provenance.citedAttribution')
          : t('r18.provenance.syndicatedReprint')

  return (
    <Badge className="border-[var(--rule)] bg-[var(--surface-tint)] text-[var(--ink-muted)]">
      {kind === 'earliest_observed' ? <span title={t('pulse.earlyReportHint')}>{label}</span> : label}
    </Badge>
  )
}

export function ReprintSummaryBanner({
  packet,
  collapsed,
  onToggleCollapse,
}: {
  packet: TopicProvenancePacket
  collapsed: boolean
  onToggleCollapse: () => void
}) {
  const { t } = useI18n()
  const { independentSourceCount, totalSourceCount, reprintCollapsedCount } = packet.primaryAndTimeline
  if (reprintCollapsedCount <= 0) return null

  return (
    <div className="gn-meta mb-2 flex flex-wrap items-center justify-between gap-2 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] px-3 py-1.5 text-[var(--ink-muted)]">
      <span>
        {t('r18.provenance.coverageSummary', {
          independent: independentSourceCount,
          total: totalSourceCount,
          reprints: reprintCollapsedCount,
        })}
      </span>
      <EditorialButton
        type="button"
        onClick={onToggleCollapse}
        variant="link" className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline"
      >
        {collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
        <span>{collapsed ? t('r18.provenance.expandReprints') : t('r18.provenance.collapseReprints')}</span>
      </EditorialButton>
    </div>
  )
}
