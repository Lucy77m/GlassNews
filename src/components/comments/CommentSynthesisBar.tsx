import { Badge } from '@/components/common/Badge'
import { EditorialButton } from '@/components/common/EditorialButton'
import { useEffect, useRef, useState } from 'react'
import { Loader2, MessagesSquare } from 'lucide-react'
import type { ToastFn } from '@/lib/toast-store'
import type { I18nKey } from '@/i18n'
import type {
  CommentSynthesisErrorCode,
  CommentSynthesisResult,
  CommentSynthesisStance,
  ExternalComment,
} from '@/contracts/r22'
import { useI18n } from '@/i18n/useI18n'
import { getR22Bridge } from '@/platform/r22-bridge'

const STANCE_KEYS: Record<CommentSynthesisStance, I18nKey> = {
  support: 'r22.comments.synthesis.stance.support',
  oppose: 'r22.comments.synthesis.stance.oppose',
  neutral: 'r22.comments.synthesis.stance.neutral',
  question: 'r22.comments.synthesis.stance.question',
}

const ERROR_KEYS: Record<CommentSynthesisErrorCode, I18nKey> = {
  no_provider: 'r22.comments.synthesis.error.no_provider',
  no_api_key: 'r22.comments.synthesis.error.no_api_key',
  no_comments: 'r22.comments.synthesis.error.no_comments',
  invalid_citation: 'r22.comments.synthesis.error.invalid_citation',
  parse_failed: 'r22.comments.synthesis.error.parse_failed',
  aborted: 'r22.comments.synthesis.error.aborted',
  provider_request: 'r22.comments.synthesis.error.provider_request',
  provider_timeout: 'r22.comments.synthesis.error.provider_timeout',
}

export interface CommentSynthesisBarProps {
  scope: 'article' | 'topic'
  targetId?: string
  url?: string
  title: string
  comments: ExternalComment[]
  onToast?: ToastFn
}

export function CommentSynthesisBar({ scope, targetId, url, title, comments, onToast }: CommentSynthesisBarProps) {
  const { t } = useI18n()
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<CommentSynthesisResult | null>(null)
  const [error, setError] = useState('')
  const seqRef = useRef(0)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const runSynthesis = async () => {
    if (running || comments.length === 0) return
    const bridge = getR22Bridge()
    if (!bridge) {
      const message = t('r22.comments.unavailable')
      setError(message)
      onToast?.(message, 'error')
      return
    }
    const seq = seqRef.current + 1
    seqRef.current = seq
    setRunning(true)
    setError('')
    try {
      const next = await bridge.comments.synthesize({
        scope,
        title,
        ...(targetId ? { targetId } : {}),
        ...(url ? { url } : {}),
        comments: comments.map((comment) => ({
          id: comment.id,
          body: comment.body,
          platformLabel: comment.platformLabel,
          author: comment.author,
          ...(comment.likeCount > 0 ? { likeCount: comment.likeCount } : {}),
        })),
      })
      if (!mountedRef.current || seqRef.current !== seq) return
      setResult(next)
      if (!next.ok) onToast?.(t(ERROR_KEYS[next.errorCode ?? 'provider_request']), 'error')
    } catch {
      if (!mountedRef.current || seqRef.current !== seq) return
      const message = t('r22.comments.synthesis.error.provider_request')
      setError(message)
      onToast?.(message, 'error')
    } finally {
      if (mountedRef.current && seqRef.current === seq) setRunning(false)
    }
  }

  const citationLabels = new Map<string, string>()
  for (const citation of result?.citations ?? []) citationLabels.set(citation.commentId, citation.label)

  return (
    <div className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-3.5 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <MessagesSquare size={14} className="text-[var(--accent)]" aria-hidden />
          <h3 className="gn-caption font-semibold text-[var(--ink)]">{t('r22.comments.synthesis.action')}</h3>
        </div>
        <EditorialButton
          type="button"
          disabled={running || comments.length === 0}
          onClick={() => void runSynthesis()}
          variant="plain" className="inline-flex shrink-0 items-center gap-1.5 rounded-[var(--r-sm)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1 gn-meta font-medium text-[var(--accent)] hover:bg-[var(--accent-soft-hover)] disabled:opacity-55"
        >
          {running ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <MessagesSquare size={14} aria-hidden />}
          <span>
            {running
              ? t('r22.comments.synthesis.running')
              : result
                ? t('r22.comments.synthesis.retry')
                : t('r22.comments.synthesis.action')}
          </span>
        </EditorialButton>
      </div>
      <p className="gn-meta mt-1.5 text-[var(--ink-subtle)]">{t('r22.comments.synthesis.hint')}</p>

      {error && <p className="gn-meta mt-2 text-[var(--vermilion)]" role="status">{error}</p>}

      {result && (
        <div className="mt-3 space-y-3 border-t border-[var(--rule)] pt-3">
          <p className="gn-meta inline-flex rounded-[var(--r-sm)] bg-[var(--accent-soft)] px-2 py-0.5 font-medium text-[var(--accent)]">
            {t('r22.comments.synthesis.disclaimer')}
          </p>
          {result.ok ? (
            <>
              {result.summary && (
                <div>
                  <h4 className="gn-meta font-semibold text-[var(--ink)]">{t('r22.comments.synthesis.summary')}</h4>
                  <p className="gn-body mt-1 whitespace-pre-wrap break-words leading-[1.65] text-[var(--ink)]">
                    {result.summary}
                  </p>
                </div>
              )}
              {result.viewpoints.length > 0 && (
                <div>
                  <h4 className="gn-meta font-semibold text-[var(--ink)]">{t('r22.comments.synthesis.viewpoints')}</h4>
                  <ul className="mt-1.5 space-y-2">
                    {result.viewpoints.map((viewpoint) => {
                      const labels = viewpoint.citedCommentIds
                        .map((commentId) => citationLabels.get(commentId))
                        .filter((label): label is string => Boolean(label))
                      return (
                        <li
                          key={`${viewpoint.label}:${viewpoint.stance}:${viewpoint.citedCommentIds.join(',')}`}
                          className="rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper)] px-3 py-2"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="gn-caption font-semibold text-[var(--ink)]">{viewpoint.label}</span>
                            <Badge className="border-[var(--rule)] text-[var(--ink-muted)]">
                              {t(STANCE_KEYS[viewpoint.stance])}
                            </Badge>
                            {labels.length > 0 && (
                              <span className="gn-meta text-[var(--ink-subtle)]">
                                {t('r22.comments.synthesis.citations', {
                                  labels: labels.map((label) => `[${label}]`).join(' '),
                                })}
                              </span>
                            )}
                          </div>
                          <p className="gn-body mt-1 whitespace-pre-wrap break-words leading-[1.65] text-[var(--ink)]">
                            {viewpoint.summary}
                          </p>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              )}
              <p className="gn-meta text-[var(--ink-subtle)]">
                {t('r22.comments.synthesis.usage', {
                  model: result.model ?? result.providerId ?? '-',
                  tokens: result.promptTokens + result.completionTokens,
                  duration: Math.round(result.durationMs),
                })}
              </p>
            </>
          ) : (
            <p className="gn-body text-[var(--vermilion)]" role="status">
              {t(ERROR_KEYS[result.errorCode ?? 'provider_request'])}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
