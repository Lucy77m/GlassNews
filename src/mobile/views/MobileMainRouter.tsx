import { lazy, Suspense } from 'react'
import type { MobileStackRoute, MobileTabId } from '@/mobile/MobileApp'
import type { useMobileAudio } from '@/mobile/hooks/useMobileAudio'
import type { useMobileWorkspace } from '@/mobile/hooks/useMobileWorkspace'

const MobileHotTab = lazy(() => import('./MobileHotTab').then((m) => ({ default: m.MobileHotTab })))
const MobileTopicDetailView = lazy(() =>
  import('./MobileTopicDetailView').then((m) => ({ default: m.MobileTopicDetailView })),
)
const MobileChannelsTab = lazy(() =>
  import('./MobileChannelsTab').then((m) => ({ default: m.MobileChannelsTab })),
)
const MobileChannelFeedView = lazy(() =>
  import('./MobileChannelFeedView').then((m) => ({ default: m.MobileChannelFeedView })),
)
const MobileDirectorySheet = lazy(() =>
  import('./MobileDirectorySheet').then((m) => ({ default: m.MobileDirectorySheet })),
)
const MobileLibraryTab = lazy(() =>
  import('./MobileLibraryTab').then((m) => ({ default: m.MobileLibraryTab })),
)
const MobileSettingsTab = lazy(() =>
  import('./MobileSettingsTab').then((m) => ({ default: m.MobileSettingsTab })),
)
const MobileDiagnosticsSheet = lazy(() =>
  import('./MobileDiagnosticsSheet').then((m) => ({ default: m.MobileDiagnosticsSheet })),
)
const MobileReaderView = lazy(() =>
  import('./MobileReaderView').then((m) => ({ default: m.MobileReaderView })),
)
const MobileRumorDeskView = lazy(() =>
  import('./MobileRumorDeskView').then((m) => ({ default: m.MobileRumorDeskView })),
)
const MobileCopilotView = lazy(() =>
  import('./MobileCopilotView').then((m) => ({ default: m.MobileCopilotView })),
)
const MobileDossierView = lazy(() =>
  import('./MobileDossierView').then((m) => ({ default: m.MobileDossierView })),
)
const MobileBriefingView = lazy(() =>
  import('./MobileBriefingView').then((m) => ({ default: m.MobileBriefingView })),
)
const MobileSearchView = lazy(() =>
  import('./MobileSearchView').then((m) => ({ default: m.MobileSearchView })),
)
const MobileSmartChannelsView = lazy(() =>
  import('./MobileSmartChannelsView').then((m) => ({ default: m.MobileSmartChannelsView })),
)
const MobileRulesView = lazy(() =>
  import('./MobileRulesView').then((m) => ({ default: m.MobileRulesView })),
)
const MobileAboutView = lazy(() =>
  import('./MobileAboutView').then((m) => ({ default: m.MobileAboutView })),
)
const MobilePrivacyView = lazy(() =>
  import('./MobilePrivacyView').then((m) => ({ default: m.MobilePrivacyView })),
)

type WorkspaceState = ReturnType<typeof useMobileWorkspace>
type AudioControllerState = ReturnType<typeof useMobileAudio>

interface MobileMainRouterProps {
  ws: WorkspaceState
  audio: AudioControllerState
  activeTab: MobileTabId
  activeRoute: MobileStackRoute | null
  onPushRoute: (route: MobileStackRoute) => void
  onPopRoute: () => void
  onTogglePack: (packId: string, requiresGlobal: boolean) => void
}

function extractSourceChannelId(rawPayload: string): string | null {
  if (!rawPayload) return null
  try {
    const parsed = JSON.parse(rawPayload) as { channelId?: unknown }
    return typeof parsed.channelId === 'string' && parsed.channelId ? parsed.channelId : null
  } catch {
    return null
  }
}

