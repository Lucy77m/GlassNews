import { EditorialButton } from '@/components/common/EditorialButton'
import type { ToastFn } from '@/lib/toast-store'
import { SegmentedControl } from '@/components/settings/controls/SegmentedControl'
import { ArrowLeft, ArrowUp, Bookmark, BookmarkCheck, Languages, ListTree, RotateCw, Search } from 'lucide-react'
import { MenuItem, MoreActions } from '@/components/common/MoreActions'
import type { ArticleDocument } from '@/contracts/backend'
import type { SourceItem } from '@/contracts/glassnews'
import type { ArticleHighlight } from '@/contracts/r8'
import type { EditorialTriggerProps } from '@/lib/editorial-context-menu'
import { buildArticleMarkdown } from '@/lib/export-markdown'
import { displaySourceName, formatDateZh, formatRelativeTimeZh } from '@/lib/format'
import { resolveTranslationEntry, setSessionDisplayMode } from '@/lib/translation-store'
import { PodcastListenButton } from '@/components/audio/PodcastListenButton'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import type { ArticleReaderPaneProps } from './ArticleReaderPane'
import type { useArticleDocument } from './hooks/useArticleDocument'
import type { useArticleReaderTools } from './hooks/useArticleReaderTools'
import type { useReaderWebHost } from './hooks/useReaderWebHost'
import { ArticleToolbarMenu } from './ArticleToolbarMenu'
import { ReaderWebTranslationControls } from './ReaderWebTranslationControls'
import { RetryArticleImagesButton } from './RetryArticleImagesButton'
import type { ArticleImageRetryScope } from './article-image-retries'
import { useI18n } from '@/i18n/useI18n'

type ArticleData = ReturnType<typeof useArticleDocument>
type ReaderWebHost = ReturnType<typeof useReaderWebHost>
type ReaderTools = ReturnType<typeof useArticleReaderTools>

export interface ArticleToolbarProps {
  contextMenu?: EditorialTriggerProps
  imageRetries?: ArticleImageRetryScope
  onBack: ArticleReaderPaneProps['onBack']
  backLabel: string
  sourceStack: SourceItem[]
  handleBackNavigation: () => void
  inWebMode: boolean
  readerWebApi: ReaderWebHost['readerWebApi']
  clearWebSession: ReaderWebHost['clearWebSession']
  clearingWebSession: boolean
  webState: ReaderWebHost['webState']
  pageDomain: string | undefined
  activeSource: SourceItem
  tocItems: ReaderTools['tocItems']
  tocOpen: boolean
  setTocOpen: ReaderTools['setTocOpen']
  setFindOpen: ReaderTools['setFindOpen']
  findOpen: boolean
  hasValidExternalUrl: boolean
  switchToMode: ReaderWebHost['switchToMode']
  isForeignArticle: boolean
  settings: SettingsV1 | undefined
  bilingualActive: boolean
  translatingArticle: boolean
  loading: boolean
  showOriginal: boolean
  titleTranslation: ArticleData['titleTranslation']
  handleTranslateArticle: ArticleData['handleTranslateArticle']
  activeSaved: boolean
  onToggleSave: ArticleReaderPaneProps['onToggleSave']
  displayMode: ArticleData['displayMode']
  onOpenAiDesk: ArticleReaderPaneProps['onOpenAiDesk']
  hasFreeOrSampleInArticle: boolean
  handleForceRefresh: () => void
  doc: ArticleDocument | null
  highlights: ArticleHighlight[]
  savedNote: ArticleReaderPaneProps['savedNote']
  savedTags: ArticleReaderPaneProps['savedTags']
  onToast: ArticleReaderPaneProps['onToast']
  extraActions: ArticleReaderPaneProps['extraActions']
  coverage?: ArticleReaderPaneProps['coverage']
  dossierAction?: ArticleReaderPaneProps['extraActions']
}

type ToolbarTranslate = ReturnType<typeof useI18n>['t']

export function ArticleToolbar(props: ArticleToolbarProps) {
  const { t } = useI18n()
  const { contextMenu, inWebMode, readerWebApi, webState, onToast, clearingWebSession, dossierAction } = props
  return (
    <div role="toolbar" aria-label={t('common.textReadingTools')} {...contextMenu} tabIndex={contextMenu ? 0 : undefined}
      // The original page adds its own buttons. They take a second row when one is too short, and never overlap.
      className={'relative z-10 flex shrink-0 items-center justify-between gap-1.5 border-b border-[var(--rule)] px-2.5 lg:px-4 ' + (inWebMode ? 'min-h-10 flex-wrap py-1' : 'h-10')}>
      {props.coverage}
      <ReaderToolbarMeta {...props} t={t} />
      <div className={'flex items-center gap-1 ' + (inWebMode ? 'ml-auto max-w-full flex-wrap justify-end' : 'shrink-0')}>
        <ReaderToolbarNavigation {...props} t={t} />
        <ReaderWebTranslationControls inWebMode={inWebMode} readerWebApi={readerWebApi} webState={webState}
          onToast={onToast} clearingWebSession={clearingWebSession} />
        <ReaderPodcastAction activeSource={props.activeSource} />
        <ReaderQuickActions {...props} t={t} />
        {dossierAction}
      </div>
    </div>
  )
}

