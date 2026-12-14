// pnpm exec jiti scripts/probe-r5-sources-v2.ts (Node 24, default network)
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { Readability } from '@mozilla/readability'
import { parseHTML } from 'linkedom'
import { redditAdapter } from '../electron/backend/sources/global/reddit'
import { DEFAULT_BROWSER_UA } from '../electron/backend/net-client'
import { listRegisteredAdapters } from '../electron/backend/sources/registry'
import { parseFeedXml } from '../electron/backend/feed-parser'

const rows = `en|music|Pitchfork|https://pitchfork.com/feed/feed-news/rss
en|music|Rolling Stone|https://www.rollingstone.com/music/music-news/feed/
en|music|Billboard|https://www.billboard.com/feed/
en|music|Complex|https://www.complex.com/feeds/channels/all.xml
en|music|HipHopDX|https://hiphopdx.com/rss/news.xml
en|music|XXL|https://www.xxlmag.com/feed/
en|music|NME|https://www.nme.com/feed
en|music|Stereogum|https://www.stereogum.com/feed/
en|music|Consequence|https://consequence.net/feed/
en|film|TMZ|https://www.tmz.com/rss.xml
en|film|Variety|https://variety.com/feed/
en|film|THR|https://www.hollywoodreporter.com/feed/
en|film|Deadline|https://deadline.com/feed/
en|film|Vulture|https://feeds.feedburner.com/nymag/vulture
en|game|IGN|https://feeds.feedburner.com/ign/all
en|game|Polygon|https://www.polygon.com/rss/index.xml
en|game|Kotaku|https://kotaku.com/rss
en|game|Eurogamer|https://www.eurogamer.net/feed
en|game|ANN|https://www.animenewsnetwork.com/all/rss.xml?ann-edition=us
en|sports|ESPN|https://www.espn.com/espn/rss/news
en|sports|BBC Sport|https://feeds.bbci.co.uk/sport/rss.xml
en|sports|CBS Sports|https://www.cbssports.com/rss/headlines/
en|sports|NBC Sports|https://www.nbcsports.com/rss
en|sports|Sports Illustrated|https://www.si.com/rss/si_topstories.rss
en|sports|BBC Football|https://feeds.bbci.co.uk/sport/football/rss.xml
en|sports|ESPN NBA|https://www.espn.com/espn/rss/nba/news
en|sports|The Independent Sport|https://www.independent.co.uk/sport/rss
en|sports|Guardian Sport|https://www.theguardian.com/sport/rss
en|sports|Sky Sports|https://www.skysports.com/rss/12040
en|sports|Yahoo Sports|https://sports.yahoo.com/rss/
cn|culture|触乐|https://www.chuapp.com/feed
en|finance|MarketWatch|https://feeds.content.dowjones.io/public/rss/mw_topstories
en|finance|Yahoo Finance|https://finance.yahoo.com/news/rssindex
en|finance|WSJ Markets|https://feeds.content.dowjones.io/public/rss/RSSMarketsMain
en|finance|FT|https://www.ft.com/rss/home
en|finance|CoinDesk|https://www.coindesk.com/arc/outboundfeeds/rss/
en|finance|Nikkei Asia|https://asia.nikkei.com/rss/feed/nar
en|society|Guardian World|https://www.theguardian.com/world/rss
en|society|Al Jazeera|https://www.aljazeera.com/xml/rss/all.xml
en|society|NYT World|https://rss.nytimes.com/services/xml/rss/nyt/World.xml
en|society|DW World|https://rss.dw.com/rdf/rss-en-world
en|society|France 24|https://www.france24.com/en/rss
en|society|ABC International|https://abcnews.go.com/abcnews/internationalheadlines
en|hot|Google Trends US|https://trends.google.com/trending/rss?geo=US
cn|sports|中新网体育|https://www.chinanews.com.cn/rss/sports.xml
cn|sports|新浪体育|https://rss.sina.com.cn/sports/roll/focus.xml
cn|sports|网易体育|https://c.m.163.com/nc/article/list/T1348649079062/0-20.html
cn|sports|腾讯体育|https://sports.qq.com/rss/sports.xml
cn|sports|懂球帝|https://api.dongqiudi.com/app/tabs/android/1.json
cn|sports|直播吧|https://news.zhibo8.com/nba/json/2026-12-14.htm
cn|culture|网易娱乐|https://c.m.163.com/nc/article/list/T1348648517839/0-20.html
cn|culture|中新网文娱|https://www.chinanews.com.cn/rss/ent.xml
cn|culture|游民星空|https://www.gamersky.com/rss/news.xml
cn|culture|3DM|https://www.3dmgame.com/rss.xml
en|hot|Google Trends UK|https://trends.google.com/trending/rss?geo=GB
en|hot|Google Trends JP|https://trends.google.com/trending/rss?geo=JP
en|hot|Google Trends Global|https://trends.google.com/trending/rss
en|hot|BBC Top|https://feeds.bbci.co.uk/news/rss.xml
en|hot|Google News US|https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en
en|culture|Reddit Culture|https://www.reddit.com/r/popculturechat+hiphopheads+Music+movies+entertainment/hot.rss?limit=25
en|sports|Reddit Sports|https://www.reddit.com/r/nba+soccer/hot.rss?limit=25`.split('\n').map(line => line.split('|'))
const defaults = readFileSync('src/settings/defaults.ts','utf8')
for (const [, label,url,cat] of defaults.matchAll(/label: '([^']+)',\s+url: '(https:[^']+)',\s+category: '(\w+)'/g)) {
  if (!rows.some(r => r[3] === url)) rows.push([defaults.indexOf(url)<defaults.indexOf('export const DEFAULT_GLOBAL_RSS')?'cn':'en',cat,label,url])
}
const adapters = [...listRegisteredAdapters(), redditAdapter]
const supplement = process.argv.includes('--sports-recheck')
if (supplement) {
  const sports = rows.filter(r => ['CBS Sports','NBC Sports','Sports Illustrated','BBC Football','ESPN NBA','The Independent Sport'].includes(r[2]))
  rows.splice(0, rows.length, ...sports)
}
if (!supplement) for (const a of adapters) rows.push([a.region,a.defaultCategory,a.label,a.id])

