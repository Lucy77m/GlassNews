import { Clock } from 'lucide-react'
import { resolveDistinctSummary } from '@/lib/editorial-display'
import { PlatformBadge } from '@/components/common/PlatformBadge'
import type { ArticleRichMeta } from '@/contracts/backend'
import { formatRelativeTimeZh } from '@/lib/format'
import { useI18n } from '@/i18n/useI18n'
import { ProxiedArticleImage } from './ArticleBlockList'
import type { ArticleReaderBodyModel } from './ArticleReaderBody'

export function RelatedArticleSources({ relatedSources, openRelatedArticle }: Pick<ArticleReaderBodyModel, 'relatedSources' | 'openRelatedArticle'>) {
  const { t } = useI18n()
  if (!relatedSources.length) return null
  return (
    <section
      aria-label={t('common.relatedReportsOnTheSame')}
      className="mt-8 border-t border-[var(--rule)] pt-4"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="gn-caption font-semibold text-[var(--ink)]">{t('common.fullTextReportOnThe')}{relatedSources.length})
        </h2>
      </div>
      <div className="divide-y divide-[var(--rule)]">
        {relatedSources.map((rel) => (
          <button
            key={rel.id}
            type="button"
            onClick={() => openRelatedArticle(rel)}
            className="gn-feed-row"
          >
            <div className="gn-meta flex flex-wrap items-center gap-2 text-[var(--ink-subtle)]">
              <PlatformBadge platform={rel.platform} label={rel.sourceLabel} size="sm" />
              <span>{formatRelativeTimeZh(rel.publishedAt)}</span>
              {rel.articleCached && (
                <span className="rounded-[var(--r-xs)] bg-[var(--pine-soft)] px-1.5 py-0.5 text-[var(--pine)]">{t('common.fullTextCached')}</span>
              )}
            </div>
            <div className="gn-ui mt-1 font-semibold text-[var(--ink)]">{rel.title}</div>
            {resolveDistinctSummary(rel.title, rel.excerpt) && (
              <p className="gn-meta mt-1 line-clamp-2 text-[var(--ink-muted)]">
                {rel.excerpt}
              </p>
            )}
          </button>
        ))}
      </div>
    </section>
  )
}

export function ArticleMediaMetadata({ richMeta, durationLabel, displayTitle, handleOpenLightbox, handleImageResolved }:
  Pick<ArticleReaderBodyModel, 'durationLabel' | 'displayTitle' | 'handleOpenLightbox' | 'handleImageResolved'> & { richMeta?: ArticleRichMeta }) {
  const { t } = useI18n()
  if (!richMeta) return null
  return (
    <section
      aria-label={t('common.mediaMetadataCard')}
      className="mt-5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper)] p-4"
    >
      <div className="flex flex-wrap items-center gap-2 gn-meta text-[var(--ink-subtle)]">
        {richMeta.platformHint && (
          <span className="rounded-[var(--r-xs)] bg-[var(--accent-soft)] px-2 py-0.5 font-semibold text-[var(--accent)]">
            {richMeta.platformHint}
          </span>
        )}
        {durationLabel && (
          <span className="inline-flex items-center gap-1 rounded-[var(--r-xs)] bg-[var(--surface-subtle)] px-2 py-0.5 tabular-nums text-[var(--ink)]">
            <Clock size={14} aria-hidden />
            <span>{t('common.duration')}{' '}{durationLabel}</span>
          </span>
        )}
        {richMeta.tags?.map((tag) => (
          <span
            key={tag}
            className="rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface-tint)] px-2 py-0.5 text-[var(--ink-muted)]"
          >
            {tag}
          </span>
        ))}
      </div>

      {richMeta.coverUrl && (
        <ProxiedArticleImage
          proxyUrl=""
          originalUrl={richMeta.coverUrl}
          alt={displayTitle}
          compact showOriginalOnFailure
          onOpenLightbox={handleOpenLightbox}
          onImageResolved={handleImageResolved}
        />
      )}

      {richMeta.stats && richMeta.stats.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-3 border-t border-[var(--rule)] pt-2.5 gn-meta tabular-nums">
          {richMeta.stats.map((st) => (
            <div key={st.label} className="text-[var(--ink-muted)]">
              <span>{st.label}：</span>
              <strong className="font-semibold text-[var(--ink)]">{st.value}</strong>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