function ReaderToolbarNavigation({ inWebMode, imageRetries, tocItems, tocOpen, setFindOpen, setTocOpen, doc, findOpen,
  hasValidExternalUrl, readerWebApi, switchToMode, t }:
  Pick<ArticleToolbarProps, 'inWebMode' | 'imageRetries' | 'tocItems' | 'tocOpen' | 'setFindOpen' | 'setTocOpen' | 'doc' |
    'findOpen' | 'hasValidExternalUrl' | 'readerWebApi' | 'switchToMode'> & { t: ToolbarTranslate }) {
  return (
    <>
      {!inWebMode && imageRetries && <RetryArticleImagesButton scope={imageRetries} />}
      {!inWebMode && tocItems.length > 0 && (
        <button
          type="button"
          className="gn-reader-mini-btn"
          aria-label={t('common.articleDirectory')}
          aria-expanded={tocOpen}
          title={t('common.articleDirectory')}
          onClick={() => {
            setFindOpen(false)
            setTocOpen((prev) => !prev)
          }}
        >
          <ListTree size={14} aria-hidden />
        </button>
      )}
      {(inWebMode || (doc && doc.blocks.length > 0)) && (
        <button
          type="button"
          className="gn-reader-mini-btn"
          aria-label={t('common.searchWithinTheText')}
          aria-expanded={findOpen}
          title={t('common.searchWithinTextCtrlF')}
          onClick={() => {
            setTocOpen(false)
            setFindOpen((prev) => !prev)
          }}
        >
          <Search size={14} aria-hidden />
        </button>
      )}
      {hasValidExternalUrl && readerWebApi && (
        <SegmentedControl compact ariaLabel={t('reader.modeSwitch')} value={inWebMode ? 'web' : 'pure'}
          onChange={switchToMode} options={[
            { value: 'pure', label: t('reader.pureMode') }, { value: 'web', label: t('reader.webMode') },
          ]} />
      )}
    </>
  )
}

function ReaderPodcastAction({ activeSource }: Pick<ArticleToolbarProps, 'activeSource'>) {
  if (!activeSource.audioUrl) return null
  return <PodcastListenButton audioUrl={activeSource.audioUrl} title={activeSource.title} durationSec={activeSource.audioDurationSec} />
}

function ReaderQuickActions({
  inWebMode, isForeignArticle, settings, bilingualActive, translatingArticle, loading, showOriginal, titleTranslation,
  handleTranslateArticle, activeSaved, activeSource, onToggleSave, doc, onOpenAiDesk,
  hasFreeOrSampleInArticle, handleForceRefresh, displayMode, readerWebApi, clearWebSession, clearingWebSession, hasValidExternalUrl,
  highlights, savedNote, savedTags, onToast, extraActions, t,
}: ArticleToolbarProps & { t: ToolbarTranslate }) {
  return (
    <div role="group" aria-label={t('common.articleOperation')} className="flex items-center gap-1">
      {!inWebMode && isForeignArticle && settings && (
        <EditorialButton data-r30-reader-bilingual="" aria-label={t('common.translate2')} title={bilingualActive ? t('common.showOriginalText') : t('common.translate2')}
          aria-pressed={bilingualActive} variant="icon" className="size-7"
          disabled={translatingArticle || loading} onClick={() => {
            if (bilingualActive) setSessionDisplayMode('original')
            else if (showOriginal && titleTranslation) setSessionDisplayMode('bilingual')
            else void handleTranslateArticle()
          }}>
          <Languages size={14} className={bilingualActive ? 'text-[var(--accent)]' : undefined} />
        </EditorialButton>
      )}
      <EditorialButton aria-label={activeSaved ? t('common.cancelFavorites') : t('modals.collect')} title={activeSaved ? t('common.cancelFavorites') : t('modals.collect')}
        aria-pressed={activeSaved} variant="icon" className="size-7" onClick={() => onToggleSave(activeSource)}>
        {activeSaved ? <BookmarkCheck size={14} className="text-[var(--accent)]" /> : <Bookmark size={14} />}
      </EditorialButton>
      <MoreActions label={t('common.readMore')} readerFlow>
        <ArticleToolbarMenu
          inWebMode={inWebMode} doc={doc} isForeignArticle={isForeignArticle} onOpenAiDesk={onOpenAiDesk}
          activeSource={activeSource} hasFreeOrSampleInArticle={hasFreeOrSampleInArticle}
          translatingArticle={translatingArticle} loading={loading} handleTranslateArticle={handleTranslateArticle}
          handleForceRefresh={handleForceRefresh} displayMode={displayMode} settings={settings} readerWebApi={readerWebApi}
          clearWebSession={clearWebSession} clearingWebSession={clearingWebSession} hasValidExternalUrl={hasValidExternalUrl}
          highlights={highlights} savedNote={savedNote} savedTags={savedTags} onToast={onToast} extraActions={extraActions}
          copyMarkdown={renderHighlightTools({ activeSource, doc, highlights, savedNote, savedTags, settings, onToast, t })}
        />
      </MoreActions>
    </div>
  )
}

