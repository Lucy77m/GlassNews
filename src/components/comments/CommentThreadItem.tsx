import { Badge } from '@/components/common/Badge'
import { EditorialButton } from '@/components/common/EditorialButton'
import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, ExternalLink, Languages, Loader2, RefreshCw } from 'lucide-react'
import type { ToastFn } from '@/lib/toast-store'
import { AddToDossierButton } from '@/components/dossier/AddToDossierButton'
import type { ExternalComment } from '@/contracts/r22'
import { useI18n } from '@/i18n/useI18n'
import { decodeDisplayEntities } from '@/lib/editorial-display'
import { openExternalUrl } from '@/lib/format'
import { needsTranslation } from '@/lib/translation-lang'
import { translateUnits, useTranslationKeySnapshot } from '@/lib/translation-store'
import { useSettings } from '@/settings/store'

export interface CommentThreadNode {
  comment: ExternalComment
  replies: CommentThreadNode[]
}

export interface CommentThreadItemProps {
  node: CommentThreadNode
  contextHeadline?: string
  sourceUrl?: string
  onToast?: ToastFn
}

function countDescendants(node: CommentThreadNode): number {
  return node.replies.reduce((total, reply) => total + 1 + countDescendants(reply), 0)
}

function countReplyNodes(replies: CommentThreadNode[]): number {
  return replies.reduce((total, reply) => total + 1 + countDescendants(reply), 0)
}

function useCommentFreeTranslation(
  comment: ExternalComment,
  contextHeadline: string | undefined,
  onToast: ToastFn | undefined,
) {
  const { t } = useI18n()
  const { settings } = useSettings()
  const [showTranslation, setShowTranslation] = useState(false)
  const [translateFailed, setTranslateFailed] = useState(false)
  const controllerRef = useRef<AbortController | null>(null)
  const translatable = needsTranslation(comment.body, settings.translation.targetLang)
  const { entry, pending, error } = useTranslationKeySnapshot(comment.body, settings, false, true)
  const errorText = translateFailed ? t('r22.comments.translateFailed') : error?.message ?? ''

  useEffect(() => () => controllerRef.current?.abort(), [comment.body])

  const runTranslate = async (force: boolean) => {
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setTranslateFailed(false)
    const result = await translateUnits(
      [{ unitId: `comment:${comment.id}`, text: comment.body, fieldKind: 'quote', contextHeadline }],
      settings,
      { force, signal: controller.signal, engineOverride: 'free-direct' },
    ).catch(() => null)
    if (controller.signal.aborted) return
    if (!result || (result.errorCode && result.errorCode !== 'aborted')) {
      setTranslateFailed(true)
      onToast?.(t('r22.comments.translateFailed'), 'error')
      return
    }
    setShowTranslation(true)
  }

  return { translatable, entry, pending, errorText, showTranslation, setShowTranslation, runTranslate }
}

type CommentTranslationState = ReturnType<typeof useCommentFreeTranslation>

function CommentItemHeader({ comment }: { comment: ExternalComment }) {
  const { t, formatRelativeTime } = useI18n()
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="gn-caption font-semibold text-[var(--ink)]">{comment.author}</span>
      <Badge className="border-[var(--rule)] bg-[var(--surface-subtle)] text-[var(--ink-muted)]">
        {comment.platformLabel}
      </Badge>
      {comment.publishedAt && (
        <span className="gn-meta text-[var(--ink-subtle)]">{formatRelativeTime(comment.publishedAt)}</span>
      )}
      {comment.likeCount > 0 && (
        <span className="gn-meta tabular-nums text-[var(--ink-subtle)]">
          {t('r22.comments.likes', { count: comment.likeCount })}
        </span>
      )}
    </div>
  )
}

