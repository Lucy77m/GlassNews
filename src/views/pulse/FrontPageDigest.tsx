import { useI18n } from '@/i18n/useI18n'
import { CATEGORY_THEMES } from '@/lib/cluster-metrics'
import type { TopicCategory } from '@/contracts/glassnews'
import { digestGroups, type DigestInput } from './front-page-digest-groups'

type DigestProps = DigestInput & {
  onSelectCategory: (id: TopicCategory) => void
  onOpenTopic: (id: string) => void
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
