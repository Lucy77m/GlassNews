// node scripts/qa/readme-shots.mjs [--page=realtime,topic] [--out=docs/assets]
// 用 out/ 里的构建打开一个断网的真实窗口，写入虚构演示数据，按 1440×900 拍 README 截图。
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
const hook = registerHooks({
  resolve(name, context, next) {
    const bare = /^\.\.?\//.test(name) && !/\.[a-z]+$/.test(name) && context.parentURL?.endsWith('.ts')
    return next(bare ? name + '.ts' : name, context)
  },
})
const { withR39Window, applyR39Settings } = await import('../../e2e/helpers/r39-dense-fixture.ts')
const { fixtureTranslationKey, openR30View } = await import('../../e2e/helpers/r30-windows-fixture.ts')
const demo = await import('./readme-demo-data.ts')
const { GLOBAL_ADAPTER_CATALOG } = await import('../../src/contracts/adapter-catalog.ts')
const { DEFAULT_GLOBAL_RSS_PRESETS } = await import('../../src/contracts/rss-catalog.ts')
hook.deregister()

const option = (name, fallback) => process.argv.find((arg) => arg.startsWith('--' + name + '='))?.split('=')[1] ?? fallback
const out = option('out', 'docs/assets')
mkdirSync(out, { recursive: true })
const now = Date.now()
const at = (minutes = 0) => new Date(now - minutes * 60_000).toISOString()
const topics = demo.readmeDemoTopics(now)
const english = topics[demo.DEMO_ENGLISH_INDEX].sources[0]
const lead = topics[0]

