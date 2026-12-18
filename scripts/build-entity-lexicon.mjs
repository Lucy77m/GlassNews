#!/usr/bin/env node
/**
 * R24 双语实体词典构建脚本（开发期一次性，可由用户本机运行）。
 *
 * 来源：
 *   1. Wikidata CC0 标签（SPARQL，按 sitelinks 知名度排序）：人物/公司/组织/国家/城市/
 *      软件/大学/体育团队/政府机构/产品；
 *   2. 项目既有双语实体与 R25 通用新闻实体/动作补充（原始标注，未导入样本）。
 * 输出：
 *   - electron/backend/data/bilingual-entities.json（{qid?, type, en:[…], zh:[…]}，
 *     稳定排序可复现，3000–5000 条，≤400 KB）
 *   - electron/backend/data/bilingual-event-verbs.json（事件动词双语表，约 300 对）
 * 红线：运行时零网络、零外发标题、零 Key；本脚本仅在开发期联网采集一次。
 * 归属：Wikidata 数据以 CC0 发布（见 THIRD_PARTY_NOTICES）。
 *
 * 运行：node scripts/build-entity-lexicon.mjs
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const OUT_DIR = process.argv.includes('--check') ? 'artifacts/r24/lexicon-check' : 'electron/backend/data'
const SPARQL_ENDPOINT = 'https://query.wikidata.org/sparql'
const UA = 'GlassNewsLexiconBuilder/0.1 (local dev; contact: local)'

/** Wikidata SPARQL 类别查询（无 ORDER BY 快速 LIMIT，sitelinks 阈值保证知名度；避免大类别排序超时）。 */
const WD_QUERIES = [
  { type: 'person', links: 150, limit: 400, cls: 'wd:Q5', exactLimit: 400 },
  { type: 'person', links: 60, limit: 250, occ: 'wd:Q43845' },
  { type: 'person', links: 50, limit: 250, occ: 'wd:Q2066131' },
  { type: 'person', links: 70, limit: 250, occ: 'wd:Q82955' },
  { type: 'person', links: 60, limit: 150, occ: 'wd:Q177220' },
  { type: 'person', links: 60, limit: 150, occ: 'wd:Q33999' },
  { type: 'company', links: 40, limit: 500, cls: 'wd:Q4830453' },
  { type: 'organization', links: 40, limit: 250, cls: 'wd:Q43229' },
  { type: 'country', links: 15, limit: 250, cls: 'wd:Q3624078' },
  { type: 'city', links: 60, limit: 400, cls: 'wd:Q515' },
  { type: 'software', links: 20, limit: 250, cls: 'wd:Q7397' },
  { type: 'university', links: 30, limit: 200, cls: 'wd:Q3918' },
  { type: 'sports-team', links: 15, limit: 200, cls: 'wd:Q12973014' },
  { type: 'government-agency', links: 20, limit: 200, cls: 'wd:Q327333' },
  { type: 'product', links: 20, limit: 250, cls: 'wd:Q2424752' },
  { type: 'film', links: 50, limit: 300, cls: 'wd:Q11424' },
  { type: 'tv-series', links: 40, limit: 200, cls: 'wd:Q5398426' },
  { type: 'video-game', links: 40, limit: 300, cls: 'wd:Q7889' },
  { type: 'band', links: 40, limit: 200, cls: 'wd:Q215380' },
  { type: 'album', links: 40, limit: 150, cls: 'wd:Q482994' },
  { type: 'brand', links: 35, limit: 200, cls: 'wd:Q431289' },
  { type: 'programming-language', links: 25, limit: 150, cls: 'wd:Q9143' },
  { type: 'cryptocurrency', links: 12, limit: 100, cls: 'wd:Q13479982' },
  { type: 'political-party', links: 40, limit: 200, cls: 'wd:Q7278' },
  { type: 'website', links: 40, limit: 250, cls: 'wd:Q35127' },
  { type: 'military-conflict', links: 30, limit: 150, cls: 'wd:Q178561' },
  { type: 'disease', links: 40, limit: 120, cls: 'wd:Q12136' },
  { type: 'sport', links: 30, limit: 100, cls: 'wd:Q349' },
]

// 简体优先（Wikidata 的 'zh' 常为繁体，故把 zh-cn/zh-hans 排在前）
const ZH_LANG_PRIORITY = ['zh-cn', 'zh-hans', 'zh-sg', 'zh-my', 'zh']

function sparql(query) {
  const url = `${SPARQL_ENDPOINT}?query=${encodeURIComponent(query)}&format=json`
  return fetch(url, {
    headers: { 'user-agent': UA, accept: 'application/sparql-results+json' },
    signal: AbortSignal.timeout(45_000),
  }).then(async (res) => {
    if (!res.ok) throw new Error(`SPARQL HTTP ${res.status}`)
    // Wikidata 标签偶含控制字符，JSON.parse 前先剥离
    const text = await res.text()
    const cleaned = text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    return JSON.parse(cleaned)
  })
}

async function fetchCategory({ type, links, limit, cls, exactLimit, occ }) {
  const lim = exactLimit ?? Math.min(1000, limit * 2)
  const where = occ ? `?item wdt:P31 wd:Q5 . ?item wdt:P106 ${occ} .` : `?item wdt:P31 ${cls} .`
  const query = `SELECT ?item ?en ?zh ?zhLang ?links WHERE {
  ${where}
  ?item wikibase:sitelinks ?links .
  FILTER(?links >= ${links})
  ?item rdfs:label ?en . FILTER(LANG(?en) = 'en')
  ?item rdfs:label ?zh .
  BIND(LANG(?zh) AS ?zhLang)
  FILTER(?zhLang IN ('zh', 'zh-cn', 'zh-hans', 'zh-sg', 'zh-my'))
}
LIMIT ${lim}`
  // 重试 2 次
  let lastErr
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const data = await sparql(query)
      const rows = data.results?.bindings ?? []
      const byQid = new Map()
      for (const row of rows) {
        const qid = row.item.value.split('/').pop()
        const en = row.en.value.replace(/[\u0000-\u001f]/g, '').trim()
        const zh = row.zh.value.replace(/[\u0000-\u001f]/g, '').trim()
        const zhLang = row.zhLang.value
        if (!en || en.length > 60 || !zh || zh.length > 40) continue
        if (!byQid.has(qid)) byQid.set(qid, { qid, type, en: new Set(), zh: new Map() })
        const entry = byQid.get(qid)
        entry.en.add(en)
        if (!entry.zh.has(zh)) entry.zh.set(zh, zhLang)
      }
      const out = []
      for (const entry of byQid.values()) {
        if (entry.en.size === 0 || entry.zh.size === 0) continue
        const zhList = [...entry.zh.entries()]
          .sort((a, b) => ZH_LANG_PRIORITY.indexOf(a[1]) - ZH_LANG_PRIORITY.indexOf(b[1]))
          .map(([label]) => label)
          .slice(0, 2)
        out.push({ qid: entry.qid, type, en: [...entry.en].slice(0, 2), zh: zhList })
        if (out.length >= limit) break
      }
      return out
    } catch (err) {
      lastErr = err
      await new Promise((r) => setTimeout(r, 1500))
    }
  }
  throw lastErr
}

