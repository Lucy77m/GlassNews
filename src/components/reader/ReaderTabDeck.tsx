import { useCallback, useEffect, useEffectEvent, useRef, useSyncExternalStore } from 'react'
import { X } from 'lucide-react'
import type { SourceItem } from '@/contracts/glassnews'
import { useI18n } from '@/i18n/useI18n'
import { cn } from '@/lib/utils'
import {
  activateReaderTabInDeck,
  closeReaderTabInDeck,
  cycleReaderTabInDeck,
  getReaderTabsSnapshot,
  MAX_READER_TABS,
  openReaderTabInDeck,
  subscribeReaderTabs,
} from '@/lib/reader-tabs'
import { useSettings } from '@/settings/store'
import { findShortcutActionForEvent } from '@/lib/keymap'
import { ArticleReaderPane, type ArticleReaderPaneProps } from './ArticleReaderPane'

type ReaderTabDeckProps = Omit<ArticleReaderPaneProps, 'source'> & {
  source: SourceItem | null
}

/**
 * 多标签精读舱：最多 6 个标签包装 ArticleReaderPane，共享单实例 WebContentsView。
 * 标签栏无玻璃宿主、无重型依赖；中键或关闭按钮关闭标签，Ctrl+W 关闭当前标签。
 */
export function ReaderTabDeck({ source, ...readerProps }: ReaderTabDeckProps) {
  const { t } = useI18n()
  const { settings } = useSettings()
  const snapshot = useSyncExternalStore(subscribeReaderTabs, getReaderTabsSnapshot, getReaderTabsSnapshot)
  const lastPropKeyRef = useRef<string>('')
  const { onToast } = readerProps
  const activeEntry = snapshot.tabs.find((tab) => tab.id === snapshot.activeId) ?? null
  const effectiveSource = activeEntry?.source ?? source
  const notifyToast = useEffectEvent((message: string) => onToast?.(message))

  useEffect(() => {
    if (!source) return
    const key = `${source.id}|${source.url}`
    if (lastPropKeyRef.current === key) return
    lastPropKeyRef.current = key
    const result = openReaderTabInDeck(source)
    if (result.replacedId) queueMicrotask(() => notifyToast(t('r20.tabs.maxReached')))
  }, [source, t])

  const closeActiveTab = useCallback(() => {
    const current = getReaderTabsSnapshot()
    if (!current.activeId) return
    const next = closeReaderTabInDeck(current.activeId)
    if (next.tabs.length === 0 && source) {
      const reopened = openReaderTabInDeck(source)
      lastPropKeyRef.current = `${source.id}|${source.url}`
      if (!reopened.added) return
    }
  }, [source])

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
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

  if (!effectiveSource) return null

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden" data-reader-tab-deck="">
      {snapshot.tabs.length > 1 && (
        <div
          role="tablist"
          aria-label={t('r20.tabs.deckLabel')}
          className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-[var(--rule)] bg-[var(--paper)] px-2 py-1"
        >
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
                  className="cursor-pointer rounded-[var(--r-2xs)] p-0.5 text-[var(--ink-subtle)] hover:text-[var(--ink)]"
                  onClick={(event) => {
                    event.stopPropagation()
                    const next = closeReaderTabInDeck(tab.id)
                    if (next.tabs.length === 0 && source) openReaderTabInDeck(source)
                  }}
                >
                  <X size={11} aria-hidden />
                </button>
              </div>
            )
          })}
          <span className="gn-meta ml-auto shrink-0 px-1 text-[var(--ink-subtle)] tabular-nums">
            {snapshot.tabs.length}/{MAX_READER_TABS}
          </span>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-hidden">
        <ArticleReaderPane key={`${effectiveSource.id}:${effectiveSource.url}`} {...readerProps} source={effectiveSource} />
      </div>
    </div>
  )
}
