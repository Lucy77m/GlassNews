import { Languages, Volume2, VolumeX } from 'lucide-react'
import type { ReaderWebBilingualEngine } from '@/contracts/backend'
import type { I18nKey } from '@/i18n'
import { useI18n } from '@/i18n/useI18n'
import { useReaderWebBilingual } from './hooks/useReaderWebBilingual'
import type { ArticleToolbarProps } from './ArticleToolbar'

export function ReaderWebTranslationControls({ readerWebApi, webState, inWebMode, onToast, clearingWebSession }:
  Pick<ArticleToolbarProps, 'readerWebApi' | 'webState' | 'inWebMode' | 'onToast' | 'clearingWebSession'>) {
  const { t } = useI18n()
  const webBilingual = useReaderWebBilingual({ readerWebApi, webState, inWebMode, onToast })
  if (!webBilingual.visible || !webBilingual.hasBilingualApi) return null
  return (
    <>
      <ReaderWebTranslationToggle webBilingual={webBilingual} t={t} disabled={clearingWebSession || webBilingual.pending} />
      <ReaderWebTranslationProgress webBilingual={webBilingual} t={t} />
      <select aria-label={t('reader.bilingualEngine')}
        className="gn-select h-7 rounded border border-[var(--rule)] bg-[var(--sheet)] px-1 text-[12px] text-[var(--ink-muted)]"
        value={webBilingual.engine}
        disabled={clearingWebSession || webBilingual.pending}
        onChange={(event) => void webBilingual.switchEngine(event.target.value as ReaderWebBilingualEngine)}>
        {(Object.keys(webBilingual.engineLabels) as ReaderWebBilingualEngine[]).map((engine) => (
          <option key={engine} value={engine}>{t(`engine.${engine}` as I18nKey)}</option>
        ))}
      </select>
      <ReaderWebMute webBilingual={webBilingual} t={t} />
    </>
  )
}

type ControlsProps = { webBilingual: ReturnType<typeof useReaderWebBilingual>; t: ReturnType<typeof useI18n>['t'] }

function ReaderWebTranslationToggle({ webBilingual, t, disabled }: ControlsProps & { disabled: boolean }) {
  return (
    <button type="button" data-r30-reader-bilingual="" className="gn-reader-mini-btn"
      aria-label={webBilingual.active ? t('reader.restoreOriginal') : t('reader.bilingual')}
      aria-pressed={webBilingual.active}
      title={webBilingual.error ?? (webBilingual.active ? t('reader.restoreOriginal') : t('reader.bilingualTitle'))}
      disabled={disabled}
      onClick={() => void webBilingual.toggleBilingual()}>
      <Languages size={14} aria-hidden className={webBilingual.running ? 'animate-pulse text-[var(--accent)]' : webBilingual.active ? 'text-[var(--accent)]' : undefined} />
    </button>
  )
}

function ReaderWebTranslationProgress({ webBilingual, t }: ControlsProps) {
  if (!webBilingual.active) return null
  return (
    <span className="gn-meta hidden items-center gap-1 text-[var(--ink-muted)] lg:inline-flex"
      title={t('reader.bilingualProgress', { translated: webBilingual.progress.translated, total: webBilingual.progress.total })}>
      {webBilingual.running
        ? `${webBilingual.progress.translated}/${webBilingual.progress.total || '…'}`
        : webBilingual.bilingual.status === 'complete' ? t('reader.bilingualComplete') : t('reader.bilingualShort')}
    </span>
  )
}

function ReaderWebMute({ webBilingual, t }: ControlsProps) {
  if (!webBilingual.showMute || !webBilingual.hasMuteApi) return null
  return (
    <button type="button" className="gn-reader-mini-btn"
      aria-label={webBilingual.muted ? t('reader.unmute') : t('reader.mute')}
      aria-pressed={webBilingual.muted}
      title={t('reader.muteTitle')}
      onClick={() => void webBilingual.toggleMute()}>
      {webBilingual.muted ? <VolumeX size={14} aria-hidden /> : <Volume2 size={14} aria-hidden />}
    </button>
  )
}
