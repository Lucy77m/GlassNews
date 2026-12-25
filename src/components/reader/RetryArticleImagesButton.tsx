import { RotateCw } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import { useI18n } from '@/i18n/useI18n'
import type { ArticleImageRetryScope } from './article-image-retries'

export function RetryArticleImagesButton({ scope }: { scope: ArticleImageRetryScope }) {
  const { t } = useI18n()
  const count = useSyncExternalStore(scope.subscribe, scope.getFailedCount, scope.getFailedCount)
  if (!count) return null
  const label = t('r30.image.retryArticle', { count })
  return <button type="button" className="gn-reader-mini-btn shrink-0 gap-1" title={label} aria-label={label}
    onClick={(event) => {
      // The badge leaves the toolbar once its failed images become pending.
      event.currentTarget.closest<HTMLElement>('[role="toolbar"]')?.focus({ preventScroll: true })
      scope.retryFailures()
    }}>
    <RotateCw size={14} aria-hidden />
    <span aria-hidden className="gn-meta tabular-nums">{count}</span>
  </button>
}
