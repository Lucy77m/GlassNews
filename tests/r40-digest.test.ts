import { it, expect } from 'vitest'
import type { TopicCluster } from '../src/contracts/glassnews'
import { DEFAULT_SETTINGS } from '../src/settings/defaults'
import { digestGroups } from '../src/views/pulse/front-page-digest-groups'

it('honors pins, excludes the front stories and general news, and takes two distinct hottest stories', () => {
  const clusters = ['hot', 'tech', 'tech', 'tech', 'tech', 'sports'].map((category, i) =>
    ({ category, id: String(i), heatIndex: i } as TopicCluster))
  const groups = digestGroups({
    navigation: { ...DEFAULT_SETTINGS.navigation, pinnedCategories: ['sports'] },
    exclude: ['4'], clusters: [...clusters, clusters[3]],
  })
  expect(groups.map(g => g.id)).toEqual(['sports', 'tech'])
  expect(groups[1].items.map(item => item.id)).toEqual(['3', '2'])
})
