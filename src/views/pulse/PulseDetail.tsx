import type { ReactNode } from 'react'
import { CoverageBlindspotStrip } from '@/components/pulse/CoverageBlindspotStrip'
import { EditorialButton } from '@/components/common/EditorialButton'
import { PulseScopedFrontPage } from './PulseScopedFrontPage'
import { PulseTopicBody } from './PulseTopicBody'
import type { PulseWorkspaceParts } from './pulse-workspace-model'

export function PulseDetail({ model, rail, subfilters }: PulseWorkspaceParts & { subfilters: ReactNode }) {
  const { frontPageBridge, frontMode, backToOverview, rememberScroll, t } = model
  const { visibleCluster, viewToggle } = rail
  if (!visibleCluster) return null
  return (
    <section data-pulse-key-main="" onScrollCapture={rememberScroll} aria-label={t('pulse.realTimeHotspotMainColumn')} className="gn-sheet flex h-full flex-col overflow-hidden">
      {viewToggle}
      {subfilters}
      {frontPageBridge && <PulseScopedFrontPage model={model} rail={rail} />}
      {frontPageBridge && frontMode !== 'overview' && (
        <div className="flex shrink-0 items-center border-b border-[var(--rule)] px-4 py-1.5">
          <EditorialButton size="sm" variant="ghost" onClick={backToOverview}>{t('pulse.r17.backToOverview')}</EditorialButton>
        </div>
      )}
      {frontMode === 'reading' && <CoverageBlindspotStrip topicId={visibleCluster.id} compact className="mx-4 my-2" />}
      <PulseTopicBody model={model} rail={rail} leadCluster={visibleCluster} />
    </section>
  )
}
