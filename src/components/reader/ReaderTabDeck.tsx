import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import { X } from 'lucide-react'
import { isWindowsEditorialMenu } from '@/lib/editorial-context-menu'
import { openEditorialReaderTab } from '@/lib/editorial-workspace'
import type { ReactNode } from 'react'
import type { SourceItem } from '@/contracts/glassnews'
import { onRovingKeyDown } from '@/lib/roving-keys'
import { useI18n } from '@/i18n/useI18n'
import { cn } from '@/lib/utils'
import {
  activateReaderTabInDeck,
  closeReaderTabInDeck,
  clearReaderTabsInDeck,
  cycleReaderTabInDeck,
  getReaderTabsSnapshot,
  MAX_READER_TABS,
  replaceReaderTabInDeck,
  subscribeReaderTabs,
} from '@/lib/reader-tabs'
import { useSettings } from '@/settings/store'
import { findShortcutActionForEvent } from '@/lib/keymap'
import { getReadingFlowTarget, hasReadingFlowMenu, isReadingFlowGloballyBlocked, isReadingFlowInteractive, isReadingFlowVisible, READING_FLOW_ROOT, resolveReadingFlowKey } from '@/lib/reading-flow-keys'
import { ArticleReaderPane, type ArticleReaderPaneProps } from './ArticleReaderPane'

type ReaderTabDeckProps = Omit<ArticleReaderPaneProps, 'source'> & {
  source: SourceItem | null
  renderReader?: (props: ArticleReaderPaneProps, key: string) => ReactNode
}

/**
 * 多标签精读舱：最多 6 个标签包装 ArticleReaderPane，共享单实例 WebContentsView。
 * 标签栏无玻璃宿主、无重型依赖；中键或关闭按钮关闭标签，Ctrl+W 关闭当前标签。
 */
export function ReaderTabDeck({ source, renderReader, ...readerProps }: ReaderTabDeckProps) {
  const { t } = useI18n()
  const { settings } = useSettings()
  const snapshot = useSyncExternalStore(subscribeReaderTabs, getReaderTabsSnapshot, getReaderTabsSnapshot)
  const lastPropKeyRef = useRef<string>('')
  const deckRef = useRef<HTMLDivElement | null>(null)
  const activeEntry = snapshot.tabs.find((tab) => tab.id === snapshot.activeId) ?? null
  const effectiveSource = activeEntry?.source

  useEffect(() => {
    if (!source) return
    const key = `${source.id}|${source.url}`
    if (lastPropKeyRef.current === key) return
    lastPropKeyRef.current = key
    replaceReaderTabInDeck(source)
  }, [source])

  const closeActiveTab = useCallback(() => {
    const current = getReaderTabsSnapshot()
    if (!current.activeId) return
    closeReaderTabInDeck(current.activeId)
  }, [])

  useEffect(() => {
    if (!isWindowsEditorialMenu()) return
    let frame = 0
    const handler = (event: KeyboardEvent) => {
      const deck = deckRef.current
      const target = getReadingFlowTarget(event)
      if (!isReadingFlowVisible(deck) || (isReadingFlowInteractive(target) && !deck.contains(target))) return
      const action = resolveReadingFlowKey(event, isReadingFlowGloballyBlocked(Boolean(readerProps.webViewSuppressed)))
      if ((action !== 'prev-tab' && action !== 'next-tab') || hasReadingFlowMenu() || getReaderTabsSnapshot().tabs.length < 2) return
      event.preventDefault()
      cycleReaderTabInDeck(action === 'prev-tab' ? -1 : 1)
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(() => deckRef.current?.querySelector<HTMLElement>(READING_FLOW_ROOT)?.focus({ preventScroll: true }))
    }
    document.addEventListener('keydown', handler)
    return () => {
      document.removeEventListener('keydown', handler)
      window.cancelAnimationFrame(frame)
    }
  }, [readerProps.webViewSuppressed])

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return
      const target = event.target as HTMLElement | null
      const inInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable
      if (inInput) return
      const action = findShortcutActionForEvent(event, settings.shortcuts.keymap)
      if (action === 'closeTab') {
        event.preventDefault()
        closeActiveTab()
      } else if (action === 'nextTab') {
        event.preventDefault()
        cycleReaderTabInDeck(event.shiftKey ? -1 : 1)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [closeActiveTab, settings.shortcuts.keymap])

  if (!effectiveSource) return source ? (
    <div className="grid h-full place-items-center" data-reader-empty="">
      <button type="button" className="gn-caption text-[var(--accent)]" onClick={() => replaceReaderTabInDeck(source)}>{t('r29.tabs.reopen')}</button>
    </div>
  ) : null

  const paneProps = { ...readerProps, source: effectiveSource, onEditorialOpenTab: isWindowsEditorialMenu() ? openEditorialReaderTab : undefined }
  const paneKey = effectiveSource.id + ':' + effectiveSource.url
  return (
    <div ref={deckRef} className="flex h-full min-h-0 flex-col overflow-hidden" data-reader-tab-deck="">
      {snapshot.tabs.length > 0 && (
        <div className="flex shrink-0 items-center gap-1 border-b border-[var(--rule)] bg-[var(--paper)] px-2 py-1">
          {snapshot.tabs.length > 1 ? <div role="tablist" aria-label={t('r20.tabs.deckLabel')} onKeyDown={(event) => onRovingKeyDown(event, { select: false })} className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {snapshot.tabs.map((tab) => {
            const isActive = tab.id === snapshot.activeId
            return (
              <div
                key={tab.id}
                role="presentation"
                className={cn(
                  'group flex max-w-56 shrink-0 items-center gap-1 rounded-[var(--r-xs)] border px-2 py-0.5',
                  isActive
                    ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--ink)]'
                    : 'border-transparent text-[var(--ink-muted)] hover:border-[var(--rule)]',
                )}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  tabIndex={isActive ? 0 : -1}
                  title={tab.title}
                  className="gn-caption min-w-0 max-w-44 cursor-pointer truncate text-left"
                  onClick={() => activateReaderTabInDeck(tab.id)}
                  onAuxClick={(event) => {
                    if (event.button === 1) {
                      event.preventDefault()
                      closeReaderTabInDeck(tab.id)
                    }
                  }}
                >
                  {tab.title}
                </button>
                <button
                  type="button"
                  aria-label={`${t('r20.tabs.close')} ${tab.title}`}
                  title={t('r20.tabs.close')}
                  className="cursor-pointer rounded-[var(--r-xs)] p-0.5 text-[var(--ink-subtle)] hover:text-[var(--ink)]"
                  onClick={(event) => {
                    event.stopPropagation()
                    closeReaderTabInDeck(tab.id)
                  }}
                >
                  <X size={11} aria-hidden />
                </button>
              </div>
            )
          })}
          </div> : <span className="gn-caption min-w-0 flex-1 truncate" title={activeEntry?.title}>{activeEntry?.title}</span>}
          <span className="gn-meta ml-auto shrink-0 px-1 text-[var(--ink-subtle)] tabular-nums">
            {snapshot.tabs.length}/{MAX_READER_TABS}
          </span>
          <button type="button" className="gn-meta shrink-0 text-[var(--ink-muted)] hover:text-[var(--ink)]" onClick={clearReaderTabsInDeck}>
            {t('r29.tabs.closeAll')}
          </button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-hidden">
        {renderReader ? renderReader(paneProps, paneKey) : <ArticleReaderPane key={paneKey} {...paneProps} />}
      </div>
    </div>
  )
}
