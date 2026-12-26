import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { sanitizeSettings } from '../../src/settings/sanitize-settings'
const fixture = (name: string) => readFileSync('tests/fixtures/r33-extraction/' + name + '.html','utf8')
const url = 'https://blog.cloudflare.com/news'
it('rejects invalid rules', () => {
  const customSiteSelectors = { '127.0.0.1': 'p', 'a.cn': 'a[', 'b.cn': 'javascript:x', 'c.cn': '.post-content' }
  expect(sanitizeSettings({ reading: { customSiteSelectors } }).reading.customSiteSelectors).toEqual({'c.cn': '.post-content'})
})
it('scores clean bodies and falls back on a missed selector', async () => {
  const { extractBest } = await import('../../electron/backend/article-recipes')
  const result = extractBest(fixture('story'), url, '', '.missing')
  expect(result.missed).toBe(true)
  expect(result.best?.plainText).not.toMatch(/Privacy|noise/)
  expect(JSON.stringify(result.best?.blocks)).toContain('main.jpg')
  expect(JSON.stringify(result.best?.blocks)).toContain('backup.jpg')
  expect(extractBest(fixture('story'),url,'','.post-content').best?.contentSource).toBe('custom_selector')
  expect(extractBest(fixture('state'),url,'').best?.contentSource).toBe('state_json')
  expect(extractBest('<p>Accept all cookies ' + 'privacy '.repeat(16) + '</p>',url,'').best).toBeUndefined()
})
it('keeps retry and external actions available and uses stacked focus', () => {
  const content = readFileSync('src/components/reader/ArticleReaderContent.tsx','utf8')
  for (const action of ['handleForceRefresh','openExternalUrl','switchToMode','!needsLogin']) expect(content).toContain(action)
  expect(readFileSync('src/components/reader/SiteSelectorModal.tsx','utf8')).toContain('useDialogFocus')
})

it('handles Chinese recipes, safe image attributes and strict JSON', async () => {
  const { extractBest } = await import('../../electron/backend/article-recipes')
  const story = fixture('story').replace('class="post-content"', 'id="paragraph"')
  for (const key of ['data-src','data-original','data-lazy-src','data-echo','data-srcset']) {
    const result = extractBest(story.replace('data-actualsrc', key), 'https://www.ithome.com/news', '')
    expect(result.best?.contentSource).toBe('site_recipe')
    expect(JSON.stringify(result.best)).toContain('main.jpg')
  }
  expect(JSON.stringify(extractBest(story.replace('/main.jpg','http://127.0.0.1/a'),url,''))).not.toContain('127.0.0.1')
  for (const name of ['__NUXT__','__data']) {
    const html = fixture('state').replace('__INITIAL_STATE__',name)
    expect(extractBest(html,url,'').best?.contentSource).toBe('state_json')
    expect(extractBest(html.replace('</script>', ';run()</script>'),url,'').best).toBeUndefined()
  }
})

it('caps the site map and rejects oversize and control characters', () => {
  const customSiteSelectors = Object.fromEntries(Array.from({length: 110}, (_,i) => ['a'+i+'.com','.content']))
  Object.assign(customSiteSelectors, {'a0.com':'a'.repeat(257),'a1.com':'p\n','a2.com':'a >','a3.com':'div:has(*)'})
  const rules = sanitizeSettings({reading:{customSiteSelectors}}).reading.customSiteSelectors!
  expect(Object.keys(rules)).toHaveLength(100)
  expect(Object.keys(rules)[0]).toBe('a4.com')
})

it('renders failure actions and returns focus after dismissing the selector', async () => {
  const { act, createElement: h } = await import('react')
  const { vi } = await import('vitest')
  const { installDom, makeSource } = await import('../r31/support/desktop-shell')
  const { host } = installDom()
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => { fn(); return 1 })
  const root = (await import('react-dom/client')).createRoot(host)
  try {
    const { ArticleReaderContent } = await import('@/components/reader/ArticleReaderContent')
    const { SiteSelectorModal } = await import('@/components/reader/SiteSelectorModal')
    const { saveSiteRule } = await import('@/components/reader/site-selector-rule')
    const { topDialog } = await import('@/lib/layer-stack')
    const retry = vi.fn(), switchToMode = vi.fn(), configureSite = vi.fn()
    const model = { activeSource: makeSource('test','Article'), hasValidExternalUrl: true,
      handleForceRefresh: retry, switchToMode, configureSite }
    const card = h(ArticleReaderContent, { key: 1, model: model as never })
    await act(async () => root.render(card))
    const buttons = host.querySelectorAll('button')
    expect(buttons).toHaveLength(4)
    buttons[0].click()
    buttons[1].click()
    buttons[3].focus()
    buttons[3].click()
    expect(switchToMode).toHaveBeenCalledWith('web')
    expect(retry).toHaveBeenCalledOnce()
    expect(configureSite).toHaveBeenCalledOnce()
    const { getSettingsSnapshot } = await import('@/settings/store')
    await act(async () => saveSiteRule('news.com','.article'))
    expect(getSettingsSnapshot().settings.reading.customSiteSelectors?.['news.com']).toBe('.article')
    await act(async () => saveSiteRule('news.com',''))
    expect(getSettingsSnapshot().settings.reading.customSiteSelectors?.['news.com']).toBeUndefined()
    const close = vi.fn()
    const modal = h(SiteSelectorModal, {key: 2, host:'news.com',initial:'[',full:false,onClose:close,onSave:vi.fn()})
    await act(async () => root.render([card,modal]))
    const dialog = document.querySelector('dialog, [role=dialog]')!
    expect(dialog.querySelector('input')?.getAttribute('aria-invalid')).toBe('true')
    topDialog()?.close()
    expect(close).toHaveBeenCalledOnce()
    await act(async () => root.render(card))
    expect(document.activeElement).toBe(buttons[3])
    await act(async () => root.render(h(ArticleReaderContent, {model:{...model,doc:{status:'login_wall'}} as never})))
    expect(host.querySelectorAll('button')).toHaveLength(3)
  } finally {
    await act(async () => root.unmount())
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})
