import type { ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import { MenuItem, MoreActions } from '@/components/common/MoreActions'
import { EditorialButton } from '@/components/common/EditorialButton'
import { SegmentedControl } from '@/components/settings/controls/SegmentedControl'
import { extractEntityCandidates } from '@/core/entity-extract-pure'
import { getProgressBridge } from '@/platform/progress-bridge'
import { getProvenanceBridge } from '@/platform/provenance-bridge'
import type { PulseWorkspaceModel } from './pulse-workspace-model'

const SUB_VIEW_LABELS = {
  rumors: 'r18.rumor.deskButton',
  'entity-archive': 'r23.pulse.entityArchive',
  'catch-up': 'pulse.r16.catchUp',
} as const

export function PulseViewToggle({ model, children }: {
  model: PulseWorkspaceModel
  /** Extra switch of the current view, shown at the end of the bar. */
  children?: ReactNode
}) {
  const { setViewMode, t, viewMode } = model
  const subView = viewMode === 'front' || viewMode === 'radar' ? null : viewMode
  const active = subView && t(SUB_VIEW_LABELS[subView])
  return (
    <>
    <div data-pulse-views="" className="relative z-20 flex shrink-0 items-center justify-between gap-2 border-b border-[var(--rule)] px-3 py-1">
      {model.frontPageBridge && model.frontMode !== 'overview' && viewMode === 'front' &&
        <EditorialButton variant="ghost" className="shrink-0" onClick={model.backToOverview}>{t('pulse.r17.backToOverview')}</EditorialButton>}
      <div className="min-w-0"><SegmentedControl
        ariaLabel={t('pulse.liveHotspotViewSwitching')}
        compact
        value={viewMode === 'radar' ? 'radar' : 'front'}
        onChange={setViewMode}
        options={[
          { value: 'front', label: t('pulse.intensiveReadingOfTheFront') },
          { value: 'radar', label: t('pulse.r16.trends') },
        ]}
      /></div>
      {children && <div className="ml-auto shrink-0">{children}</div>}
      <PulseViewMenu model={model} />
    </div>
    {active && <div data-pulse-tool-bar="" className="flex shrink-0 items-center gap-2 border-b border-[var(--rule)] bg-[var(--surface-tint)] px-3 py-1">
      <EditorialButton variant="ghost" icon={<ArrowLeft size={14} />} onClick={() => setViewMode('front')}>{t('r41.tools.back')}</EditorialButton>
      <span className="gn-ui min-w-0 truncate text-[var(--ink-muted)]">{t('r41.tools')} · <strong className="font-semibold text-[var(--ink)]">{active}</strong></span>
    </div>}
    </>
  )
}

function PulseViewMenu({ model }: { model: PulseWorkspaceModel }) {
  const { clusters, selectedClusterId, setArchiveCandidates, setArchiveEntity, setViewMode, t, viewMode } = model
  const toggleArchive = () => {
    if (viewMode === 'entity-archive') { setViewMode('front'); return }
    const current = clusters.find((cluster) => cluster.id === selectedClusterId)
    const candidates = current
      ? extractEntityCandidates({ headline: current.headline, summary: current.neutralSummary, aiTags: current.aiTags })
      : []
    setArchiveCandidates(candidates)
    setArchiveEntity(candidates[0] ?? '')
    setViewMode('entity-archive')
  }
  return (
    <MoreActions label={t('r41.tools')} text>
      {getProvenanceBridge() && (
        <MenuItem data-testid="open-rumor-desk-btn" checked={viewMode === 'rumors'}
          onClick={() => setViewMode(viewMode === 'rumors' ? 'front' : 'rumors')}>
          {t('r18.rumor.deskButton')}
        </MenuItem>
      )}
      <MenuItem data-testid="open-entity-archive-btn" checked={viewMode === 'entity-archive'}
        onClick={toggleArchive}>
        {t('r23.pulse.entityArchive')}
      </MenuItem>
      {getProgressBridge() && (
        <MenuItem checked={viewMode === 'catch-up'}
          onClick={() => setViewMode(viewMode === 'catch-up' ? 'front' : 'catch-up')}>
          {t('pulse.r16.catchUp')}
        </MenuItem>
      )}
    </MoreActions>
  )
}
