import type { ReactNode } from 'react'
import { PulseScopedFrontPage } from './PulseScopedFrontPage'
import { PulseTopicBody } from './PulseTopicBody'
import type { PulseWorkspaceParts } from './pulse-workspace-model'

export function PulseDetail({ model, rail, subfilters }: PulseWorkspaceParts & { subfilters: ReactNode }) {
  const { frontPageBridge, rememberScroll, t } = model
  const { visibleCluster, viewToggle } = rail
  if (!visibleCluster) return null
  return (
    <section data-pulse-key-main="" onScrollCapture={rememberScroll} aria-label={t('pulse.realTimeHotspotMainColumn')} className="gn-sheet flex h-full flex-col overflow-hidden">
      {viewToggle}
      {subfilters}
      {frontPageBridge && <PulseScopedFrontPage model={model} rail={rail} />}
      <PulseTopicBody model={model} rail={rail} leadCluster={visibleCluster} />
    </section>
  )
}
