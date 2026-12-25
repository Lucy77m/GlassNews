import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import type { ToastFn } from '@/lib/toast-store'
import type { CommentSourceResult, ExternalComment } from '@/contracts/r22'
import { useI18n } from '@/i18n/useI18n'
import { EDITORIAL_DISCUSSIONS_EVENT } from '@/lib/use-editorial-navigation-keys'
import { cn } from '@/lib/utils'
import { filterExternalComments } from '@/lib/comment-sort'
import { CommentSynthesisBar } from './CommentSynthesisBar'
import { CommentThreadItem, type CommentThreadNode } from './CommentThreadItem'
import { type CommentsResult, type SortMode, type PlatformFilter, buildThreads, buildCommentPlatformTabs, type ExternalCommentsArticleTarget, loadComments } from './comments-model'
import { CommentsPanelHeader, CommentsToolbar, CommentsNoticeBanner } from './CommentsHeader'
import { CommentsFilters } from './CommentsFilters'
import { LoginWallCard, CommentsStatusBanners, CommentSourcesDetails } from './CommentSources'

export interface ExternalCommentsPanelProps {
  scope: 'article' | 'topic'
  article?: ExternalCommentsArticleTarget
  topicId?: string
  headline?: string
  onToast?: ToastFn
  onOpenWebMode?: () => void
  className?: string
}

function CommentThreadList({
  threads,
  result,
  displayTitle,
  contextUrl,
  targetId,
  scope,
  onToast,
}: {
  threads: CommentThreadNode[]
  result: CommentsResult
  displayTitle: string
  contextUrl?: string
  targetId: string
  scope: 'article' | 'topic'
  onToast?: ToastFn
}) {
  const { t } = useI18n()
  return (
    <>
      <ul className="space-y-3" aria-label={t('r22.comments.threadAria')}>
        {threads.map((node) => (
          <CommentThreadItem
            key={node.comment.id}
            node={node}
            contextHeadline={displayTitle}
            sourceUrl={contextUrl}
            onToast={onToast}
          />
        ))}
      </ul>
      <CommentSynthesisBar
        scope={scope}
        targetId={targetId}
        url={scope === 'article' ? contextUrl : undefined}
        title={displayTitle}
        comments={result.comments}
        onToast={onToast}
      />
    </>
  )
}

export function ExternalCommentsPanel(props: ExternalCommentsPanelProps) {
  const targetKey = props.scope === 'article'
    ? `article:${props.article?.url ?? ''}`
    : `topic:${props.topicId ?? ''}`
  return <ExternalCommentsPanelSession key={targetKey} {...props} />
}

type CommentsContentProps = Pick<ExternalCommentsPanelProps, 'scope' | 'article' | 'headline' | 'onOpenWebMode' | 'onToast'> & {
  result: CommentsResult | null
  topic: string
}

function CommentsContent({ result, scope, article, topic, headline, onOpenWebMode, onToast }: CommentsContentProps) {
  const displayTitle = scope === 'topic' ? headline ?? '' : article?.title ?? ''
  const contextUrl = scope === 'article' ? article?.url : undefined
  const articleSourceId = article?.sourceId ?? ''
  const articleUrl = article?.url ?? ''
  const [platformFilter, setPlatformFilter] = useState<PlatformFilter>('all')
  const [sort, setSort] = useState<SortMode>('default')
  const [keyword, setKeyword] = useState('')
  const [onlyHighLikes, setOnlyHighLikes] = useState(false)
  const comments = useMemo<ExternalComment[]>(() => result?.comments ?? [], [result])
  const displaySources = useMemo<CommentSourceResult[]>(() => {
    if (!result) return []
    return result.hackerNewsSearch ? [...result.sources, result.hackerNewsSearch] : [...result.sources]
  }, [result])
  const loginSources = displaySources.filter((source) => source.status === 'login_wall')

  const platformTabs = useMemo(() => buildCommentPlatformTabs(comments), [comments])

  const activeFilter: PlatformFilter =
    platformFilter === 'all' || platformTabs.some((tab) => tab.platform === platformFilter)
      ? platformFilter
      : 'all'
  const visibleComments = useMemo(
    () =>
      filterExternalComments(comments, {
        platform: activeFilter,
        keyword,
        onlyHighLikes,
      }),
    [comments, activeFilter, keyword, onlyHighLikes],
  )
  const threads = useMemo(() => buildThreads(visibleComments, sort), [visibleComments, sort])
  const targetId = scope === 'topic' ? topic : articleSourceId || articleUrl

  const renderCommentFilters = () => (
    <CommentsFilters
      total={comments.length}
      tabs={platformTabs}
      activeFilter={activeFilter}
      sort={sort}
      keyword={keyword}
      onlyHighLikes={onlyHighLikes}
      onFilterChange={setPlatformFilter}
      onSortChange={setSort}
      onKeywordChange={setKeyword}
      onToggleHighLikes={setOnlyHighLikes}
    />
  )

  const renderLoginSources = () => (
    loginSources.map((source) => (
      <LoginWallCard
        key={`${source.platform}:${source.sourceUrl ?? source.sourceLabel ?? ''}`}
        source={source}
        fallbackUrl={scope === 'article' ? articleUrl : undefined}
        onOpenWebMode={onOpenWebMode}
      />
    ))
  )

  return (
    <>
    <CommentsStatusBanners result={result} />

    {renderLoginSources()}

    {result?.ok && result.comments.length > 0 && (
      <>
        {renderCommentFilters()}
        <CommentThreadList
          threads={threads}
          result={result}
          displayTitle={displayTitle}
          contextUrl={contextUrl}
          targetId={targetId}
          scope={scope}
          onToast={onToast}
        />
      </>
    )}

    {displaySources.length > 0 && <CommentSourcesDetails sources={displaySources} />}
    </>
  )
}

