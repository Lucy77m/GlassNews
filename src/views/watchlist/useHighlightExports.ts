import { saveGeneratedFile } from '@/platform/save-generated-file'
import type { ToastFn } from '@/lib/toast-store'
import type { ArticleHighlight } from '@/contracts/r8'
import { buildHighlightsDigestMarkdown } from '@/lib/export-markdown'
import { buildHighlightsJsonExport } from '@/lib/highlight-export'
import { getPlatformAdapter } from '@/platform'
import { useI18n } from '@/i18n/useI18n'

/** Exports of the whole filtered list: a Markdown file, a JSON file or the note library. */
export function useHighlightExports({ list, vaultDirectory, onToast }: {
  list: ArticleHighlight[]
  vaultDirectory?: string
  onToast?: ToastFn
}) {
  const { t } = useI18n()

  const handleSaveAllDigest = async () => {
    if (list.length === 0) {
      onToast?.(t('r23.highlight.nothingToExport'), 'warning')
      return
    }
    const built = buildHighlightsDigestMarkdown(list)
    const res = await getPlatformAdapter().vault.saveAsMarkdown({
      title: t('watchlist.summaryOfHighlightedExcerpts', { v0: new Date().toISOString().slice(0, 10) }),
      markdown: built.markdown,
    })
    if (res.ok) onToast?.(t('watchlist.exportedExcerptsAsMarkdownNotes', { length: list.length }), 'success')
    else if (!res.canceled && res.error) onToast?.(res.error, 'error')
  }

  const handleExportJson = async () => {
    if (list.length === 0) {
      onToast?.(t('r23.highlight.nothingToExport'), 'warning')
      return
    }
    try {
      const json = buildHighlightsJsonExport(list)
      const result = await saveGeneratedFile(
        `glassnews-highlights-${new Date().toISOString().slice(0, 10)}.json`,
        json,
      )
      if (result === 'canceled') return
      if (result === 'failed') return onToast?.(t('r21.export.failed'), 'error')
      onToast?.(t('r23.highlight.jsonSaved'), 'success')
    } catch {
      onToast?.(t('r23.export.cleanFailed'), 'error')
    }
  }

  const handleWriteAllToVault = async () => {
    if (!vaultDirectory) {
      onToast?.(t('modals.pleaseFirstBindTheLocal'), 'warning')
      return
    }
    if (list.length === 0) {
      onToast?.(t('r23.highlight.nothingToExport'), 'warning')
      return
    }
    const dateKey = new Date().toISOString().slice(0, 10)
    const built = buildHighlightsDigestMarkdown(list, { dateKey })
    const res = await getPlatformAdapter().vault.exportMarkdown({
      kind: 'highlights',
      glassnewsId: built.glassnewsId,
      title: t('watchlist.summaryOfHighlightedExcerpts2', { dateKey }),
      markdown: built.markdown,
    })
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
  }

  return { handleSaveAllDigest, handleExportJson, handleWriteAllToVault }
}
