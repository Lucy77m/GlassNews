import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { ExternalLink, Globe, Loader2, MessageSquare, RefreshCw, Search, ShieldAlert } from 'lucide-react'
import type { ToastFn } from '@/lib/toast-store'
import type { I18nKey } from '@/i18n'
import type {
  ArticleCommentsRequest,
  ArticleCommentsResult,
  CommentNoticeCode,
  CommentPlatformId,
  CommentSourceResult,
  CommentSourceStatus,
  ExternalComment,
  TopicDiscussionsResult,
} from '@/contracts/r22'
import { useI18n } from '@/i18n/useI18n'
import { openExternalUrl } from '@/lib/format'
import { EDITORIAL_DISCUSSIONS_EVENT } from '@/lib/use-editorial-navigation-keys'
import { cn } from '@/lib/utils'
import { getR22Bridge } from '@/platform/r22-bridge'
import { CommentSynthesisBar } from './CommentSynthesisBar'
import { CommentThreadItem, type CommentThreadNode } from './CommentThreadItem'
import {
  compareExternalComments,
  filterExternalComments,
  EXTERNAL_COMMENT_SORT_MODES,
  type ExternalCommentSortMode,
} from '@/lib/comment-sort'

type CommentsResult = ArticleCommentsResult | TopicDiscussionsResult
type SortMode = ExternalCommentSortMode
type PlatformFilter = 'all' | CommentPlatformId

interface PlatformTab {
  platform: CommentPlatformId
  label: string
  count: number
}

const NOTICE_KEYS: Record<CommentNoticeCode, I18nKey> = {
  login_wall: 'r22.comments.notice.login_wall',
  no_comments: 'r22.comments.notice.no_comments',
  risk_control: 'r22.comments.notice.risk_control',
  rate_limited: 'r22.comments.notice.rate_limited',
  fetch_failed: 'r22.comments.notice.fetch_failed',
  cache_miss: 'r22.comments.notice.cache_miss',
  invalid_target: 'r22.comments.notice.invalid_target',
}

const STATUS_KEYS: Record<CommentSourceStatus, I18nKey> = {
  ok: 'r22.comments.status.ok',
  empty: 'r22.comments.status.empty',
  login_wall: 'r22.comments.status.login_wall',
  risk_control: 'r22.comments.status.risk_control',
  rate_limited: 'r22.comments.status.rate_limited',
  error: 'r22.comments.status.error',
  skipped: 'r22.comments.status.skipped',
}

const ROLE_KEYS: Record<'primary' | 'sibling' | 'search', I18nKey> = {
  primary: 'r22.comments.role.primary',
  sibling: 'r22.comments.role.sibling',
  search: 'r22.comments.role.search',
}

const LOGIN_PLATFORM_KEYS: Partial<Record<CommentPlatformId, I18nKey>> = {
  weibo: 'r22.comments.loginPlatform.weibo',
  zhihu: 'r22.comments.loginPlatform.zhihu',
  douyin: 'r22.comments.loginPlatform.douyin',
  xiaohongshu: 'r22.comments.loginPlatform.xiaohongshu',
  x: 'r22.comments.loginPlatform.x',
  reddit: 'r22.comments.loginPlatform.reddit',
}

const PRIMARY_BUTTON_CLASS =
  'inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[var(--r-sm)] border border-[var(--rule-strong)] bg-[var(--surface)] px-2.5 py-1.5 gn-meta font-medium text-[var(--ink)] transition-colors hover:border-[var(--input-border)] hover:bg-[var(--surface-tint)] disabled:cursor-not-allowed disabled:opacity-55'

const SECONDARY_BUTTON_CLASS =
  'inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--paper)] px-2 py-1 gn-meta text-[var(--ink-muted)] transition-colors hover:border-[var(--ink-muted)] hover:text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-55'

function chipClass(active: boolean): string {
  return cn(
    'gn-meta inline-flex cursor-pointer items-center gap-1 rounded-[var(--r-xs)] border px-2 py-0.5 transition-colors',
    active
      ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
      : 'border-[var(--rule)] bg-[var(--paper)] text-[var(--ink-muted)] hover:border-[var(--ink-muted)] hover:text-[var(--ink)]',
  )
}

function loginPlatformKey(platform: CommentPlatformId): I18nKey | undefined {
  return LOGIN_PLATFORM_KEYS[platform]
}