function ExternalCommentsPanelSession({
  scope,
  article,
  topicId,
  headline,
  onToast,
  onOpenWebMode,
  className,
}: ExternalCommentsPanelProps) {
  const { t } = useI18n()
  const topic = topicId ?? ''

  const [expanded, setExpanded] = useState(false)
  const [loading, setLoading] = useState(false)
  const [searchingHn, setSearchingHn] = useState(false)
  const [result, setResult] = useState<CommentsResult | null>(null)
  const [error, setError] = useState('')
  const rootRef = useRef<HTMLElement | null>(null)
  const inFlightRef = useRef(false)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const runFetch = useCallback(
    async (options: { forceRefresh?: boolean; searchHackerNews?: boolean } = {}) => {
      if (inFlightRef.current) return
      inFlightRef.current = true
      setExpanded(true)
      setError('')
      const forceRefresh = options.forceRefresh === true
      const searchHackerNews = options.searchHackerNews === true
      try {
        setLoading(true)
        setSearchingHn(searchHackerNews)
        const outcome = await loadComments(scope, article, topic, { forceRefresh, searchHackerNews })
        if (!mountedRef.current) return
        if (outcome.ok) {
          setResult(outcome.result)
          return
        }
        const message = t(outcome.reason === 'unavailable' ? 'r22.comments.unavailable' : 'r22.comments.fetchFailed')
        setError(message)
        onToast?.(message, 'error')
      } finally {
        inFlightRef.current = false
        setLoading(false)
        setSearchingHn(false)
      }
    },
    [scope, article, topic, t, onToast],
  )

  const handleExpandEvent = useEffectEvent(() => {
    setExpanded(true)
    if (!result && !loading) void runFetch({})
  })

  useEffect(() => {
    const element = rootRef.current
    if (!element) return
    const listener = () => handleExpandEvent()
    element.addEventListener(EDITORIAL_DISCUSSIONS_EVENT, listener)
    return () => element.removeEventListener(EDITORIAL_DISCUSSIONS_EVENT, listener)
  }, [])

  return (
    <section
      ref={rootRef}
      data-discussions-anchor=""
      data-comments-scope={scope}
      aria-label={t('r22.comments.title')}
      className={cn('mt-8 border-t border-[var(--rule)] pt-5', className)}
    >
      <CommentsPanelHeader expanded={expanded} loading={loading} onLoad={() => void runFetch({})} />

      {expanded && (
        <div className="mt-4 space-y-3">
          <CommentsToolbar
            loading={loading}
            searchingHn={searchingHn}
            result={result}
            onRefresh={() => void runFetch({ forceRefresh: true })}
            onSearchHn={() => void runFetch({ forceRefresh: true, searchHackerNews: true })}
          />

          {error && <CommentsNoticeBanner text={error} />}
          <CommentsContent result={result} scope={scope} article={article} topic={topic}
            headline={headline} onOpenWebMode={onOpenWebMode} onToast={onToast} />
        </div>
      )}
    </section>
  )
}