async function sample([,,,url]: string[]) {
  const start = Date.now()
  const signal = AbortSignal.timeout(8000)
  let status = 0
  let denied = false
  const request: typeof fetch = async (input,init) => {
    const r = await fetch(input,{...init,signal})
    status = r.status
    denied ||= [401,403].includes(status)
    return r
  }
  try {
    const adapter = adapters.find(a => a.id === url)
    const entries = adapter ? await adapter.fetchItems({fetchImpl:request,retries:0,timeoutMs:8000}) : await (async () => {
      const res = await request(url, {headers: {'User-Agent': DEFAULT_BROWSER_UA}})
      if (!res.ok) throw Error('HTTP '+status)
      const body = new TextDecoder(/gb[k2]/i.test(res.headers.get('content-type')||'')?'gbk':'utf8').decode(await res.arrayBuffer())
      if (body.trim().startsWith('{')) {
        const data = JSON.parse(body)
        const list = data.articles ?? data[url.split('/').at(-2)!] ?? []
        return list.map((r:any)=>({title:r.title,url:r.share??r.url??r.url_3w,excerpt:r.description??r.digest,publishedAt:r.published_at??r.ptime}))
      }
      return parseFeedXml(body)
    })()
    const valid = entries.filter((e:any)=>e.title?.trim() && /^https?:\/\//.test(e.url))
    const ms = Date.now()-start
    const latest = valid.map((e:any)=>Date.parse(e.publishedAt)).filter(Number.isFinite).sort((a:number,b:number)=>b-a)[0]
    const first = valid[0]
    let readable = 0
    if(first) try {
      const r = await fetch(first.url,{signal})
      if (r.ok) readable = new Readability(parseHTML(await r.text()).document).parse()?.textContent?.length ?? 0
    } catch {}
    return {ms,status,denied,count:valid.length,latest:latest?new Date(latest).toISOString():null,summary:first?.excerpt?.length??0,readable,title:first?.title}
  } catch(e) {
    return {ms:Date.now()-start,status,denied,count:0,error:String(e).slice(0,120)}
  }
}

async function run(){
  const results = rows.map(([region,group,name,url])=>({region,group,name,url,samples:[] as Awaited<ReturnType<typeof sample>>[]}))
  for(let round=1;round<=3;round++){
    let i=0
    await Promise.all(Array.from({length:10},async()=>{
      while(i<rows.length){
        const n=i++
        results[n].samples.push(await sample(rows[n]))
      }
    }))
    console.log('Round',round)
  }
  const report = results.map(r=>{
    const ok=r.samples.filter(s=>s.count>0 && s.ms<=8000 && s.status>=200 && s.status<300)
    return {...r,pass:ok.length>=2 && !r.samples.some(s=>s.denied)}
  })
  mkdirSync('artifacts',{recursive:true})
  const file='artifacts/r5-sources-v2-probe'
  if (supplement) {
    const prior = JSON.parse(readFileSync(file+'.json','utf8'))
    report.unshift(...prior.filter((p:any)=>!report.some(r=>r.name===p.name)))
  }
  // A desktop denial vetoes a successful Node-only probe.
  for (const row of report) {
    if (['Sky Sports','France 24'].includes(row.name)) Object.assign(row, {pass:false, desktopStatus:403})
  }
  writeFileSync(file+'.json',JSON.stringify(report,null,2))
  writeFileSync(file+'.md',['# R5.6 · '+new Date().toISOString(),'Sky Sports、France 24 在 Electron 实窗返回 403，否决入池。保留 Node 三轮原始结果。','国内 Node 直连，海外当前网络。3 轮，每轮 8s。正文为首篇 Readability 字符数。','区域|组|媒体|状态码|有效条数|ms|最新时间|摘要|正文|通过','---|---|---|---|---|---|---|---|---|---',...report.map(r=>[r.region,r.group,r.name,...(['status','count','ms','latest','summary','readable'] as const).map(k=>r.samples.map(s=>s[k]??'-').join(' / ')),r.pass].join('|'))].join('\n'))
}
void run()
