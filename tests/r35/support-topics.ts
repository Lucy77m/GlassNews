import { DatabaseSync } from 'node:sqlite'
import type { AutomationRule } from '@/contracts/automation'
import { emptyRuleActions, emptyRuleConditions } from '@/contracts/automation'
import { migrateDatabase } from '../../electron/backend/database'

export const NOW = Date.parse('2026-12-20T04:00:00.000Z')
export const daysAgo = (days: number) => new Date(NOW - days * 86_400_000).toISOString()

export function memoryDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  db.function('gn_casefold', { deterministic: true, directOnly: true }, (value) => String(value).toLowerCase())
  migrateDatabase(db)
  return db
}

export function addTopics(db: DatabaseSync, topics: { id: string; headline: string; at: string; heat?: number; platforms?: string[]; category?: string }[]) {
  const topic = db.prepare(`INSERT INTO topics (id,headline,neutral_summary,tags_json,category,heat_index,temperature_gap_score,temperature_gap_label,sparkline_json,updated_at)
    VALUES (?,?,?,'[]',?,?,0,'','[1,2,3]',?)`)
  const source = db.prepare(`INSERT INTO sources (id,url,platform,region,title,excerpt,published_at,captured_at,content_hash,raw_payload,sentiment,time_basis,source_label)
    VALUES (?,?,?,'cn',?,?,?,?,?,'{}','neutral','source-published',?)`)
  const link = db.prepare('INSERT INTO topic_sources (topic_id,source_id) VALUES (?,?)')
  db.exec('BEGIN')
  for (const { id, headline, at, heat = 50, platforms = ['cls'], category = 'tech' } of topics) {
    topic.run(id, headline, headline, category, heat, at)
    for (const platform of platforms) {
      const key = `${id}-${platform}`
      source.run(key, `https://example.org/${key}`, platform, headline, `${headline}的摘要`, at, at, key, platform)
      link.run(id, key)
    }
  }
  db.exec('COMMIT')
}

export const makeRule = (id: string, conditions: Partial<AutomationRule['conditions']>, actions: Partial<AutomationRule['actions']> = {}, enabled = true): AutomationRule => ({
  id, name: `规则 ${id}`, enabled, createdAt: daysAgo(0), updatedAt: daysAgo(0),
  conditions: { ...emptyRuleConditions(), ...conditions }, actions: { ...emptyRuleActions(), ...actions },
})