function CommentTranslationControls({ state }: { state: CommentTranslationState }) {
  const { t } = useI18n()
  if (!state.translatable) return null
  if (!state.entry) {
    return (
      <EditorialButton
        type="button"
        disabled={state.pending}
        onClick={() => void state.runTranslate(false)}
        variant="plain" className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)]"
      >
        {state.pending ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Languages size={14} aria-hidden />}
        <span>{state.pending ? t('r22.comments.translating') : t('r22.comments.translate')}</span>
      </EditorialButton>
    )
  }
  return (
    <>
      <EditorialButton
        type="button"
        disabled={state.pending}
        onClick={() => state.setShowTranslation((previous) => !previous)}
        variant="plain" className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)]"
      >
        <Languages size={14} aria-hidden />
        <span>{state.showTranslation ? t('r22.comments.showOriginal') : t('r22.comments.showTranslation')}</span>
      </EditorialButton>
      <EditorialButton
        type="button"
        disabled={state.pending}
        onClick={() => void state.runTranslate(true)}
        variant="plain" className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)]"
      >
        {state.pending ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <RefreshCw size={14} aria-hidden />}
        <span>{state.pending ? t('r22.comments.translating') : t('r22.comments.retranslate')}</span>
      </EditorialButton>
      <Badge className="bg-[var(--surface-subtle)]">
        {t('r22.comments.translateEngine', { engine: state.entry.engineLabel })}
      </Badge>
    </>
  )
}

function CommentItemActions({
  comment,
  sourceUrl,
  state,
}: {
  comment: ExternalComment
  sourceUrl?: string
  state: CommentTranslationState
}) {
  const { t } = useI18n()
  return (
    <>
      <div className="gn-meta mt-2 flex flex-wrap items-center gap-1.5 text-[var(--ink-subtle)]">
        {comment.url && (
          <EditorialButton
            type="button"
            onClick={() => void openExternalUrl(comment.url ?? '')}
            title={t('r22.comments.viewOriginalComment')}
            variant="plain" className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)]"
          >
            <ExternalLink size={14} aria-hidden />
            <span>{t('r22.comments.openInBrowser')}</span>
          </EditorialButton>
        )}
        <CommentTranslationControls state={state} />
        <AddToDossierButton
          itemKind="highlight"
          entityId={comment.id}
          title={`${comment.author} · ${comment.platformLabel}`}
          url={comment.url ?? sourceUrl}
          excerpt={comment.body}
        />
      </div>
      {state.translatable && state.errorText && (
        <p className="gn-meta mt-1 text-[var(--vermilion)]" role="status">{state.errorText}</p>
      )}
    </>
  )
}

function CommentReplies({
  replies,
  contextHeadline,
  sourceUrl,
  onToast,
}: {
  replies: CommentThreadNode[]
  contextHeadline?: string
  sourceUrl?: string
  onToast?: ToastFn
}) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  if (replies.length === 0) return null
  const total = countReplyNodes(replies)
  return (
    <div className="mt-2">
      <EditorialButton
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((previous) => !previous)}
        variant="plain" className="border border-[var(--rule)] bg-[var(--surface-tint)]"
      >
        {open ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
        <span>
          {open
            ? t('r22.comments.replies.collapse')
            : t('r22.comments.replies.expand', { count: total })}
        </span>
      </EditorialButton>
      {open && (
        <ul className="mt-2 space-y-3 border-l border-[var(--rule)] pl-3 sm:pl-4">
          {replies.map((reply) => (
            <CommentThreadItem
              key={reply.comment.id}
              node={reply}
              contextHeadline={contextHeadline}
              sourceUrl={sourceUrl}
              onToast={onToast}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

export function CommentThreadItem({ node, contextHeadline, sourceUrl, onToast }: CommentThreadItemProps) {
  const { comment, replies } = node
  const state = useCommentFreeTranslation(comment, contextHeadline, onToast)
  const translated = state.translatable && state.entry && state.showTranslation
    ? decodeDisplayEntities(state.entry.translatedText)
    : ''

  return (
    <li
      data-comment-id={comment.id}
      className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper)] px-3.5 py-3"
    >
      <CommentItemHeader comment={comment} />
      <div className="mt-2">
        <p className="gn-body whitespace-pre-wrap break-words leading-[1.65] text-[var(--ink)]">
          {translated || comment.body}
        </p>
        {translated && (
          <p className="gn-meta mt-1.5 whitespace-pre-wrap break-words border-l-2 border-[var(--rule-strong)] pl-2.5 text-[var(--ink-subtle)]">
            {comment.body}
          </p>
        )}
      </div>
      <CommentItemActions comment={comment} sourceUrl={sourceUrl} state={state} />
      <CommentReplies replies={replies} contextHeadline={contextHeadline} sourceUrl={sourceUrl} onToast={onToast} />
    </li>
  )
}
