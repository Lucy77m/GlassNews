import { useRequestScope } from '@/lib/use-request-scope'
import { useState } from 'react'
import { ExternalLink, Languages, MessageSquare, RefreshCw, Sparkles } from 'lucide-react'
import type { ArticleCommentsResult, ExternalComment, TopicDiscussionsResult } from '@/contracts/r22'
import type { TranslationTargetLang } from '@/contracts/translation'
import {
  fetchMobileArticleComments,
  fetchMobileTopicDiscussions,
  runMobileCommentSynthesisByok,
  translateMobileCommentText,
} from '@/mobile/engine'
import { openOriginalUrl } from '@/mobile/native/device-bridge'
import type { MobileRepository } from '@/mobile/storage'
import { formatShortClock, type MobileTranslateFn } from './time-format'

type CommentsPayload = ArticleCommentsResult | TopicDiscussionsResult

interface MobileCommentsPanelProps {
  repo: MobileRepository | null
  scope: 'article' | 'topic'
  url?: string
  title?: string
  topicId?: string
  targetLang: TranslationTargetLang
  t: MobileTranslateFn
  onShowToast: (msg: string) => void
}

/**
 * Strictly on-demand R22 external public comments panel.
 * Collapsed by default; NEVER fetches in the background on mount.
 */
