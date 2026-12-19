import { createMobileRepository, type MobileSourceRow, type MobileTopicRow } from '@/mobile/storage'

/** Called only by the E2E browser in its fresh, isolated local origin; never shipped. */
export async function seedA5Ui() {
  const repo = await createMobileRepository()
  if (repo.driverName !== 'indexeddb') throw new Error('A5 browser fixture needs a fresh persistent browser profile')
  const now = new Date().toISOString()
  await repo.saveSettings({ locale: 'en-US', followSystemDark: false, wifiAutoRefreshOnLaunch: false })
  const title = 'A5 synthetic long-form report'
  const item: MobileSourceRow = {
    id: 'ui-reporter', platform: 'rss', region: 'global', detected_lang: 'en', title,
    url: 'https://read.a5.example.test/dispatch', normalized_url: 'https://read.a5.example.test/dispatch',
    excerpt: 'Isolated exercise for the reader interface', author_handle: '', published_at: now, source_updated_at: null,
    captured_at: now, time_basis: 'published', category: 'tech', source_rank: 1, heat_raw: '80', network_tier: 'global',
    engagement_score: 50, is_ai_related: 0, ai_tags_json: '[]', culture_tags_json: '[]',
    source_label: 'Synthetic A5', content_hash: 'ui-fixture-content', raw_payload: '{}',
  }
  const topic: MobileTopicRow = {
    id: 'ui-topic', headline: title, neutral_summary: '', category: 'tech', tags_json: '[]', heat_index: 80,
    temperature_gap_score: 0, temperature_gap_label: '', is_ai_related: 0, ai_tags_json: '[]', culture_tags_json: '[]', updated_at: now,
  }
  await repo.upsertSources([item])
  await repo.replaceTopicsAndLinks([topic], [{ topic_id: topic.id, source_id: item.id }])
  await repo.upsertAdapterState({ adapter_id: 'ui-fixture-source', enabled: 1, network_tier: 'global', last_synced_at: now,
    last_success_at: null, last_error: 'A5 synthetic source failed', consecutive_failures: 1, item_count: 0, error_kind: null })
}
