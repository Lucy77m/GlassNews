import { Lock } from 'lucide-react'
import type { MobileArticleResult } from '@/mobile/engine'
import type { MobileTranslateFn } from './time-format'

interface MobileReaderLoginWallProps {
  article: MobileArticleResult
  t: MobileTranslateFn
  onOpenReader: (url: string, title: string, topicId?: string | null) => void
  topicId?: string | null
}

/** Honest login-wall degradation with excerpt + related full-text source entry points. */
export function MobileReaderLoginWall({ article, t, onOpenReader, topicId }: MobileReaderLoginWallProps) {
  return (
    <div className="gn-mobile-card space-y-3 p-4" data-testid="reader-login-wall">
      <div className="flex items-center gap-2 font-semibold text-[var(--ink)]">
        <Lock className="h-4 w-4 shrink-0" />
        <span>{t('mobile.reader.loginWallTitle')}</span>
      </div>
      <p className="text-xs leading-relaxed text-[var(--muted)]">{t('mobile.reader.loginWallDesc')}</p>
      {article.excerpt ? (
        <p className="rounded-lg bg-[var(--canvas)] p-3 text-sm leading-relaxed">{article.excerpt}</p>
      ) : null}
      {article.relatedFullTextSources.length > 0 ? (
        <div className="space-y-2 pt-2">
          <p className="text-xs font-semibold text-[var(--muted)]">{t('mobile.reader.relatedFullText')}</p>
          {article.relatedFullTextSources.map((src) => (
            <button
              key={src.id}
              type="button"
              onClick={() => onOpenReader(src.url, src.title, topicId)}
              className="gn-mobile-touch block w-full rounded-lg border border-[var(--rule)] p-3 text-left text-sm font-medium text-[var(--ink)]"
            >
              <span className="block text-xs text-[var(--muted)]">
                {src.source_label || src.platform}
              </span>
              {src.title}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
