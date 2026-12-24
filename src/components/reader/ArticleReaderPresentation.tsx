import type { RefObject } from 'react'
import { ExternalLink } from 'lucide-react'
import type { ToastFn } from '@/lib/toast-store'
import { EditorialButton } from '@/components/common/EditorialButton'
import { classifyReaderWebError, type ReaderWebErrorCategory } from '@/core/state-honesty-pure'
import type { ReaderWebState } from '@/contracts/backend'
import type { I18nKey } from '@/i18n'
import { useI18n } from '@/i18n/useI18n'
import { openExternalUrl } from '@/lib/format'
import type { NativeReaderWeb } from './hooks/useNativeReaderWebFrame'
import type { useArticleHighlightsController } from './hooks/useArticleHighlightsController'
import { HighlightToolbar } from './HighlightToolbar'

const READER_WEB_ERROR_KEYS: Record<ReaderWebErrorCategory, I18nKey> = {
  certificate: 'common.readerWebErrorCertificate',
  timeout: 'common.readerWebErrorTimeout',
  proxy: 'common.readerWebErrorProxy',
  connection: 'common.readerWebErrorConnection',
  dns: 'common.readerWebErrorDns',
  offline: 'common.readerWebErrorOffline',
  blocked: 'common.readerWebErrorBlocked',
  unknown: 'common.readerWebErrorUnknown',
}

const READER_WEB_ERROR_HINT_KEYS: Record<ReaderWebErrorCategory, I18nKey> = {
  certificate: 'common.readerWebErrorCertificateHint',
  timeout: 'common.readerWebErrorTimeoutHint',
  proxy: 'common.readerWebErrorProxyHint',
  connection: 'common.readerWebErrorConnectionHint',
  dns: 'common.readerWebErrorDnsHint',
  offline: 'common.readerWebErrorOfflineHint',
  blocked: 'common.readerWebErrorBlockedHint',
  unknown: 'common.readerWebErrorUnknownHint',
}

export function ArticleOriginalFrame({ effectiveWebViewSuppressed, readerWebApi, webHostRef, webState, url }: {
  effectiveWebViewSuppressed: boolean
  readerWebApi: NativeReaderWeb
  webHostRef: RefObject<HTMLDivElement | null>
  webState: ReaderWebState | null
  url: string
}) {
  const { t } = useI18n()
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--paper)]">
      <div
        ref={webHostRef}
        aria-label={t('common.originalWebHostingContainer')}
        className="relative min-h-0 flex-1 overflow-hidden bg-[var(--sheet)]"
      >
        {effectiveWebViewSuppressed ? (
          <div className="flex h-full items-center justify-center p-8 text-center gn-caption text-[var(--ink-muted)]">{t('common.theOverlayPanelIsBeing')}</div>
        ) : webState?.error ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center" role="alert">
            {(() => {
              const info = classifyReaderWebError(webState.error)
              return (
                <>
                  <p className="gn-body text-[var(--vermilion)]">{t(READER_WEB_ERROR_KEYS[info.category])}</p>
                  <p className="gn-caption max-w-[440px] text-[var(--ink-muted)]">{t(READER_WEB_ERROR_HINT_KEYS[info.category])}</p>
                  {info.code && (
                    <p className="gn-meta font-mono text-[var(--ink-subtle)]">
                      {t('common.readerWebErrorCode')} · {info.code}
                    </p>
                  )}
                </>
              )
            })()}
            <div className="flex items-center gap-2">
              <EditorialButton
                variant="secondary"
                size="sm"
                onClick={() => void readerWebApi.reload()}
              >{t('common.reload2')}</EditorialButton>
              <EditorialButton
                variant="ghost"
                size="sm"
                icon={<ExternalLink size={13} />}
                onClick={() => void openExternalUrl(url)}
              >{t('common.openInSystemBrowser')}</EditorialButton>
            </div>
          </div>
        ) : (
          <div className="flex h-full items-center justify-center p-8 gn-caption text-[var(--ink-subtle)]">
            {webState?.loading ? t('common.loadingTheOriginalPage') : t('common.theOriginalPageIsReady')}
          </div>
        )}
      </div>
    </div>
  )
}

export function ReaderProgressTrack({ scrollRatio }: { scrollRatio: number }) {
  const { t } = useI18n()
  return (
    <div
      className="gn-reading-progress-track"
      role="progressbar"
      aria-label={t('common.readingProgress')}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(scrollRatio * 100)}
    >
      <div
        className="gn-reading-progress-fill"
        style={{ transform: `scaleX(${scrollRatio})` }}
      />
    </div>
  )
}

type HighlightState = ReturnType<typeof useArticleHighlightsController>

export function ReaderHighlightOverlay({ toolbarState, setToolbarState, handleCommitHighlight, updateHighlight, handleCopyCitation, handleDeleteHighlight, onToast }:
  Pick<HighlightState, 'toolbarState' | 'setToolbarState' | 'handleCommitHighlight' | 'updateHighlight' | 'handleCopyCitation' | 'handleDeleteHighlight'> &
  { onToast?: ToastFn }) {
  const { t } = useI18n()
  if (!toolbarState) return null
  return (
    <HighlightToolbar
      top={toolbarState.top}
      left={toolbarState.left}
      quoteText={toolbarState.quoteText}
      existing={toolbarState.existing}
      onSelectColor={(color, note, category) => void handleCommitHighlight(color, note, category)}
      onSaveNote={(color, note, category) => void handleCommitHighlight(color, note, category)}
      onSelectCategory={toolbarState.existing ? (category) => {
        const existing = toolbarState.existing
        if (!existing) return
        void updateHighlight({ id: existing.id, category }).then((updated) => {
          if (updated) onToast?.(t('r23.highlight.categoryUpdated'), 'success')
        })
      } : undefined}
      onCopyCitation={() => handleCopyCitation(toolbarState.quoteText)}
      onDelete={toolbarState.existing ? (id) => void handleDeleteHighlight(id) : undefined}
      onClose={() => setToolbarState(null)}
    />
  )
}