/** 从 clustering-ontology.ts 提取项目既有双语实体（正则解析，避免 TS 运行时依赖）。 */
function extractProjectEntities() {
  const src = readFileSync('electron/backend/clustering-ontology.ts', 'utf8')
  const groups = []
  const blockMatch = src.match(/export const BILINGUAL_ENTITY_GROUPS: BilingualConcept\[\] = \[([\s\S]*?)\n\]/)
  if (!blockMatch) throw new Error('BILINGUAL_ENTITY_GROUPS not found')
  const block = blockMatch[1]
  const entryRe = /\{ id: '([^']+)', enAliases: \[([^\]]*)\], zhAliases: \[([^\]]*)\]/g
  for (const m of block.matchAll(entryRe)) {
    const id = m[1]
    const en = [...m[2].matchAll(/'([^']*)'/g)].map((x) => x[1]).filter(Boolean)
    const zh = [...m[3].matchAll(/'([^']*)'/g)].map((x) => x[1]).filter(Boolean)
    if (en.length && zh.length) groups.push({ qid: null, type: 'project', en, zh })
  }

  // Original multilingual newsroom aliases, independent of evaluation examples.
  const supplements = [
    ['macro', ['united nations', 'united nations organisation', 'un'], ['联合国', '聯合國']],
    ['macro', ['bank of japan', 'boj'], ['日本银行', '日本央行', '日银']],
    ['macro', ['bank of england', 'boe'], ['英格兰银行', '英国央行']],
    ['macro', ['european central bank', 'ecb'], ['欧洲中央银行', '欧洲央行', '欧央行']],
    ['macro', ['reserve bank of australia', 'rba'], ['澳大利亚储备银行', '澳洲联储', '澳洲央行']],
    ['macro', ['dow jones industrial average', 'djia', 'dow jones'], ['道琼斯工业平均指数', '道琼斯', '道指']],
    ['macro', ['nikkei 225', 'nikkei index'], ['日经225指数', '日经指数', '日股指数']],
    ['macro', ['hang seng index', 'hsi'], ['恒生指数', '恒指']],
    ['macro', ['us dollar', 'usd'], ['美元', '美金']],
    ['macro', ['japanese yen', 'jpy'], ['日元', '日圆']],
    ['macro', ['renminbi', 'cny', 'rmb'], ['人民币']],
    ['macro', ['euro', 'eur'], ['欧元']],
    ['macro', ['british pound', 'pound sterling', 'gbp'], ['英镑']],
    ['macro', ['consumer price index', 'cpi'], ['居民消费价格指数', '消费物价指数', '居民消费物价指数']],
    ['macro', ['world trade organization', 'wto'], ['世界贸易组织', '世贸组织']],
    ['organization', ['international energy agency', 'iea'], ['国际能源署']],
    ['organization', ['world meteorological organization', 'wmo'], ['世界气象组织']],
    ['organization', ['european space agency', 'esa'], ['欧洲空间局', '欧洲航天局', '欧空局']],
    ['organization', ['japan aerospace exploration agency', 'jaxa'], ['日本宇宙航空研究开发机构', '日本宇航机构']],
    ['organization', ['international tennis federation', 'itf'], ['国际网球联合会', '国际网联']],
    ['organization', ['world athletics'], ['世界田径联合会', '世界田联']],
    ['macro', ['world health organization', 'who'], ['世界卫生组织', '世卫组织', '世卫']],
    ['macro', ['united nations educational scientific and cultural organization', 'unesco'], ['联合国教科文组织', '教科文组织']],
    ['macro', ['un general assembly', 'united nations general assembly', 'general assembly', 'unga'], ['联合国大会', '联大']],
    ['macro', ['international monetary fund', 'imf'], ['国际货币基金组织', '国际货币基金']],
    ['macro', ['world bank', 'world bank group'], ['世界银行组织', '世界银行']],
    ['macro', ['world economic forum', 'wef'], ['世界经济论坛', '达沃斯论坛']],
    ['macro', ['international olympic committee', 'ioc'], ['国际奥林匹克委员会', '国际奥委会']],
    ['organization', ['international civil aviation organization', 'icao'], ['国际民用航空组织', '国际民航组织']],
    ['organization', ['united nations children s fund', 'unicef'], ['联合国儿童基金会', '儿童基金会']],
    ['organization', ['national aeronautics and space administration', 'nasa'], ['美国国家航空航天局', '美国宇航局', '美国航天局']],
    ['organization', ['fifa', 'international federation of association football'], ['国际足联', '国际足球联合会']],
    ['organization', ['hong kong monetary authority', 'hkma'], ['香港金融管理局', '香港金管局']],
    ['topic', ['black hole', 'black holes'], ['黑洞']],
    ['topic', ['neutron star', 'neutron stars'], ['中子星']],
    ['topic', ['dark matter'], ['暗物质']],
    ['topic', ['dark energy'], ['暗能量']],
    ['topic', ['magnetic field', 'magnetic fields'], ['磁场']],
    ['topic', ['star formation', 'stellar birth'], ['恒星形成', '恒星诞生']],
    ['topic', ['solar flare', 'solar flares'], ['太阳耀斑']],
    ['topic', ['gravitational waves', 'gravitational wave'], ['引力波']],
    ['topic', ['exoplanet', 'exoplanets', 'extrasolar planet'], ['系外行星', '太阳系外行星']],
    ['topic', ['water cycle', 'water resources'], ['水循环', '水资源']],
    ['topic', ['microplastics', 'microplastic'], ['微塑料']],
    ['topic', ['supply chain', 'supply chains'], ['供应链']],
    ['topic', ['consumer credit', 'household credit'], ['消费信贷', '居民信贷']],
    ['topic', ['credit card', 'credit cards', 'payment cards'], ['信用卡', '支付卡']],
    ['topic', ['consumer spending', 'retail sales'], ['居民消费', '零售额', '零售销售']],
    ['topic', ['employment report', 'labor market', 'labour market'], ['就业报告', '劳动力市场']],
    ['topic', ['renewable energy', 'clean energy'], ['可再生能源', '清洁能源']],
    ['topic', ['data protection', 'data privacy'], ['数据保护', '数据隐私']],
    ['topic', ['cybersecurity', 'cyber security'], ['网络安全']],
    ['topic', ['clinical trials', 'clinical trial'], ['临床试验']],
    ['topic', ['pandemic agreement', 'pandemic treaty'], ['大流行协定', '大流行协议', '大流行病条约']],
    ['topic', ['world cup', 'fifa world cup'], ['世界杯', '足球世界杯']],
    ['topic', ['dementia', 'alzheimer s disease'], ['痴呆症', '失智症', '阿尔茨海默病']],
  ]
  for (const [type, en, zh] of supplements) {
    const existing = groups.find(entry => entry.en.some(alias => en.includes(alias.toLowerCase())))
    if (existing) {
      existing.en = [...new Set([...existing.en, ...en])]
      existing.zh = [...new Set([...existing.zh, ...zh])]
    } else {
      groups.push({ qid: null, type, en, zh })
    }
  }
  return groups
}

