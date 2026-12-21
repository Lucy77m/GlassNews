import { handleAsset } from '../stability/storage-fault'
import { ipcMain, session } from 'electron'
import { join } from 'node:path'
import { listReadItemKeys, markReadItems, markUnreadItems } from '../backend/read-state'
import { createHighlight, deleteHighlight, listHighlights, updateHighlight } from '../backend/highlights'
import { getReadingProgress, listReadingProgress, saveReadingProgress } from '../backend/reading-progress'
import type { CreateHighlightInput, HighlightColor, ReadingProgressWriteInput, UpdateHighlightInput } from '../../src/contracts/r8'
import type { HighlightCategory } from '../../src/contracts/r23'
import { deleteSearchDoc, upsertSearchDoc } from '../backend/search-index'
import type { ReaderWebBounds } from '../../src/contracts/backend'
import type { MainIpcContext } from './types'

export function registerReaderIpc(ctx: MainIpcContext): void {
  ipcMain.handle('read-state:list', () => listReadItemKeys())

  ipcMain.handle('read-state:mark-read', (_event, keys: unknown) =>
    markReadItems(Array.isArray(keys) ? (keys as string[]) : []),
  )

  ipcMain.handle('read-state:mark-unread', (_event, keys: unknown) =>
    markUnreadItems(Array.isArray(keys) ? (keys as string[]) : []),
  )

  ipcMain.handle(
    'highlights:list',
    (_event, filter?: { articleUrl?: string; color?: HighlightColor; category?: HighlightCategory; query?: string; limit?: number }) =>
      listHighlights(filter),
  )

  handleAsset(ipcMain, 'highlights:create', (_event, input: CreateHighlightInput) => {
    const created = createHighlight(input)
    try {
      upsertSearchDoc({
        docId: `highlight:${created.id}`,
        kind: 'highlight',
        entityId: created.id,
        title: created.articleTitle || created.quoteText.slice(0, 60),
        body: [created.quoteText, created.note].filter(Boolean).join('\n'),
        tags: `${created.color} ${created.category ?? 'quote'}`,
        platform: created.platform,
        sourceLabel: created.sourceLabel || created.articleTitle || '高亮摘录',
        url: created.articleUrl,
        publishedAt: created.createdAt,
        updatedAt: created.updatedAt,
      })
    } catch {
      // ignore incremental search index errors
    }
    return created
  })

  handleAsset(ipcMain, 'highlights:update', (_event, input: UpdateHighlightInput) => {
    const updated = updateHighlight(input)
    if (updated) {
      try {
        upsertSearchDoc({
          docId: `highlight:${updated.id}`,
          kind: 'highlight',
          entityId: updated.id,
          title: updated.articleTitle || updated.quoteText.slice(0, 60),
          body: [updated.quoteText, updated.note].filter(Boolean).join('\n'),
          tags: `${updated.color} ${updated.category ?? 'quote'}`,
          platform: updated.platform,
          sourceLabel: updated.sourceLabel || updated.articleTitle || '高亮摘录',
          url: updated.articleUrl,
          publishedAt: updated.createdAt,
          updatedAt: updated.updatedAt,
        })
      } catch {
        // ignore incremental search index errors
      }
    }
    return updated
  })

  handleAsset(ipcMain, 'highlights:delete', (_event, id: unknown) => {
    const targetId = typeof id === 'string' ? id : ''
    const deleted = deleteHighlight(targetId)
    if (deleted && targetId) {
      try {
        deleteSearchDoc(`highlight:${targetId}`)
      } catch {
        // ignore incremental search index errors
      }
    }
    return deleted
  })

  ipcMain.handle('reading-progress:get', (_event, articleUrl: unknown) =>
    getReadingProgress(typeof articleUrl === 'string' ? articleUrl : ''),
  )

  ipcMain.handle('reading-progress:save', (_event, input: ReadingProgressWriteInput) =>
    saveReadingProgress(input),
  )

  ipcMain.handle('reading-progress:list', (_event, limit?: unknown) =>
    listReadingProgress(typeof limit === 'number' ? limit : 100),
  )

  ipcMain.handle('reader-web:open', (_event, payload: { url?: unknown; bounds?: unknown }) => {
    const url = typeof payload?.url === 'string' ? payload.url : ''
    const bounds =
      payload?.bounds && typeof payload.bounds === 'object'
        ? (payload.bounds as ReaderWebBounds)
        : { x: 0, y: 0, width: 0, height: 0 }
    return ctx.readerWebController.open(url, bounds)
  })

  ipcMain.handle('reader-web:set-bounds', (_event, bounds: unknown) =>
    bounds && typeof bounds === 'object'
      ? ctx.readerWebController.setBounds(bounds as ReaderWebBounds)
      : false,
  )

  ipcMain.handle('reader-web:set-visible', (_event, visible: unknown) =>
    ctx.readerWebController.setVisible(Boolean(visible)),
  )

  ipcMain.handle('reader-web:close', () => {
    ctx.readerWebController.close()
    return true
  })

  ipcMain.handle('reader-web:reload', () => ctx.readerWebController.reload())

  ipcMain.handle('reader-web:go-back', () => ctx.readerWebController.goBack())

  ipcMain.handle('reader-web:go-forward', () => ctx.readerWebController.goForward())

  ipcMain.handle('reader-web:clear-session', () => ctx.readerWebController.clearSession())

  ipcMain.handle('reader-web:toggle-mute', () => ctx.readerWebController.toggleMute())

  ipcMain.handle('reader-web:bilingual-toggle', () => ctx.readerWebController.bilingualToggle())

  ipcMain.handle('reader-web:bilingual-switch-engine', (_event, engine: unknown) =>
    ctx.readerWebController.switchBilingualEngine(engine),
  )

  ipcMain.handle('reader-web:bilingual-restore', () => ctx.readerWebController.restoreBilingual())

  ipcMain.handle('reader-web:find-in-page', (_event, payload: { query?: unknown; options?: unknown }) => {
    const query = typeof payload?.query === 'string' ? payload.query : ''
    const rawOptions = payload?.options
    const options =
      rawOptions && typeof rawOptions === 'object'
        ? {
            forward: (rawOptions as { forward?: unknown }).forward !== false,
            findNext: (rawOptions as { findNext?: unknown }).findNext === true,
          }
        : undefined
    return ctx.readerWebController.findInPage(query, options)
  })

  ipcMain.handle('reader-web:stop-find', (_event, action: unknown) => {
    const allowed = action === 'keepSelection' || action === 'activateSelection' ? action : 'clearSelection'
    return ctx.readerWebController.stopFindInPage(allowed)
  })

  ipcMain.handle('reader-web:scroll-to-top', (_event, smooth: unknown) => {
    return ctx.readerWebController.scrollToTop(typeof smooth === 'boolean' ? smooth : undefined)
  })
}
