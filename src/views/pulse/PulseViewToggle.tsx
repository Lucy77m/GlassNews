import { EditorialButton } from '@/components/common/EditorialButton'
import { SegmentedControl } from '@/components/settings/controls/SegmentedControl'
import { extractEntityCandidates } from '@/core/entity-extract-pure'
import { getProgressBridge } from '@/platform/progress-bridge'
import { getProvenanceBridge } from '@/platform/provenance-bridge'
import type { PulseWorkspaceModel } from './pulse-workspace-model'

export function PulseViewToggle({ model }: { model: PulseWorkspaceModel }) {
  const { clusters, selectedClusterId, setArchiveCandidates, setArchiveEntity, setViewMode, t, viewMode } = model
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--rule)] px-4 py-1.5">
      <div className="shrink-0"><SegmentedControl
        ariaLabel={t('pulse.liveHotspotViewSwitching')}
        compact
        value={viewMode === 'catch-up' || viewMode === 'rumors' || viewMode === 'entity-archive' ? 'front' : viewMode}
        onChange={setViewMode}
        options={[
          { value: 'front', label: t('pulse.intensiveReadingOfTheFront') },
          { value: 'radar', label: t('pulse.r16.trends') },
        ]}
      /></div>
      <div className="flex items-center gap-1.5">
        {getProvenanceBridge() && (
          <EditorialButton size="sm" variant="ghost" data-testid="open-rumor-desk-btn" aria-pressed={viewMode === 'rumors'}
            onClick={() => setViewMode(viewMode === 'rumors' ? 'front' : 'rumors')}>
            {t('r18.rumor.deskButton')}
          </EditorialButton>
        )}
        <EditorialButton size="sm" variant="ghost" data-testid="open-entity-archive-btn" aria-pressed={viewMode === 'entity-archive'}
          onClick={() => {
            if (viewMode === 'entity-archive') { setViewMode('front'); return }
            const current = clusters.find((cluster) => cluster.id === selectedClusterId)
            const candidates = current
              ? extractEntityCandidates({
                  headline: current.headline,
                  summary: current.neutralSummary,
                  aiTags: current.aiTags,
                })
              : []
            setArchiveCandidates(candidates)
            setArchiveEntity(candidates[0] ?? '')
            setViewMode('entity-archive')
          }}>
          {t('r23.pulse.entityArchive')}
        </EditorialButton>
        {viewMode !== 'radar' && getProgressBridge() ? (
          <EditorialButton size="sm" variant="ghost" aria-pressed={viewMode === 'catch-up'}
            onClick={() => setViewMode(viewMode === 'catch-up' ? 'front' : 'catch-up')}>
            {t('pulse.r16.catchUp')}
          </EditorialButton>
        ) : <span className="gn-meta truncate text-[var(--ink-subtle)]">
          {viewMode === 'front' ? t('pulse.65FrontPageFeature35') : t('pulse.24HourPeriodByPeriod')}
        </span>}
      </div>
    </div>
  )
}
