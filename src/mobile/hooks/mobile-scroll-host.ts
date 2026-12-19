/** Wide paper has two independently scrolling panes; on a phone the document scrolls. */
export type MobileScrollHost = Window | HTMLElement

export function readerScrollHost(root: HTMLElement | null): MobileScrollHost {
  return root?.closest<HTMLElement>('.gn-adaptive-detail, .gn-adaptive-list') ?? window
}

export function routeScrollHost(key: string): MobileScrollHost {
  return document.querySelector<HTMLElement>(key.startsWith('tab:') ? '.gn-adaptive-list' : '.gn-adaptive-detail') ?? window
}

export function scrollTopOf(host: MobileScrollHost): number {
  return 'scrollY' in host ? host.scrollY : host.scrollTop
}

export function maxScrollOf(host: MobileScrollHost): number {
  return Math.max(0, 'scrollY' in host ? document.documentElement.scrollHeight - host.innerHeight : host.scrollHeight - host.clientHeight)
}

export function moveScroll(host: MobileScrollHost, top: number, smooth = false) {
  host.scrollTo({ top, behavior: smooth ? 'smooth' : 'instant' })
}
