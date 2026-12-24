import type { ReactNode } from 'react'
import { useI18n } from '@/i18n/useI18n'
import type { I18nKey } from '@/i18n'
import { openCopilotDrawer } from '@/components/drawers/copilot-open'
import { openExternalUrl } from '@/lib/format'
import { startArticleListening } from '@/lib/audio-queues'
import { setSessionDisplayMode } from '@/lib/translation-store'
import { READER_FONT_FAMILIES, READER_MEASURES } from '@/lib/reader-typography'
import { updateSettings } from '@/settings/store'
import type { ArticleToolbarProps } from './ArticleToolbar'
import { ArticleFileExportOptions, ArticleSaveNoteOptions, ArticleSendToVault } from './ArticleToolbarExports'

type MenuProps = Pick<ArticleToolbarProps, 'inWebMode' | 'doc' | 'isForeignArticle' | 'onOpenAiDesk' | 'activeSource' | 'hasFreeOrSampleInArticle' |
    'translatingArticle' | 'loading' | 'handleTranslateArticle' | 'handleForceRefresh' | 'displayMode' | 'settings' |
    'readerWebApi' | 'clearWebSession' | 'clearingWebSession' | 'hasValidExternalUrl' | 'highlights' | 'savedNote' | 'savedTags' | 'onToast' | 'extraActions'> & { copyMarkdown: ReactNode }
type Translate = ReturnType<typeof useI18n>['t']

export function ArticleToolbarMenu(props: MenuProps) {
  const { t } = useI18n()
  return (
    <>
      <ArticleTranslationMenu {...props} t={t} />
      {props.copyMarkdown}
      <ArticleSaveNoteOptions {...props} t={t} />
      <ArticleFileExportOptions {...props} t={t} />
      <ArticleTypographyOptions settings={props.settings} t={t} />
      <ArticleSendToVault {...props} t={t} />
      <ArticleSourceMenu {...props} t={t} />
      {props.extraActions}
    </>
  )
}

function ArticleTranslationMenu({
  inWebMode, isForeignArticle, displayMode, activeSource, onOpenAiDesk, hasFreeOrSampleInArticle,
  translatingArticle, loading, handleTranslateArticle, handleForceRefresh, t,
}: Pick<MenuProps, 'inWebMode' | 'isForeignArticle' | 'displayMode' | 'activeSource' | 'onOpenAiDesk' | 'hasFreeOrSampleInArticle' |
  'translatingArticle' | 'loading' | 'handleTranslateArticle' | 'handleForceRefresh'> & { t: Translate }) {
  return (
    <>
      {!inWebMode && isForeignArticle && (
        <div role="group" aria-label={t('common.translationDisplayMode')}>
          {([['bilingual', t('reader.bilingualShort')], ['translated', t('common.translation2')], ['original', t('common.original')]] as const).map(([mode, label]) => (
            <button key={mode} type="button" aria-pressed={displayMode === mode}
              onClick={() => setSessionDisplayMode(mode)}>{label}</button>
          ))}
        </div>
      )}
      {onOpenAiDesk && <button type="button" onClick={() => onOpenAiDesk(activeSource)}>{t('common.aiInDepthResearchAnd')}</button>}
      {!inWebMode && hasFreeOrSampleInArticle && (
        <button type="button" disabled={translatingArticle || loading}
          onClick={() => void handleTranslateArticle('byok-llm')}>{t('common.switchToAiRefinedTranslation')}</button>
      )}
      {!inWebMode && <button type="button" disabled={loading} onClick={handleForceRefresh}>{t('common.reCrawlTheText')}</button>}
    </>
  )
}

function ArticleTypographyOptions({ settings, t }: Pick<MenuProps, 'settings'> & { t: Translate }) {
  const currentFont = settings?.reading.readerFontFamily ?? 'serif'
  const currentMeasure = settings?.reading.readerMeasure ?? 'standard'
  return (
    <>
      <div role="group" aria-label={t('r23.typography.fontFamily')}>
        {READER_FONT_FAMILIES.map((font) => (
          <button
            key={font}
            type="button"
            aria-pressed={currentFont === font}
            onClick={() =>
              updateSettings((prev) => ({
                ...prev,
                reading: { ...prev.reading, readerFontFamily: font },
              }))
            }
          >{t(`r23.typography.${font}` as I18nKey)}</button>
        ))}
      </div>
      <div role="group" aria-label={t('r23.typography.measure')}>
        {READER_MEASURES.map((measure) => (
          <button
            key={measure}
            type="button"
            aria-pressed={currentMeasure === measure}
            onClick={() =>
              updateSettings((prev) => ({
                ...prev,
                reading: { ...prev.reading, readerMeasure: measure },
              }))
            }
          >{t(`r23.typography.${measure}` as I18nKey)}</button>
        ))}
      </div>
    </>
  )
}

function ArticleSourceMenu({ inWebMode, readerWebApi, clearingWebSession, clearWebSession, hasValidExternalUrl,
  activeSource, doc, onToast, t }: Pick<MenuProps, 'inWebMode' | 'readerWebApi' | 'clearingWebSession' | 'clearWebSession' |
    'hasValidExternalUrl' | 'activeSource' | 'doc' | 'onToast'> & { t: Translate }) {
  return (
    <>
      {inWebMode && readerWebApi && (
        <button type="button" disabled={clearingWebSession} onClick={() => {
          void clearWebSession()
            .then((ok) => onToast?.(
              ok ? t('common.theEmbeddedWebLoginSession') : t('common.failedToClearEmbeddedWeb'), ok ? 'success' : 'error',
            ))
            .catch(() => onToast?.(t('common.failedToClearEmbeddedWeb'), 'error'))
        }}>{t('common.cleanLoginSession')}</button>
      )}
      {hasValidExternalUrl && <button type="button" onClick={() => void openExternalUrl(activeSource.url)}>{t('common.openOriginalTextInBrowser')}</button>}
      {!inWebMode && doc && doc.blocks.length > 0 && (
        <button
          type="button"
          onClick={() => {
            const started = startArticleListening(activeSource.title || activeSource.sourceLabel || activeSource.url, doc.blocks)
            if (!started) onToast?.(t('r20.audio.noSegments'), 'warning')
          }}
        >{t('r20.audio.listenArticle')}</button>
      )}
      <button
        type="button"
        onClick={() => openCopilotDrawer({ query: activeSource.title, scopeKind: 'article', scopeUrl: activeSource.url })}
      >{t('r20.copilot.title')}</button>
    </>
  )
}
