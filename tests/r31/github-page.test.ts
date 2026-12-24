import { act, createElement as h } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GitHubProblem, GitHubRepo } from '@/contracts/github'
import { createBrowserPlatformAdapter, resetPlatformAdapter, setPlatformAdapter, type PlatformAdapter } from '@/platform'
import { cloneDefaultSettings } from '@/settings/constants'
import { GitHubView } from '@/views/github/GitHubView'
import { fixtureSystemUiLocale } from '../helpers/system-ui-locale'
import { buttonByText, dispatch, installDom, required, typeInto } from './support/desktop-shell'

type Invoke = NonNullable<NonNullable<PlatformAdapter['desktop']>['github']>
const request = vi.fn<Invoke>()
const openUrl = vi.fn(async () => undefined)
const repo: GitHubRepo = { name: 'Edition/Alpha', stars: 1200, forks: 9, gain: 30, description: 'Local fixture', license: 'MIT', language: 'Go' }
let host: HTMLElement
let root: Root
let list: { data: GitHubRepo[] | null; problem?: GitHubProblem }
let readme: { data: { blocks: []; source: string } | null; problem?: GitHubProblem }

const reading = () => required('main,[aria-label="GitHub 仓库精读区"]', host)
const state = (kind: string, parent: ParentNode = host) => parent.querySelector<HTMLElement>(`.gn-content-state[data-kind="${kind}"]`)
const fill = (label: string, value: string) => typeInto(required<HTMLInputElement>(`input[aria-label="${label}"]`, host), value)

beforeEach(async () => {
  host = installDom().host
  fixtureSystemUiLocale('zh-CN')
  const session = new Map<string, string>()
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => session.get(key) ?? null, setItem: (key: string, value: string) => session.set(key, value),
    removeItem: (key: string) => session.delete(key),
  })
  list = { data: [repo] }
  readme = { data: { blocks: [], source: 'https://example.org/readme' } }
  request.mockReset().mockImplementation(async (input) => {
    if (input.op === 'tracks') return []
    if (input.op === 'releases') return { state: 'live', data: [] }
    if (input.op === 'metadata') return { state: 'live', data: repo }
    if ('cacheOnly' in input && input.cacheOnly) return { state: 'cache', data: null }
    if (input.op === 'list') return { state: list.data ? 'live' : 'error', ...list }
    if (input.op === 'readme') return { state: readme.data ? 'live' : 'error', ...readme }
    return null
  })
  const adapter = createBrowserPlatformAdapter()
  adapter.desktop = { platform: 'win32', github: request } as unknown as typeof adapter.desktop
  adapter.external.openUrl = openUrl
  openUrl.mockClear()
  setPlatformAdapter(adapter)
  root = (await import('react-dom/client')).createRoot(host)
})

afterEach(async () => {
  await act(() => root.unmount())
  resetPlatformAdapter()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const render = () => act(async () => root.render(h(GitHubView, {
  language: '', topic: '', collapsed: false, suppressed: false, settings: cloneDefaultSettings(), onOpenPatSettings: () => {},
})))
const listCalls = () => request.mock.calls.filter(([input]) => input.op === 'list' && !input.cacheOnly).length

describe('R31 W4 GitHub states', () => {
  it.each([['unreachable', 'error'], ['offline', 'offline']] as const)(
    'fills the reading pane when the list fails (%s) and reads the list again', async (problem, kind) => {
      list = { data: null, problem }
      await render()
      const failed = state(kind, reading())!
      expect(failed.textContent!.length).toBeGreaterThan(20)
      const before = listCalls()
      list = { data: [repo] }
      await dispatch('click', buttonByText('重试', failed))
      expect(listCalls()).toBe(before + 1)
      expect(state(kind)).toBeNull()
      expect(host.querySelector('[data-github-repo="Edition/Alpha"]')).not.toBeNull()
    })

  it('shows loading and empty in the reading pane, never a blank sheet', async () => {
    list = { data: [] }
    let finish!: () => void
    const gate = new Promise<void>((resolve) => { finish = resolve })
    const normal = request.getMockImplementation()!
    request.mockImplementation(async (input) => { if (input.op === 'list') await gate; return normal(input) })
    await render()
    expect(state('loading', reading())).not.toBeNull()
    await act(async () => { finish(); await gate })
    expect(state('empty', reading())!.textContent).toContain('没有匹配的仓库')
  })

  it('retries a failed README in place and opens the repository when it has none', async () => {
    readme = { data: null, problem: 'unreachable' }
    await render()
    const pane = required('[data-github-readme-state]', host)
    readme = { data: null, problem: 'readme-unavailable' }
    await dispatch('click', buttonByText('重试', state('error', pane)!))
    await dispatch('click', buttonByText('浏览器打开', state('empty', pane)!))
    expect(openUrl).toHaveBeenCalledWith('https://github.com/Edition/Alpha')
  })
})

describe('R31 W4 GitHub search form', () => {
  it('explains an empty search and a wrong Star count next to the field without searching', async () => {
    await render()
    const form = required('form', host)
    const calls = listCalls()
    await dispatch('submit', form)
    const keyword = required('input[aria-label="搜索 GitHub 仓库"]', host)
    expect(keyword.getAttribute('aria-invalid')).toBe('true')
    expect(required('[role="alert"]', form).textContent).toContain('关键词')
    await fill('最低 Star', '-5')
    await dispatch('submit', form)
    expect(required('input[aria-label="最低 Star"]', host).getAttribute('aria-invalid')).toBe('true')
    expect(listCalls()).toBe(calls)
    await fill('最低 Star', '100')
    await dispatch('submit', form)
    expect(form.querySelector('[role="alert"]')).toBeNull()
    expect(request.mock.calls.some(([input]) => input.op === 'list' && input.query.board === 'search' && input.query.minStars === 100)).toBe(true)
  })
})