function buildThreads(comments: ExternalComment[], sort: SortMode): CommentThreadNode[] {
  const nodes = new Map<string, CommentThreadNode>()
  for (const comment of comments) nodes.set(comment.id, { comment, replies: [] })
  const roots: CommentThreadNode[] = []
  for (const node of nodes.values()) {
    const parent = node.comment.parentId ? nodes.get(node.comment.parentId) : undefined
    if (parent && parent.comment.depth < 2) parent.replies.push(node)
    else roots.push(node)
  }
  const sortLevel = (level: CommentThreadNode[]): void => {
    level.sort((a, b) => compareExternalComments(a.comment, b.comment, sort))
    for (const node of level) sortLevel(node.replies)
  }
  sortLevel(roots)
  return roots
}

function buildArticleRequest(
  article: ExternalCommentsArticleTarget | undefined,
  forceRefresh: boolean,
  searchHackerNews: boolean,
): ArticleCommentsRequest {
  const target = article ?? { url: '' }
  return {
    url: target.url,
    forceRefresh,
    searchHackerNews,
    allowLiveFetch: true,
    ...(target.title ? { title: target.title } : {}),
    ...(target.sourceId ? { sourceId: target.sourceId } : {}),
    ...(target.platform ? { platform: target.platform } : {}),
    ...(target.externalItemId ? { externalItemId: target.externalItemId } : {}),
    ...(target.commentRssUrl ? { commentRssUrl: target.commentRssUrl } : {}),
    ...(target.sourceLabel ? { sourceLabel: target.sourceLabel } : {}),
  }
}

export interface ExternalCommentsArticleTarget {
  url: string
  title?: string
  sourceId?: string
  platform?: string
  externalItemId?: string
  commentRssUrl?: string
  sourceLabel?: string
}

type CommentsLoadOutcome =
  | { ok: true; result: CommentsResult }
  | { ok: false; reason: 'unavailable' | 'fetch_failed' }

async function loadComments(
  scope: 'article' | 'topic',
  article: ExternalCommentsArticleTarget | undefined,
  topic: string,
  options: { forceRefresh: boolean; searchHackerNews: boolean },
): Promise<CommentsLoadOutcome> {
  const bridge = getR22Bridge()
  if (!bridge) return { ok: false, reason: 'unavailable' }
  try {
    const result: CommentsResult = scope === 'article'
      ? await bridge.comments.fetchArticle(buildArticleRequest(article, options.forceRefresh, options.searchHackerNews))
      : await bridge.comments.fetchTopic({
          topicId: topic,
          forceRefresh: options.forceRefresh,
          searchHackerNews: options.searchHackerNews,
          allowLiveFetch: true,
        })
    return { ok: true, result }
  } catch {
    return { ok: false, reason: 'fetch_failed' }
  }
}

export interface ExternalCommentsPanelProps {
  scope: 'article' | 'topic'
  article?: ExternalCommentsArticleTarget
  topicId?: string
  headline?: string
  onToast?: ToastFn
  onOpenWebMode?: () => void
  className?: string
}

function CommentsPanelHeader({
  expanded,
  loading,
  onLoad,
}: {
  expanded: boolean
  loading: boolean
  onLoad: () => void
}) {
  const { t } = useI18n()
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="gn-caption inline-flex items-center gap-1.5 font-semibold text-[var(--ink)]">
            <MessageSquare size={14} className="text-[var(--ink-muted)]" aria-hidden />
            <span>{t('r22.comments.title')}</span>
          </h2>
          <p className="gn-meta mt-1 text-[var(--ink-subtle)]">{t('r22.comments.disclaimer')}</p>
        </div>
        {!expanded && (
          <button type="button" onClick={onLoad} disabled={loading} className={PRIMARY_BUTTON_CLASS}>
            {loading ? <Loader2 size={13} className="animate-spin" aria-hidden /> : <MessageSquare size={13} aria-hidden />}
            <span>{loading ? t('r22.comments.loading') : t('r22.comments.load')}</span>
          </button>
        )}
      </div>
      {!expanded && <p className="gn-meta mt-2 text-[var(--ink-subtle)]">{t('r22.comments.loadHint')}</p>}
    </>
  )
}

