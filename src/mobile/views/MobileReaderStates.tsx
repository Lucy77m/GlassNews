import { ExternalLink, RefreshCw } from 'lucide-react'
import type { MobileTranslateFn } from './time-format'

interface ProgressProps {
  show: boolean
  percent: number
  t: MobileTranslateFn
}

/** Thin reading-progress bar shown only when the article is ready. */
export function MobileReaderProgress({ show, percent, t }: ProgressProps) {
  if (!show) return null
  return (
    <div
      className="gn-mobile-progress-track"
      role="progressbar"
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={t('mobile.a2.reader.progressLabel', { percent })}
      data-testid="reader-progress-bar"
    >
      <div className="gn-mobile-progress-fill" style={{ width: `${percent}%` }} />
    </div>
  )
}

interface ErrorStateProps {
  offlineMissing: boolean
  t: MobileTranslateFn
  onRetry: () => void
  onOpenOriginal: () => void
}

/** Honest offline-missing / load-error empty state with retry + original entry. */
export function MobileReaderErrorState({ offlineMissing, t, onRetry, onOpenOriginal }: ErrorStateProps) {
  return (
    <div className="gn-mobile-card space-y-3 p-6 text-center">
      <p className="text-sm text-[var(--muted)]">
        {offlineMissing ? t('mobile.reader.offlineMissing') : t('mobile.reader.loadError')}
      </p>
      <div className="flex justify-center gap-2">
        <button
          type="button"
          onClick={onRetry}
          className="gn-mobile-touch inline-flex items-center gap-1.5 rounded-full border border-[var(--rule-strong)] px-4 text-xs font-medium"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>{t('mobile.reader.retry')}</span>
        </button>
        <button
          type="button"
          onClick={onOpenOriginal}
          className="gn-mobile-touch inline-flex items-center gap-1.5 rounded-full border border-[var(--ink)] bg-[var(--ink)] px-4 text-xs font-medium text-[var(--canvas)]"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          <span>{t('mobile.reader.openOriginal')}</span>
        </button>
      </div>
    </div>
  )
}
