import { afterEach, describe, expect, it } from 'vitest'
import { MESSAGE_BUNDLES, translate, UI_LOCALES } from '@/i18n'
import { setRuntimeLocale } from '@/i18n/runtime'
import { buildOpmlDocument, parseOpmlUrls } from '@/lib/opml'

const zh = MESSAGE_BUNDLES['zh-CN'] as Record<string, string>
const ja = MESSAGE_BUNDLES['ja-JP'] as Record<string, string>

/** Walks the tags in order, so a translated or missing end tag cannot slip through a count. */
function unbalancedTag(xml: string): string | null {
  const open: string[] = []
  for (const [tag, slash, name, rest] of xml.matchAll(/<(\/?)([^\s>/?!]+)([^>]*)>/g)) {
    if (slash) { if (open.pop() !== name) return tag }
    else if (!rest.endsWith('/')) open.push(name)
  }
  return open.length ? open.join(' ') : null
}

describe('R31 W5 wording that other code depends on', () => {
  afterEach(() => setRuntimeLocale('zh-CN'))

  it.each(UI_LOCALES)('%s exports subscriptions as well-formed XML', (locale) => {
    setRuntimeLocale(locale)
    const preset = (id: string) => ({ id, label: id, url: `https://example.com/${id}.xml`, enabled: true })
    const xml = buildOpmlDocument({
      cnRssPresets: [preset('cn')] as never, globalRssPresets: [preset('global')] as never,
      customRssUrls: ['https://example.com/custom.xml'],
    })
    expect(unbalancedTag(xml.replace(/^<\?xml[^>]*>/, ''))).toBeNull()
    expect(parseOpmlUrls(xml)).toHaveLength(3)
  })

  it('names the model service first and the number of models second', () => {
    expect(translate('ja-JP', 'settings.modelsSyncedFrom', { name: 'Ollama', length: 3 })).toMatch(/^Ollama から.*3 件/)
  })

  it('keeps the glossary example usable: one entry per line, source term untouched', () => {
    expect(ja['settings.vllmTtftPricedInAlready'].split('\\n').join('\n').split('\n')).toEqual(['vLLM', 'TTFT', 'priced in=織り込み済み'])
  })

  it('keeps the spaces around sentence fragments that are joined to a number or a title', () => {
    const joined = ['pulse.openInBrowser', 'channels.markAsRead', 'channels.collect', 'settings.speedTest', 'settings.enableSubscription']
    for (const key of joined) expect(ja[key], key).toMatch(/[\s：]$/)
    for (const key of ['pulse.source', 'pulse.updates', 'pulse.strip', 'watchlist.unreadItems']) expect(ja[key], key).toMatch(/^\s/)
  })

  it('does not bring back literal translations of product terms', () => {
    const wrong = /ウェアハウス|倉庫|ワークベンチ|ホットスポット|ホットリスト|身体検査|ネイティブ Ollama|アウトライン>|濾材/
    const areas = Object.keys(ja).filter((key) => /^(pulse|channels|github|watchlist|settings|common)\./.test(key))
    expect(areas.length).toBeGreaterThan(1500)
    expect(areas.filter((key) => wrong.test(ja[key]))).toEqual([])
    expect(areas.filter((key) => zh[key] === undefined)).toEqual([])
  })
})