function CommentsToolbar({
  loading,
  searchingHn,
  result,
  onRefresh,
  onSearchHn,
}: {
  loading: boolean
  searchingHn: boolean
  result: CommentsResult | null
  onRefresh: () => void
  onSearchHn: () => void
}) {
  const { t, formatRelativeTime } = useI18n()
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="gn-meta flex flex-wrap items-center gap-2 text-[var(--ink-subtle)]">
        {loading && !result && (
          <span className="inline-flex items-center gap-1">
            <Loader2 size={12} className="animate-spin" aria-hidden />
            <span>{t('r22.comments.loading')}</span>
          </span>
        )}
        {result && <span>{t('r22.comments.count', { count: result.totalCount })}</span>}
        {result && (
          <span>
            {result.fromCache
              ? t('r22.comments.fromCache', { time: formatRelativeTime(result.fetchedAt) })
              : t('r22.comments.fetchedAt', { time: formatRelativeTime(result.fetchedAt) })}
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className={SECONDARY_BUTTON_CLASS}
        >
          {loading && !searchingHn ? (
            <Loader2 size={12} className="animate-spin" aria-hidden />
          ) : (
            <RefreshCw size={12} aria-hidden />
          )}
          <span>{t('r22.comments.refresh')}</span>
        </button>
        <button
          type="button"
          onClick={onSearchHn}
          disabled={loading}
          title={t('r22.comments.searchHn')}
          className={SECONDARY_BUTTON_CLASS}
        >
          {searchingHn ? (
            <Loader2 size={12} className="animate-spin" aria-hidden />
          ) : (
            <Search size={12} aria-hidden />
          )}
          <span>{searchingHn ? t('r22.comments.searchingHn') : t('r22.comments.searchHn')}</span>
        </button>
      </div>
    </div>
  )
}

function CommentsNoticeBanner({ text }: { text: string }) {
  return (
    <div
      className="gn-meta rounded-[var(--r-md)] border border-[var(--amber-border)] bg-[var(--amber-soft)] px-3 py-2 text-[var(--ink)]"
      role="status"
    >
      {text}
    </div>
  )
}

function LoginWallCard({
  source,
  fallbackUrl,
  onOpenWebMode,
}: {
  source: CommentSourceResult
  fallbackUrl?: string
  onOpenWebMode?: () => void
}) {
  const { t } = useI18n()
  const key = loginPlatformKey(source.platform)
  const label = key ? t(key) : source.platformLabel
  const browserUrl = source.sourceUrl ?? fallbackUrl ?? ''
  const canOpenBrowser = /^https?:\/\//i.test(browserUrl)
  return (
    <div className="flex items-start gap-2.5 rounded-[var(--r-md)] border border-[var(--amber-border)] bg-[var(--amber-soft)] px-3.5 py-3">
      <ShieldAlert size={16} className="mt-0.5 shrink-0 text-[var(--amber)]" aria-hidden />
      <div className="min-w-0 space-y-1">
        <div className="gn-caption font-semibold text-[var(--amber)]">
          {label} · {t('r22.comments.notice.login_wall')}
        </div>
        <p className="gn-meta text-[var(--ink-muted)]">{t('r22.comments.loginWallHint')}</p>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {onOpenWebMode && (
            <button type="button" onClick={onOpenWebMode} className={SECONDARY_BUTTON_CLASS}>
              <ExternalLink size={12} aria-hidden />
              <span>{t('r22.comments.openOriginalPage')}</span>
            </button>
          )}
          {canOpenBrowser && (
            <button type="button" onClick={() => void openExternalUrl(browserUrl)} className={SECONDARY_BUTTON_CLASS}>
              <Globe size={12} aria-hidden />
              <span>{t('r22.comments.openInBrowser')}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

const SORT_LABEL_KEYS: Record<ExternalCommentSortMode, I18nKey> = {
  default: 'r23.comments.sort.default',
  'most-liked': 'r23.comments.sort.mostLiked',
  latest: 'r23.comments.sort.latest',
  'most-replies': 'r23.comments.sort.mostReplies',
}

function CommentsFilters({
  total,
  tabs,
  activeFilter,
  sort,
  keyword,
  onlyHighLikes,
  onFilterChange,
  onSortChange,
  onKeywordChange,
  onToggleHighLikes,
}: {
  total: number
  tabs: PlatformTab[]
  activeFilter: PlatformFilter
  sort: SortMode
  keyword: string
  onlyHighLikes: boolean
  onFilterChange: (filter: PlatformFilter) => void
  onSortChange: (sort: SortMode) => void
  onKeywordChange: (value: string) => void
  onToggleHighLikes: (value: boolean) => void
}) {
  const { t } = useI18n()
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('r22.comments.filterAria')}>
        <button
          type="button"
          aria-pressed={activeFilter === 'all'}
          onClick={() => onFilterChange('all')}
          className={chipClass(activeFilter === 'all')}
        >
          <span>{t('r22.comments.filterAll')}</span>
          <span className="tabular-nums">{total}</span>
        </button>
        {tabs.map((tab) => (
          <button
            key={tab.platform}
            type="button"
            aria-pressed={activeFilter === tab.platform}
            onClick={() => onFilterChange(tab.platform)}
            className={chipClass(activeFilter === tab.platform)}
          >
            <span>{tab.label}</span>
            <span className="tabular-nums">{tab.count}</span>
          </button>
        ))}
        <label className="gn-focus-frame gn-meta ml-1 inline-flex items-center gap-1 rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--paper)] px-1.5 py-0.5 text-[var(--ink-muted)]">
          <Search size={11} aria-hidden />
          <input
            type="search"
            value={keyword}
            onChange={(event) => onKeywordChange(event.target.value)}
            placeholder={t('r23.comments.keywordPlaceholder')}
            aria-label={t('r23.comments.keywordPlaceholder')}
            className="w-28 bg-transparent text-[var(--ink)] outline-none placeholder:text-[var(--ink-subtle)]"
          />
        </label>
        <button
          type="button"
          aria-pressed={onlyHighLikes}
          onClick={() => onToggleHighLikes(!onlyHighLikes)}
          className={chipClass(onlyHighLikes)}
        >
          {t('r23.comments.onlyHighLikes')}
        </button>
      </div>
      <div className="flex items-center gap-1" role="group" aria-label={t('r22.comments.sortAria')}>
        {EXTERNAL_COMMENT_SORT_MODES.map((mode) => (
          <button
            key={mode}
            type="button"
            aria-pressed={sort === mode}
            onClick={() => onSortChange(mode)}
            className={chipClass(sort === mode)}
          >
            {t(SORT_LABEL_KEYS[mode])}
          </button>
        ))}
      </div>
    </div>
  )
}

function CommentsEmptyState({ noticeCode }: { noticeCode?: CommentNoticeCode }) {
  const { t } = useI18n()
  const text = noticeCode && noticeCode !== 'login_wall'
    ? t(NOTICE_KEYS[noticeCode])
    : t('r22.comments.empty')
  return (
    <div className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper)] px-3.5 py-3">
      <p className="gn-meta text-[var(--ink-muted)]">{text}</p>
    </div>
  )
}

function CommentsStatusBanners({ result }: { result: CommentsResult | null }) {
  const { t } = useI18n()
  if (!result) return null
  if (!result.ok) {
    return (
      <CommentsNoticeBanner
        text={result.noticeCode ? t(NOTICE_KEYS[result.noticeCode]) : t('r22.comments.fetchFailed')}
      />
    )
  }
  return (
    <>
      {result.hackerNewsSearch && result.hackerNewsSearch.comments.length === 0 && (
        <p className="gn-meta text-[var(--ink-subtle)]">{t('r22.comments.noHnResult')}</p>
      )}
      {result.comments.length === 0 && <CommentsEmptyState noticeCode={result.noticeCode} />}
    </>
  )
}

function CommentSourceRow({ source }: { source: CommentSourceResult }) {
  const { t } = useI18n()
  const key = loginPlatformKey(source.platform)
  const label = key ? t(key) : source.platformLabel
  return (
    <li className="gn-meta flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[var(--ink-muted)]">
      <span className="font-medium text-[var(--ink)]">{label}</span>
      {source.role && <span>{t(ROLE_KEYS[source.role])}</span>}
      <span>
        {source.status === 'ok'
          ? t(STATUS_KEYS.ok, { count: source.totalCount })
          : t(STATUS_KEYS[source.status])}
      </span>
      {source.sourceLabel && <span className="text-[var(--ink-subtle)]">{source.sourceLabel}</span>}
    </li>
  )
}

function CommentSourcesDetails({ sources }: { sources: CommentSourceResult[] }) {
  const { t } = useI18n()
  return (
    <details className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-3 py-2">
      <summary className="gn-meta cursor-pointer text-[var(--ink-muted)]">
        {t('r22.comments.sourcesSummary', { count: sources.length })}
      </summary>
      <ul className="mt-2 space-y-1">
        {sources.map((source) => (
          <CommentSourceRow
            key={`${source.platform}:${source.role ?? 'primary'}:${source.sourceUrl ?? ''}:${source.sourceLabel ?? ''}`}
            source={source}
          />
        ))}
      </ul>
    </details>
  )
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

function buildCommentPlatformTabs(comments: ExternalComment[]): PlatformTab[] {
  const map = new Map<CommentPlatformId, { label: string; count: number }>()
  for (const comment of comments) {
    const existing = map.get(comment.platform)
    if (existing) existing.count += 1
    else map.set(comment.platform, { label: comment.platformLabel, count: 1 })
  }
  return [...map.entries()]
    .map(([platform, info]) => ({ platform, label: info.label, count: info.count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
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
