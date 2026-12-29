import type { TopicCluster } from '@/contracts/glassnews'
import { tr } from '@/i18n/runtime'

export const SAMPLE_CLUSTER: TopicCluster = {
  id: 'proof-sample',
  get headline() { return tr('settings.openSourceInferenceEngineThroughput') },
  get neutralSummary() { return tr('settings.inThePast24Hours') },
  domainTheme: 'ai',
  get tags() { return [tr('settings.openSourceReasoning'), tr('settings.benchmark')] },
  heatIndex: 88,
  temperatureGapScore: 74,
  get temperatureGapLabel() { return tr('settings.chineseFocusesOnImplementationCost') },
  sparkline24h: [20, 28, 35, 42, 60, 74, 88],
  cnStances: [
    {
      platform: 'zhihu',
      region: 'cn',
      sentimentScore: 0.34,
      heatShare: 58,
      get stanceSummary() { return tr('settings.payAttentionToTheSignificant') },
      representativeQuotes: [
        {
          get text() { return tr('settings.ifHighConcurrencyCanBe') },
          sourceId: 'S1',
          url: 'https://example.com/s1',
        },
      ],
    },
  ],
  enStances: [
    {
      platform: 'hn',
      region: 'en',
      sentimentScore: -0.18,
      heatShare: 42,
      get stanceSummary() { return tr('settings.requiresTheDisclosureOfFull') },
      representativeQuotes: [
        {
          text: 'Need full p99 tail latency curves before calling it a production win.',
          sourceId: 'S2',
          url: 'https://example.com/s2',
        },
      ],
    },
  ],
  sources: [
    {
      id: 'S1',
      platform: 'zhihu',
      region: 'cn',
      get title() { return tr('settings.localTestNotes') },
      get excerpt() { return tr('settings.summaryOfSingleCardThroughput') },
      url: 'https://example.com/s1',
      publishedAt: new Date().toISOString(),
      engagementScore: 84,
      sentiment: 'positive',
    },
    {
      id: 'S2',
      platform: 'hn',
      region: 'en',
      title: 'Latency reproducibility thread',
      excerpt: 'Benchmark methodology discussion.',
      url: 'https://example.com/s2',
      publishedAt: new Date().toISOString(),
      engagementScore: 79,
      sentiment: 'mixed',
    },
  ],
  hasDebate: true,
  hasSwarm: true,
  updatedAt: new Date().toISOString(),
}
