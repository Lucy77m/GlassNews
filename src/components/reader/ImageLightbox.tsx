import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, ExternalLink, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react'
import { openExternalUrl } from '@/lib/format'
import { useDialogFocus } from '@/lib/use-dialog-focus'
import { useI18n } from '@/i18n/useI18n'

export interface LightboxImageItem {
  src: string
  originalUrl?: string
  alt?: string
}

export interface ImageLightboxProps {
  images: LightboxImageItem[]
  initialIndex: number
  exiting?: boolean
  onClose: () => void
}

export function ImageLightbox({
  images,
  initialIndex,
  exiting = false,
  onClose,
}: ImageLightboxProps) {
  const { t } = useI18n()
  const [index, setIndex] = useState(() =>
    Math.min(Math.max(0, initialIndex), Math.max(0, images.length - 1)),
  )
  const [zoom, setZoom] = useState(1)
  const dialogRef = useRef<HTMLDialogElement>(null)

  const resetKey = `${initialIndex}:${images.length}`
  const [prevResetKey, setPrevResetKey] = useState(resetKey)
  if (prevResetKey !== resetKey) {
    setPrevResetKey(resetKey)
    setIndex(Math.min(Math.max(0, initialIndex), Math.max(0, images.length - 1)))
    setZoom(1)
  }

  useDialogFocus(dialogRef, onClose, !exiting)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft' && images.length > 1) {
        event.preventDefault()
        setIndex((i) => (i - 1 + images.length) % images.length)
        setZoom(1)
      } else if (event.key === 'ArrowRight' && images.length > 1) {
        event.preventDefault()
        setIndex((i) => (i + 1) % images.length)
        setZoom(1)
      } else if (event.key === '+' || event.key === '=') {
        event.preventDefault()
        setZoom((z) => Math.min(3, Math.round((z + 0.25) * 100) / 100))
      } else if (event.key === '-') {
        event.preventDefault()
        setZoom((z) => Math.max(0.5, Math.round((z - 0.25) * 100) / 100))
      } else if (event.key === '0') {
        event.preventDefault()
        setZoom(1)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [images.length])

  const current = images[index]
  if (!current) return null

  return (
    <dialog
      open
      ref={dialogRef}
      aria-modal="true"
      aria-label={t('common.imageLightboxViewer')}
      data-image-lightbox=""
      className="gn-lightbox-backdrop m-0 h-full w-full max-h-none max-w-none border-0"
    >
      <button type="button" tabIndex={-1} aria-label={t('common.close')} onClick={onClose} className="absolute inset-0 cursor-default" />
      <div className="gn-lightbox-shell relative">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--rule)] px-4 py-2.5">
          <div className="gn-caption min-w-0 truncate font-medium text-[var(--ink)]">
            {current.alt || t('common.picturesAccompanyingTheText')}
            {images.length > 1 && (
              <span className="gn-meta ml-2 tabular-nums text-[var(--ink-subtle)]">
                {index + 1} / {images.length}
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              className="gn-reader-mini-btn"
              aria-label={t('common.zoomOut')}
              title={t('common.zoomOut2')}
              onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.25) * 100) / 100))}
            >
              <ZoomOut size={14} aria-hidden />
            </button>
            <span className="gn-meta min-w-11 text-center tabular-nums text-[var(--ink-muted)]">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              className="gn-reader-mini-btn"
              aria-label={t('common.enlarge')}
              title={t('common.zoomIn')}
              onClick={() => setZoom((z) => Math.min(3, Math.round((z + 0.25) * 100) / 100))}
            >
              <ZoomIn size={14} aria-hidden />
            </button>
            <button
              type="button"
              className="gn-reader-mini-btn"
              aria-label={t('common.resetZoom')}
              title={t('common.reset0')}
              onClick={() => setZoom(1)}
            >
              <RotateCcw size={13} aria-hidden />
            </button>
            {current.originalUrl && /^https?:\/\//i.test(current.originalUrl) && (
              <button
                type="button"
                className="gn-reader-mini-btn"
                title={t('common.openOriginalImageInBrowser')}
                onClick={() => void openExternalUrl(current.originalUrl!)}
              >
                <ExternalLink size={13} aria-hidden />
                <span>{t('common.originalPicture')}</span>
              </button>
            )}
            <button
              type="button"
              data-autofocus=""
              className="gn-reader-mini-btn"
              aria-label={t('common.turnOffLightbox')}
              title={t('common.closeEsc')}
              onClick={onClose}
            >
              <X size={15} aria-hidden />
            </button>
          </div>
        </div>

        <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-auto bg-[var(--paper)] p-5">
          {images.length > 1 && (
            <button
              type="button"
              aria-label={t('common.previousPicture')}
              className="gn-lightbox-nav gn-lightbox-nav-prev"
              onClick={() => {
                setIndex((i) => (i - 1 + images.length) % images.length)
                setZoom(1)
              }}
            >
              <ChevronLeft size={18} aria-hidden />
            </button>
          )}
          <img
            src={current.src}
            alt={current.alt ?? t('common.picturesAccompanyingTheText')}
            className="max-h-full max-w-full rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--sheet)] object-contain transition-transform duration-150"
            style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
          />
          {images.length > 1 && (
            <button
              type="button"
              aria-label={t('common.next')}
              className="gn-lightbox-nav gn-lightbox-nav-next"
              onClick={() => {
                setIndex((i) => (i + 1) % images.length)
                setZoom(1)
              }}
            >
              <ChevronRight size={18} aria-hidden />
            </button>
          )}
        </div>
      </div>
    </dialog>
  )
}
