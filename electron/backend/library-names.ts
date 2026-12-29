import { libraryLiteralPattern as literalPattern } from '../../src/contracts/library-match'
import { BILINGUAL_ENTITIES, type BilingualEntity } from './data/bilingual-entities'

// The clustering lexicon deliberately groups related names. Only reviewed
// combinations may cross languages here. Never join an entire project row.
const REVIEWED_NAMES = [
  'airbus 空客', 'alibaba 阿里巴巴', 'android 安卓', 'asml 阿斯麦', 'baidu 百度',
  'bitcoin 比特币', 'boeing 波音', 'byd 比亚迪', 'bytedance 字节跳动', 'douyin 抖音',
  'catl 宁德时代', 'deepmind 深度思维', 'deepseek 深度求索', 'dji 大疆', 'ethereum 以太坊',
  'european commission 欧盟委员会', 'european union 欧盟', 'federal reserve 美联储',
  'google 谷歌', 'huawei 华为', 'harmonyos 鸿蒙', 'intel 英特尔', 'jensen huang 黄仁勋',
  'elon musk 马斯克', 'microsoft 微软', 'nasdaq 纳斯达克', 'netflix 网飞 奈飞',
  'nintendo 任天堂', 'nvidia 英伟达', 'qualcomm 高通', 'snapdragon 骁龙', 'qwen 通义千问 千问',
  'sony 索尼', 'starlink 星链', 'tencent 腾讯', 'wechat 微信', 'tesla 特斯拉',
  'tsmc 台积电', 'world bank 世界银行', 'zhipu 智谱', 'manchester united 曼联',
  'bayern munich 拜仁慕尼黑', 'inter milan 国际米兰', 'ac milan ac米兰',
]

// Full names have less ambiguity than individual words and initials. No
// film/album titles, geographic substrings or unrelated technical keywords.
const FULL_NAME_TYPES = new Set(['company', 'person', 'organization', 'university', 'government-agency'])

function nameGroups(entity: BilingualEntity): string[][] {
  if (entity.type === 'project') {
    const zhSet = new Set(entity.zh)
    return REVIEWED_NAMES.flatMap((row) => {
      const en = entity.en.find((word) => row.startsWith(word + ' '))
      if (!en) return []
      const zh = row.slice(en.length + 1).split(' ').filter((word) => zhSet.has(word))
      return zh.length ? [[en, ...zh]] : []
    })
  }
  if (!FULL_NAME_TYPES.has(entity.type)) return []
  const en = entity.en.filter((name) => /^[A-Z][A-Za-z'’.-]+(?: [A-Za-z'’.-]+){1,5}$/.test(name) && name.length <= 60)
  const zh = entity.zh.filter((name) => /^[\p{Script=Han}·]{3,24}$/u.test(name))
  return en.length && zh.length ? [[...en, ...zh]] : []
}

function buildNames() {
  const groups = BILINGUAL_ENTITIES.flatMap(nameGroups)
  const owners = new Map<string, string[] | null>()
  for (const group of groups) {
    for (const name of new Set(group.map((value) => value.toLowerCase()))) {
      owners.set(name, owners.has(name) ? null : group)
    }
  }
  const names = new Map<string, string[]>()
  for (const group of groups) {
    const unique = group.filter((name) => owners.get(name.toLowerCase()) === group)
    if (!unique.some((name) => /\p{Script=Han}/u.test(name)) || !unique.some((name) => /^[a-z]/i.test(name))) continue
    for (const name of unique) names.set(name.toLowerCase(), unique)
  }
  return names
}

let names: Map<string, string[]> | undefined

export function namesFor(term: string) {
  names ??= buildNames()
  return names.get(term.toLowerCase())
}

let mentions: RegExp | undefined

function namePattern() {
  names ??= buildNames()
  mentions ??= new RegExp([...names.keys()].sort((a, b) => b.length - a.length).map(literalPattern).join('|'), 'giu')
  return mentions
}

/** Extract exact strings from the input, preserving case and word boundaries. */
export function findLibraryNames(text: string): string[] {
  return Array.from(text.matchAll(namePattern()), (match) => match[0])
}

/** A multi-word name should never additionally vote for its individual words. */
export function withoutLibraryNames(text: string): string {
  return text.replace(namePattern(), ' ')
}
