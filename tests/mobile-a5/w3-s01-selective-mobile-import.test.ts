import { describe, expect, it } from 'vitest'
import { exportMobileBackupV4, importMobileBackupV4 } from '@/mobile/engine/interop-service'
import { InMemoryMobileRepository } from '@/mobile/storage'

const at = '2026-01-08T14:00:00.000Z'
const url = 'https://example.org/news/story'
const weekly = { id: 'w', week_key: '2026-W02', range_start: at, range_end: at, generated_at: at,
  payload_json: JSON.stringify({ headline: 'A week', overview: 'A summary', topTopics: [], changes: [],
    reading: {}, dossiers: {}, sourceHealth: {}, caveats: [] }), topic_ids_json: '[]' }
async function fresh() { const repo = new InMemoryMobileRepository(); await repo.init(); return repo }

describe('A5 S01 reports and restores the common backup sections', () => {
  it('reads desktop section names, counts omissions without copying desktop-only documents or drafts', async () => {
    const source = { format: 'glassnews-backup', schemaVersion: 4, data: {
      articleHighlights: [{ id: 'hl', article_url: url, quote_text: 'sample', note: 'keep', created_at: at, updated_at: at }],
      r21: { audioPlaybackState: [{ audio_url: url, kind: 'podcast', position_sec: 17, duration_sec: 46, rate: 1, updated_at: at }],
        feedGroups: [{ id: 'g', name: 'Science', created_at: at, updated_at: at }],
        feedGroupMembers: [{ group_id: 'g', feed_url: url, feed_title: 'Science', created_at: at }], weeklyReviews: [weekly] },
      dossiers: { topicDossiers: [{ id: 'd', title: 'Dossier', angle_note: 'Check dates', created_at: at, updated_at: at }],
        dossierItems: [], dossierDrafts: [{ id: 'draft', text: 'synthetic-unsupported-draft' }] },
      r23: { savedSearches: [], localImportedDocs: [{ id: 'private-fixture', plain_text: 'synthetic-unsupported-document' }] },
    } }
    const json = JSON.stringify(source); const repo = await fresh()
    const result = await importMobileBackupV4(repo, json)
    expect(result).toMatchObject({ ok: true, importedHighlights: 1, importedAudioStates: 1, importedFeedGroups: 1,
      importedFeedGroupMembers: 1, importedWeeklyReviews: 1, importedDossiers: 1, skippedUnsupportedRecords: 2 })
    expect((await repo.listHighlights())[0]?.note).toBe('keep')
    expect((await repo.listAudioStates())[0]?.position_sec).toBe(17)
    expect((await repo.listFeedGroupMembers())[0]?.group_id).toBe('g')
    expect((await repo.getWeeklyReview(weekly.week_key))?.payload_json).toBe(weekly.payload_json)
    expect((await repo.getTopicDossier('d'))?.angle).toBe('Check dates')
    expect(JSON.stringify(await exportMobileBackupV4(repo))).not.toContain('synthetic-unsupported')
    expect(JSON.stringify(source)).toBe(json)
  })

  it('keeps a valid mobile-exported week, skips a malformed review without writing it, and reports the difference', async () => {
    const repo = await fresh(); await repo.upsertWeeklyReview(weekly)
    const outgoing = await exportMobileBackupV4(repo)
    outgoing.data.r21!.weeklyReviews.push({ ...weekly, id: 'bad', week_key: 'invalid', payload_json: 'invalid JSON' })
    const target = await fresh(); const result = await importMobileBackupV4(target, JSON.stringify(outgoing))
    expect(result).toMatchObject({ ok: true, importedWeeklyReviews: 1, skippedInvalidRecords: 1, skippedUnsupportedRecords: 0 })
    expect((await target.listWeeklyReviews()).map(x => x.id)).toEqual(['w'])
  })
})
