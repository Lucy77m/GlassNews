import { useLayoutEffect, useRef, type RefObject } from 'react'
import type { ReaderWebBounds } from '@/contracts/backend'
import type { PlatformAdapter } from '@/platform/types'

export type NativeReaderWeb = NonNullable<NonNullable<PlatformAdapter['desktop']>['readerWeb']>
export type NativeReaderWebFrameApi = Pick<NativeReaderWeb, 'open' | 'setVisible' | 'setBounds' | 'close'>

type FrameMemo = { lastBounds: ReaderWebBounds | null; openedUrl: string | null }

function measureHost(host: HTMLDivElement | null): ReaderWebBounds | null {
  if (!host) return null
  const rect = host.getBoundingClientRect()
  return {
    x: Math.max(0, Math.round(rect.left)), y: Math.max(0, Math.round(rect.top)),
    width: Math.max(0, Math.round(rect.width)), height: Math.max(0, Math.round(rect.height)),
  }
}

function sameBounds(previous: ReaderWebBounds | null, next: ReaderWebBounds) {
  return previous && previous.x === next.x && previous.y === next.y &&
    previous.width === next.width && previous.height === next.height
}

function mountVisibleWebFrame(api: NativeReaderWebFrameApi, host: RefObject<HTMLDivElement | null>, memo: FrameMemo, url: string) {
  let resizeFrame = 0

  const syncBounds = () => {
    const bounds = measureHost(host.current)
    if (!bounds || sameBounds(memo.lastBounds, bounds)) return
    memo.lastBounds = bounds
    void api.setBounds(bounds)
  }

  const openFrame = window.requestAnimationFrame(() => {
    const bounds = measureHost(host.current)
    if (!bounds) return
    if (memo.openedUrl === url) {
      syncBounds()
      void api.setVisible(true)
      return
    }
    memo.lastBounds = bounds
    memo.openedUrl = url
    void api.open(url, bounds)
  })

  const onResize = () => {
    window.cancelAnimationFrame(resizeFrame)
    resizeFrame = window.requestAnimationFrame(syncBounds)
  }
  const element = host.current
  const observer = element && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null
  if (element) observer?.observe(element)
  window.addEventListener('resize', onResize)

  return () => {
    window.cancelAnimationFrame(openFrame)
    window.cancelAnimationFrame(resizeFrame)
    observer?.disconnect()
    window.removeEventListener('resize', onResize)
  }
}

export function useNativeReaderWebFrame(api: NativeReaderWebFrameApi | undefined, url: string, enabled: boolean, suppressed: boolean) {
  const host = useRef<HTMLDivElement | null>(null)
  const memo = useRef<FrameMemo>({ lastBounds: null, openedUrl: null })

  // Issue visibility changes with the DOM commit, rather than letting a blocking overlay paint first.
  useLayoutEffect(() => {
    if (!api) return
    if (!enabled) {
      memo.current.lastBounds = null
      memo.current.openedUrl = null
      void api.close()
      return
    }

    if (suppressed) {
      void api.setVisible(false)
      return
    }

    return mountVisibleWebFrame(api, host, memo.current, url)
  }, [api, url, enabled, suppressed])

  return host
}
