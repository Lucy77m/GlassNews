import { ArticleReaderPane } from '@/components/reader/ArticleReaderPane'
import type { SourceItem } from '@/contracts/glassnews'
import type { SavedArticleItem } from '@/contracts/workspace'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { SavedArticleMetaBar } from './SavedArticleMetaBar'
import { savedToSourceItem } from './watchlist-rows-model'

export function SavedArticlePane({
  activeSaved,
  settings,
  webViewSuppressed,
  savedUrlSet,
  onToggleSaveArticle,
  onOpenDebate,
  onOpenTranslationSettings,
  onToast,
  onUpdateSavedArticleMeta,
  onRetryOfflineSnapshot,
}: {
  activeSaved: SavedArticleItem
  settings?: SettingsV1
  webViewSuppressed?: boolean
  savedUrlSet: Set<string>
  onToggleSaveArticle: (source: SourceItem, clusterId?: string) => void
  onOpenDebate: (clusterId: string) => void
  onOpenTranslationSettings?: () => void
  onToast?: (message: string) => void
  onUpdateSavedArticleMeta?: (url: string, patch: { tags?: string[]; note?: string }) => void
  onRetryOfflineSnapshot?: (item: SavedArticleItem) => void
}) {
  return (
            <div className="flex h-full min-h-0 flex-col">
              <SavedArticleMetaBar
                item={activeSaved}
                onUpdateMeta={onUpdateSavedArticleMeta}
                onRetryOffline={onRetryOfflineSnapshot}
                onToast={onToast}
              />
              <div className="min-h-0 flex-1">
                <ArticleReaderPane
                  source={savedToSourceItem(activeSaved)}
                  settings={settings}
                  webViewSuppressed={webViewSuppressed}
                  isSaved
                  savedUrls={savedUrlSet}
                  onToggleSave={(src) => onToggleSaveArticle(src, activeSaved.clusterId)}
                  onOpenAiDesk={
                    activeSaved.clusterId
                      ? () => onOpenDebate(activeSaved.clusterId!)
                      : undefined
                  }
                  onOpenTranslationSettings={onOpenTranslationSettings}
                  onToast={onToast}
                  savedNote={activeSaved.note}
                  savedTags={activeSaved.tags}
                />
              </div>
            </div>
  )
}
