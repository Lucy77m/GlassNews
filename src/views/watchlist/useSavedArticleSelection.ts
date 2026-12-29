import { useEffect, useEffectEvent, useState } from 'react'
import type { ReadStateController } from '@/lib/use-read-state'
import type { SavedArticleItem } from '@/contracts/workspace'
import { isWindowsEditorialMenu } from '@/lib/editorial-context-menu'

interface SavedSelectionInput {
  tab: 'topics' | 'saved' | 'highlights' | 'dossiers' | null
  initialTarget?: { id: string; highlight?: import('@/contracts/r8').ArticleHighlight }
  filteredSaved: SavedArticleItem[]
  savedArticles: SavedArticleItem[]
  readState?: ReadStateController
  onMarkArticleRead: (url: string) => void
}

/** Own the active saved reading item without making metadata refreshes look like new reading. */
export function useSavedArticleSelection(input: SavedSelectionInput) {
  const { tab, initialTarget, filteredSaved, savedArticles, readState, onMarkArticleRead } = input
  const [selectedSavedUrl, setSelectedSavedUrl] = useState<string>(initialTarget?.highlight?'':initialTarget?.id??'')
  const windows = isWindowsEditorialMenu()
  const activeSaved =
    filteredSaved.find((item) => item.url === selectedSavedUrl) ??
    (windows && selectedSavedUrl ? savedArticles.find((item) => item.url === selectedSavedUrl) : undefined) ??
    filteredSaved[0] ??
    null

  const enterSavedArticle = useEffectEvent(() => {
    if (!activeSaved) return
    if (!activeSaved.readAt) onMarkArticleRead(activeSaved.url)
    if (!readState?.isSourceRead(activeSaved)) readState?.markSourceRead(activeSaved)
  })
  // Repainting read metadata is not re-entering the article on Windows: the
  // editor can explicitly mark the open item unread without it rebounding.
  const autoReadItem = windows ? activeSaved?.url : activeSaved
  const autoReadStore = windows ? readState?.hydrated : readState
  useEffect(() => {
    if (tab === 'saved' && autoReadItem) queueMicrotask(enterSavedArticle)
  }, [autoReadItem, autoReadStore, tab])

  return { activeSaved, selectedSavedUrl, setSelectedSavedUrl }
}
