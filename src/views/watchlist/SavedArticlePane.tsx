import type { ToastFn } from '@/lib/toast-store'
import { ArticleReaderPane, type ArticleReaderPaneProps } from '@/components/reader/ArticleReaderPane'
import { ReaderTabDeck } from '@/components/reader/ReaderTabDeck'
import type { SourceItem } from '@/contracts/glassnews'
import type { SavedArticleItem } from '@/contracts/workspace'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { isWindowsEditorialMenu } from '@/lib/editorial-context-menu'
import { SavedArticleMetaBar } from './SavedArticleMetaBar'
import { savedToSourceItem } from './watchlist-rows-model'

export function SavedArticlePane({
  activeSaved, savedArticles, settings, webViewSuppressed, savedUrlSet, onToggleSaveArticle,
  onOpenDebate, onOpenTranslationSettings, onToast, onUpdateSavedArticleMeta, onRetryOfflineSnapshot,
}: {
  activeSaved: SavedArticleItem
  savedArticles: readonly SavedArticleItem[]
  settings?: SettingsV1
  webViewSuppressed?: boolean
  savedUrlSet: Set<string>
  onToggleSaveArticle: (source: SourceItem, clusterId?: string) => void
  onOpenDebate: (clusterId: string) => void
  onOpenTranslationSettings?: () => void
  onToast?: ToastFn
  onUpdateSavedArticleMeta?: (url: string, patch: { tags?: string[]; note?: string }) => void
  onRetryOfflineSnapshot?: (item: SavedArticleItem) => void
}) {
  const source = savedToSourceItem(activeSaved)
  const readerProps = {
    source, settings, webViewSuppressed, savedUrls: savedUrlSet,
    isSaved: true, onToggleSave: onToggleSaveArticle, onOpenTranslationSettings, onToast,
  }
  const renderSavedReader = (props: ArticleReaderPaneProps, key: string, saved?: SavedArticleItem) => {
    const clusterId = saved?.clusterId
    return <div key={key} className="flex h-full min-h-0 flex-col">
      {saved && <SavedArticleMetaBar item={saved}
        onUpdateMeta={onUpdateSavedArticleMeta} onRetryOffline={onRetryOfflineSnapshot} onToast={onToast} />}
      <div className="min-h-0 flex-1">
        <ArticleReaderPane {...props}
          isSaved={Boolean(saved)}
          onToggleSave={(item) => onToggleSaveArticle(item, item.url === saved?.url ? clusterId : undefined)}
          onOpenAiDesk={clusterId ? () => onOpenDebate(clusterId) : undefined}
          savedNote={saved?.note} savedTags={saved?.tags} />
      </div>
    </div>
  }
  if (!isWindowsEditorialMenu()) return renderSavedReader(readerProps, source.id, activeSaved)
  return <ReaderTabDeck {...readerProps} renderReader={(props, key) =>
    renderSavedReader(props, key, savedArticles.find((item) => item.url === props.source.url))} />
}