/** 事件动词双语表（新闻事件动作谓词，约 300 对 zh↔en 词条）。 */
function buildEventVerbs() {
  const families = [
    ['launch', ['launch', 'launches', 'launched', 'unveil', 'unveils', 'unveiled', 'roll out', 'rolls out', 'introduce', 'introduces', 'debut', 'debuts', 'release', 'releases', 'announce', 'announces'], ['发布', '推出', '上线', '首发', '亮相', '公布', '宣布', '推出']],
    ['release-product', ['release', 'releases', 'released', 'ships', 'goes on sale'], ['发售', '上市', '开售', '出货']],
    ['acquire', ['acquire', 'acquires', 'acquired', 'acquisition', 'buyout', 'takeover', 'merger', 'merge', 'merges'], ['收购', '并购', '合并', '买断', '收购案', '整合', '并入', '合并案']],
    ['sue', ['sue', 'sues', 'sued', 'lawsuit', 'file suit', 'files suit', 'legal action', 'litigation', 'class action'], ['起诉', '诉讼', '控告', '集体诉讼', '打官司']],
    ['resign', ['resign', 'resigns', 'resigned', 'resignation', 'step down', 'steps down', 'stepped down', 'quit', 'quits'], ['辞职', '卸任', '下台', '离任', '请辞']],
    ['appoint', ['appoint', 'appoints', 'appointed', 'appointment', 'names', 'name as', 'hire', 'hires', 'hired'], ['任命', '提名', '聘请', '获任', '出任']],
    ['elect', ['elected', 'be elected', 'win election', 'wins election', 're-elected'], ['当选', '获选', '连任', '胜选']],
    ['oust', ['oust', 'ousts', 'ousted', 'remove from office', 'impeach', 'impeached', 'impeachment', 'vote out'], ['罢免', '弹劾', '下台', '被免职']],
    ['defeat', ['defeat', 'defeats', 'defeated', 'beat', 'beats', 'beaten by', 'crush', 'crushes', 'thrash'], ['击败', '战胜', '大胜', '力克', '横扫']],
    ['lose', ['lose to', 'loses to', 'lost to', 'fall to', 'falls to', 'beaten by', 'defeated by'], ['负于', '不敌', '告负', '输给']],
    ['draw', ['draw', 'draws', 'drew', 'tie', 'ties'], ['战平', '逼平', '打平']],
    ['die', ['die', 'dies', 'died', 'death', 'dead', 'pass away', 'passes away', 'passed away', 'killed'], ['去世', '逝世', '离世', '身亡', '遇难', '死']],
    ['award', ['win award', 'wins award', 'won', 'awarded', 'honored', 'honoured', 'crowned', 'take home', 'scoop'], ['获奖', '荣获', '夺得', '加冕', '摘得', '斩获']],
    ['recall', ['recall', 'recalls', 'recalled', 'recall notice'], ['召回']],
    ['layoff', ['layoff', 'layoffs', 'lay off', 'lays off', 'job cuts', 'cut jobs', 'redundancy', 'redundancies', 'downsize'], ['裁员', '岗位削减', '裁减', '减员']],
    ['fundraise', ['raise', 'raises', 'raised', 'funding round', 'secure funding', 'raise capital'], ['融资', '募资', '获得投资', '筹集']],
    ['bankruptcy', ['bankruptcy', 'go bankrupt', 'goes bankrupt', 'file for bankruptcy', 'insolvency'], ['破产', '倒闭', '资不抵债']],
    ['ipo', ['ipo', 'go public', 'goes public', 'list', 'lists', 'listing', 'debut on'], ['上市', '挂牌', '首次公开募股']],
    ['delist', ['delist', 'delisted', 'delisting', 'remove from listing'], ['退市', '摘牌']],
    ['rate-cut', ['rate cut', 'cut rates', 'cuts rates', 'lower rates', 'rate reduction', 'easing'], ['降息', '宽松', '减息']],
    ['rate-hike', ['rate hike', 'raise rates', 'raises rates', 'hike rates', 'rate rise', 'tightening'], ['加息', '紧缩', '升息']],
    ['ban', ['ban', 'bans', 'banned', 'prohibit', 'prohibits', 'block', 'blocks', 'bar', 'bars'], ['禁止', '封禁', '禁令', '叫停', '禁止令']],
    ['investigate', ['investigate', 'investigates', 'investigated', 'investigation', 'probe', 'probes', 'inquiry', 'inquiries', 'look into'], ['调查', '审查', '问询', '立案调查', '彻查']],
    ['earthquake', ['earthquake', 'quake', 'tremor', 'aftershock', 'magnitude'], ['地震', '震级', '余震', '强震']],
    ['rescue', ['rescue', 'rescues', 'rescue effort', 'search and rescue', 'survivor', 'survivors'], ['救援', '搜救', '抢救', '幸存者']],
    ['partner', ['partner with', 'partners with', 'partnership', 'team up', 'teams up', 'tie-up', 'collaborate', 'collaboration'], ['合作', '联手', '达成合作', '携手', '联袂']],
    ['approve', ['approve', 'approves', 'approved', 'approval', 'greenlight', 'greenlights', 'greenlit', 'clear', 'clears', 'cleared', 'sign off'], ['批准', '获批', '核准', '放行', '通过']],
    ['reject', ['reject', 'rejects', 'rejected', 'rejection', 'veto', 'vetoes', 'vetoed', 'turn down', 'turns down', 'deny', 'denies', 'denied'], ['否决', '驳回', '拒绝', '叫停', '不批']],
    ['delay', ['delay', 'delays', 'delayed', 'postpone', 'postpones', 'postponed', 'push back', 'pushes back', 'put off'], ['推迟', '延期', '延后', '押后', '顺延']],
    ['settle', ['settle', 'settles', 'settled', 'settlement', 'reach settlement', 'pay damages', 'compensation'], ['和解', '达成和解', '赔偿', '和解金', '赔付']],
    ['verdict', ['ruling', 'rule', 'rules', 'verdict', 'sentence', 'sentenced', 'convict', 'convicted', 'acquitted'], ['判决', '宣判', '裁定', '定罪', '无罪释放']],
    ['arrest', ['arrest', 'arrests', 'arrested', 'detain', 'detained', 'detention', 'custody'], ['逮捕', '拘留', '被抓', '被捕', '收押']],
    ['release-person', ['release', 'releases', 'released', 'free', 'frees', 'freed', 'set free'], ['释放', '获释', '放出']],
    ['swap', ['swap', 'swaps', 'swapped', 'exchange', 'exchanges', 'exchange of prisoners', 'prisoner swap', 'prisoner exchange'], ['交换', '换俘', '互换', '战俘交换']],
    ['sign', ['sign', 'signs', 'signed', 'signing', 'ink deal', 'inks deal', 'sign agreement'], ['签署', '签订', '签约', '缔结']],
    ['deal', ['deal', 'agreement', 'pact', 'accord', 'reach deal', 'reach agreement', 'strike deal', 'finalize deal'], ['协议', '达成协议', '敲定', '达成一致', '协定']],
    ['negotiate', ['negotiate', 'negotiates', 'negotiation', 'negotiations', 'talks', 'hold talks', 'bargain'], ['谈判', '磋商', '会谈', '商谈', '谈判桌']],
    ['meet', ['meet', 'meets', 'met', 'meeting', 'hold meeting', 'summit', 'sits down with'], ['会晤', '会谈', '见面', '会面', '峰会']],
    ['visit', ['visit', 'visits', 'visited', 'trip to', 'tour', 'state visit'], ['访问', '出访', '到访', '到访']],
    ['vote', ['vote', 'votes', 'voted', 'voting', 'ballot', 'referendum', 'go to polls'], ['投票', '表决', '公投', '普选']],
    ['protest', ['protest', 'protests', 'protesters', 'demonstrate', 'demonstration', 'rally', 'rallies', 'march'], ['抗议', '示威', '游行', '集会', '抗议者']],
    ['clash', ['clash', 'clashes', 'conflict', 'confrontation', 'skirmish', 'fighting'], ['冲突', '交火', '对峙', '摩擦', '激战']],
    ['ceasefire', ['ceasefire', 'cease-fire', 'truce', 'halt fighting', 'stop fighting'], ['停火', '停战', '休战']],
    ['airstrike', ['airstrike', 'air strike', 'air raid', 'bombing', 'bomb', 'shell', 'shelling', 'missile strike'], ['空袭', '轰炸', '炮击', '导弹袭击', '打击']],
    ['attack', ['attack', 'attacks', 'attacked', 'strike', 'strikes', 'assault', 'raid'], ['袭击', '攻击', '突袭', '进攻']],
    ['explosion', ['explosion', 'explode', 'explodes', 'blast', 'detonate', 'bombing'], ['爆炸', '起爆', '炸毁', '爆破']],
    ['shooting', ['shooting', 'shoot', 'shoots', 'gunfire', 'open fire', 'gunman'], ['枪击', '开枪', '枪声', '枪手']],
    ['crash', ['crash', 'crashes', 'crashed', 'plane crash', 'air crash', 'wreck', 'go down'], ['坠机', '坠毁', '失事', '坠落的']],
    ['sink', ['sink', 'sinks', 'sunk', 'capsize', 'capsized', 'run aground', 'grounding'], ['沉没', '倾覆', '搁浅', '翻船']],
    ['fire-disaster', ['fire', 'blaze', 'wildfire', 'burn', 'burns down'], ['火灾', '大火', '失火', '烧毁']],
    ['flood', ['flood', 'floods', 'flooding', 'deluge', 'inundate', 'heavy rain', 'downpour'], ['洪水', '洪灾', '暴雨', '积水', '内涝']],
    ['typhoon', ['typhoon', 'storm', 'tropical storm', 'cyclone', 'hurricane'], ['台风', '风暴', '飓风', '热带气旋']],
    ['snow', ['blizzard', 'snowstorm', 'heavy snow', 'cold wave', 'cold snap', 'freeze'], ['暴雪', '寒潮', '冰冻', '极寒']],
    ['heat', ['heat wave', 'heatwave', 'heat record', 'scorching', 'drought'], ['热浪', '高温', '干旱', '酷暑']],
    ['volcano', ['volcano', 'volcanic', 'eruption', 'erupt', 'erupts', 'lava'], ['火山', '喷发', '熔岩', '火山爆发']],
    ['outage', ['outage', 'outages', 'go down', 'goes down', 'goes offline', 'service disruption', 'downtime', 'disruption'], ['宕机', '故障', '服务中断', '瘫痪', '掉线']],
    ['breach', ['breach', 'breaches', 'hacked', 'hack', 'hacks', 'cyberattack', 'cyber attack', 'intrusion', 'data breach', 'ransomware'], ['被黑', '入侵', '数据泄露', '网络攻击', '遭黑客']],
    ['vulnerability', ['vulnerability', 'vulnerabilities', 'bug', 'bugs', 'flaw', 'security hole', 'zero-day'], ['漏洞', '安全漏洞', '缺陷', '零日漏洞']],
    ['patch', ['patch', 'patches', 'patched', 'fix', 'fixes', 'fixed', 'hotfix', 'update', 'updates'], ['修复', '补丁', '更新', '修补', '修复了']],
    ['discontinue', ['discontinue', 'discontinued', 'discontinues', 'shut down', 'shuts down', 'shut down', 'halt', 'halts', 'end support', 'sunset'], ['停产', '停服', '关停', '停更', '下线', '停止服务']],
    ['revive', ['revive', 'revives', 'revived', 'come back', 'comes back', 'return', 'returns', 'make comeback'], ['复活', '回归', '回归', '卷土重来', '重返']],
    ['price-up', ['price hike', 'raise prices', 'raises prices', 'price rise', 'increase prices', 'more expensive'], ['涨价', '提价', '价格上调', '变贵']],
    ['price-down', ['price cut', 'cut prices', 'cuts prices', 'price drop', 'slash prices', 'discount', 'cheaper'], ['降价', '降价', '价格下调', '打折', '便宜了']],
    ['surge', ['surge', 'surges', 'soar', 'soars', 'skyrocket', 'jump', 'jumps', 'spike', 'spikes', 'rally', 'rallies'], ['暴涨', '飙升', '大涨', '激增', '暴涨']],
    ['plunge', ['plunge', 'plunges', 'crash', 'crashes', 'tumble', 'tumbles', 'slump', 'slumps', 'dive', 'nosedive', 'plummet'], ['暴跌', '跳水', '大跌', '狂泻', '重挫']],
    ['rise', ['rise', 'rises', 'rose', 'climb', 'climbs', 'gain', 'gains', 'edge up', 'higher'], ['上涨', '走高', '攀升', '上扬', '涨']],
    ['fall', ['fall', 'falls', 'fell', 'drop', 'drops', 'decline', 'declines', 'slip', 'slips', 'lower'], ['下跌', '回落', '走低', '下挫', '跌']],
    ['record-high', ['record high', 'all-time high', 'hit record', 'hits record', 'new high', 'best ever'], ['创新高', '历史新高', '新高', '破纪录']],
    ['record-low', ['record low', 'all-time low', 'new low', 'worst ever'], ['创新低', '历史新低', '新低']],
    ['champion', ['win championship', 'win title', 'win the title', 'champion', 'champions', 'crowned', 'lift trophy', 'take crown'], ['夺冠', '夺冠', '问鼎', '捧杯', '加冕', '称王']],
    ['eliminate', ['eliminate', 'eliminates', 'eliminated', 'knock out', 'knocks out', 'knocked out', 'crash out'], ['淘汰', '出局', '被淘汰', '无缘']],
    ['advance', ['advance', 'advances', 'advanced', 'qualify', 'qualifies', 'qualified', 'progress', 'reach final', 'reach finals'], ['晋级', '出线', '闯入', '挺进', '进入决赛']],
    ['gold', ['win gold', 'gold medal', 'take gold', 'silver medal', 'bronze medal', 'medal'], ['夺金', '金牌', '金牌', '银牌', '铜牌', '奖牌']],
    ['record-sport', ['set record', 'sets record', 'break record', 'breaks record', 'world record', 'record-breaking'], ['创纪录', '破纪录', '打破纪录', '世界纪录']],
    ['rocket-launch', ['launch', 'launches', 'launched', 'blast off', 'blasts off', 'liftoff', 'lift off', 'rocket launch'], ['发射', '升空', '点火', '火箭发射']],
    ['orbit', ['reach orbit', 'enters orbit', 'in orbit', 'orbital', 'orbit insertion'], ['入轨', '进入轨道', '轨道']],
    ['land-space', ['land', 'lands', 'landed', 'touchdown', 'landing', 'touch down'], ['着陆', '降落', '软着陆', '落月']],
    ['dock', ['dock', 'docks', 'docked', 'docking', 'rendezvous'], ['对接', '交汇', '停靠']],
    ['grounded', ['grounded', 'ground', 'grounding', 'flight ban', 'suspend flights', 'flights suspended'], ['停飞', '禁飞', '停航', '停运']],
    ['resume', ['resume', 'resumes', 'resumed', 'restore', 'restores', 'restored', 'back online', 'recovery', 'recover'], ['恢复', '恢复上线', '重启', '复原', '回归正常']],
    ['open-source', ['open source', 'open-source', 'open weights', 'open-weight', 'open model'], ['开源', '开放权重', '开放模型']],
    ['leak', ['leak', 'leaks', 'leaked', 'leak reveals', 'expose', 'exposes', 'exposed', 'reveal', 'reveals', 'revealed', 'disclose', 'uncover', 'unveils details'], ['泄露', '曝光', '流出', '曝光', '披露', '揭出', '内幕']],
    ['rumor', ['rumor', 'rumors', 'rumour', 'rumoured', 'reportedly', 'unconfirmed', 'speculation', 'buzz', 'word is'], ['传闻', '网传', '据传', '传言', '盛传', '风声']],
    ['debunk', ['debunk', 'debunks', 'debunked', 'refute', 'refutes', 'refuted', 'deny', 'denies', 'denied', 'false claim', 'fake news'], ['辟谣', '否认', '驳斥', '不实', '谣言', '澄清']],
    ['confirm', ['confirm', 'confirms', 'confirmed', 'confirmation', 'verify', 'verified', 'official'], ['证实', '确认', '官宣', '获证实', '坐实']],
    ['upgrade', ['upgrade', 'upgrades', 'upgraded', 'enhance', 'enhances', 'improve', 'improves', 'revamp', 'refresh'], ['升级', '更新', '增强', '改进', '焕新']],
    ['breakthrough', ['breakthrough', 'breakthroughs', 'milestone', 'first-ever', 'first ever', 'historic first', 'new frontier'], ['突破', '里程碑', '首次', '历史性', '新突破']],
    ['tariff', ['tariff', 'tariffs', 'trade war', 'trade barrier', 'import duty', 'export control', 'sanctions', 'sanction'], ['关税', '贸易战', '贸易壁垒', '进口税', '出口管制', '制裁', '禁运']],
    ['fine', ['fine', 'fines', 'fined', 'penalty', 'penalties', 'levy', 'fee on'], ['罚款', '罚单', '处罚', '开罚单', '重罚']],
    ['prohibit-market', ['halt trading', 'suspend trading', 'halt sale', 'suspend sale', 'pull from market', 'withdraw'], ['停牌', '停售', '下架', '撤市', '暂停交易']],
    ['preorder', ['pre-order', 'preorder', 'pre-orders', 'available for preorder', 'open orders'], ['预售', '开启预订', '预定', '预订']],
    ['sellout', ['sell out', 'sells out', 'sold out', 'sold-out', 'high demand', 'shortage', 'out of stock'], ['售罄', '一抢而空', '缺货', '供不应求', '断货']],
    ['shortage', ['shortage', 'shortages', 'supply crunch', 'supply shortage', 'scarce', 'scarcity'], ['短缺', '缺货', '供应紧张', '荒', '紧缺']],
    ['surpass', ['surpass', 'surpasses', 'surpassed', 'overtake', 'overtakes', 'overtaken', 'exceed', 'exceeds', 'beat record', 'top', 'tops'], ['超越', '超过', '反超', '碾压', '登顶', '问鼎']],
    ['vs', ['versus', 'vs', 'compared with', 'compare', 'comparison', 'rival', 'rivals', 'compete', 'competition', 'battle', 'face off'], ['对比', '对比', '比拼', '较量', '对决', '竞争', '对手', '抗衡', '叫板']],
    ['warn', ['warn', 'warns', 'warned', 'warning', 'caution', 'cautions', 'alert', 'alerts'], ['警告', '提醒', '预警', '警示', '告诫']],
    ['crisis', ['crisis', 'crises', 'emergency', 'scandal', 'scandals', 'controversy', 'controversial', 'uproar', 'furore'], ['危机', '丑闻', '争议', '风波', '轩然大波', '风暴']],
    ['reform', ['reform', 'reforms', 'reformed', 'overhaul', 'overhauls', 'restructure', 'restructures', 'reshuffle'], ['改革', '整改', '重组', '改组', '革新']],
    ['policy', ['policy', 'policies', 'regulation', 'regulations', 'rule', 'rules', 'guideline', 'guidelines', 'directive'], ['政策', '法规', '条例', '规定', '新规', '监管']],
    ['election-politics', ['election', 'elections', 'poll', 'polls', 'campaign', 'campaigns', 'ballot box', 'vote count'], ['选举', '大选', '竞选', '投票', '选战']],
    ['cabinet', ['cabinet', 'administration', 'government', 'parliament', 'congress', 'senate', 'house', 'lawmaker', 'lawmakers', 'mp', 'mps'], ['内阁', '政府', '国会', '议会', '参议院', '众议院', '议员', '立法者']],
    ['summit-g20', ['summit', 'summits', 'g20', 'g7', 'g20 summit', 'leaders meeting', 'heads of state'], ['峰会', 'g20', '领导人会议', '元首会晤', '首脑会议']],
    ['aid', ['aid', 'aids', 'assistance', 'relief', 'relief fund', 'humanitarian aid', 'donate', 'donation'], ['援助', '救助', '赈灾', '人道主义援助', '捐助', '驰援']],
    ['migrate', ['migrate', 'migrates', 'migration', 'immigrant', 'immigrants', 'emigrate', 'refugee', 'refugees', 'asylum'], ['移民', '移居', '难民', '庇护', '偷渡', '迁徙']],
    ['strike-labor', ['strike', 'strikes', 'walkout', 'walkouts', 'labor action', 'industrial action', 'union', 'unions'], ['罢工', '停工', '劳资', '工会', '劳工行动']],
    ['evacuate', ['evacuate', 'evacuates', 'evacuated', 'evacuation', 'evacuees', 'displace', 'displaced'], ['疏散', '撤离', '转移', '撤离人员', '流离失所']],
    ['casualty', ['killed', 'dead', 'deaths', 'death toll', 'casualties', 'injured', 'wounded', 'hurt'], ['死亡', '遇难', '遇难者', '伤亡', '受伤', '死伤']],
    ['damage', ['damage', 'damages', 'damaged', 'destroy', 'destroys', 'destroyed', 'devastate', 'devastates', 'ruin'], ['损毁', '摧毁', '破坏', '毁坏', '夷为平地', '重创']],
    ['rebuild', ['rebuild', 'rebuilds', 'rebuilt', 'reconstruction', 'restore', 'recovery effort', 'rebuild effort'], ['重建', '修复重建', '灾后重建', '复原']],
    ['aid-pledge', ['pledge', 'pledges', 'pledged', 'promise', 'promises', 'commit', 'commits', 'commitment', 'vow', 'vows'], ['承诺', '许诺', '誓言', '保证', ' pledged', '立下']],
    ['trial', ['trial', 'trials', 'on trial', 'stand trial', 'court case', 'hearing', 'testimony', 'testify'], ['审判', '受审', '开庭', '庭审', '听证', '作证']],
    ['charge', ['charge', 'charges', 'charged', 'accuse', 'accuses', 'accused', 'indict', 'indicted', 'indictment', 'suspect'], ['指控', '起诉', '被控', '控罪', '嫌犯', '批捕']],
    ['acquit', ['acquit', 'acquitted', 'acquittal', 'found not guilty', 'cleared of', 'walk free'], ['无罪释放', '脱罪', '洗清', '被判无罪']],
    ['appeal', ['appeal', 'appeals', 'appealed', 'overturn', 'overturns', 'overturned', 'overturned verdict', 'uphold', 'upholds', 'upheld'], ['上诉', '翻案', '推翻', '维持原判', '改判']],
    ['pardon', ['pardon', 'pardons', 'pardoned', 'commute sentence', 'grant clemency', 'reprieve'], ['赦免', '减刑', '特赦', '豁免']],
    ['expose-corruption', ['corruption', 'bribe', 'bribery', 'fraud', 'embezzle', 'embezzlement', 'graft', 'misconduct'], ['腐败', '贿赂', '贪腐', '欺诈', '挪用', '渎职', '违法乱纪']],
    ['censor', ['censor', 'censors', 'censored', 'censorship', 'restrict', 'restricts', 'restricted', 'crack down', 'crackdown', 'clampdown'], ['审查', '封杀', '限制', '打压', '整治', '严打', '清朗']],
    ['lawsuit-antitrust', ['antitrust', 'anti-trust', 'monopoly', 'anti-competition', 'competition probe', 'antitrust case'], ['反垄断', '垄断', '反竞争', '滥用市场支配地位', '经营者集中']],
    ['export-ban', ['export ban', 'export controls', 'embargo', 'trade restriction', 'blacklist', 'entity list', 'sanction list'], ['出口禁令', '出口管制', '禁运', '贸易限制', '黑名单', '实体清单', '制裁名单']],
    ['chip', ['chip', 'chips', 'semiconductor', 'semiconductors', 'processor', 'processors', 'gpu', 'gpus', 'wafer', 'fab', 'foundry'], ['芯片', '半导体', '处理器', '晶圆', '代工厂', '制程']],
    ['ai-model', ['ai model', 'llm', 'llms', 'large language model', 'foundation model', 'ai system', 'inference', 'training'], ['大模型', '人工智能模型', '语言模型', '基础模型', '推理', '训练']],
    ['battery', ['battery', 'batteries', 'energy storage', 'solid-state', 'charging', 'range'], ['电池', '储能', '固态电池', '充电', '续航']],
    ['vaccine', ['vaccine', 'vaccines', 'vaccination', 'immunization', 'booster', 'clinical trial'], ['疫苗', '接种', '免疫', '加强针', '临床试验']],
    ['outbreak', ['outbreak', 'outbreaks', 'epidemic', 'pandemic', 'virus', 'infection', 'cases rise', 'surge in cases'], ['疫情', '爆发', '流行病', '病毒', '感染', '确诊', '病例']],
    ['treatment', ['treatment', 'treatments', 'therapy', 'cure', 'drug', 'medicine', 'medication', 'fda approve', 'clinical'], ['疗法', '治疗', '药物', '药', '获批上市', '临床']],
    ['gene', ['gene', 'genes', 'genetic', 'dna', 'genome', 'crispr', 'gene editing'], ['基因', '遗传', 'dna', '基因组', '基因编辑']],
    ['climate', ['climate', 'climate change', 'global warming', 'emission', 'emissions', 'carbon', 'carbon neutral', 'net zero', 'cop summit'], ['气候', '气候变化', '全球变暖', '排放', '碳', '碳中和', '净零', '气候大会']],
    ['energy', ['energy', 'power grid', 'electricity', 'renewable', 'solar', 'wind power', 'nuclear', 'hydrogen'], ['能源', '电网', '电力', '可再生', '光伏', '风电', '核电', '氢能']],
    ['oil', ['oil', 'crude', 'petroleum', 'opec', 'barrel', 'brent', 'gasoline', 'refinery'], ['原油', '石油', 'opec', '桶', '布伦特', '汽油', '炼油厂', '油价']],
    ['gold-price', ['gold', 'bullion', 'precious metal', 'gold price', 'safe haven', 'gold reserve'], ['黄金', '金条', '贵金属', '金价', '避险', '黄金储备']],
    ['currency', ['currency', 'currencies', 'yuan', 'renminbi', 'dollar', 'euro', 'yen', 'exchange rate', 'devalue', 'depreciate'], ['货币', '人民币', '元', '美元', '欧元', '日元', '汇率', '贬值', '汇率']],
    ['inflation', ['inflation', 'cpi', 'price index', 'cost of living', 'price pressure', 'deflation'], ['通胀', 'cpi', '物价指数', '生活成本', '物价压力', '通缩']],
    ['gdp', ['gdp', 'gross domestic product', 'economic growth', 'growth rate', 'recession', 'slowdown', 'contraction', 'expansion'], ['gdp', '国内生产总值', '经济增长', '增速', '衰退', '放缓', '萎缩', '扩张']],
    ['debt', ['debt', 'debts', 'deficit', 'budget deficit', 'bond', 'bonds', 'treasury', 'yield', 'default'], ['债务', '赤字', '预算赤字', '债券', '国债', '收益率', '违约']],
    ['market', ['stock market', 'stocks', 'shares', 'equity', 'wall street', 'nasdaq', 'dow', 's&p', 'index', 'indices', 'bull', 'bear'], ['股市', '股票', '美股', '华尔街', '纳斯达克', '道琼斯', '指数', '牛市', '熊市']],
    ['crypto', ['bitcoin', 'btc', 'ethereum', 'crypto', 'cryptocurrency', 'token', 'blockchain', 'stablecoin', 'altcoin'], ['比特币', '以太坊', '加密货币', '代币', '区块链', '稳定币', '币圈']],
    ['startup', ['startup', 'startups', 'founder', 'founders', 'unicorn', 'venture', 'vc', 'seed round', 'series a', 'series b'], ['初创', '创始人', '独角兽', '风投', 'vc', '种子轮', 'a轮', 'b轮']],
    ['earnings', ['earnings', 'quarterly results', 'quarterly earnings', 'revenue', 'profit', 'losses', 'guidance', 'forecast', 'beat expectations', 'miss expectations', 'outlook'], ['财报', '季度业绩', '营收', '利润', '亏损', '业绩指引', '预期', '超预期', '不及预期', '展望']],
    ['merger-antitrust', ['deal collapse', 'deal falls apart', 'scrap deal', 'abandon deal', 'deal talks', 'in talks', 'negotiate deal', 'walk away'], ['告吹', '谈崩', '取消交易', '放弃收购', '洽谈', '磋商中', '退出谈判']],
    ['ipo-market', ['market debut', 'trading debut', 'first day of trading', 'ipo price', 'valuation', 'market cap', 'market capitalization'], ['首日上市', '上市首日', '发行价', '估值', '市值', '首秀']],
    ['product-launch-event', ['unveiling event', 'launch event', 'keynote', 'press conference', 'presser', 'briefing', 'showcase'], ['发布会', '新品发布', '主题演讲', '记者会', '发布会', '亮相']],
    ['exclusive', ['exclusive', 'exclusively', 'first reported', 'breaking', 'just in', 'developing story', 'scoop'], ['独家', '首发', '快讯', '突发', '最新消息', '刚刚']],
    ['analysis', ['analysis', 'analyses', 'deep dive', 'explainer', 'what to know', 'takeaway', 'readout', 'review of'], ['解读', '分析', '深度', '一文读懂', '看点', '观察', '盘点']],
    ['forecast', ['forecast', 'forecasts', 'projection', 'projections', 'predict', 'predicts', 'outlook', 'expect', 'expects', 'estimate', 'estimates'], ['预测', '预计', '展望', '预估', '料将', '预期', '估计']],
    ['impact', ['impact', 'impacts', 'affect', 'affects', 'hit', 'hits', 'take toll on', 'weigh on', 'drag on'], ['影响', '冲击', '波及', '拖累', '承压', '波及']],
    ['response', ['respond', 'responds', 'response', 'react', 'reacts', 'reaction', 'reply', 'rebut', 'push back'], ['回应', '回应', '回应', '反驳', '回击', '回应道', '回应称']],
    ['apologize', ['apologize', 'apologizes', 'apology', 'sorry for', 'express regret', 'mea culpa'], ['道歉', '致歉', '表示歉意', '认错', '道歉声明']],
    ['quit-role', ['quit', 'quits', 'leave role', 'leaves role', 'depart', 'departs', 'exit', 'exits', 'step aside'], ['离职', '卸任', '离任', '退出', '辞去', '告别']],
    ['join', ['join', 'joins', 'joined', 'sign with', 'signs with', 'transfer to', 'transfers to', 'move to', 'moves to'], ['加盟', '加入', '签约', '转会', '转会至', '转投']],
    ['retire', ['retire', 'retires', 'retired', 'retirement', 'hang up boots', 'call it quits', 'step away'], ['退役', '挂靴', '退休', '隐退', '告别赛场']],
    ['comeback', ['comeback', 'return to', 'returns to', 'back in', 'rejoin', 'rejoins'], ['复出', '回归', '重返', '重回', '再战']],
    ['injury', ['injury', 'injuries', 'injured', 'out for season', 'sidelined', 'surgery', 'knee surgery'], ['受伤', '伤退', '赛季报销', '缺阵', '手术', '伤情']],
    ['suspension', ['suspend', 'suspends', 'suspended', 'suspension', 'ban from', 'banned for', 'doping', 'doping ban'], ['禁赛', '停赛', '禁赛', '药检', '兴奋剂', '禁赛期']],
    ['transfer-window', ['transfer window', 'transfer saga', 'transfer news', 'move saga', 'contract extension', 'sign new deal'], ['转会窗', '转会传闻', '续约', '新合同', '转会风波']],
  ]

  families.push(
    ['meteorology-warning', ['issue a warning', 'issues a warning', 'warning issued', 'warning extended', 'storm warning', 'flood warning'], ['发布预警', '发出预警', '延长预警', '台风预警', '洪水预警']],
    ['market-regulator-ruling', ['regulator rules', 'regulator orders', 'authority orders'], ['监管部门裁定', '市场监管部门责令', '竞争监管部门命令']],
    ['export-control-order', ['controls take effect', 'impose export controls', 'imposes export controls', 'tightens export controls'], ['出口管制生效', '实施出口管制', '收紧出口管制']],
    ['antitrust-clearance', ['antitrust clearance', 'merger clearance', 'competition clearance', 'merger approved'], ['通过反垄断审查', '获得并购许可', '批准合并', '获反垄断批准']],
    ['trade-implementation', ['takes effect', 'enters into force', 'enter into force', 'comes into effect'], ['正式生效', '开始实施', '正式实施']],
    ['tournament-title', ['wins the title', 'wins the final', 'clinches the title', 'takes the title'], ['夺冠', '赢得冠军', '问鼎', '获得冠军']],
    ['discovery-study', ['discover', 'discovers', 'uncover', 'uncovers', 'unveiling', 'reveals', 'study finds', 'research shows', 'scientists find'], ['发现', '揭示', '揭开', '首次观测到', '研究发现']],
    ['feature-update', ['feature update', 'software update', 'adds new', 'adds support', 'added support', 'new features', 'new updates', 'enables support', 'rolls out updates'], ['功能更新', '功能新增', '新增', '新功能', '加入支持', '新增支持', '上线更新']],
    ['bond-issuance', ['bond issuance', 'issues bonds', 'issuing bonds', 'sovereign bonds', 'sells bonds'], ['发债', '发行债券', '发行国债', '发行主权债券']],
    ['sports-result', ['advance to', 'wins match', 'wins final', 'beat on penalties', 'win on penalties', 'knocked out', 'knocks out'], ['晋级', '战胜', '淘汰出局', '点球大战']],
    ['guideline-publication', ['issues guidance', 'releases guidance', 'new guidance', 'new guidelines', 'first guidelines', 'publishes guidelines', 'publishes guidance', 'issues guidelines', 'launches guidelines'], ['发布新指导', '发布指导', '发布指南', '新版指南', '出台指南', '发布首份指南', '发布首份']],
    ['rollout-stage', ['rollout', 'rolling out', 'staged launch', 'phased launch', 'phased deployment'], ['分阶段发布', '逐步部署', '推向', '逐步推出', '分批上线', '逐步上线']],
    ['traffic-restriction', ['traffic advisories', 'traffic restrictions', 'road closures', 'road closed', 'traffic controls'], ['交通管制', '道路管制', '封路', '交通限制']],
    ['image-release', ['first images', 'first photos', 'first pictures', 'images unveiled'], ['首批图像', '首批照片', '首批影像', '首张照片']],
    ['rate-policy-end', ['ends negative interest', 'end negative rates', 'ends negative rates', 'ends yield control', 'abandons yield control'], ['结束负利率', '终结负利率', '退出负利率', '取消收益率控制']],
    ['report-publication', ['report finds', 'report shows', 'releases report', 'report highlights', 'publishes statistics', 'release of data', 'releases data'], ['报告指出', '报告显示', '发布报告', '报告强调', '发布统计数据', '公布数据', '公布统计']],
  )
  return families.map(([id, en, zh]) => ({
    id,
    en: [...new Set(en)],
    zh: [...new Set(zh)],
  }))
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true })
  mkdirSync('artifacts/r24', { recursive: true })
  const CACHE = 'artifacts/r24/lexicon-cache.json'

  // 1. Wikidata 采集（增量缓存：每类别成功即写盘，超时重跑可复用）
  let cache = {}
  try { cache = JSON.parse(readFileSync(CACHE, 'utf8')) } catch { cache = {} }
  const wdEntries = []
  const failures = []
  const offline = process.argv.includes('--offline')
  if (offline) {
    const snapshot = JSON.parse(readFileSync('electron/backend/data/bilingual-entities.json', 'utf8'))
    wdEntries.push(...snapshot.entities.filter(entry => entry.qid))
  }
  for (const q of offline ? [] : WD_QUERIES) {
    const key = `${q.type}|${q.cls ?? q.occ}|${q.links}|${q.limit}|${q.exactLimit ?? ''}`
    if (cache[key]) {
      wdEntries.push(...cache[key])
      console.log(`[cache] ${key}: ${cache[key].length}`)
      continue
    }
    try {
      const entries = await fetchCategory(q)
      cache[key] = entries
      writeFileSync(CACHE, JSON.stringify(cache), 'utf8')
      wdEntries.push(...entries)
      console.log(`[ok] ${key}: ${entries.length}`)
    } catch (err) {
      failures.push({ type: q.type, cls: q.cls, error: String(err.message ?? err) })
      console.log(`[fail] ${key}: ${err.message}`)
    }
    await new Promise((r) => setTimeout(r, 700))
  }

  // 2. 项目实体
  const projectEntries = extractProjectEntities()
  console.log(`[ok] project entities: ${projectEntries.length}`)

  // 3. 合并：项目实体优先；Wikidata 与项目实体 en 主标签重复时跳过
  const projectEnKeys = new Set()
  for (const p of projectEntries) {
    for (const e of p.en) projectEnKeys.add(e.toLowerCase())
  }
  const seenQids = new Set()
  const merged = [...projectEntries]
  for (const w of wdEntries) {
    if (seenQids.has(w.qid)) continue
    const mainEn = (w.en[0] ?? '').toLowerCase()
    if (projectEnKeys.has(mainEn)) continue
    seenQids.add(w.qid)
    merged.push(w)
  }

  // 稳定排序（type + qid/id + en 主标签）保证可复现
  merged.sort((a, b) => {
    const ka = `${a.type}|${a.qid ?? ''}|${(a.en[0] ?? '').toLowerCase()}`
    const kb = `${b.type}|${b.qid ?? ''}|${(b.en[0] ?? '').toLowerCase()}`
    return ka < kb ? -1 : ka > kb ? 1 : 0
  })

  const counts = { total: merged.length, wikidata: merged.filter((e) => e.qid).length, project: merged.filter((e) => !e.qid).length }
  // 紧凑输出：每条实体一行，控制体积（≤400 KB）
  const header = JSON.stringify({
    version: 1,
    license: 'CC0-1.0 (Wikidata labels); project entities are original work',
    generatedBy: 'scripts/build-entity-lexicon.mjs',
    note: 'Static offline bilingual entity lexicon. Zero network, zero title egress, zero keys at runtime.',
    counts,
    failures,
  })
  const lexiconJson = `${header.slice(0, -1)},"entities":[\n${merged.map((e) => JSON.stringify(e)).join(',\n')}\n]}\n`
  const bytes = Buffer.byteLength(lexiconJson, 'utf8')
  if (bytes > 400 * 1024) {
    console.error('ERROR: lexicon exceeds 400 KB')
    process.exit(1)
  }
  if (merged.length < 3000 || merged.length > 5000) {
    console.error(`ERROR: entry count ${merged.length} outside 3000-5000`)
    process.exit(1)
  }
  if (failures.length) throw new Error('Incomplete Wikidata snapshot')
  writeFileSync(join(OUT_DIR, 'bilingual-entities.json'), lexiconJson, 'utf8')
  console.log(`bilingual-entities.json: ${merged.length} entries, ${(bytes / 1024).toFixed(1)} KB (limit 400 KB)`)

  // 生成运行时 TS 模块（项目惯例：大数据常量模块；gzip+base64 避免 JSON import 拖慢 tsc，运行时零网络）
  const entB64 = gzipSync(Buffer.from(lexiconJson, 'utf8')).toString('base64')
  const entTs = `/* 自动生成，勿手改。源：Wikidata CC0 标签 + 项目既有实体；脚本：scripts/build-entity-lexicon.mjs。运行时零网络、零外发标题、零 Key。 */
import { gunzipSync } from 'node:zlib'

export interface BilingualEntity {
  qid: string | null
  type: string
  en: string[]
  zh: string[]
}

interface LexiconPayload {
  version: number
  entities: BilingualEntity[]
}

const ENTITIES_GZ_B64 =
  '${entB64}'

export const BILINGUAL_ENTITIES: BilingualEntity[] = (
  JSON.parse(gunzipSync(Buffer.from(ENTITIES_GZ_B64, 'base64')).toString('utf8')) as LexiconPayload
).entities
`
  writeFileSync(join(OUT_DIR, 'bilingual-entities.ts'), entTs, 'utf8')
  console.log(`bilingual-entities.ts: ${(Buffer.byteLength(entTs, 'utf8') / 1024).toFixed(1)} KB`)

  // 4. 事件动词双语表
  const verbs = buildEventVerbs()
  const verbsJson = JSON.stringify({ version: 1, families: verbs }, null, 1)
  writeFileSync(join(OUT_DIR, 'bilingual-event-verbs.json'), verbsJson + '\n', 'utf8')
  const pairCount = verbs.reduce((sum, f) => sum + Math.max(f.en.length, f.zh.length), 0)
  console.log(`bilingual-event-verbs.json: ${verbs.length} families (~${pairCount} pairs)`)

  // 生成事件动词运行时 TS 模块
  const verbsB64 = gzipSync(Buffer.from(verbsJson, 'utf8')).toString('base64')
  const verbsTs = `/* 自动生成，勿手改。脚本：scripts/build-entity-lexicon.mjs。运行时零网络。 */
import { gunzipSync } from 'node:zlib'

export interface BilingualVerbFamily {
  id: string
  en: string[]
  zh: string[]
}

interface VerbPayload {
  version: number
  families: BilingualVerbFamily[]
}

const VERBS_GZ_B64 =
  '${verbsB64}'

export const BILINGUAL_EVENT_VERBS: BilingualVerbFamily[] = (
  JSON.parse(gunzipSync(Buffer.from(VERBS_GZ_B64, 'base64')).toString('utf8')) as VerbPayload
).families
`
  writeFileSync(join(OUT_DIR, 'bilingual-event-verbs.ts'), verbsTs, 'utf8')
  console.log(`bilingual-event-verbs.ts: ${(Buffer.byteLength(verbsTs, 'utf8') / 1024).toFixed(1)} KB`)

  if (process.argv.includes('--check')) {
    for (const stem of ['bilingual-entities', 'bilingual-event-verbs']) {
      for (const ext of ['ts', 'json']) {
        const name = stem + '.' + ext
        const read = dir => readFileSync(join(dir, name), 'utf8').replace(/\r\n/g, '\n')
        if (read(OUT_DIR) !== read('electron/backend/data')) throw new Error('Mismatch: ' + name)
      }
    }
  }
  process.exit(0)
}

main().catch((err) => { console.error(err); process.exit(1) })
