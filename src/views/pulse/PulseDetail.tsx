import type { ReactNode } from 'react'
import { CoverageBlindspotStrip } from '@/components/pulse/CoverageBlindspotStrip'
import { EditorialButton } from '@/components/common/EditorialButton'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import { PulseFeedRail } from './PulseFeedRail'
import { PulseScopedFrontPage } from './PulseScopedFrontPage'
import { PulseTopicBody } from './PulseTopicBody'
import type { PulseWorkspaceParts } from './pulse-workspace-model'

export function PulseDetail({ model, rail, subfilters }: PulseWorkspaceParts & { subfilters: ReactNode }) {
  const { rightRailCollapsed, frontPageBridge, frontMode, backToOverview, t } = model
  const { visibleCluster, railClusters, viewToggle, handleExplicitSelectCluster, openClusterInNewTab } = rail
  if (!visibleCluster) return null
  return (
    <SplitWorkspace
      collapsed={rightRailCollapsed}
      peekItems={railClusters.slice(0, 8).map((cluster) => ({
        id: cluster.id,
        title: cluster.headline,
        ...(cluster.category ? { subtitle: cluster.category } : {}),
      }))}
      onPeekOpen={(item) => handleExplicitSelectCluster(item.id)}
      onPeekOpenInNewTab={(item) => openClusterInNewTab(item.id)}
      main={
        <section data-pulse-key-main="" aria-label={t('pulse.realTimeHotspotMainColumn')} className="gn-sheet flex h-full flex-col overflow-hidden">
          {viewToggle}
          {subfilters}
          <CoverageBlindspotStrip topicId={visibleCluster.id} compact className="mx-4 mt-2" />
          {frontPageBridge && <PulseScopedFrontPage model={model} rail={rail} />}
          {frontPageBridge && frontMode !== 'overview' && (
            <div className="flex shrink-0 items-center border-b border-[var(--rule)] px-4 py-1.5">
              <EditorialButton size="sm" variant="ghost" onClick={backToOverview}>{t('pulse.r17.backToOverview')}</EditorialButton>
            </div>
          )}
          <PulseTopicBody model={model} rail={rail} leadCluster={visibleCluster} />
        </section>
      }
      rail={<PulseFeedRail model={model} rail={rail} topicId={visibleCluster.id} />}
    />
  )
}
