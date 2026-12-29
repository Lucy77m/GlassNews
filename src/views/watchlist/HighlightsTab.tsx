import type { ToastFn } from '@/lib/toast-store'
import { useState } from 'react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { PaneState } from '@/components/common/PaneState'
import { useUnsavedDraft } from '@/lib/unsaved-drafts'
import { ArticleReaderPane } from '@/components/reader/ArticleReaderPane'
import type { Platform, SourceItem } from '@/contracts/glassnews'
import type { ArticleHighlight } from '@/contracts/r8'
import type { HighlightReviewItem } from '@/contracts/r34'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { useI18n } from '@/i18n/useI18n'
import type { HighlightsWallState } from './useHighlightsWallState'
import { HighlightDetail } from './HighlightDetail'
import { DailyHighlightReviewCard } from './DailyHighlightReviewCard'

function highlightToSourceItem(hl: ArticleHighlight): SourceItem {
  return {
    id: `hl-src-${hl.id}`,
    platform: (hl.platform || 'rss') as Platform,
    sourceLabel: hl.sourceLabel,
    region: 'cn',
    title: hl.articleTitle || hl.articleUrl,
    excerpt: hl.quoteText,
    url: hl.articleUrl,
    publishedAt: hl.createdAt,
    engagementScore: 0,
    sentiment: 'neutral',
  }
}

export function HighlightsMainPane({
  state,
  settings,
  webViewSuppressed,
  savedUrlSet,
  onToggleSaveArticle,
  onOpenTranslationSettings,
  onGoRealtime,
  onToast,
  extraActions,
}: {
  state: HighlightsWallState
  settings?: SettingsV1
  webViewSuppressed?: boolean
  savedUrlSet: Set<string>
  onToggleSaveArticle: (source: SourceItem, clusterId?: string) => void
  onOpenTranslationSettings?: () => void
  onGoRealtime: () => void
  onToast?: ToastFn
  extraActions?: React.ReactNode
}) {
  const { t } = useI18n()
  const [pendingScrollId, setPendingScrollId] = useState<string | null>(null)
  const active = state.activeHighlight

  const noteDraft = useUnsavedDraft('highlight:' + (active?.id ?? ''), active?.note ?? '')

  if (state.readingHighlight) {
    const src = highlightToSourceItem(state.readingHighlight)
    return (
      <ArticleReaderPane
        source={src}
        settings={settings}
        webViewSuppressed={webViewSuppressed}
        onBack={() => {
          state.setReadingHighlight(null)
          setPendingScrollId(null)
        }}
        backLabel={t('watchlist.returnToHighlightedExcerpt')}
        isSaved={savedUrlSet.has(src.url)}
        savedUrls={savedUrlSet}
        onToggleSave={(item) => onToggleSaveArticle(item)}
        onOpenTranslationSettings={onOpenTranslationSettings}
        onToast={onToast}
        scrollToHighlightId={pendingScrollId}
        onHighlightScrolled={() => setPendingScrollId(null)}
      />
    )
  }

  if (!active) {
    if (state.loading) return <PaneState kind="loading" title={t('watchlist.loadingHighlightedExcerpts')} />
    if (state.loadFailed) {
      return <PaneState kind="error" title={t('watchlist.failedToReadCommentsPlease')}
        action={<EditorialButton variant="primary" size="md" onClick={state.reload}>{t('common.retry')}</EditorialButton>}>
        {t('r31.state.localReadHint')}
      </PaneState>
    }
    if (state.highlights.length > 0) {
      return <PaneState kind="empty" title={t('watchlist.thereAreCurrentlyNoMatching')}
        action={<EditorialButton variant="primary" size="md" onClick={state.clearFilters}>{t('pulse.clearFilters')}</EditorialButton>} />
    }
    return <PaneState kind="empty" art="highlights" title={t('watchlist.noHighlightedExcerptsYet')}
      action={<EditorialButton variant="primary" size="md" onClick={onGoRealtime}>{t('watchlist.goToRealTimeHot')}</EditorialButton>}>
      {t('watchlist.whenReadingAnyTextUse')}
    </PaneState>
  }

  const locateReviewItem = (item: HighlightReviewItem) => {
    const matched = state.highlights.find((h) => h.id === item.id)
    state.setReadingHighlight(matched ?? item)
    setPendingScrollId(item.id)
  }

  return (
    <HighlightDetail
      active={active}
      state={state}
      settings={settings}
      noteDraft={noteDraft}
      extraActions={extraActions}
      topSlot={
        <DailyHighlightReviewCard
          onLocateItem={locateReviewItem}
          onMutated={() => void state.reload()}
        />
      }
      onToast={onToast}
      onLocate={() => {
        state.setReadingHighlight(active)
        setPendingScrollId(active.id)
      }}
    />
  )
}