function matchesChannelSource(
  source: { platform: string; source_label: string; raw_payload: string },
  channelId: string,
  title: string,
): boolean {
  const taggedChannelId = extractSourceChannelId(source.raw_payload)
  if (taggedChannelId) {
    return taggedChannelId === channelId
  }
  if (channelId.startsWith('rss-preset:') || channelId.startsWith('custom-feed:')) {
    return source.platform === 'rss' && source.source_label === title
  }
  return source.platform === channelId
}

export function MobileMainRouter(props: MobileMainRouterProps) {
  return (
    <Suspense
      fallback={
        <div
          className="gn-mobile-card p-6 text-center text-sm text-[var(--muted)]"
          data-testid="mobile-route-loading"
        >
          {props.ws.t('common.loading')}
        </div>
      }
    >
      <MobileMainRouterContent {...props} />
    </Suspense>
  )
}

function MobileMainRouterContent({
  ws,
  audio,
  activeTab,
  activeRoute,
  onPushRoute,
  onPopRoute,
  onTogglePack,
}: MobileMainRouterProps) {
  if (activeRoute?.kind === 'topic') {
    return (
      <MobileTopicDetailView
        repo={ws.repo}
        settings={ws.settings}
        topic={ws.topics.find((item) => item.id === activeRoute.topicId) ?? null}
        linkedSources={ws.sources.filter((s) =>
          ws.topicSources.some((l) => l.topic_id === activeRoute.topicId && l.source_id === s.id),
        )}
        tracking={ws.trackings.find((tr) => tr.topic_id === activeRoute.topicId) ?? null}
        bookmarks={ws.bookmarks}
        readKeys={ws.readKeys}
        t={ws.t}
        onToggleTracking={(topic) => void ws.actions.toggleTracking(topic)}
        onTogglePin={(topicId) => void ws.actions.togglePin(topicId)}
        onToggleBookmark={(src, tid) => void ws.actions.toggleSourceBookmark(src, tid)}
        onOpenReader={(url, title, topicId) => onPushRoute({ kind: 'reader', url, title, topicId })}
        onPlayPodcast={(input) => void audio.startPodcast(input)}
        onShowToast={ws.showToast}
      />
    )
  }

  if (activeRoute?.kind === 'channel') {
    return (
      <MobileChannelFeedView
        repo={ws.repo}
        channelId={activeRoute.channelId}
        title={activeRoute.title}
        sources={ws.sources.filter((s) =>
          matchesChannelSource(s, activeRoute.channelId, activeRoute.title),
        )}
        readKeys={ws.readKeys}
        t={ws.t}
        onSynced={ws.reloadSnapshot}
        onMarkAllRead={ws.actions.markAllRead}
        onOpenReader={(url, title) => onPushRoute({ kind: 'reader', url, title })}
        onShowToast={ws.showToast}
      />
    )
  }

  if (activeRoute?.kind === 'reader') {
    const currentNorm = activeRoute.url
    const candidates = [
      ...ws.sources.filter((s) => !s.audio_url).map((s) => ({ url: s.url, title: s.title })),
      ...ws.articles.map((a) => ({ url: a.url, title: a.title })),
    ]
    const seen = new Set<string>()
    const ordered = candidates.filter((c) => {
      if (seen.has(c.url)) return false
      seen.add(c.url)
      return true
    })
    const idx = ordered.findIndex((c) => c.url === currentNorm)
    const articleNav = {
      prev: idx > 0 ? ordered[idx - 1] : null,
      next: idx >= 0 && idx < ordered.length - 1 ? ordered[idx + 1] : null,
    }
    return (
      <MobileReaderView
        key={activeRoute.url}
        repo={ws.repo}
        url={activeRoute.url}
        title={activeRoute.title}
        topicId={activeRoute.topicId}
        settings={ws.settings}
        bookmarks={ws.bookmarks}
        highlights={ws.highlights}
        sources={ws.sources}
        networkInfo={ws.networkInfo}
        audio={audio}
        articleNav={articleNav}
        t={ws.t}
        onOpenReader={(url, title, topicId) => onPushRoute({ kind: 'reader', url, title, topicId })}
        onCreateHighlight={ws.actions.createHighlight}
        onUpdateHighlight={ws.actions.updateHighlight}
        onDeleteHighlight={ws.actions.deleteHighlight}
        onChanged={ws.reloadSnapshot}
        onUpdateSettings={ws.updateSettings}
        onShowToast={ws.showToast}
      />
    )
  }

  if (activeRoute?.kind === 'directory') {
    return (
      <MobileDirectorySheet
        feeds={ws.feeds}
        t={ws.t}
        onSubscribeEntry={async (feed) => {
          await ws.actions.upsertFeed(feed)
          ws.showToast(ws.t('mobile.channels.rssAdded'))
        }}
      />
    )
  }

  if (activeRoute?.kind === 'diagnostics') {
    return (
      <MobileDiagnosticsSheet
        repo={ws.repo}
        adapterStates={ws.adapterStates}
        t={ws.t}
        onSynced={ws.reloadSnapshot}
        onShowToast={ws.showToast}
      />
    )
  }

  if (activeRoute?.kind === 'rumor-desk') {
    return (
      <MobileRumorDeskView
        repo={ws.repo}
        t={ws.t}
        onOpenTopic={(topicId) => onPushRoute({ kind: 'topic', topicId })}
        onOpenReader={(url, title) => onPushRoute({ kind: 'reader', url, title })}
        onShowToast={ws.showToast}
      />
    )
  }

  if (activeRoute?.kind === 'copilot') {
    return (
      <MobileCopilotView
        repo={ws.repo}
        t={ws.t}
        onOpenReader={(url, title) => onPushRoute({ kind: 'reader', url, title })}
        onShowToast={ws.showToast}
      />
    )
  }

  if (activeRoute?.kind === 'dossier') {
    return (
      <MobileDossierView
        repo={ws.repo}
        dossierId={activeRoute.dossierId}
        t={ws.t}
        onDeleted={onPopRoute}
        onOpenReader={(url, title) => onPushRoute({ kind: 'reader', url, title })}
        onShowToast={ws.showToast}
      />
    )
  }

  if (activeRoute?.kind === 'briefing') {
    return (
      <MobileBriefingView
        repo={ws.repo}
        t={ws.t}
        onOpenTopic={(topicId) => onPushRoute({ kind: 'topic', topicId })}
        onShowToast={ws.showToast}
      />
    )
  }

  if (activeRoute?.kind === 'search') {
    return (
      <MobileSearchView
        repo={ws.repo}
        t={ws.t}
        onOpenTopic={(topicId) => onPushRoute({ kind: 'topic', topicId })}
        onOpenReader={(url, title) => onPushRoute({ kind: 'reader', url, title })}
      />
    )
  }

  if (activeRoute?.kind === 'smart-channels') {
    return (
      <MobileSmartChannelsView
        repo={ws.repo}
        t={ws.t}
        onOpenTopic={(topicId) => onPushRoute({ kind: 'topic', topicId })}
        onShowToast={ws.showToast}
      />
    )
  }

  if (activeRoute?.kind === 'rules') {
    return (
      <MobileRulesView
        repo={ws.repo}
        t={ws.t}
        onShowToast={ws.showToast}
        onReloadSnapshot={ws.reloadSnapshot}
      />
    )
  }

  if (activeRoute?.kind === 'about') return <MobileAboutView t={ws.t} />
  if (activeRoute?.kind === 'privacy') return <MobilePrivacyView t={ws.t} />

  if (activeTab === 'hot') {
    return (
      <MobileHotTab
        repo={ws.repo}
        settings={ws.settings}
        topics={ws.topics}
        sources={ws.sources}
        topicSources={ws.topicSources}
        adapterStates={ws.adapterStates}
        bookmarks={ws.bookmarks}
        readKeys={ws.readKeys}
        syncing={ws.syncing}
        offlinePackProgress={ws.offlinePackProgress}
        t={ws.t}
        onRefresh={() => void ws.handleRefresh()}
        onSwitchToGlobal={() => void ws.updateSettings({ networkMode: 'global' })}
        onDismissGlobalHint={() => void ws.updateSettings({ dismissedGlobalHint: true })}
        onOpenTopic={(topicId) => onPushRoute({ kind: 'topic', topicId })}
        onOpenReader={(url, title, topicId) => onPushRoute({ kind: 'reader', url, title, topicId })}
        onOpenDiagnostics={() => onPushRoute({ kind: 'diagnostics' })}
        onOpenRumorDesk={() => onPushRoute({ kind: 'rumor-desk' })}
        onToggleHideRumors={() =>
          void ws.updateSettings({
            hideUnverifiedRumorsInFeed: !ws.settings.hideUnverifiedRumorsInFeed,
          })
        }
        onToggleBookmark={(src, tid) => void ws.actions.toggleSourceBookmark(src, tid)}
        onMarkRead={ws.actions.markRead}
        onUnmarkRead={ws.actions.unmarkRead}
        onMarkReadByScope={(scope) => void ws.actions.markReadByScope(scope)}
        onRunOfflinePack={(items) => void ws.actions.runOfflinePack(items)}
      />
    )
  }

  if (activeTab === 'channels') {
    return (
      <MobileChannelsTab
        repo={ws.repo}
        settings={ws.settings}
        adapterStates={ws.adapterStates}
        feeds={ws.feeds}
        t={ws.t}
        onOpenChannel={(channelId, title) => onPushRoute({ kind: 'channel', channelId, title })}
        onOpenDirectory={() => onPushRoute({ kind: 'directory' })}
        onOpenSmartChannels={() => onPushRoute({ kind: 'smart-channels' })}
        onOpenRules={() => onPushRoute({ kind: 'rules' })}
        onToggleSourcePack={onTogglePack}
        onAddCustomRss={ws.actions.upsertFeed}
        onDeleteCustomRss={ws.actions.deleteFeed}
        onReloadSnapshot={ws.reloadSnapshot}
        onShowToast={ws.showToast}
      />
    )
  }

  if (activeTab === 'library') {
    return (
      <MobileLibraryTab
        repo={ws.repo}
        bookmarks={ws.bookmarks}
        trackings={ws.trackings}
        articles={ws.articles}
        readItems={ws.readItems}
        highlights={ws.highlights}
        sources={ws.sources}
        offlinePackProgress={ws.offlinePackProgress}
        t={ws.t}
        onOpenReader={(url, title, topicId) => onPushRoute({ kind: 'reader', url, title, topicId })}
        onOpenTopic={(topicId) => onPushRoute({ kind: 'topic', topicId })}
        onOpenDossier={(dossierId) => onPushRoute({ kind: 'dossier', dossierId })}
        onOpenBriefing={() => onPushRoute({ kind: 'briefing' })}
        onOpenCopilot={() => onPushRoute({ kind: 'copilot' })}
        onRemoveBookmark={ws.actions.removeBookmark}
        onRemoveTracking={ws.actions.removeTracking}
        onUnpinOffline={ws.actions.unpinOffline}
        onUnmarkRead={ws.actions.unmarkRead}
        onDeleteHighlight={ws.actions.deleteHighlight}
        onRunOfflinePack={ws.actions.runOfflinePack}
      />
    )
  }

  return (
    <MobileSettingsTab
      repo={ws.repo}
      driverName={ws.driverName}
      settings={ws.settings}
      adapterStates={ws.adapterStates}
      syncRuns={ws.syncRuns}
      counts={{
        sources: ws.sources.length,
        topics: ws.topics.length,
        offline: ws.articles.filter((a) => a.pinned_offline === 1).length,
        bookmarks: ws.bookmarks.length,
      }}
      t={ws.t}
      onUpdateSettings={ws.updateSettings}
      onOpenDiagnostics={() => onPushRoute({ kind: 'diagnostics' })}
      onOpenRules={() => onPushRoute({ kind: 'rules' })}
      onOpenAbout={() => onPushRoute({ kind: 'about' })}
      onOpenPrivacy={() => onPushRoute({ kind: 'privacy' })}
      onReloadSnapshot={ws.reloadSnapshot}
      onShowToast={ws.showToast}
    />
  )
}