export function MobileCommentsPanel({
  repo,
  scope,
  url,
  title,
  topicId,
  targetLang,
  t,
  onShowToast,
}: MobileCommentsPanelProps) {
  const requests = useRequestScope(topicId ?? url, () => onShowToast(t('mobile.operationFailed')))
  const [expanded, setExpanded] = useState(false)
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<CommentsPayload | null>(null)
  const synthesisScope = useRequestScope(result)
  const translation = useRequestScope(result)
  const [translatedMap, setTranslatedMap] = useState<Record<string, string>>({})
  const [translatingId, setTranslatingId] = useState<string | null>(null)
  const [synthesis, setSynthesis] = useState<string | null>(null)
  const [synthesisBusy, setSynthesisBusy] = useState(false)

  const handleSynthesis = async () => {
    if (!repo || loading || synthesisBusy) return
    const comments = result?.comments ?? []
    if (comments.length === 0) {
      onShowToast(t('mobile.a3.comments.synthesisNeedComments'))
      return
    }
    const current = synthesisScope.begin()
    setSynthesisBusy(true)
    try {
      const res = await runMobileCommentSynthesisByok(
        repo,
        comments.slice(0, 40).map((c) => ({ id: c.id, text: c.body })),
      )
      if (!current()) return
      if (res.ok && res.content) {
        setSynthesis(res.content)
      } else {
        onShowToast(res.errorMessage ?? t('mobile.a3.comments.synthesisFailed'))
      }
    } catch {
      if (current()) requests.fail()
    } finally {
      synthesisScope.finish(setSynthesisBusy, current)
    }
  }

  const loadComments = async (forceRefresh = false) => {
    if (!repo || loading) return
    const current = requests.begin()
    synthesisScope.begin()
    translation.begin()
    setSynthesis(null)
    setTranslatedMap({})
    setTranslatingId(null)
    setSynthesisBusy(false)
    setLoading(true)
    try {
      const res =
        scope === 'topic' && topicId
          ? await fetchMobileTopicDiscussions(repo, { topicId, forceRefresh })
          : await fetchMobileArticleComments(repo, {
              url: url ?? '',
              title,
              forceRefresh,
            })
      if (current()) setResult(res)
    } catch {
      if (current()) requests.fail()
    } finally {
      requests.finish(setLoading, current)
    }
  }

  const handleToggle = () => {
    if (!expanded) {
      setExpanded(true)
      if (!result) {
        void loadComments(false)
      }
    } else {
      setExpanded(false)
    }
  }

  const handleTranslateComment = async (comment: ExternalComment) => {
    if (!repo || loading) return
    if (translatedMap[comment.id]) {
      setTranslatedMap((prev) => {
        const copy = { ...prev }
        delete copy[comment.id]
        return copy
      })
      return
    }
    const current = translation.begin()
    setTranslatingId(comment.id)
    try {
      const res = await translateMobileCommentText(repo, comment.body, targetLang)
      if (!current()) return
      if (res.ok && res.translatedText) {
        setTranslatedMap((prev) => ({ ...prev, [comment.id]: res.translatedText }))
      } else {
        onShowToast(t('mobile.a2.comments.translateFailed'))
      }
    } catch {
      if (current()) requests.fail()
    } finally {
      if (current()) setTranslatingId(null)
    }
  }

  const loginWallSources = (result?.sources ?? []).filter(
    (s) => s.status === 'login_wall' && Boolean(s.sourceUrl),
  )

  const renderCommentHeader = () => (
    <div className="flex items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        <MessageSquare className="h-4 w-4 text-[var(--ink)]" />
        <h3 className="text-sm font-semibold text-[var(--ink)]">
          {t('mobile.a2.comments.title')}
        </h3>
        {result ? (
          <span className="text-xs text-[var(--muted)]">
            {t('mobile.a2.comments.count', { count: result.totalCount })}
          </span>
        ) : null}
      </div>
      <div className="flex items-center gap-1.5">
        {expanded && result && result.comments.length > 0 ? (
          <button
            type="button"
            disabled={loading || synthesisBusy}
            onClick={() => void handleSynthesis()}
            className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule)] px-3 text-xs text-[var(--ink)] disabled:opacity-50"
            data-testid="mobile-comments-synthesis"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>
              {synthesisBusy
                ? t('mobile.a3.comments.synthesisRunning')
                : t('mobile.a3.comments.synthesis')}
            </span>
          </button>
        ) : null}
        {expanded && result ? (
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadComments(true)}
            className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule)] px-3 text-xs text-[var(--ink)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('mobile.a2.comments.refresh')}</span>
          </button>
        ) : null}
        <button
          type="button"
          onClick={handleToggle}
          data-testid="mobile-comments-toggle"
          className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule-strong)] px-3 text-xs font-medium text-[var(--ink)]"
        >
          {expanded ? t('mobile.a2.comments.collapse') : t('mobile.a2.comments.expand')}
        </button>
      </div>
    </div>
  )

  const renderCommentList = () => (
    expanded ? (
      <div className="space-y-3 border-t border-[var(--rule)] pt-3">
        {synthesis ? (
          <div className="space-y-1.5 rounded-lg border border-[var(--rule-strong)] bg-[var(--canvas)] p-3 text-xs">
            <p className="whitespace-pre-line leading-relaxed text-[var(--ink)]">{synthesis}</p>
            <p className="text-xs font-medium text-[var(--muted)]">
              {t('mobile.a3.comments.synthesisDisclaimer')}
            </p>
          </div>
        ) : null}

        {loading && !result ? (
          <p className="text-xs text-[var(--muted)]">{t('mobile.a2.comments.loading')}</p>
        ) : null}

        {loginWallSources.length > 0 ? (
          <div className="space-y-2 rounded-lg border border-[var(--rule)] bg-[var(--canvas)] p-3 text-xs">
            <p className="text-[var(--muted)]">{t('mobile.a2.comments.loginWallHint')}</p>
            <div className="flex flex-wrap gap-1.5">
              {loginWallSources.map((src) => (
                <button
                  key={`${src.platform}-${src.sourceUrl}`}
                  type="button"
                  onClick={() => src.sourceUrl && void openOriginalUrl(src.sourceUrl).catch(requests.fail)}
                  className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule-strong)] bg-[var(--sheet)] px-3 text-xs text-[var(--ink)]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>
                    {src.platformLabel} · {t('mobile.a2.comments.openThread')}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {result && result.comments.length === 0 ? (
          <p className="text-xs text-[var(--muted)]">
            {result.noticeMessage || t('mobile.a2.comments.empty')}
          </p>
        ) : null}

        {result && result.comments.length > 0 ? (
          <div className="space-y-2.5">
            {result.comments.slice(0, 30).map((cmt) => {
              const translated = translatedMap[cmt.id]
              const isTranslating = translatingId === cmt.id
              return (
                <article
                  key={cmt.id}
                  className="space-y-1.5 rounded-lg border border-[var(--rule)] bg-[var(--canvas)] p-3"
                  style={cmt.depth > 0 ? { marginLeft: `${Math.min(cmt.depth, 2) * 12}px` } : undefined}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)]">
                    <span className="font-medium text-[var(--ink)]">
                      {cmt.author} · {cmt.platformLabel}
                    </span>
                    <span>
                      {cmt.publishedAt ? formatShortClock(cmt.publishedAt) : ''}
                      {cmt.likeCount > 0 ? ` · ▲ ${cmt.likeCount}` : ''}
                    </span>
                  </div>
                  <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--ink)]">
                    {cmt.body}
                  </p>
                  {translated ? (
                    <p className="rounded bg-[var(--sheet)] px-2.5 py-1.5 text-xs leading-relaxed text-[var(--ink)]">
                      {translated}
                    </p>
                  ) : null}
                  <div className="flex items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      disabled={isTranslating}
                      onClick={() => void handleTranslateComment(cmt)}
                      className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule)] px-2.5 text-xs text-[var(--muted)]"
                    >
                      <Languages className="h-3.5 w-3.5" />
                      <span>
                        {isTranslating
                          ? t('mobile.a2.comments.translating')
                          : translated
                            ? t('mobile.a2.comments.showOriginal')
                            : t('mobile.a2.comments.translate')}
                      </span>
                    </button>
                    {cmt.url ? (
                      <button
                        type="button"
                        onClick={() => cmt.url && void openOriginalUrl(cmt.url).catch(requests.fail)}
                        className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule)] px-2.5 text-xs text-[var(--muted)]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>{t('mobile.a2.comments.openThread')}</span>
                      </button>
                    ) : null}
                  </div>
                </article>
              )
            })}
          </div>
        ) : null}
      </div>
    ) : null
  )

  return (
    <section
      className="gn-mobile-card space-y-3 p-4"
      aria-label={t('mobile.a2.comments.title')}
      data-testid="mobile-comments-panel"
    >
      {renderCommentHeader()}

      {renderCommentList()}
    </section>
  )
}
