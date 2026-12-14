import { useEffect, useRef, useState } from 'react'
import type { ReaderWebState } from '@/contracts/backend'
import { getPlatformAdapter } from '@/platform'

export function GitHubNativePage({ url, suppressed }: { url: string; suppressed: boolean }) {
  const api = getPlatformAdapter().desktop?.readerWeb
  const host = useRef<HTMLDivElement>(null)
  const opened = useRef(false)
  const [state, setState] = useState<ReaderWebState>()
  useEffect(() => api?.onState(setState), [api])
  useEffect(() => () => { void api?.close() }, [api])

  useEffect(() => {
    const element = host.current
    if (!api || !element) return
    if (suppressed) {
      void api.setVisible(false)
      return
    }
    function bounds() {
      const rect = element!.getBoundingClientRect()
      return { x: Math.round(rect.x), y: Math.round(rect.y),
        width: Math.round(rect.width), height: Math.round(rect.height) }
    }
    const frame = requestAnimationFrame(() => {
      if (!opened.current) {
        opened.current = true
        void api.open(url, bounds()).catch(() => { opened.current = false })
      } else {
        void api.setBounds(bounds())
        void api.setVisible(true)
      }
    })
    const observer = new ResizeObserver(() => {
      if (opened.current) void api.setBounds(bounds())
    })
    observer.observe(element)
    return () => { observer.disconnect(); cancelAnimationFrame(frame) }
  }, [api, suppressed, url])

  return <div ref={host} data-github-native="" aria-label="GitHub 原貌网页宿主"
    className="gn-caption min-h-0 flex-1 p-5 text-[var(--ink-muted)]">
    {suppressed ? '原貌网页已暂隐' : state?.error || (api ? '正在载入 GitHub 网页…' : '当前环境无法打开内置网页')}
  </div>
}
