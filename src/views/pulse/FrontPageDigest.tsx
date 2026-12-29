import { useI18n } from '@/i18n/useI18n'
import { resolveBuiltInCategoryOrder } from '@/lib/category-preferences'
import { CATEGORY_THEMES, getClusterCategoryTheme } from '@/lib/cluster-metrics'
import type { TopicCategory, TopicCluster } from '@/contracts/glassnews'
import type { DesktopSettingsV1 } from '@/settings/schema'

type DigestProps = {
  clusters: TopicCluster[]
  exclude: string[]
  navigation: DesktopSettingsV1['navigation']
  onSelectCategory: (id: TopicCategory) => void
  onOpenTopic: (id: string) => void
}

export function digestGroups({ clusters, exclude, navigation }: Pick<DigestProps, 'clusters' | 'exclude' | 'navigation'>) {
  const seen = new Set(exclude)
  const groups = new Map<TopicCategory, TopicCluster[]>()
  for (const topic of clusters) {
    const id = getClusterCategoryTheme(topic).id
    if (id === 'hot' || seen.has(topic.id)) continue
    seen.add(topic.id)
    const items = groups.get(id) ?? []
    items.push(topic)
    items.sort((a, b) => b.heatIndex - a.heatIndex)
    if (items.length > 2) items.pop()
    groups.set(id, items)
  }
  return resolveBuiltInCategoryOrder(navigation).flatMap(id => {
    const items = groups.get(id)
    return items ? [{ id, items }] : []
  })
}

export function FrontPageDigest(props: DigestProps) {
  const { t } = useI18n()
  const groups = digestGroups(props)
  if (groups.length < 2) return null
  return (
    <section className="gn-front-digest">
      <h3 className="gn-lead mb-3 font-semibold">{t('r40.digest')}</h3>
      <div>
        {groups.map(({ id, items }) => (
          <div key={id} data-cat={id}>
            <button type="button" className="gn-ui font-semibold hover:underline" onClick={() => props.onSelectCategory(id)}>
              {CATEGORY_THEMES[id].label}
            </button>
            {items.map(topic => <button type="button" key={topic.id} title={topic.headline}
              className="gn-ui mt-2 line-clamp-2 w-full text-left hover:underline"
              onClick={() => props.onOpenTopic(topic.id)}>{topic.headline}</button>)}
          </div>
        ))}
      </div>
    </section>
  )
}
