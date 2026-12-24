import { useCallback, useEffect, useRef, useState, type UIEvent } from 'react'
import { activateReaderTabInDeck, getReaderTabsSnapshot, subscribeReaderTabs } from '@/lib/reader-tabs'
import { overviewScroll, readerPosition, readerScroll, readerTab, topicScroll } from './pulse-session'

/** Remembers how far the front page, a topic and an article were scrolled, and puts them back on return. */
export function usePulseReadingPosition(startsInStory: boolean) {
  const overviewScrollRef = useRef<HTMLDivElement | null>(null)
  const detailScrollRef = useRef<HTMLDivElement | null>(null)
  const [readerResume, setReaderResume] = useState(() => startsInStory ? readerScroll.current : null)
  const [returnTab] = useState(() => startsInStory ? readerTab.current : null)

  const rememberScroll = useCallback((event: UIEvent<HTMLElement>) => {
    const el = event.target
    if (!(el instanceof HTMLElement)) return
    if (el === overviewScrollRef.current) {
      // A hidden or still loading front page has nothing to scroll; that is not a position the reader chose.
      if (el.scrollHeight > el.clientHeight) overviewScroll.current = el.scrollTop
    } else if (el === detailScrollRef.current) topicScroll.current = el.scrollTop
    else if (el.matches('[data-reader-body]')) {
      const { tabs, activeId } = getReaderTabsSnapshot()
      const url = tabs.find(({ id }) => id === activeId)?.url
      if (url) readerScroll.current = readerPosition(url, el)
    }
  }, [])
  const restoreOverviewScroll = useCallback(() => {
    if (overviewScrollRef.current) overviewScrollRef.current.scrollTop = overviewScroll.current
  }, [])
  const startAtTop = useCallback(() => {
    topicScroll.current = 0
    readerScroll.current = null
    setReaderResume(null)
  }, [])

  useEffect(() => {
    if (returnTab) activateReaderTabInDeck(returnTab)
    return () => { readerTab.current = getReaderTabsSnapshot().activeId }
  }, [returnTab])
  // The kept position is for the article that was on screen; after a tab change the reader's own prompt takes over.
  useEffect(() => {
    if (!readerResume) return
    const { activeId } = getReaderTabsSnapshot()
    return subscribeReaderTabs(() => {
      if (getReaderTabsSnapshot().activeId !== activeId) setReaderResume(null)
    })
  }, [readerResume])

  return { overviewScrollRef, detailScrollRef, readerResume, rememberScroll, restoreOverviewScroll, startAtTop }
}
