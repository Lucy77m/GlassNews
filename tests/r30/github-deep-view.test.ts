import { act, createElement as h } from 'react'
import type { Root } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GitHubRepo, GitHubTrack } from '@/contracts/github'
import { translate } from '@/i18n'
import { createBrowserPlatformAdapter, resetPlatformAdapter, setPlatformAdapter, type PlatformAdapter } from '@/platform'
import { cloneDefaultSettings } from '@/settings/constants'
import { GitHubView } from '@/views/github/GitHubView'
import { fixtureSystemUiLocale } from '../helpers/system-ui-locale'

vi.mock('@/components/liquid-glass/controls/glass/useGlassCanvas', () => ({
  useGlassCanvas: () => ({ canvasRef: null, invalidate: () => {}, stats: () => ({}) }),
}))

type GitHubInvoke = NonNullable<NonNullable<PlatformAdapter['desktop']>['github']>
const request = vi.fn<GitHubInvoke>()
const external = vi.fn<PlatformAdapter['external']['openUrl']>()
const proxyImage = vi.fn<PlatformAdapter['backend']['proxyImage']>()
const openPat = vi.fn()
const original = 'https://raw.githubusercontent.com/edition/alpha/main/docs/poster.png'
const source = 'https://raw.githubusercontent.com/edition/alpha/main/README.md'
const repo: GitHubRepo = {
  name: 'Edition/Alpha', stars: 123456, forks: 9876, gain: 3000,
  description: 'Synthetic public repo for a local acceptance test', license: 'MIT', language: 'Go',
}
let root: Root
let host: HTMLElement

beforeEach(async () => {
  const { document, window } = parseHTML('<html><body><div id="root"></div></body></html>')
  Object.defineProperty(document, 'oninput', { value: null })
  vi.stubGlobal('document', document)
  vi.stubGlobal('window', window)
  for (const key of [
    'Element', 'Node', 'HTMLElement', 'HTMLImageElement', 'HTMLButtonElement',
    'HTMLInputElement', 'HTMLSelectElement', 'HTMLTextAreaElement', 'HTMLFieldSetElement',
    'HTMLFormElement', 'MutationObserver', 'HTMLIFrameElement',
  ]) vi.stubGlobal(key, (window as unknown as Record<string, unknown>)[key] ?? class {})
  const local = new Map<string, string>()
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => local.get(key) ?? null,
    setItem: (key: string, value: string) => local.set(key, value),
    removeItem: (key: string) => local.delete(key),
  })
  vi.stubGlobal('navigator', { userAgent: 'GlassNews isolated fixture' })
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', () => {})
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('No external network in renderer fixture')))
  const adapter = createBrowserPlatformAdapter()
  request.mockReset().mockImplementation(async (input) => {
    if (input.op === 'list') return { state: 'live', data: [repo] }
    if (input.op === 'tracks') return []
    if (input.op === 'releases') return { state: 'live', data: [] }
    if (input.op === 'metadata') return { state: 'live', data: repo }
    if (input.op === 'readme') return { state: 'live', data: { blocks: [], source } }
    return null
  })
  // Only platform detection and GitHub requests participate in this DOM fixture.
  const desktop = { platform: 'win32', github: request } satisfies Pick<NonNullable<PlatformAdapter['desktop']>, 'platform' | 'github'>
  adapter.desktop = desktop as unknown as NonNullable<PlatformAdapter['desktop']>
  adapter.external.openUrl = external.mockReset().mockResolvedValue(undefined)
  adapter.backend.proxyImage = proxyImage.mockReset().mockResolvedValue({ ok: false, error: 'mock image unreachable' })
  setPlatformAdapter(adapter)
  openPat.mockReset()
  host = document.getElementById('root')!
  root = (await import('react-dom/client')).createRoot(host)
})

