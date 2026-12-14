import type { CultureSubTag, TopicCluster } from '../contracts/glassnews'

export const CULTURE_TAG_LABELS: Record<CultureSubTag, string> = {
  'music-rap': '音乐与说唱',
  'film-ent': '影视娱乐',
  'gaming-acg': '游戏与ACG',
  'pop-community': '潮流与社区',
}
export const CULTURE_SUBFILTER_ITEMS = [
  { id: 'all' as const, label: '全部文娱' },
  ...Object.entries(CULTURE_TAG_LABELS).map(([id, label]) => ({ id: id as CultureSubTag, label })),
]
const patterns: Record<CultureSubTag, RegExp> = {
  'music-rap': /\b(kanye|ye|hip[ -]?hop|rap|rapper|drake|kendrick|billboard|grammys?|pitchfork|hiphopdx|xxl|nme|rolling stone|stereogum|consequence|album|tour|concert|music|songs?|taylor swift)\b|专辑|说唱|嘻哈|歌手|演唱会|音乐|乐队|侃爷|格莱美/i,
  'film-ent': /\b(movies?|films?|box office|hollywood|oscars?|emmy|variety|tmz|thr|deadline|vulture|celebrity|tv|series|netflix|disney)\b|电影|票房|电视剧|综艺|明星|演员|导演|短剧|奥斯卡/i,
  'gaming-acg': /\b(games?|gaming|steam|nintendo|switch|playstation|xbox|ign|polygon|kotaku|eurogamer|anime|manga)\b|二次元|动漫|番剧|游研社|机核|触乐|手游|游戏|漫展|电竞/i,
  'pop-community': /\b(fashion|sneakers?|yeezy|streetwear|viral|creator|podcast|youtube|tieba|bilibili)\b|b站|贴吧|潮玩|摄影|播客|网红/i,
}

export function detectCultureSubtags(text: string, media = ''): CultureSubTag[] {
  return (Object.keys(patterns) as CultureSubTag[]).filter(tag => patterns[tag].test(media + ' ' + text))
}

export function resolveClusterCultureTags(cluster: TopicCluster): CultureSubTag[] {
  const tags = new Set(cluster.cultureTags)
  for (const source of cluster.sources) {
    for (const tag of source.cultureTags ?? detectCultureSubtags(source.title, source.sourceLabel || source.platform)) tags.add(tag)
  }
  return tags.size ? [...tags] : ['pop-community']
}

export function filterCultureClustersBySubtag(clusters: TopicCluster[], tag: CultureSubTag | 'all') {
  return tag === 'all' ? clusters : clusters.filter(c => resolveClusterCultureTags(c).includes(tag))
}
