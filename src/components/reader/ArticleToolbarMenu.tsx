import { MenuItem } from '@/components/common/MoreActions'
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
            <MenuItem key={mode} checked={displayMode === mode}
              onClick={() => setSessionDisplayMode(mode)}>{label}</MenuItem>
          ))}
        </div>
      )}
      {onOpenAiDesk && <MenuItem onClick={() => onOpenAiDesk(activeSource)}>{t('common.aiInDepthResearchAnd')}</MenuItem>}
      {!inWebMode && hasFreeOrSampleInArticle && (
        <MenuItem disabled={translatingArticle || loading}
          onClick={() => void handleTranslateArticle('byok-llm')}>{t('common.switchToAiRefinedTranslation')}</MenuItem>
      )}
      {!inWebMode && !activeSource.url.startsWith('local-doc://') && (
        <MenuItem disabled={loading} onClick={handleForceRefresh}>{t('common.reCrawlTheText')}</MenuItem>
      )}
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
          <MenuItem
            key={font}
            checked={currentFont === font}
            onClick={() =>
              updateSettings((prev) => ({
                ...prev,
                reading: { ...prev.reading, readerFontFamily: font },
              }))
            }
          >{t(`r23.typography.${font}` as I18nKey)}</MenuItem>
        ))}
      </div>
      <div role="group" aria-label={t('r23.typography.measure')}>
        {READER_MEASURES.map((measure) => (
          <MenuItem
            key={measure}
            checked={currentMeasure === measure}
            onClick={() =>
              updateSettings((prev) => ({
                ...prev,
                reading: { ...prev.reading, readerMeasure: measure },
              }))
            }
          >{t(`r23.typography.${measure}` as I18nKey)}</MenuItem>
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
        <MenuItem disabled={clearingWebSession} onClick={() => {
          void clearWebSession()
            .then((ok) => onToast?.(
              ok ? t('common.theEmbeddedWebLoginSession') : t('common.failedToClearEmbeddedWeb'), ok ? 'success' : 'error',
            ))
            .catch(() => onToast?.(t('common.failedToClearEmbeddedWeb'), 'error'))
        }}>{t('common.cleanLoginSession')}</MenuItem>
      )}
      {hasValidExternalUrl && <MenuItem onClick={() => void openExternalUrl(activeSource.url)}>{t('common.openOriginalTextInBrowser')}</MenuItem>}
      {!inWebMode && doc && doc.blocks.length > 0 && (
        <MenuItem
          onClick={() => {
            const started = startArticleListening(activeSource.title || activeSource.sourceLabel || activeSource.url, doc.blocks)
            if (!started) onToast?.(t('r20.audio.noSegments'), 'warning')
          }}
        >{t('r20.audio.listenArticle')}</MenuItem>
      )}
      <MenuItem
        onClick={() => openCopilotDrawer({ query: activeSource.title, scopeKind: 'article', scopeUrl: activeSource.url })}
      >{t('r20.copilot.title')}</MenuItem>
    </>
  )
}
