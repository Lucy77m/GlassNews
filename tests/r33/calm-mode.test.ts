import { expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { installDom, makeCluster, mountDesktop } from '../r31/support/desktop-shell'

it('gates badges, category counts, header totals, wire metadata and reader heat only', async () => {
  const {sanitizeSettings} = await import('@/settings/sanitize-settings')
  expect(sanitizeSettings({}).reading.calmMode).toBe(false)
  expect(sanitizeSettings({reading:{calmMode:true}}).reading.calmMode).toBe(true)
  const source = (file:string) => readFileSync('src/'+file+'.tsx','utf8')
  for (const file of ['components/shell/SidebarNavigation','components/shell/CategoryNavList','views/pulse/LiveWireHeader','views/pulse/LiveWireRow','components/reader/ArticleReaderPane']) {
    expect(source(file)).toContain('calmMode')
  }
  expect(source('views/pulse/LiveWireRail')).toContain('LiveWireUnreadChip')
  expect(source('components/reader/ArticleReaderPane')).toContain('resumeIntent')
})

it('commits clusters while status is pending without listFeeds and runs the palette toggle', async () => {
  const {host} = installDom()
  const listFeeds = vi.fn(async () => [])
  const first = makeCluster('story','Fresh story',50)
  let resolve!: (rows: []) => void
  const pending = new Promise<[]>(done => { resolve = done })
  const statuses = vi.fn(() => pending)
  let show!: (items: typeof first[]) => void
  const initial = new Promise<typeof first[]>(done => { show = done })
  const desktop = await mountDesktop(host,{clusters:()=>[first],backend:{
    listClusters: () => initial, listFeeds, getSyncStatus: statuses,
  }})
  try {
    expect(statuses).toHaveBeenCalled()
    await desktop.run(() => show([first]))
    expect(desktop.workspace().effectiveClusters[0]?.id).toBe(first.id)
    await desktop.run(() => resolve([]))
    expect(listFeeds).not.toHaveBeenCalled()
    const {paletteActions} = await import('@/components/modals/paletteActions')
    const actions = paletteActions({clusters:[],onClose:vi.fn()} as never, (key:string)=>key,false,'Ctrl',[])
    const toggle = actions.find(a=>a.id==='action-calm')!
    await desktop.run(() => toggle.run())
    expect(desktop.store.getSettingsSnapshot().settings.reading.calmMode).toBe(true)
  } finally {
    await desktop.unmount()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

it('renders calm and normal navigation, feed and byline with identical reading controls', async () => {
  const {createElement:h} = await import('react')
  const {host} = installDom()
  const {act} = await import('react')
  const root = (await import('react-dom/client')).createRoot(host)
  async function render(node: import('react').ReactNode) {
    await act(async () => root.render(node))
    return host.innerHTML
  }
  try {
    const {cloneDefaultSettings} = await import('@/settings/constants')
    const {SidebarNavigation} = await import('@/components/shell/SidebarNavigation')
    const {LiveWireHeader} = await import('@/views/pulse/LiveWireHeader')
    const {LiveWireRow} = await import('@/views/pulse/LiveWireRow')
    const {ArticleReaderPane} = await import('@/components/reader/ArticleReaderPane')
    const {parseHTML} = await import('linkedom')
    const cluster = makeCluster('story','News',72)
    cluster.maxRankDelta = 17
    cluster.sources[0].consecutiveRuns = 912
    cluster.sources[0].heatRaw = '98989'
    const noop = () => {}
    for (const calmMode of [false,true]) {
      const settings = cloneDefaultSettings()
      settings.reading.calmMode = calmMode
      for (const collapsed of [false,true]) {
        const html = await render(h(SidebarNavigation,{view:'realtime',domainFilter:'all',domainCounts:{all:876,tech:876},
          onViewChange:noop,onDomainFilterChange:noop,navigation:settings.navigation,motionOff:true,onCreateTopic:noop,
          getTopicActions:()=>[],collapsed,isMac:false,onOpenCommandPalette:noop,settingsOpen:false,unreadWatchingCount:937,calmMode}))
        expect(html.includes(collapsed ? 'size-1.5 rounded-full' : '>937<')).toBe(!calmMode)
        if (!collapsed) expect(html.includes('>876<')).toBe(!calmMode)
      }
      const header = await render(h(LiveWireHeader,{calmMode,clusters:[cluster],selectedClusterId:'story',gapAvailable:false,
        sortMode:'heat',onSortChange:noop,children:'Unread filter'}))
      expect(header.includes('>1</span>')).toBe(!calmMode)
      expect(header).toContain('Unread filter')
      const row = await render(h(LiveWireRow,{cluster,index:0,settings,active:false,unread:87,read:true,onToggleWatch:noop,onSelectCluster:noop}))
      expect(row).toContain('gn-feed-row-read')
      const metadata = parseHTML(row).document.querySelector('[data-pulse-key-row] span[title]')!.getAttribute('title')!
      expect(metadata.startsWith('01')).toBe(!calmMode)
      for (const value of ['↑17','87','912']) expect(metadata.includes(value)).toBe(!calmMode)
      const source = cluster.sources[0]
      const pane = await render(h(ArticleReaderPane,{settings,source,isSaved:false,onToggleSave:noop,
        topicMetrics:{heatIndex:72,sourceUrls:[source.url]}}))
      for (const value of ['72/100','98989']) expect(pane.includes(value)).toBe(!calmMode)
    }
    } finally {
    await act(async () => root.unmount())
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})
