import type { ToastFn } from '@/lib/toast-store'
import { saveGeneratedFile } from '@/platform/save-generated-file'
import { getPlatformAdapter } from '@/platform'
import { getR21Bridge } from '@/platform/r21-bridge'
import { getR23Bridge } from '@/platform/r23-bridge'
import { displaySourceName, formatDateZh } from '@/lib/format'
import { buildArticleMarkdown } from '@/lib/export-markdown'
import { buildSingleArticleHtml, buildSingleArticleMarkdown } from '@/lib/single-article-export'
import { resolveTranslationEntry } from '@/lib/translation-store'
import type { UseI18nResult } from '@/i18n/useI18n'
import type { ArticleToolbarProps } from './ArticleToolbar'

type ExportProps = Pick<ArticleToolbarProps, 'activeSource' | 'settings' | 'doc' | 'onToast'> & { t: UseI18nResult['t'] }

export function ArticleFileExportOptions(props: ExportProps) {
  const { t } = props
  const { exportBroadsheetHtml, exportBroadsheetPdf, handleExportCleanMd, handleExportCleanHtml, handleExportCleanPdf } = buildExportActions(props)
  return (
    <>
      {getR21Bridge() && (
        <>
          <button type="button" onClick={() => void exportBroadsheetHtml()}>{t('r21.export.broadsheetHtml')}</button>
          <button type="button" onClick={() => void exportBroadsheetPdf()}>{t('r21.export.broadsheetPdf')}</button>
        </>
      )}
      <button type="button" onClick={handleExportCleanMd}>{t('r23.export.cleanMd')}</button>
      <button type="button" onClick={handleExportCleanHtml}>{t('r23.export.cleanHtml')}</button>
      <button type="button" onClick={() => void handleExportCleanPdf()}>{t('r23.export.cleanPdf')}</button>
    </>
  )
}

