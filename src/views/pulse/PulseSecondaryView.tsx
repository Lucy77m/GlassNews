import { EditorialButton } from '@/components/common/EditorialButton'
import { inSafeMode } from '@/platform/stability'
import { EntityArchiveWorkspace } from './EntityArchiveWorkspace'
import { ProgressWorkspace } from './ProgressWorkspace'
import { RadarWorkspace } from './RadarWorkspace'
import { RumorDeskWorkspace } from './RumorDeskWorkspace'
import type { PulseWorkspaceParts } from './pulse-workspace-model'

export function PulseSecondaryView({ model, rail }: PulseWorkspaceParts) {
  const { category, viewToggle, handleSelectFromRadar } = rail
  const {
    allClusters, archiveCandidates, archiveEntity, clusters, onToast, onToggleSaveArticle,
    revision, rightRailCollapsed, savedUrls, settings, setViewMode, t, viewMode, webViewSuppressed,
  } = model
  const topicOf = (topicId: string) => (allClusters ?? clusters).find(({ id }) => id === topicId)
  if (inSafeMode && (viewMode === 'radar'||viewMode === 'entity-archive')) {
    return <EditorialButton onClick={()=>setViewMode('front')}>{t('r24.safe')} · {t('r24.home')}</EditorialButton>
  }
  if (viewMode === 'rumors') {
    return <section className="gn-sheet flex h-full min-h-0 flex-col">
      {viewToggle}
      <RumorDeskWorkspace revision={revision} onSelectTopic={handleSelectFromRadar} onToast={onToast} />
    </section>
  }

  if (viewMode === 'entity-archive') {
    return <section className="gn-sheet flex h-full min-h-0 flex-col">
      {viewToggle}
      <EntityArchiveWorkspace
        onExplore={() => setViewMode('front')}
        initialEntity={archiveEntity}
        candidateEntities={archiveCandidates}
        recentClusters={allClusters ?? clusters}
        revision={revision}
        rightRailCollapsed={rightRailCollapsed}
        onSelectTopic={handleSelectFromRadar}
        onToast={onToast}
      />
    </section>
  }

  if (viewMode === 'catch-up') {
    return <section className="gn-sheet flex h-full min-h-0 flex-col">
      {viewToggle}
      <ProgressWorkspace settings={settings} onExplore={() => setViewMode('front')} mode="catch-up" topicOf={topicOf} category={category ?? 'all'} revision={revision}
        savedUrls={savedUrls} onSave={onToggleSaveArticle} webViewSuppressed={webViewSuppressed} />
    </section>
  }

  if (viewMode === 'radar') {
    return (
      <section aria-label={t('pulse.24HourHotList')} className="gn-sheet flex h-full flex-col overflow-hidden">
        <RadarWorkspace model={model} topicOf={topicOf} settings={settings} onExplore={() => setViewMode('front')} category={category ?? 'all'} revision={revision}
          savedUrls={savedUrls} onSave={onToggleSaveArticle} onSelectTopic={handleSelectFromRadar}
          webViewSuppressed={webViewSuppressed} />
      </section>
    )
  }
  return null
}
