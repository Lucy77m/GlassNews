import { ChevronLeft, ChevronRight, FolderPlus, Languages, List, ListMusic, Search, Sparkles, X } from 'lucide-react'
import type { MobileNetworkInfo } from '@/mobile/native/device-bridge'
import { openOriginalUrl } from '@/mobile/native/device-bridge'
import { resolveEffectiveMobilePaperTheme } from '@/mobile/bootstrap-platform'
import { enqueueMobileArticleInQueue } from '@/mobile/engine'
import { useMobileReaderController } from '@/mobile/hooks/useMobileReaderController'
import { MobileCommentsPanel } from './MobileCommentsPanel'
import { MobileReaderBlocks } from './MobileReaderBlocks'
import { MobileReaderHeader } from './MobileReaderHeader'
import { MobileReaderLoginWall } from './MobileReaderLoginWall'
import { MobileReaderFindBar, MobileReaderTocDrawer } from './MobileReaderFindToc'
import { MobileReaderErrorState, MobileReaderProgress } from './MobileReaderStates'
import { MobileAddToDossierSheet } from './MobileAddToDossierSheet'
import type { useMobileAudio } from '@/mobile/hooks/useMobileAudio'
import type {
  CreateMobileHighlightInput,
  UpdateMobileHighlightInput,
} from '@/mobile/engine'
import type {
  MobileBookmarkRow,
  MobileHighlightRow,
  MobileRepository,
  MobileSettings,
  MobileSourceRow,
} from '@/mobile/storage'
import type { MobileTranslateFn } from './time-format'

export interface AdjacentArticle {
  url: string
  title: string
}

interface MobileReaderViewProps {
  repo: MobileRepository | null
  url: string
  title: string
  topicId?: string | null
  settings: MobileSettings
  bookmarks: MobileBookmarkRow[]
  highlights: MobileHighlightRow[]
  sources: MobileSourceRow[]
  networkInfo: MobileNetworkInfo
  audio: ReturnType<typeof useMobileAudio>
  articleNav?: { prev: AdjacentArticle | null; next: AdjacentArticle | null }
  t: MobileTranslateFn
  onOpenReader: (url: string, title: string, topicId?: string | null) => void
  onCreateHighlight: (input: CreateMobileHighlightInput) => Promise<MobileHighlightRow | null>
  onUpdateHighlight: (id: string, patch: UpdateMobileHighlightInput) => Promise<MobileHighlightRow | null>
  onDeleteHighlight: (id: string) => Promise<boolean>
  onChanged: () => Promise<void>
  onUpdateSettings: (patch: Partial<MobileSettings>) => Promise<void>
  onShowToast: (msg: string) => void
}

