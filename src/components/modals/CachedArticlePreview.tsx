import { EditorialButton } from '@/components/common/EditorialButton'
import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, X } from 'lucide-react'
import type { ArticleDocument } from '@/contracts/backend'
import type { SearchHit } from '@/contracts/r8'
import { formatDateZh } from '@/lib/format'
import { getPlatformAdapter } from '@/platform'
import { useI18n } from '@/i18n/useI18n'

interface CachedArticlePreviewProps {
  hit: SearchHit
  query: string
  onBack: () => void
  onClose: () => void
}

// Render the indexed text, not a network-enabled reader. In particular, a
// source may be gone from its channel, expired, or never have had a channel.
export function CachedArticlePreview({ hit, query, onBack, onClose }: CachedArticlePreviewProps) {
  const { t } = useI18n()

  const article = useRef<HTMLElement>(null)
  const [doc, setDoc] = useState<ArticleDocument | null | undefined>()
  useEffect(() => {
    article.current?.focus({ preventScroll: true })
    let active = true
    const load = async () => {
      if (!hit.url) return null
      const result = await getPlatformAdapter().backend.readArticle({ url: hit.url, cacheOnly: true })
      return result.status === 'ok' && result.plainText.trim() ? result : null
    }
    void load().catch(() => null).then((result) => {
      if (active) setDoc(result)
    })
    return () => { active = false }
  }, [hit.url])

  const source = doc?.siteName || hit.sourceLabel
  const sourceOnly = hit.kind === 'source' && doc === null
  const text = doc?.plainText ?? ''
  const term = query.trim()
  const match = term && term.length <= 200
    ? new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu').exec(text)
    : null

  const renderArticlePreview = () => (
    <article
      aria-label={sourceOnly ? t('modals.localSourceSummary') : t('modals.localTextCache')}
      tabIndex={0}
      ref={article}
      className="min-h-0 overflow-y-auto bg-[var(--sheet)] p-6 [overflow-wrap:anywhere] select-text"
    >
      <h1 className="gn-section-title font-semibold">{doc?.title || hit.title}</h1>
      <div className="gn-meta mt-2 flex flex-wrap items-center gap-2 text-[var(--ink-muted)]">
        {source && <span>{source}</span>}
        {doc && <span>{t('modals.cachedIn')}{' '}{formatDateZh(doc.fetchedAt)}</span>}
        {match && (
          <button
            type="button"
            className="cursor-pointer text-[var(--accent)]"
            onClick={() => article.current?.querySelector('mark')?.scrollIntoView({ block: 'center' })}
          >{t('modals.jumpToFirstMatch')}</button>
        )}
      </div>
      {doc ? (
        <div data-cached-body="" className="gn-body mt-4 border-t border-[var(--rule)] pt-4 whitespace-pre-wrap">
          {match ? (
            <>
              {text.slice(0, match.index)}
              <mark className="bg-[var(--accent-soft)] text-[var(--accent)]">{match[0]}</mark>
              {text.slice(match.index + match[0].length)}
            </>
          ) : text}
        </div>
      ) : sourceOnly ? (
        <div className="gn-body mt-4 border-t border-[var(--rule)] pt-4 whitespace-pre-wrap">
          <p className="gn-caption mb-2 text-[var(--ink-muted)]">{t('modals.noLocalTextAvailableOnly')}</p>
          {hit.snippet || hit.url || t('modals.noAbstractYet')}
        </div>
      ) : (
        <p role="status" className="gn-caption mt-4 text-[var(--ink-muted)]">
          {doc === undefined ? t('modals.readingNativeCache') : t('modals.theLocalTextCacheHas')}
        </p>
      )}
    </article>
  )

  return (
    <>
      <div className="gn-caption flex shrink-0 items-center justify-between gap-3 border-b border-[var(--rule)] px-4 py-2">
        <button type="button" className="inline-flex cursor-pointer items-center gap-1 py-1 text-[var(--accent)]" onClick={onBack}>
          <ArrowLeft size={14} aria-hidden />{t('modals.returnSearchResults')}<kbd aria-hidden className="gn-kbd ml-1">Esc</kbd>
        </button>
        <span className="text-[var(--ink-muted)]">{sourceOnly ? t('modals.localSourcesSummary') : t('modals.localTextCachePlainText')}</span>
        <EditorialButton type="button" variant="icon" className="size-7" aria-label={t('modals.closeSearchPanel')} onClick={onClose}>
          <X size={14} aria-hidden />
        </EditorialButton>
      </div>
      {renderArticlePreview()}
    </>
  )
}
