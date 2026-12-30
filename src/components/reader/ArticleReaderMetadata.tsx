import { Badge } from '@/components/common/Badge'
import { Clock } from 'lucide-react'
import { resolveDistinctSummary } from '@/lib/editorial-display'
import { SourceMark } from '@/components/common/SourceMark'
import type { ArticleRichMeta } from '@/contracts/backend'
import { displaySourceName, formatRelativeTimeZh } from '@/lib/format'
import { useI18n } from '@/i18n/useI18n'
import { ProxiedArticleImage } from './ArticleBlockList'
import type { ArticleReaderBodyModel } from './ArticleReaderBody'

export function RelatedArticleSources({ relatedSources, openRelatedArticle }: Pick<ArticleReaderBodyModel, 'relatedSources' | 'openRelatedArticle'>) {
  const { t } = useI18n()
  if (!relatedSources.length) return null
  const allCached = relatedSources.every((rel) => rel.articleCached)
  return (
    <section
      aria-label={t('common.relatedReportsOnTheSame')}
      className="mt-8"
    >
      <div className="flex items-baseline gap-2 pb-2.5">
        <h2 className="gn-caption font-semibold text-[var(--ink)]">{t('r42.related.title')}</h2>
        <span className="gn-meta tabular-nums text-[var(--ink-subtle)]">
          {relatedSources.length}{allCached && ' · ' + t('common.fullTextCached')}
        </span>
      </div>
      <div>
        {relatedSources.map((rel) => (
          <button key={rel.id} type="button" className="gn-article-related-row" onClick={() => openRelatedArticle(rel)}>
            <SourceMark platform={rel.platform} label={rel.sourceLabel} category={rel.category} />
            <strong className="gn-ui font-semibold text-[var(--ink)]">{rel.title}</strong>
            <span className="gn-meta text-[var(--ink-subtle)]">
              {[displaySourceName(rel), formatRelativeTimeZh(rel.publishedAt), !allCached && rel.articleCached && t('common.fullTextCached')].filter(Boolean).join(' · ')}
            </span>
            {resolveDistinctSummary(rel.title, rel.excerpt) && (
              <span className="gn-meta mt-1 line-clamp-2 text-[var(--ink-muted)]">{rel.excerpt}</span>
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
          <Badge tone="accent" className="px-2 font-semibold">
            {richMeta.platformHint}
          </Badge>
        )}
        {durationLabel && (
          <Badge className="bg-[var(--surface-subtle)] px-2 tabular-nums text-[var(--ink)]">
            <Clock size={14} aria-hidden />
            <span>{t('common.duration')}{' '}{durationLabel}</span>
          </Badge>
        )}
        {richMeta.tags?.map((tag) => (
          <Badge
            key={tag}
            className="border-[var(--rule)] bg-[var(--surface-tint)] px-2 text-[var(--ink-muted)]"
          >
            {tag}
          </Badge>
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
