import type { SourceItem } from '../../src/contracts/glassnews'
import { stripWireBoilerplate } from './clustering-ontology'
import { resolvePaywallHint, resolveSourceContentProfile } from './source-hygiene'
import { getAdapterById } from './sources/desktop-registry'

type RankedSource = SourceItem & { isReprint?: boolean }

function score(source: RankedSource) {
  const title = stripWireBoilerplate(source.title)
  const inRange = /[\u3400-\u9fff]/.test(title) ? title.length >= 12 && title.length <= 48 : title.length >= 28 && title.length <= 110
  const profile = resolveSourceContentProfile(source.platform, source.url, source.sourceLabel)
  const full = source.articleCached || getAdapterById(source.platform)?.hasFullText
  return { editorial: 10, wire: 6, community: 3, hotboard: 0 }[profile] +
    (inRange ? 5 : 0) + (full ? 3 : 0) + (source.articleCached ? 3 : 0) +
    (source.timeBasis === 'source-published' || source.timeBasis === 'source-updated' ? 3 : 0) +
    (source.excerpt?.trim() && source.excerpt.trim() !== title ? 2 : 0) +
    (source.region === 'cn' ? 3 : 0) - (source.isReprint ? 6 : 0) -
    (resolvePaywallHint(source.url) === 'hard' ? 7 : 0) - (title !== source.title.trim() ? 4 : 0)
}

/** 首位即代表来源。中外同题时先取中文来源，除非中文一侧只有热搜词条。 */
export function sortTopicSourcesByQuality<T extends RankedSource>(sources: T[]): T[] {
  if (sources.length < 2) return sources
  const ranked = sources.map(source => ({ source, points: score(source) })).sort((a, b) =>
    b.points - a.points || (a.source.sourceRank ?? 999) - (b.source.sourceRank ?? 999) ||
    Date.parse(b.source.publishedAt) - Date.parse(a.source.publishedAt) || a.source.id.localeCompare(b.source.id)
  ).map(item => item.source)
  const lead = ranked.find(source => source.region === 'cn' &&
    resolveSourceContentProfile(source.platform, source.url, source.sourceLabel) !== 'hotboard')
  return lead && lead !== ranked[0] ? [lead, ...ranked.filter(source => source !== lead)] : ranked
}

export function selectRepresentativeSource(sources: RankedSource[]): SourceItem | undefined {
  return sortTopicSourcesByQuality(sources)[0]
}