/** Stage A4 W1 — reader view with find/TOC, prev-next, immersive bars, AI translate, dossier & quote cards. */
export function MobileReaderView(props: MobileReaderViewProps) {
  const { repo, url, title, topicId, settings, bookmarks, networkInfo, audio, articleNav, t } = props
  const c = useMobileReaderController({
    repo,
    url,
    title,
    topicId,
    settings,
    highlights: props.highlights,
    sources: props.sources,
    audio,
    t,
    onCreateHighlight: props.onCreateHighlight,
    onUpdateHighlight: props.onUpdateHighlight,
    onDeleteHighlight: props.onDeleteHighlight,
    onChanged: props.onChanged,
    onShowToast: props.onShowToast,
  })
  const isBookmarked = bookmarks.some((b) => b.normalized_url === c.normUrl)
  const article = c.article

  const handleEnqueue = async () => {
    if (!repo) return
    const res = await enqueueMobileArticleInQueue(repo, {
      articleUrl: url,
      title: article?.title || title,
    })
    props.onShowToast(
      res.ok
        ? t('mobile.a4.audioQueue.enqueueDone')
        : (res.error ?? t('mobile.a4.audioQueue.enqueueFail')),
    )
  }

  return (
    <article ref={c.readerRootRef} className="space-y-4" aria-label={t('mobile.reader.title')} data-testid="mobile-reader">
      <MobileReaderProgress show={article?.status === 'ready'} percent={c.scrollPercent} t={t} />

      <MobileReaderHeader
        article={article}
        title={title}
        settings={settings}
        isBookmarked={isBookmarked}
        readingMinutes={c.readingMinutes}
        translating={c.translating}
        aiBusy={c.aiBusy}
        aiSummary={c.aiSummary}
        translationsActive={Object.keys(c.translations).length > 0}
        displayMode={c.displayMode}
        targetLang={c.targetLang}
        ttsAvailable={c.ttsSegments.paragraphs.length > 0}
        podcast={c.matchingPodcast}
        t={t}
        onTranslate={c.handleTranslate}
        onAiSummary={c.handleAiSummary}
        onStartTts={() => void c.handleStartTts()}
        onPlayPodcast={c.handlePlayPodcast}
        onBookmark={() => void c.handleBookmark()}
        onPinOffline={() => void c.handlePinOffline()}
        onShare={() => void c.handleShare()}
        onOpenOriginal={() => void openOriginalUrl(url)}
        onSetDisplayMode={c.setDisplayMode}
        onUpdateSettings={props.onUpdateSettings}
      />

      <div className="flex flex-wrap items-center gap-1.5" data-testid="reader-aux-toolbar">
        <button
          type="button"
          onClick={() => c.setFindOpen((v) => !v)}
          className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule-strong)] px-3 text-xs font-medium text-[var(--ink)]"
          data-testid="reader-find-toggle"
        >
          <Search className="h-3.5 w-3.5" />
          <span>{t('mobile.a3.reader.find')}</span>
        </button>
        <button
          type="button"
          onClick={() => c.setTocOpen((v) => !v)}
          className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule-strong)] px-3 text-xs font-medium text-[var(--ink)]"
          data-testid="reader-toc-toggle"
        >
          <List className="h-3.5 w-3.5" />
          <span>{t('mobile.a3.reader.toc')}</span>
        </button>
        <button
          type="button"
          onClick={() => void c.handleAiTranslate()}
          disabled={c.aiTranslateBusy || !article || article.status !== 'ready'}
          className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule-strong)] px-3 text-xs font-medium text-[var(--ink)] disabled:opacity-50"
          data-testid="reader-ai-translate-btn"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>{c.aiTranslateBusy ? t('mobile.a3.reader.aiRunning') : t('mobile.a3.reader.aiTranslate')}</span>
        </button>
        <button
          type="button"
          disabled={!article || article.status !== 'ready'}
          onClick={() =>
            c.setDossierItem({
              itemKind: 'saved',
              entityId: c.normUrl,
              title: article?.title || title,
              excerpt: article?.excerpt ?? '',
              url,
            })
          }
          className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule-strong)] px-3 text-xs font-medium text-[var(--ink)] disabled:opacity-50"
          data-testid="reader-add-dossier"
        >
          <FolderPlus className="h-3.5 w-3.5" />
          <span>{t('mobile.a3.reader.addDossier')}</span>
        </button>
        <button
          type="button"
          disabled={!article || article.status !== 'ready'}
          onClick={() => void handleEnqueue()}
          className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule-strong)] px-3 text-xs font-medium text-[var(--ink)] disabled:opacity-50"
          data-testid="reader-enqueue-btn"
        >
          <ListMusic className="h-3.5 w-3.5" />
          <span>{t('mobile.a4.audioQueue.enqueue')}</span>
        </button>
        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            disabled={!articleNav?.prev}
            onClick={() => articleNav?.prev && props.onOpenReader(articleNav.prev.url, articleNav.prev.title, null)}
            className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule-strong)] p-2 text-[var(--ink)] disabled:opacity-40"
            aria-label={t('mobile.a3.reader.prev')}
            data-testid="reader-prev-article"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={!articleNav?.next}
            onClick={() => articleNav?.next && props.onOpenReader(articleNav.next.url, articleNav.next.title, null)}
            className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule-strong)] p-2 text-[var(--ink)] disabled:opacity-40"
            aria-label={t('mobile.a3.reader.next')}
            data-testid="reader-next-article"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      <MobileReaderFindBar
        open={c.findOpen}
        query={c.findQuery}
        hits={c.findHits}
        activeIndex={c.findHits > 0 ? c.findActive : 0}
        t={t}
        onQueryChange={(v) => {
          c.setFindQuery(v)
          c.setFindActive(0)
        }}
        onPrev={() => c.setFindActive((i) => (c.findHits > 0 ? (i - 1 + c.findHits) % c.findHits : 0))}
        onNext={() => c.setFindActive((i) => (c.findHits > 0 ? (i + 1) % c.findHits : 0))}
        onClose={() => {
          c.setFindOpen(false)
          c.setFindQuery('')
        }}
      />

      <MobileReaderTocDrawer
        open={c.tocOpen}
        items={c.tocItems}
        t={t}
        onJump={(blockIndex) => {
          const el = document.querySelector(`[data-testid="reader-block-${blockIndex}"]`)
          if (el && typeof el.scrollIntoView === 'function') {
            el.scrollIntoView({ block: 'start', behavior: 'smooth' })
          }
          c.setTocOpen(false)
        }}
        onClose={() => c.setTocOpen(false)}
      />

      {c.aiTranslate ? (
        <div className="gn-mobile-card space-y-1.5 p-3 text-xs" data-testid="reader-ai-translate-result">
          <div className="flex items-center justify-between">
            <p className="inline-flex items-center gap-1 font-semibold">
              <Languages className="h-3.5 w-3.5" />
              {t('mobile.a3.reader.aiTranslate')}
            </p>
            <button
              type="button"
              onClick={() => c.setAiTranslate(null)}
              aria-label={t('mobile.a3.common.close')}
              className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule)] p-1.5 text-[var(--muted)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="whitespace-pre-line leading-relaxed">{c.aiTranslate}</p>
        </div>
      ) : null}

      {c.loading ? (
        <div className="gn-mobile-card p-6 text-center text-sm text-[var(--muted)]">
          {t('mobile.reader.loading')}
        </div>
      ) : article?.status === 'login_wall' ? (
        <MobileReaderLoginWall article={article} t={t} onOpenReader={props.onOpenReader} topicId={topicId} />
      ) : article?.status === 'ready' && article.blocks.length > 0 ? (
        <MobileReaderBlocks
          blocks={article.blocks}
          translations={c.translations}
          mode={c.displayMode}
          highlights={c.articleHighlights}
          activeTtsBlockIndex={c.activeTtsBlockIndex}
          wifiOnlyImages={settings.wifiOnlyImages}
          isWifi={networkInfo.isWifi}
          readerFontFamily={settings.readerFontFamily}
          readerLineHeight={settings.readerLineHeight}
          paperTheme={resolveEffectiveMobilePaperTheme(settings)}
          findQuery={c.findQuery}
          activeMatchIndex={c.findActive}
          t={t}
          onSaveHighlight={c.handleSaveHighlight}
          onDeleteHighlight={c.handleDeleteHighlight}
          onListenFromBlock={(idx) => void c.handleStartTts(idx)}
          onCopyQuote={c.handleCopyQuote}
          onGenerateQuoteCard={(text) => void c.handleQuoteCard(text)}
          onAddToDossier={(text) =>
            c.setDossierItem({
              itemKind: 'highlight',
              entityId: `quote:${c.normUrl}:${Date.now()}`,
              title: (article.title || title).slice(0, 120),
              excerpt: text.slice(0, 600),
              url,
            })
          }
        />
      ) : (
        <MobileReaderErrorState
          offlineMissing={article?.status === 'offline_missing'}
          t={t}
          onRetry={() => void c.loadArticle(true)}
          onOpenOriginal={() => void openOriginalUrl(url)}
        />
      )}

      <MobileCommentsPanel
        key={`article:${url}`}
        repo={repo}
        scope="article"
        url={url}
        title={article?.title || title}
        targetLang={settings.defaultTranslationTarget}
        t={t}
        onShowToast={props.onShowToast}
      />

      <MobileAddToDossierSheet
        repo={repo}
        open={c.dossierItem !== null}
        item={c.dossierItem}
        t={t}
        onClose={() => c.setDossierItem(null)}
        onAdded={() => void props.onChanged()}
        onShowToast={props.onShowToast}
      />
    </article>
  )
}