function renderHighlightTools({
  activeSource,
  doc,
  highlights,
  savedNote,
  savedTags,
  settings,
  onToast,
  t,
}: {
  activeSource: SourceItem
  doc: ArticleDocument | null
  highlights: ArticleHighlight[]
  savedNote: string | undefined
  savedTags: string[] | undefined
  settings: SettingsV1 | undefined
  onToast: ToastFn | undefined
  t: ReturnType<typeof useI18n>['t']
}) {
  return (
    <MenuItem
      onClick={() => {
        const built = buildArticleMarkdown({
          source: activeSource,
          doc,
          highlights,
          note: savedNote,
          tags: savedTags,
          includeBody: settings?.vault.includeBodyInExport ?? true,
          includeTranslation: settings?.vault.includeTranslationInExport ?? false,
          resolveTranslation: settings
            ? (text) => resolveTranslationEntry(text, settings)
            : undefined,
        })
        void navigator.clipboard
          ?.writeText(built.markdown)
          .then(() => onToast?.(t('common.markdownNoteCopied'), 'success'))
          .catch(() => onToast?.(t('modals.copyFailedPleaseCheckClipboard'), 'error'))
      }}
    >{t('common.copyMarkdown')}</MenuItem>
  )
}

function ReaderToolbarMeta({ onBack, sourceStack, backLabel, handleBackNavigation, inWebMode, readerWebApi,
  clearingWebSession, webState, pageDomain, activeSource, t }:
  Pick<ArticleToolbarProps, 'onBack' | 'sourceStack' | 'backLabel' | 'handleBackNavigation' | 'inWebMode' |
    'readerWebApi' | 'clearingWebSession' | 'webState' | 'pageDomain' | 'activeSource'> & { t: ReturnType<typeof useI18n>['t'] }) {
  return (
    <div className={'gn-meta flex items-center gap-1.5 text-[var(--ink-muted)] ' + (inWebMode ? 'shrink-0 grow' : 'min-w-0')}>
      {(onBack || sourceStack.length > 1) && (
        <EditorialButton type="button" variant="icon" className="size-7 shrink-0"
          aria-label={sourceStack.length > 1 ? t('common.returnToPreviousArticle') : backLabel}
          title={sourceStack.length > 1 ? t('common.returnToPreviousArticle') : backLabel}
          onClick={handleBackNavigation}><ArrowLeft size={14} /></EditorialButton>
      )}
      {inWebMode && readerWebApi && (
        <>
          <EditorialButton type="button" aria-label={t('common.webPageBack')} title={t('common.webPageBack')} variant="icon" className="size-7 shrink-0"
            disabled={clearingWebSession || !webState?.canGoBack} onClick={() => void readerWebApi.goBack()}><ArrowLeft size={14} /></EditorialButton>
          <EditorialButton type="button" aria-label={t('common.refreshWebPage')} title={t('common.refreshWebPage')} variant="icon" className="size-7 shrink-0"
            disabled={clearingWebSession} onClick={() => void readerWebApi.reload()}><RotateCw size={14} className={webState?.loading ? 'animate-spin' : undefined} /></EditorialButton>
          <EditorialButton type="button" aria-label={t('r22.scroll.webTop')} title={t('r22.scroll.webTop')} variant="icon" className="size-7 shrink-0"
            disabled={clearingWebSession} onClick={() => void readerWebApi.scrollToTop()}><ArrowUp size={14} aria-hidden /></EditorialButton>
        </>
      )}
      <span className={inWebMode ? 'w-0 min-w-16 grow truncate' : 'min-w-0 truncate'} title={inWebMode ? pageDomain : formatDateZh(activeSource.publishedAt)}>
        {clearingWebSession ? t('common.cleaningWebLoginSession') : inWebMode ? pageDomain : displaySourceName(activeSource) + ' · ' + formatRelativeTimeZh(activeSource.publishedAt)}
      </span>
    </div>
  )
}
