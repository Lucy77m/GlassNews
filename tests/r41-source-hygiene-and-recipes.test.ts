import { expect, it } from 'vitest'
import { canonicalizeArticleUrl } from '../electron/backend/source-canonical'
import { cleanBatch, resolvePaywallHint, resolveSourceContentProfile } from '../electron/backend/source-hygiene'
import { parseFeedXml } from '../electron/backend/feed-parser'
import { extractBest } from '../electron/backend/article-recipes'
import { readFileSync } from 'node:fs'

it('preserves business keys while dropping tracking and duplicate rows', () => {
  const url = 'https://M.DONGQIUDI.com:443/a///?utm_X=x&id=5&v=2&ref=1&p=3&q=a%20b&geo=GB#x'
  const clean = 'https://www.dongqiudi.com/a?id=5&v=2&p=3&q=a%20b&geo=GB'
  expect(canonicalizeArticleUrl(url)).toBe(clean)
  expect(cleanBatch(['【推广】产品招商','！！','腾讯新闻：降准落地','重复消息'].map((title,i) => ({ title, url: i === 3 ? clean : url })), 'qqnews')).toEqual([{ title: '降准落地', url: clean }])
  expect(resolvePaywallHint('news.ft.com')).toBe('hard')
  expect(resolvePaywallHint('notft.com')).toBe('free')
  expect(resolvePaywallHint('wired.com')).toBe('metered')
  expect(resolveSourceContentProfile('tieba')).toBe('hotboard')
})

it('uses public publisher links and regional fallback for trends', () => {
  const item = '<item><title>World news</title><link>https://trends.google.com/trending</link>'
  const news = '<ht:news_item><ht:news_item_url>https://example.org/a</ht:news_item_url><ht:news_item_title>Report</ht:news_item_title><ht:news_item_source>Daily</ht:news_item_source></ht:news_item>'
  const rows = parseFeedXml(item + news + '</item>' + item + '</item>', { geo: 'JP' })
  expect(rows[0]).toMatchObject({ url: 'https://example.org/a', excerpt: 'Daily · Report' })
  expect(rows[1].url).toContain('geo=JP&q=World+news')
})

it('extracts a QQ article body with the site recipe', () => {
  const html = readFileSync('tests/fixtures/r33-extraction/story.html','utf8').replace('class="post-content"', 'id="ArticleContent"')
  expect(extractBest(html,'https://news.qq.com/a','').best?.contentSource).toBe('site_recipe')
})
