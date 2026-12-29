import { MenuItem, MoreActions } from '@/components/common/MoreActions'
import { EditorialButton } from '@/components/common/EditorialButton'
import { SegmentedControl } from '@/components/settings/controls/SegmentedControl'
import { extractEntityCandidates } from '@/core/entity-extract-pure'
import { getProgressBridge } from '@/platform/progress-bridge'
import { getProvenanceBridge } from '@/platform/provenance-bridge'
import type { PulseWorkspaceModel } from './pulse-workspace-model'

export function PulseViewToggle({ model }: { model: PulseWorkspaceModel }) {
  const { clusters, selectedClusterId, setArchiveCandidates, setArchiveEntity, setViewMode, t, viewMode } = model
  const active = viewMode === 'rumors' ? t('r18.rumor.deskButton')
    : viewMode === 'entity-archive' ? t('r23.pulse.entityArchive')
    : viewMode === 'catch-up' ? t('pulse.r16.catchUp') : null
  return (
    <div data-pulse-views="" className="relative z-20 flex shrink-0 items-center justify-between gap-2 border-b border-[var(--rule)] px-3 py-1">
      {model.frontPageBridge && model.frontMode !== 'overview' && !active && viewMode === 'front' &&
        <EditorialButton variant="ghost" onClick={model.backToOverview}>{t('pulse.r17.backToOverview')}</EditorialButton>}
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
      {active && <EditorialButton variant="ghost" onClick={() => setViewMode('front')}>{active} · {t('common.return')}</EditorialButton>}
      <MoreActions label={t('common.moreActions')}>
        {getProvenanceBridge() && (
          <MenuItem data-testid="open-rumor-desk-btn" checked={viewMode === 'rumors'}
            onClick={() => setViewMode(viewMode === 'rumors' ? 'front' : 'rumors')}>
            {t('r18.rumor.deskButton')}
          </MenuItem>
        )}
        <MenuItem data-testid="open-entity-archive-btn" checked={viewMode === 'entity-archive'}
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
        </MenuItem>
        {viewMode !== 'radar' && getProgressBridge() ? (
          <MenuItem checked={viewMode === 'catch-up'}
            onClick={() => setViewMode(viewMode === 'catch-up' ? 'front' : 'catch-up')}>
            {t('pulse.r16.catchUp')}
          </MenuItem>
        ) : <span className="gn-meta truncate text-[var(--ink-subtle)]">
          {viewMode === 'front' ? t('pulse.65FrontPageFeature35') : t('pulse.24HourPeriodByPeriod')}
        </span>}
      </MoreActions>
    </div>
  )
}
