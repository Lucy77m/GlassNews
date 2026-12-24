import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TopicCluster } from '@/contracts/glassnews'
import { dispatch, installDom, makeCluster, mountDesktop, required } from './support/desktop-shell'

vi.mock('@/components/liquid-glass/controls/glass/useGlassCanvas', () => ({
  useGlassCanvas: () => ({ canvasRef: null, invalidate: () => {}, stats: () => ({}) }),
}))

const model = makeCluster('topic-model', '国产模型研究进展', 99, 'tech')
const phone = makeCluster('topic-phone', '新款手机续航实测', 80, 'tech')
const market = makeCluster('topic-market', '央行公布季度数据', 70, 'finance')
const outside = makeCluster('topic-outside', '尚未载入列表的旧话题', 5, 'tech')

let host: HTMLElement
let clusters: TopicCluster[]
let desktop: Awaited<ReturnType<typeof mountDesktop>>

const backToOverview = () => Array.from(host.querySelectorAll('button')).find((node) => node.textContent?.includes('返回头版概览'))
const onOverview = () => backToOverview() === undefined && host.querySelector('[data-pulse-key-main]') !== null
const row = (title: string) => Array.from(host.querySelectorAll('[data-editorial-trigger="hotspot"]'))
  .find((node) => node.textContent?.includes(title))

beforeEach(async () => {
  host = installDom().host
  vi.useFakeTimers()
  clusters = [model, phone, market]
  desktop = await mountDesktop(host, {
    clusters: () => clusters,
    settings: (seed) => { seed.reading.frontPageDefault = 'overview'; seed.reading.defaultDomain = 'all' },
    backend: {
      getTopicDetail: async (id) => (id === outside.id ? { cluster: outside, sources: outside.sources } as never : null),
    },
  })
  expect(onOverview()).toBe(true)
  expect(desktop.workspace().activeCluster?.id).toBe(model.id)
})

afterEach(async () => {
  await desktop.unmount()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('R31 W1 front page stays put until the reader opens a topic', () => {
  it('stays on the front page when the category changes the selected topic', async () => {
    await desktop.run((workspace) => workspace.handleDomainSelect('finance'))
    expect(desktop.workspace().activeCluster?.id).toBe(market.id)
    expect(onOverview()).toBe(true)
  })

  it('stays on the front page when a filter hides the selected topic', async () => {
    await desktop.run(() => desktop.store.updateSettings((previous) => ({
      ...previous, sources: { ...previous.sources, mutedKeywords: ['国产模型'] },
    })))
    expect(desktop.workspace().activeCluster?.id).toBe(phone.id)
    expect(onOverview()).toBe(true)
  })

  it('stays on the front page when a refresh removes the selected topic', async () => {
    clusters = [phone, market]
    await desktop.run((workspace) => workspace.refreshBackendState())
    expect(desktop.workspace().activeCluster?.id).toBe(phone.id)
    expect(onOverview()).toBe(true)
  })

  it('still opens reading from an explicit click', async () => {
    await dispatch('click', row(phone.headline)!)
    expect(onOverview()).toBe(false)
    expect(desktop.workspace().activeCluster?.id).toBe(phone.id)
  })

  it('opens the exact topic from a shared jump, including one outside the loaded list', async () => {
    const { openRealtimeTopic } = await import('@/app/open-topic')
    await desktop.run((workspace) => openRealtimeTopic(workspace, phone.id))
    expect(onOverview()).toBe(false)
    expect(desktop.workspace().activeCluster?.id).toBe(phone.id)

    await dispatch('click', backToOverview()!)
    expect(onOverview()).toBe(true)
    await desktop.run((workspace) => openRealtimeTopic(workspace, outside.id))
    expect(desktop.workspace().activeCluster?.id).toBe(outside.id)
    expect(onOverview()).toBe(false)
  })

  it('reports a cleared topic instead of opening a different one', async () => {
    const { openRealtimeTopic } = await import('@/app/open-topic')
    await desktop.run((workspace) => openRealtimeTopic(workspace, 'topic-that-was-cleared'))
    expect(desktop.workspace().activeCluster?.id).toBe(model.id)
    expect(onOverview()).toBe(true)
    expect(host.textContent).toContain('专题已被清理')
  })

  it('shows an unavailable drawer rather than another topic', async () => {
    await desktop.run((workspace) => workspace.setDrawer({ kind: 'contrast', clusterId: 'topic-that-was-cleared' }))
    const dialog = required('[data-topic-unavailable]')
    expect(dialog.textContent).toContain('话题不可用')
    expect(dialog.textContent).not.toContain(model.headline)
    await dispatch('click', required('button', dialog))
    await act(() => vi.advanceTimersByTimeAsync(400))
    expect(host.querySelector('[data-topic-unavailable]')).toBeNull()
  })
})