function buildExportActions({ activeSource, settings, doc, onToast, t }: ExportProps) {
  const exportBroadsheetHtml = async () => {
    const bridge = getR21Bridge()
    if (!bridge) return
    const res = await bridge.briefing.exportBroadsheetHtml({
      kind: 'article',
      articleUrl: activeSource.url,
      ...(settings?.appearance.paperTheme ? { paperTheme: settings.appearance.paperTheme } : {}),
    })
    if (!res.ok || !res.html) {
      onToast?.(res.error ?? t('r21.export.failed'), 'error')
      return
    }
    try {
      const filename = `${(res.title ?? 'glassnews-article').replace(/[<>:"/\\|?*]+/g, ' ').trim().slice(0, 60) || 'glassnews-article'}.html`
      const result = await saveGeneratedFile(filename, res.html)
      if (result === 'canceled') return
      if (result === 'failed') return onToast?.(t('r21.export.failed'), 'error')
      onToast?.(t('r21.export.htmlSaved'), 'success')
    } catch {
      onToast?.(t('r21.export.failed'), 'error')
    }
  }
  const exportBroadsheetPdf = async () => {
    const bridge = getR21Bridge()
    if (!bridge) return
    const res = await bridge.briefing.exportArticlePdf({
      kind: 'article',
      articleUrl: activeSource.url,
      ...(settings?.appearance.paperTheme ? { paperTheme: settings.appearance.paperTheme } : {}),
    })
    if (res.ok) onToast?.(t('r21.export.pdfSaved'), 'success')
    else if (res.error) onToast?.(res.error, 'error')
  }

  const exportBlocks = doc?.blocks ?? []
  const exportTitle = doc?.title || activeSource.title
  const exportSubtitle = [displaySourceName(activeSource), formatDateZh(activeSource.publishedAt)]
    .filter(Boolean)
    .join(' · ')
  const exportBaseName =
    (exportTitle || 'glassnews-article').replace(/[<>:"/\\|?*]+/g, ' ').trim().slice(0, 60) ||
    'glassnews-article'
  const handleExportCleanMd = async () => {
    if (exportBlocks.length === 0) {
      onToast?.(t('r23.export.cleanEmpty'), 'warning')
      return
    }
    try {
      const markdown = buildSingleArticleMarkdown({
        title: exportTitle,
        subtitle: exportSubtitle,
        blocks: exportBlocks,
        sourceUrl: activeSource.url,
      })
      const result = await saveGeneratedFile(`${exportBaseName}.md`, markdown)
      if (result === 'canceled') return
      if (result === 'failed') return onToast?.(t('r23.export.cleanFailed'), 'error')
      onToast?.(t('r23.export.cleanMdSaved'), 'success')
    } catch {
      onToast?.(t('r23.export.cleanFailed'), 'error')
    }
  }
  const handleExportCleanHtml = async () => {
    if (exportBlocks.length === 0) {
      onToast?.(t('r23.export.cleanEmpty'), 'warning')
      return
    }
    try {
      const html = buildSingleArticleHtml({
        title: exportTitle,
        subtitle: exportSubtitle,
        blocks: exportBlocks,
        sourceUrl: activeSource.url,
        exportedAt: new Date().toISOString(),
      })
      const result = await saveGeneratedFile(`${exportBaseName}.html`, html)
      if (result === 'canceled') return
      if (result === 'failed') return onToast?.(t('r23.export.cleanFailed'), 'error')
      onToast?.(t('r23.export.cleanHtmlSaved'), 'success')
    } catch {
      onToast?.(t('r23.export.cleanFailed'), 'error')
    }
  }
  const handleExportCleanPdf = async () => {
    if (exportBlocks.length === 0) {
      onToast?.(t('r23.export.cleanEmpty'), 'warning')
      return
    }
    const bridge = getR23Bridge()
    if (!bridge?.articleExport) {
      onToast?.(t('r23.export.cleanFailed'), 'error')
      return
    }
    try {
      const res = await bridge.articleExport.exportPdf({
        title: exportTitle,
        subtitle: exportSubtitle,
        blocks: exportBlocks,
        sourceUrl: activeSource.url,
      })
      if (res.ok) onToast?.(t('r23.export.cleanPdfSaved'), 'success')
      else if (res.error !== 'canceled') onToast?.(res.error || t('r23.export.cleanFailed'), 'error')
    } catch {
      onToast?.(t('r23.export.cleanFailed'), 'error')
    }
  }
  return { exportBroadsheetHtml, exportBroadsheetPdf, handleExportCleanMd, handleExportCleanHtml, handleExportCleanPdf }
}

export function ArticleSendToVault({
  settings,
  onToast,
  t,
  activeSource,
  doc,
  highlights,
  savedNote,
  savedTags,
}: {
  settings: ArticleToolbarProps['settings']
  onToast: ToastFn | undefined
  t: UseI18nResult['t']
  activeSource: ArticleToolbarProps['activeSource']
  doc: ArticleToolbarProps['doc']
  highlights: ArticleToolbarProps['highlights']
  savedNote: string | undefined
  savedTags: string[] | undefined
}) {
  return (
    <button
      type="button"
      onClick={() => {
        if (!settings?.vault.directory) {
          onToast?.(t('modals.pleaseFirstBindTheLocal'), 'warning')
          return
        }
        const built = buildArticleMarkdown({
          source: activeSource,
          doc,
          highlights,
          note: savedNote,
          tags: savedTags,
          includeBody: settings.vault.includeBodyInExport,
          includeTranslation: settings.vault.includeTranslationInExport,
          resolveTranslation: (text) => resolveTranslationEntry(text, settings),
        })
        void getPlatformAdapter()
          .vault.exportMarkdown({
            kind: 'article',
            glassnewsId: built.glassnewsId,
            title: doc?.title || activeSource.title,
            markdown: built.markdown,
          })
          .then((res) => {
            if (res.ok) {
              const verb =
                res.action === 'updated'
                  ? t('modals.updated')
                  : res.action === 'suffixed'
                    ? t('modals.newArticleSavedAs')
                    : t('modals.hasBeenWritten')
              onToast?.(t('modals.localNoteLibrary', { verb, v1: res.relativePath || res.filePath || '' }), 'success')
            } else if (res.error) {
              onToast?.(res.error, 'error')
            }
          })
          .catch(() => onToast?.(t('common.failedToWriteToLocal'), 'error'))
      }}
    >{t('modals.writeToLocalNoteLibrary')}</button>
  )
}

export function ArticleSaveNoteOptions({
  activeSource,
  doc,
  highlights,
  savedNote,
  savedTags,
  settings,
  onToast,
  t,
}: {
  activeSource: ArticleToolbarProps['activeSource']
  doc: ArticleToolbarProps['doc']
  highlights: ArticleToolbarProps['highlights']
  savedNote: string | undefined
  savedTags: string[] | undefined
  settings: ArticleToolbarProps['settings']
  onToast: ToastFn | undefined
  t: UseI18nResult['t']
}) {
  return (
    <button
      type="button"
      onClick={() => {
        const built = buildArticleMarkdown({
          source: activeSource,
          doc,
          highlights,
          note: savedNote,
          tags: savedTags,
          includeBody: settings?.vault.includeBodyInExport ?? true,
          includeTranslation: settings?.vault.includeTranslationInExport ?? false,
          resolveTranslation: settings
            ? (text) => resolveTranslationEntry(text, settings)
            : undefined,
        })
        void getPlatformAdapter()
          .vault.saveAsMarkdown({
            title: doc?.title || activeSource.title,
            markdown: built.markdown,
          })
          .then((res) => {
            if (res.ok) onToast?.(t('common.markdownNoteSaved'), 'success')
            else if (!res.canceled && res.error) onToast?.(res.error, 'error')
          })
          .catch(() => onToast?.(t('common.failedToSaveMarkdownPlease'), 'error'))
      }}
    >{t('common.saveAsMd')}</button>
  )
}
