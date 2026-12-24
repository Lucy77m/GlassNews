import { createContext, useContext } from 'react'
import type { SourceItem, TopicCluster } from '@/contracts/glassnews'
import type { SavedArticleItem, TopicTracking, TopicTrackingStatus } from '@/contracts/workspace'
import type { ReadStateController } from './use-read-state'
import { updateWorkspace } from './workspace-store'
import { markSavedArticleRead, markSavedArticleUnread } from './workspace-actions'
import { normalizeReadUrl } from './read-state-keys'
import { openReaderTabInDeck } from './reader-tabs'
import { tr } from '@/i18n/runtime'
import { showToast } from './toast-store'
import type { EditorialSubject } from './editorial-context-menu'
import { buildEditorialCurationTarget, exactEditorialSourceMatches, type EditorialCurationContext } from './editorial-curation-subject'

export type EditorialWorkspace = {
  readState: ReadStateController
  saved: readonly SavedArticleItem[]
  savedUrls: ReadonlySet<string>
  clusters: readonly TopicCluster[]
  trackings: Readonly<Record<string, TopicTracking>>
  track: (id: string, status: TopicTrackingStatus) => void
  curation?: EditorialCurationContext
  toggleSave: (item: SourceItem, topicId?: string) => void
}

export const EditorialWorkspaceContext = createContext<EditorialWorkspace | undefined>(undefined)
export const useEditorialWorkspace = () => useContext(EditorialWorkspaceContext)

export function openEditorialReaderTab(source: SourceItem): void {
  const result = openReaderTabInDeck(source)
  if (result.replacedId) showToast(tr('r20.tabs.maxReached'), 'warning')
}

export function resolveEditorialTopic(
  clusters: readonly TopicCluster[], source: Pick<SourceItem, 'id' | 'url'>, topicId?: string,
): string | undefined {
  if (topicId && clusters.some((cluster) => cluster.id === topicId)) return topicId
  const exact = clusters.filter((cluster) => cluster.sources.some((item) => item.id === source.id))
  if (exact.length > 0) return exact.length === 1 ? exact[0].id : undefined
  const url = normalizeReadUrl(source.url)
  if (!url) return undefined
  const matching = clusters.filter((cluster) => cluster.sources.some((item) => normalizeReadUrl(item.url) === url))
  return matching.length === 1 ? matching[0].id : undefined
}

function buildSourceReadAction(source: SourceItem, workspace: EditorialWorkspace | undefined, stored?: SavedArticleItem, topicId?: string) {
  const state = workspace?.readState
  if (!state?.hydrated) return undefined
  const topic = topicId ? workspace?.clusters.find((item) => item.id === topicId && item.sources.length === 1 &&
    normalizeReadUrl(item.sources[0].url) === normalizeReadUrl(source.url) && Boolean(normalizeReadUrl(source.url))) : undefined
  const value = Boolean(stored?.readAt) || state.isSourceRead(source) || Boolean(topic && state.isClusterRead(topic))
  const set = () => {
    if (topic) {
      if (value) state.markClusterUnread(topic)
      else state.markClusterRead(topic)
    } else if (value) state.markSourceUnread(source)
    else state.markSourceRead(source)
    if (!stored) return
    const change = value ? markSavedArticleUnread : markSavedArticleRead
    updateWorkspace((current) => change(current, stored.url))
  }
  return { value, set }
}

export function editorialArticleSubject(
  source: SourceItem,
  workspace: EditorialWorkspace | undefined,
  options: {
    title?: string
    saved?: SavedArticleItem
    openTab?: () => void
    read?: EditorialSubject['read']
    bookmark?: EditorialSubject['bookmark']
    syncSingleTopicRead?: boolean
  } = {},
): EditorialSubject {
  const stored = options.saved ?? workspace?.saved.find((item) => item.url === source.url)
  const topicId = workspace && resolveEditorialTopic(workspace.clusters, source, stored?.clusterId)
  const watching = Boolean(topicId && workspace?.trackings[topicId]?.status === 'watching')
  return {
    title: options.title || source.title,
    url: source.url,
    openTab: options.openTab,
    curation: workspace?.curation ? buildEditorialCurationTarget(workspace.curation, source.title,
      exactEditorialSourceMatches(source, workspace.clusters), topicId) : undefined,
    read: options.read ?? buildSourceReadAction(source, workspace, stored, options.syncSingleTopicRead ? topicId : undefined),
    follow: topicId && workspace ? {
      value: watching,
      set: () => workspace.track(topicId, watching ? 'untracked' : 'watching'),
    } : undefined,
    bookmark: options.bookmark ?? (workspace ? {
      value: workspace.savedUrls.has(source.url),
      set: () => workspace.toggleSave(source, topicId),
    } : undefined),
    dossier: source.url ? {
      itemKind: 'saved', entityId: source.url, title: source.title, url: source.url, excerpt: source.excerpt,
    } : undefined,
  }
}
