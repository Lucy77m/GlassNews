import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => join(tmpdir(), 'glassnews-r29-briefing') } }))

import { generateDailyBriefing, getDailyBriefing, listDailyBriefings, saveBriefingAiLead } from '../../electron/backend/briefing'
import { buildBroadsheetHtml } from '../../electron/backend/broadsheet-html-exporter'
import { migrateDatabase } from '../../electron/backend/database'
import { distinctWatchedTopics } from '../../src/core/briefing-stats-pure'
import type { DailyBriefingQuery } from '../../src/contracts/r8'

const at = '2026-04-17T08:15:00.000Z'
const now = new Date('2026-04-17T08:30:00.000Z')
const dateKey = '2026-04-17'
let db: DatabaseSync

function topic(id: string, category: string, tier: string, heat: number) {
  const sid = 'source-' + id
  db.prepare(`INSERT INTO topics (id,headline,neutral_summary,domain_theme,tags_json,heat_index,temperature_gap_score,temperature_gap_label,sparkline_json,has_debate,has_swarm,updated_at,category,ai_circle_tier)
    VALUES (?,?,?,'ai','[]',?,0,'','[]',0,0,?,?,?)`).run(id, 'headline-' + id, '', heat, at, category, tier)
  db.prepare(`INSERT INTO sources (id,url,platform,region,detected_lang,title,excerpt,published_at,captured_at,engagement_score,sentiment,content_hash,raw_payload,source_label)
    VALUES (?,?,'hn','cn','zh',?,'',?,?,90,'neutral',?,'{}','test')`).run(sid, 'https://example.com/' + id, 'Keyword ' + id, at, at, sid)
  db.prepare('INSERT INTO topic_sources(topic_id,source_id) VALUES(?,?)').run(id, sid)
}

function change(id: string, sequence: number, time = at) {
  db.prepare(`INSERT INTO topic_changes (id,topic_id,from_snapshot_id,to_snapshot_id,kind,summary,before_value,after_value,magnitude,direction,source_ids_json,evidence_quality,created_at)
    VALUES(?,?,'a','b','heat',?,'1','2',1,'up',?,'high',?)`).run(id + '-' + sequence, id, 'change ' + sequence, JSON.stringify(['source-' + id]), time)
}

const options = { now, dateKey, maxTopics: 3, boostKeywords: ['Keyword'], trackedTopicIds: ['core','broad','sports','finance'] }
const generate = (scope?: DailyBriefingQuery) => generateDailyBriefing({ ...options, ...scope }, db)

beforeEach(() => {
  db = new DatabaseSync(':memory:')
  db.function('gn_casefold', { deterministic: true, directOnly: true }, value => String(value).toLowerCase())
  migrateDatabase(db)
  topic('core','ai','core',11)
  topic('broad','tech','broad',18)
  topic('sports','sports','none',99)
  topic('finance','finance','none',95)
  topic('culture','culture','none',90)
  for (let i = 0; i < 4; i++) change('core', i)
  change('broad',0)
  change('sports',0)
  db.prepare(`INSERT INTO github_tracked_repos (key,repo_json,tags_json,note,release_ids_json,unread_json)
    VALUES ('demo/release','{"name":"demo/release"}','[]','','[]','[{"id":"v1","title":"GLOBAL-RELEASE"}]')`).run()
})
afterEach(() => db.close())

describe('R29 daily: category scope, unique change counts and exports', () => {
  it('ranks within the chosen category before the top-three cap; broad is opt-in and changes/keywords are scoped', () => {
    const core = generate({category:'ai'})
    expect(core.topTopics.map(t => t.topicId)).toEqual(['core'])
    expect(core.keywordHits.map(t => t.topicId)).toEqual(['core'])
    expect(core.watchedUpdates).toHaveLength(4)
    expect(core.watchedUpdates.every(change => change.topicId === 'core')).toBe(true)
    expect(core.watchedTopicCount).toBe(1)
    expect(core.leadSummary).toContain('1 条关注议题有新变化')
    expect(core.githubReleases).toHaveLength(0)
    const broad = generate({category:'ai',includeBroadAi:true})
    expect(broad.topTopics.map(t => t.topicId)).toEqual(['broad','core'])
    expect(broad.keywordHits.map(t => t.topicId).sort()).toEqual(['broad','core'])
    expect(broad.watchedTopicCount).toBe(2)
    expect(generate({category:'finance'}).topTopics.map(t => t.topicId)).toEqual(['finance'])
    const global = generate({category:'all'})
    expect(global.topTopics.map(t => t.topicId)).toEqual(['sports','finance','culture'])
    expect(global.githubReleases[0].title).toBe('GLOBAL-RELEASE')
  })

  it('counts all distinct watched topics before truncating detail rows', () => {
    for (let i = 10; i < 22; i++) change('core', i, '2026-04-17T08:25:00.000Z')
    const result = generate({category:'ai',includeBroadAi:true})
    expect(result.watchedUpdates).toHaveLength(10)
    expect(distinctWatchedTopics(result.watchedUpdates)).toBe(1)
    expect(new Set(result.watchedUpdates.map(c => c.changeId)).size).toBe(10)
    expect(result.watchedTopicCount).toBe(2)
    expect(result.leadSummary).toContain('2 条关注议题有新变化')
  })

  it('supports explicit custom memberships; invalid/empty filters do not silently widen to global', () => {
    const one = generate({category:'custom:desk',topicIds:['core','core']})
    expect(one.topTopics.map(t => t.topicId)).toEqual(['core'])
    expect(one.keywordHits.map(t => t.topicId)).toEqual(['core'])
    expect(generate({category:'custom:empty', topicIds:[]}).totalItems).toBe(0)
    expect(() => generate({category:'not-a-category' as DailyBriefingQuery['category']})).toThrow()
    expect(() => generate({category:'custom:desk',topicIds:['x'.repeat(257)]})).toThrow()
    expect(listDailyBriefings(14, db)).toEqual([])
  })

  it('never overwrites or inherits the archived global edition; HTML/PDF source selects the exact displayed snapshot', () => {
    generate()
    saveBriefingAiLead(dateKey, 'Global editor lead', db)
    const archive = getDailyBriefing(dateKey, db)
    const history = listDailyBriefings(14, db)
    const before = generate({category:'ai'})
    expect(before.previewRef).toBeTruthy()
    expect(before.aiPolishedLead).toBeUndefined()
    db.prepare("UPDATE topics SET headline='updated-core' WHERE id='core'").run()
    const after = generate({category:'ai'})
    const html = (ref?: string, date = dateKey) => buildBroadsheetHtml(db, {kind:'daily',dateKey:date,briefingPreviewRef:ref})
    expect(html(before.previewRef).html).toContain('headline-core')
    expect(html(before.previewRef).html).not.toContain('updated-core')
    expect(html(before.previewRef).html).not.toContain('headline-sports')
    expect(html(after.previewRef).html).toContain('updated-core')
    expect(html().html).toContain('headline-sports')
    expect(html('invalid').ok).toBe(false)
    expect(html(before.previewRef, '2026-04-16').ok).toBe(false)
    expect(getDailyBriefing(dateKey, db)).toEqual(archive)
    expect(listDailyBriefings(14, db)).toEqual(history)
  })
})
