import type { CultureSubTag, TopicCluster } from '../contracts/glassnews'
import { tr } from '../i18n/runtime'

export const CULTURE_TAG_LABELS: Record<CultureSubTag, string> = {
  get 'music-rap'() { return tr('common.musicRap') },
  get 'film-ent'() { return tr('common.filmAndTelevisionEntertainment') },
  get 'gaming-acg'() { return tr('common.gamesAndAcg') },
  get 'pop-community'() { return tr('common.trendsAndCommunities') },
}
/** 子筛选条目需在渲染时按当前界面语言解析标签，不能用模块初始化快照。 */
export function getCultureSubfilterItems(): Array<{ id: 'all' | CultureSubTag; label: string }> {
  return [
    { id: 'all', label: tr('common.allEntertainment') },
    ...(Object.keys(CULTURE_TAG_LABELS) as CultureSubTag[]).map((id) => ({ id, label: CULTURE_TAG_LABELS[id] })),
  ]
}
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
  return tag === 'all' ? clusters : clusters.filter(c => new Set(resolveClusterCultureTags(c)).has(tag))
}
