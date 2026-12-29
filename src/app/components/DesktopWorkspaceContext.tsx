import { useEffect, useState } from 'react'
import { getR37Bridge } from '@/platform/r37-bridge'
import { ChannelDirectory } from '@/components/shell/ChannelDirectory'
import { ContextTabs } from '@/components/shell/ContextTabs'
import { CATEGORY_LABELS } from '@/lib/workspace-filters'
import { GitHubSidebarNav } from '@/views/github/GitHubSidebarNav'
import { watchGroupOf } from '@/views/watchlist/watch-groups'
import type { UseI18nResult } from '@/i18n/useI18n'
import type { useDesktopWorkspace } from '../hooks/useDesktopWorkspace'

type Workspace = ReturnType<typeof useDesktopWorkspace>
type Translate = UseI18nResult['t']
const AI_TITLES = {
  debate: 'common.multiPartyResearchAndJudgment',
  swarm: 'common.trendDeduction',
  ledger: 'common.forecastReview',
} as const

export function desktopContextLabel(workspace: Workspace, t: Translate) {
  const { view, channelMode, activeChannel, setNewsstandFilter, setChannelMode, activeAiTab } = workspace
  if (view === 'ai_desk') return t(AI_TITLES[activeAiTab]) + ' · ' + t('common.aiDeskHint')
  if (view !== 'channels') return undefined
  if (channelMode === 'overview') return t('common.newsstandOverview')
  return (
    <>
      <button type="button" className="app-no-drag cursor-pointer hover:text-[var(--ink)] hover:underline"
        title={t('common.returnToTheNewsstandOf')}
        onClick={() => {
          if (activeChannel) setNewsstandFilter(activeChannel.category)
          setChannelMode('overview')
        }}>
        {activeChannel ? CATEGORY_LABELS[activeChannel.category] : t('common.all')}
      </button>
      <span aria-hidden> / </span>
      <span className="truncate text-[var(--ink)]">{activeChannel?.label ?? t('common.channel')}</span>
    </>
  )
}

export function desktopContextNavigation(workspace: Workspace, t: Translate, navRef?: (node: HTMLDivElement | null) => void) {
  if (workspace.settingsOpen) return <div ref={navRef} data-settings-sidebar="" />
  const { view, channelMode, activeChannel, channelDirectory, settings } = workspace
  switch (view) {
    case 'channels':
      return <ChannelDirectory
        model={channelDirectory} mode={channelMode} active={activeChannel}
        globalMode={settings.sources.networkMode === 'global'} motionOff={settings.motion.mode === 'off'}
        onOpenNewsstand={() => workspace.setChannelMode('overview')}
        onSelect={workspace.openChannelEntry} onTogglePin={workspace.toggleChannelPin}
        onReorderPinned={workspace.reorderChannelPin} />
    case 'github':
      return <GitHubSidebarNav language={workspace.githubLanguage} topic={workspace.githubTopic}
        onLanguage={workspace.setGitHubLanguage} onTopic={workspace.setGitHubTopic} />
    case 'watchlist':
      return <WatchTabs workspace={workspace} t={t} />
    case 'ai_desk':
      return <ContextTabs label={t('common.aiResearchAndJudgmentOf')} value={workspace.activeAiTab} onChange={workspace.setAiDeskTab}
        items={[
          ['debate', t(AI_TITLES.debate)], ['swarm', t(AI_TITLES.swarm)], ['ledger', t(AI_TITLES.ledger), workspace.dueReviewCapsules.length],
        ]} />
    default: return undefined
  }
}

function WatchTabs({ workspace, t }: { workspace: Workspace; t: Translate }) {
  const [localCount, setLocalCount] = useState<number>()
  const { watchTab, clustersRevision } = workspace
  useEffect(() => {
    let current = true
    void getR37Bridge()?.localDocs?.queryPage?.({ limit: 1, offset: 0, format: 'all', query: '' })
      .then(page => { if (current) setLocalCount(page.total) }).catch(() => {})
    return () => { current = false }
  }, [watchTab, clustersRevision])
  const watching = Object.values(workspace.effectiveTrackings).filter(item => item.status === 'watching').length
  return <ContextTabs label={t('common.switchBetweenFollowingAndFavorites')} value={watchGroupOf(watchTab)} onChange={workspace.setWatchTab}
    items={[
      ['topics', t('r41.watch.follow'), watching], ['saved', t('r41.watch.saved'), workspace.savedArticles.length],
      ['local', t('r34.localDocs.subTab'), localCount], ['highlights', t('r41.watch.notes'), workspace.highlightsCount],
    ]} />
}