afterEach(async () => {
  await act(() => root.unmount())
  resetPlatformAdapter()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function renderGitHub() {
  await act(() => root.render(h(GitHubView, {
    language: '', topic: '', collapsed: false, suppressed: false,
    settings: cloneDefaultSettings(), onOpenPatSettings: openPat,
  })))
}
function textButton(label: string, from: ParentNode = host) {
  return [...from.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.trim() === label)
}
const locales = ['zh-CN', 'en-US', 'ja-JP', 'ko-KR'] as const

describe('R30 GitHub live view behavior', () => {
  it.each(locales)('%s shows localized 403/429/offline and the direct PAT callback only when relevant', async (locale) => {
    fixtureSystemUiLocale(locale)
    const fallback = request.getMockImplementation()!
    let response: 'api-forbidden' | 'api-rate-limit' | 'offline' = 'api-forbidden'
    request.mockImplementation(async (input) => {
      if (input.op !== 'list' || input.query.board !== 'all') return fallback(input)
      return input.cacheOnly ? { state: 'cache', data: null } : {
        state: response === 'offline' ? 'stale' : 'error', data: response === 'offline' ? [repo] : null, problem: response,
      }
    })

    await renderGitHub()
    await act(() => textButton(translate(locale, 'github.allTimeList'))!.click())
    const status = () => host.querySelector('[data-github-list-state] [role="status"]')?.textContent
    const pat = () => textButton(translate(locale, 'github.openPatSettings'))
    expect(status()).toBe(translate(locale, 'github.apiForbidden'))
    expect(openPat).not.toHaveBeenCalled()
    await act(() => pat()!.click())
    expect(openPat).toHaveBeenCalledExactlyOnceWith()
    expect(external).not.toHaveBeenCalled()

    response = 'api-rate-limit'
    const refresh = () => textButton(translate(locale, 'github.refreshTheList'))!
    await act(() => refresh().click())
    expect(status()).toBe(translate(locale, 'github.apiRateLimit'))
    expect(pat()).toBeDefined()

    response = 'offline'
    await act(() => refresh().click())
    expect(status()).toContain(translate(locale, 'github.offline'))
    expect(status()).toContain(translate(locale, 'github.showingCache'))
    expect(pat()).toBeUndefined()
    expect(host.querySelector('[data-github-repo="Edition/Alpha"]')).not.toBeNull()
    expect(host.textContent).not.toContain(translate(locale, 'github.thereIsNoMatchingRepository'))
    expect(openPat).toHaveBeenCalledTimes(1)
  })

  it('uses the Japanese locale for both numeric surfaces and keeps unread releases on the named repo', async () => {
    fixtureSystemUiLocale('ja-JP')
    const numberFormat = vi.spyOn(Intl, 'NumberFormat')
    const fallback = request.getMockImplementation()!
    const track = (item: GitHubRepo, unread: number): GitHubTrack => ({
      repo: item, tags: [], note: '', stars: [],
      unread: Array.from({ length: unread }, (_, n) => ({
        id: String(n), title: 'v1.' + n, url: 'https://github.com/' + item.name + '/releases/tag/v1.' + n, notes: '', date: '',
      })),
    })
    request.mockImplementation(async (input) => input.op === 'tracks' ? [
      track({ ...repo, name: 'Zed/Beta', stars: 50000 }, 1), track(repo, 3),
    ] : fallback(input))
    sessionStorage.setItem('gn-search-repo', 'edition/ALPHA')
    await renderGitHub()
    expect(numberFormat.mock.calls.filter(([locale]) => locale === 'ja-JP').length).toBeGreaterThanOrEqual(2)

    const zed = host.querySelector<HTMLButtonElement>('[data-github-repo="Zed/Beta"]')!
    const edition = host.querySelector<HTMLButtonElement>('[data-github-repo="Edition/Alpha"]')!
    expect(zed.textContent).toContain('50,000')
    expect(zed.textContent).toContain(translate('ja-JP', 'github.unreadReleases', { count: 1 }))
    expect(edition.textContent).toContain(translate('ja-JP', 'github.unreadReleases', { count: 3 }))
    expect(edition.getAttribute('aria-pressed')).toBe('true')
    expect(host.querySelector('.gn-github-paper dl')?.textContent).toContain('9,876')
    expect(host.querySelector('.gn-github-toolbar [role="group"]')?.classList.contains('flex-wrap')).toBe(true)

    await act(() => zed.click())
    expect(host.querySelector('.gn-github-paper h1')?.textContent).toBe('Beta')
    expect(host.querySelector('.gn-github-paper summary')?.textContent).toContain(translate('ja-JP', 'github.unreadReleases', { count: 1 }))
    expect(host.querySelector('.gn-github-paper summary')?.textContent).not.toContain(translate('ja-JP', 'github.unreadReleases', { count: 3 }))
  })

  it('offers an original after README proxy failure only on a browser click, and keeps a failed Releases read honest', async () => {
    fixtureSystemUiLocale('zh-CN')
    const fallback = request.getMockImplementation()!
    request.mockImplementation(async (input) => {
      if (input.op === 'readme') return {
        state: 'live', data: { source, blocks: [{ type: 'image', alt: 'Poster', originalUrl: original, proxyUrl: original }] },
      }
      if (input.op === 'releases') return { state: 'error', data: null, problem: 'offline' }
      return fallback(input)
    })
    await renderGitHub()
    expect(proxyImage).toHaveBeenCalledExactlyOnceWith(original)
    expect(external).not.toHaveBeenCalled()
    await act(() => textButton('浏览器看原图')!.click())
    expect(external).toHaveBeenCalledExactlyOnceWith(original)
    await act(() => textButton('Releases')!.click())
    const releases = host.querySelector('[data-github-releases-state]')?.textContent
    expect(releases).toContain(translate('zh-CN', 'github.offline'))
    expect(releases).not.toContain(translate('zh-CN', 'github.thereAreCurrentlyNoPublic'))
    expect(openPat).not.toHaveBeenCalled()
  })
})
