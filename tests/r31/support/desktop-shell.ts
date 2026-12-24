import { act, createElement as h, Fragment } from 'react'
import type { Root } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import { expect, vi } from 'vitest'
import type { FrontPageOverview } from '@/contracts/front-page'
import type { SourceItem, TopicCluster } from '@/contracts/glassnews'
import type { DesktopWorkspace } from '@/app/hooks/useDesktopWorkspace'
import type { PlatformAdapter } from '@/platform'
import type { DesktopSettingsV1 } from '@/settings/schema'

export const NOW = '2026-12-21T00:00:00Z'
const noop = () => {}

export function makeSource(id: string, title: string, platform: SourceItem['platform'] = 'juejin'): SourceItem {
  return {
    id, platform, title, sourceLabel: platform, url: 'https://example.org/' + id, region: 'cn',
    excerpt: 'Local test article', publishedAt: NOW, engagementScore: 4, sentiment: 'neutral',
    category: 'tech', networkTier: 'cn-direct',
  }
}

export function makeCluster(id: string, headline: string, heatIndex: number, category: TopicCluster['category'] = 'tech'): TopicCluster {
  return {
    id, headline, neutralSummary: 'Local test topic', tags: [], category, heatIndex, temperatureGapScore: 0,
    temperatureGapLabel: '', sparkline24h: [], cnStances: [], enStances: [], hasDebate: false, hasSwarm: false,
    updatedAt: NOW, sources: [{ ...makeSource(id + '-source', headline), category }],
  }
}

/** linkedom with just enough focus, layout and event support for the real renderer components. */
export function installDom(): { host: HTMLElement; timersNeeded: true } {
  const { document: doc, window: win } = parseHTML('<html><body><div id="root"></div></body></html>')
  Object.defineProperty(doc, 'oninput', { value: null })
  let focused: HTMLElement | null = null
  Object.defineProperty(doc, 'activeElement', { get: () => (focused?.isConnected ? focused : doc.body) })
  vi.stubGlobal('document', doc)
  vi.stubGlobal('window', win)
  for (const name of ['Event', 'CustomEvent', 'Element', 'HTMLElement', 'Node', 'HTMLButtonElement', 'HTMLInputElement', 'HTMLSelectElement',
    'HTMLTextAreaElement', 'HTMLFieldSetElement', 'HTMLFormElement', 'HTMLOutputElement', 'HTMLMeterElement',
    'HTMLProgressElement', 'MutationObserver', 'HTMLIFrameElement']) {
    vi.stubGlobal(name, (win as unknown as Record<string, unknown>)[name] ?? class {})
  }
  vi.stubGlobal('innerWidth', 1180)
  vi.stubGlobal('innerHeight', 760)
  vi.stubGlobal('devicePixelRatio', 1)
  vi.stubGlobal('matchMedia', (media: string) => ({ media, matches: false, addEventListener: noop, removeEventListener: noop }))
  vi.stubGlobal('navigator', { language: 'zh-CN', languages: ['zh-CN'], userAgent: 'GlassNews fixture' })
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('No network in this fixture')))
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', noop)
  vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement) { focused = this })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => (
    { left: 20, right: 150, top: 25, bottom: 65, width: 130, height: 40 } as DOMRect))
  return { host: doc.getElementById('root')!, timersNeeded: true }
}

export async function dispatch(type: string, target: EventTarget, extra: Record<string, unknown> = {}) {
  const event = new window.Event(type, { bubbles: true, cancelable: true })
  Object.assign(event, extra)
  await act(async () => { target.dispatchEvent(event) })
  return event
}

/** Goes through the native setter, as React only reports values it did not write itself. */
export async function typeInto(target: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const type = target.localName === 'textarea' ? HTMLTextAreaElement : HTMLInputElement
  Object.getOwnPropertyDescriptor(type.prototype, 'value')!.set!.call(target, value)
  await dispatch('input', target)
}

export function required<T extends Element = HTMLElement>(selector: string, parent: ParentNode = document): T {
  const node = parent.querySelector<T>(selector)
  if (!node) throw new Error('Missing element: ' + selector)
  return node
}

export function buttonByText(text: string, parent: ParentNode = document): HTMLButtonElement {
  const found = Array.from(parent.querySelectorAll<HTMLButtonElement>('button')).find((node) => node.textContent?.includes(text))
  if (!found) throw new Error('Missing button: ' + text)
  return found
}

const emptyOverview: FrontPageOverview = {
  generatedAt: NOW, hasHistory: true, headlines: [], changes: [],
  coverage: { windowHours: 24, successfulBoards: 1, failedBoards: 0, partial: false, stale: false },
}

export type ShellOptions = {
  clusters: () => TopicCluster[]
  settings?: (seed: DesktopSettingsV1) => void
  backend?: Partial<PlatformAdapter['backend']>
  desktop?: Record<string, unknown>
  desktopBridges?: Record<string, unknown>
}

/** Mounts the real desktop workspace hook, router and overlay layer with a synthetic local backend. */
export async function mountDesktop(host: HTMLElement, options: ShellOptions) {
  vi.resetModules()
  const platform = await import('@/platform')
  const { cloneDefaultSettings } = await import('@/settings/constants')
  const seed = cloneDefaultSettings()
  seed.appearance.language = 'zh-CN'
  seed.reading.onboardingDismissed = true
  seed.sources.refreshIntervalMin = 0
  seed.sources.enabledAdapters.juejin = true
  seed.translation.autoTranslateOnOpen = false
  seed.translation.autoTranslateListTitles = false
  options.settings?.(seed)
  Object.assign(window, { glassNewsDesktop: {
    frontPage: { getFrontPageOverview: async () => emptyOverview, getReportDifference: async () => null },
    ...options.desktopBridges,
  } })
  const adapter = platform.createBrowserPlatformAdapter()
  adapter.desktop = {
    platform: 'win32', onCaptureSubmitted: () => noop, onNavigateReviewQueue: () => noop, ...options.desktop,
  } as unknown as typeof adapter.desktop
  adapter.settings = {
    ...adapter.settings, load: async () => structuredClone(seed), save: async () => {}, loadSyncCache: () => null, saveSyncCache: noop,
  }
  adapter.backend = { ...adapter.backend, listClusters: async () => options.clusters(), ...options.backend }
  platform.setPlatformAdapter(adapter)
  const store = await import('@/settings/store')
  const { useDesktopWorkspace } = await import('@/app/hooks/useDesktopWorkspace')
  const { ActiveViewRouter } = await import('@/app/components/ActiveViewRouter')
  const { WorkspaceModals } = await import('@/app/components/WorkspaceModals')
  await Promise.all([
    import('@/views/pulse/PulseView'), import('@/views/channels/ChannelsView'), import('@/components/drawers/ContrastDrawer'),
  ])
  const latest: { workspace: DesktopWorkspace | null } = { workspace: null }
  function Shell() {
    const workspace = useDesktopWorkspace(false)
    latest.workspace = workspace
    return h(Fragment, null, h(ActiveViewRouter, workspace), h(WorkspaceModals, workspace))
  }
  const { createRoot } = await import('react-dom/client')
  const root: Root = createRoot(host)
  await act(async () => { root.render(h(Shell)) })
  expect(store.getSettingsSnapshot().hydrated).toBe(true)
  return {
    store,
    workspace: () => latest.workspace!,
    run: (action: (workspace: DesktopWorkspace) => void | Promise<unknown>) => act(async () => { await action(latest.workspace!) }),
    unmount: () => act(() => root.unmount()),
  }
}