function seedPages(profile) {
  const db = new DatabaseSync(join(profile, 'glassnews.db'))
  db.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON; BEGIN IMMEDIATE')
  const cache = db.prepare(`INSERT OR REPLACE INTO article_cache
    (url_hash,url,title,byline,site_name,published_at,blocks_json,plain_text,excerpt,status,content_source,error_message,fetched_at)
    VALUES (?,?,?,?,?,?,?,?,?,'ok','readability',NULL,?)`)
  const article = (source, byline, site, texts) => cache.run(createHash('sha256').update(source.url).digest('hex').slice(0, 24), source.url,
    source.title, byline, site, source.published, JSON.stringify(texts.map((text) => ({ type: 'paragraph', text }))), texts.join('\n'), source.excerpt, at())
  article(lead.sources[0], '演示记者', '演示数据', demo.DEMO_ZH_ARTICLE)
  article(english, 'Demo writer', 'Demo data', demo.DEMO_EN_ARTICLE.map(([text]) => text))

  // 未出现在演示话题里的海外信源也写成“已同步”，否则侧栏会显示部分可用。
  const adapter = db.prepare(`INSERT OR IGNORE INTO source_adapters_state
    (adapter_id,enabled,network_tier,last_synced_at,last_success_at,last_error,consecutive_failures,item_count) VALUES (?,1,'global',?,?,NULL,0,0)`)
  for (const { id } of GLOBAL_ADAPTER_CATALOG) adapter.run(id, at(3), at(3))
  const feed = db.prepare('INSERT INTO feeds (id,url,title,last_synced_at,last_success_at) SELECT ?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM feeds WHERE url = ?)')
  for (const { url, label } of DEFAULT_GLOBAL_RSS_PRESETS.filter((item) => item.enabled)) feed.run('demo-' + createHash('sha256').update(url).digest('hex').slice(0, 12), url, label, at(3), at(3), url)

  const highlight = db.prepare(`INSERT INTO article_highlights (id,article_url,normalized_url,article_title,platform,source_label,block_index,
    start_offset,end_offset,quote_text,prefix_text,suffix_text,color,category,note,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,'','',?,'key',?,?,?)`)
  const mark = (id, source, blocks, index, quote, color, note) => {
    const start = blocks[index].indexOf(quote)
    if (start < 0) throw Error('Quote is not in the article: ' + quote)
    highlight.run(id, source.url, source.url, source.title, source.channel.platform, source.channel.label, index, start, start + quote.length, quote, color, note, at(30), at(30))
  }
  const en = demo.DEMO_EN_ARTICLE.map(([text]) => text)
  mark('demo-mark-1', english, en, 0, 'a catalog that could still be opened after the machine was gone', 'amber', '可以用在选题开头：先问十年后还能不能打开。')
  mark('demo-mark-2', english, en, 2, 'it has never had to convert the catalog itself', 'emerald', '')
  mark('demo-mark-3', lead.sources[0], demo.DEMO_ZH_ARTICLE, 1, '首周夜间到馆3.6万人次，平均每馆每晚约430人', 'amber', '和腾讯新闻的接驳线数据放在一起看。')

  const dossier = db.prepare('INSERT INTO topic_dossiers (id,title,angle_note,target_platform,status,tags_json,draft_markdown,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
  dossier.run('demo-dossier-1', '深夜的公共空间：谁在用，谁来付费', '从一座通宵图书馆写起，对照地铁、便民食堂和自习室的夜间使用情况。先讲人，再讲成本。', 'wechat', 'researching',
    JSON.stringify(['城市', '公共服务']), '', at(2880), at(12))
  dossier.run('demo-dossier-2', '离线语音模型能不能用来整理采访', '对比三种方言录音，记录校对时间。', 'research', 'drafting', JSON.stringify(['AI', '工具']), '', at(4320), at(190))
  dossier.run('demo-dossier-3', '普通文本为什么活得最久', '目录、笔记和菜谱三个例子。', 'bilibili', 'inbox', JSON.stringify(['长期保存']), '', at(5760), at(1500))
  const item = db.prepare('INSERT INTO dossier_items (id,dossier_id,item_kind,entity_id,title,url,excerpt,user_note,sort_order,added_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
  const items = [
    ['topic', lead.id, lead.headline, null, lead.summary, '主线。七家来源里，只有两家提到了成本。'],
    ['highlight', 'demo-mark-3', lead.sources[0].title, lead.sources[0].url, '首周夜间到馆3.6万人次，平均每馆每晚约430人', '核对统计口径：是人次，不是人数。'],
    ['topic', topics[11].id, topics[11].headline, null, topics[11].summary, '夜间交通可以作为第二个场景。'],
    ['note', 'demo-note-1', '待联系：夜班馆员、接驳线司机、常来的备考学生', null, '每人准备三个问题，先问为什么是晚上来。', ''],
  ]
  items.forEach(([kind, entity, title, url, excerpt, note], order) => item.run('demo-item-' + order, 'demo-dossier-1', kind, entity, title, url, excerpt, note, order, at(600 - order)))
  item.run('demo-item-a', 'demo-dossier-2', 'topic', topics[1].id, topics[1].headline, null, topics[1].summary, '', 0, at(190))
  item.run('demo-item-b', 'demo-dossier-3', 'highlight', 'demo-mark-1', english.title, english.url, demo.DEMO_EN_ARTICLE[0][0], '', 0, at(1500))

  const cohorts = [['students', '备考与学习人群', 34, 0.46, '希望长期保留，关心座位和插座'], ['workers', '夜班与通勤人群', 27, 0.31, '最在意接驳班次能不能对上下班时间'],
    ['neighbors', '周边居民', 22, 0.04, '支持开放，担心夜间噪声和停车'], ['taxpayers', '关注成本的市民', 17, -0.22, '等待试行结束后公开电费和人员支出']]
  const drift = [0, 0.03, 0.07, 0.02, 0.09]
  const anchors = [0, 12, 24, 48, 72]
  const variables = [['费用提前公开', '减少对成本的猜测'], ['接驳线再加2条', '老城区读者更容易到馆'], ['连续降温', '夜间到馆人数可能上升']]
    .map(([label, impactSummary], index) => ({ id: 'demo-variable-' + index, label, impactSummary, isPreset: true, active: false }))
  const doc = {
    seed: {
      cohorts: cohorts.map(([id, name, sharePercent, avgSentiment, dominantNarrative]) => ({ id, name, regionFocus: 'cn', sharePercent, avgSentiment, dominantNarrative })),
      variables, anchorSummary: '七家来源对开放本身多为正面，分歧集中在成本和交通。', anchorPolarization: 28,
      bilingual: { hasBoth: false, cnAvg: 0.21, enAvg: 0, gapScore: 0 },
    },
    anchors,
    timeline: anchors.map((stepHour, step) => ({
      stepHour,
      cohorts: cohorts.map(([id, name, sharePercent, avgSentiment, dominantNarrative], index) => ({
        id, name, regionFocus: 'cn', sharePercent, dominantNarrative, x: 20 + index * 20, y: 30 + index * 10,
        avgSentiment: Number((avgSentiment + drift[step] * (index === 3 ? -1 : 1)).toFixed(2)),
      })),
      syntheticPosts: [],
    })),
    steps: anchors.map((stepHour, step) => ({ stepHour, polarization: 28 + step * 2, maxDivergence: '是否值得长期投入', summary: '讨论从“值不值得开”转向“怎样开得久”。' })),
    brief: '未来三天，讨论重点可能从新鲜感转向成本和交通。若费用提前公开，关注成本的群体态度会更早缓和。',
    predictions: [{ claim: '72小时内会有来源追问夜间运营成本', checkCriteria: '至少两家来源的标题或导语提到费用', confidence: '中' }],
  }
  db.prepare(`INSERT INTO swarm_runs (id,topic_id,provider_id,provider_kind,model,status,depth,shock_hour,token_budget,tokens_used,usage_estimated,started_at,completed_at,duration_ms,payload_json)
    VALUES ('demo-swarm',?,'demo','ollama','演示记录','completed','standard',0,16000,9840,0,?,?,48000,?)`).run(lead.id, at(20), at(19), JSON.stringify(doc))

  for (const table of ['github_list_cache', 'github_readme_cache', 'github_releases_cache']) db.exec('DELETE FROM ' + table)
  const list = db.prepare("INSERT INTO github_list_cache (key,payload,fetched_at,source) VALUES (?,?,?,'live')")
  for (const period of ['daily', 'weekly', 'monthly']) list.run(JSON.stringify(['trending', period, '']), JSON.stringify(demo.DEMO_REPOS), now)
  for (const repo of demo.DEMO_REPOS) list.run('metadata:' + repo.name, JSON.stringify(repo), now)
  const [first] = demo.DEMO_REPOS
  db.prepare("INSERT INTO github_readme_cache (key,payload,fetched_at,source) VALUES (?,?,?,'live')").run(first.name, JSON.stringify({ source: 'README.md', blocks: demo.DEMO_README }), now)
  const releases = ['v3.0.0', 'v2.9.1'].map((title, index) => ({ id: String(index), title, url: 'https://glassnews-demo.test/releases/' + index, date: at(1440 * (index * 20 + 1)), notes: '演示版本说明。' }))
  db.prepare("INSERT INTO github_releases_cache (key,payload,fetched_at,source) VALUES (?,?,?,'live')").run(first.name, JSON.stringify(releases), now)
  db.exec('COMMIT')
  db.close()

  const pairs = [[english.title, demo.DEMO_EN_TITLE], [english.excerpt, '一座港口小镇把馆藏目录存成纯文本。三十年后，每条记录依然能打开。'], ...demo.DEMO_EN_ARTICLE]
  const entries = Object.fromEntries(pairs.map(([sourceText, translatedText]) => {
    const cacheKey = fixtureTranslationKey(sourceText)
    return [cacheKey, { cacheKey, sourceText, translatedText, detectedLang: 'en', targetLang: 'zh-CN', style: 'editorial', engineLabel: '免费直译', engineTier: 'free', origin: 'live', createdAt: at(), lastAccessedAt: at() }]
  }))
  writeFileSync(join(profile, 'translations.json'), JSON.stringify({ version: 1, labelVersion: 2, updatedAt: at(), entries }), 'utf8')
}

await withR39Window({ topics: demo.readmeDemoTopics, networkMode: 'global' }, async (fixture) => {
  const { page } = fixture
  page.setDefaultTimeout(6000)
  seedPages(fixture.profile)
  const library = async (index) => {
    await openR30View(fixture, 'watchlist')
    await page.locator('[role=tablist][aria-orientation=vertical]').getByRole('tab').nth(index).click()
  }
  const openTopic = async (index) => {
    await page.locator(`[data-pulse-key-row="${demo.demoTopicId(index)}"]`).scrollIntoViewIfNeeded()
    await page.locator(`[data-pulse-key-row="${demo.demoTopicId(index)}"]`).click()
  }
  const read = async (index) => {
    await openTopic(index)
    const source = page.locator(`button[data-report-source-id="${topics[index].sources[0].id}"]`).first()
    if (await source.isVisible().catch(() => false)) await source.click()
    await page.locator('[data-reader-body]').waitFor()
  }
  const actions = {
    realtime: () => page.locator('[data-front-page-lead]').waitFor(),
    async topic() { await openTopic(0); await page.locator('#topic-spread-timeline').waitFor() },
    async reader() { await read(demo.DEMO_ENGLISH_INDEX) },
    async channels() { await openR30View(fixture, 'channels'); await page.locator('article ol li').first().waitFor() },
    async charcoal() { await read(0) },
    async github() { await openR30View(fixture, 'github'); await page.locator('.gn-github-repo').first().click(); await page.getByText('为什么再做一个笔记软件').waitFor() },
    async workbench() {
      await library(3)
      await page.locator('[data-watch-segments]').getByRole('radio').nth(1).click()
      await page.getByText('深夜的公共空间').first().click()
    },
    async swarm() {
      await openR30View(fixture, 'ai_desk')
      await page.locator('[role=tablist][aria-orientation=vertical]').getByRole('tab').nth(1).click()
      await page.getByText('备考与学习人群').first().waitFor()
    },
  }
  let paper = 'studio-white'
  for (const key of option('page', Object.keys(actions).join(',')).split(',')) {
    const path = `${out}/screenshot-${key}.png`
    try {
      await page.reload({ waitUntil: 'domcontentloaded' })
      await openR30View(fixture, 'realtime')
      const next = key === 'charcoal' ? 'charcoal-ink' : 'studio-white'
      if (next !== paper) await applyR39Settings(fixture, { appearance: { paperTheme: paper = next } })
      await actions[key]()
      await page.mouse.move(2, 2)
      await page.waitForTimeout(700)
      await page.screenshot({ path })
      console.log(path, JSON.stringify(await page.evaluate(() => ({
        size: [innerWidth, innerHeight], status: document.querySelector('aside [aria-label*="信源"]')?.textContent, overflow: document.documentElement.scrollWidth - innerWidth, glass: document.querySelectorAll('[data-glass-host]').length,
      }))))
    } catch (error) {
      await page.screenshot({ path: path.replace('.png', '-failed.png') })
      console.log('FAILED', path, String(error).split('\n')[0])
      process.exitCode = 1
    }
  }
})
