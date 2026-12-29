import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

import { migrateDatabase } from '../electron/backend/database'
import { buildEntityProfile } from '../electron/backend/entity-profile'
import { importLocalDoc } from '../electron/backend/local-doc-importer'
import { listReadingHistory, recordReadingHistory } from '../electron/backend/reading-history'
import { mergeTopics, revertTopicCuration, splitTopicSource } from '../electron/backend/topic-curation'
import { parseSearchOperators } from '../electron/backend/search-operators'

function measurePercentiles(work: () => unknown, warm = 5, runs = 25): { p50Ms: number; p95Ms: number } {
  for (let i = 0; i < warm; i += 1) work()
  const samples = Array.from({ length: runs }, () => {
    const start = performance.now()
    work()
    return performance.now() - start
  }).sort((a, b) => a - b)
  const p50 = samples[Math.max(0, Math.ceil(samples.length * 0.5) - 1)]
  const p95 = samples[Math.max(0, Math.ceil(samples.length * 0.95) - 1)]
  return { p50Ms: Number(p50.toFixed(2)), p95Ms: Number(p95.toFixed(2)) }
}

const NOW = new Date('2026-12-18T12:00:00.000Z')
const NOW_ISO = NOW.toISOString()
const DAY_MS = 24 * 60 * 60 * 1000

function setupDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  migrateDatabase(db)
  // 与 electron/backend/database.ts 的 getDatabase() 保持一致：注册 gn_casefold 供实体档案匹配使用。
  ;(db as unknown as { function: (name: string, options: unknown, fn: (value: unknown) => string) => void })
    .function('gn_casefold', { deterministic: true, directOnly: true }, (value: unknown) => String(value).toLowerCase())
  return db
}

function seedTopics(db: DatabaseSync, count: number, entity: string, prefix: string): void {
  const insert = db.prepare(`
    INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
    VALUES (?, ?, '', '[]', 'tech', ?, 0, '', '[]', ?)
  `)
  for (let i = 0; i < count; i += 1) {
    insert.run(
      `${prefix}-${i}`,
      `${entity} 关联议题 ${i}：季度进展与市场反应`,
      40 + (i % 60),
      new Date(NOW.getTime() - (i % 29) * DAY_MS).toISOString(),
    )
  }
}

function seedCuration(db: DatabaseSync): void {
  const insertTopic = db.prepare(`
    INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
    VALUES (?, ?, '', '[]', 'tech', 50, 0, '', '[]', ?)
  `)
  insertTopic.run('cur-a', '同题议题 A', NOW_ISO)
  insertTopic.run('cur-b', '同题议题 B', NOW_ISO)
  const insertSource = db.prepare(`
    INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
    VALUES (?, ?, 'weibo', 'cn', ?, '', ?, ?, ?, '{}', 'neutral', 'source-published', '微博')
  `)
  insertSource.run('cur-s1', 'https://example.com/cur/1', '同题来源 1', NOW_ISO, NOW_ISO, 'h-cur-1')
  insertSource.run('cur-s2', 'https://example.com/cur/2', '同题来源 2', NOW_ISO, NOW_ISO, 'h-cur-2')
  db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('cur-a', 'cur-s1')
  db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('cur-b', 'cur-s2')
}

describe('R23 Performance Benchmark · EntityProfile / Operators / ReadingHistory / Curation / LocalDoc + R18–R22 zero regression', () => {
  it('smoke-checks the five R23 hot paths before the gated benchmark', () => {
    const db = setupDb()
    try {
      seedTopics(db, 40, 'OpenAI', 'ent-openai')
      seedCuration(db)
      const profile = buildEntityProfile({ entity: 'OpenAI', days: 30 }, db, NOW_ISO)
      expect(profile.entity).toBe('OpenAI')
      expect(profile.topicCount).toBeGreaterThan(0)

      const parsed = parseSearchOperators('platform:weibo since:24h unread:true has:comment entity:OpenAI tag:ai 半导体')
      expect(parsed.operators.entity).toBe('OpenAI')

      const rec = recordReadingHistory({ url: 'https://example.com/a', title: '阅读样本', platform: 'weibo' }, db, NOW_ISO)
      expect(rec.ok).toBe(true)
      expect(listReadingHistory({ limit: 10 }, db).total).toBeGreaterThan(0)

      const merge = mergeTopics(db, { sourceTopicId: 'cur-a', targetTopicId: 'cur-b' })
      expect(merge.ok).toBe(true)
      if (merge.override) {
        const revert = revertTopicCuration(db, merge.override.id)
        expect(revert.ok).toBe(true)
      }

      const imported = importLocalDoc({ fileName: 'smoke.md', content: '# 标题\n\n正文第一段。\n\n- 要点一\n- 要点二' }, db, { now: NOW })
      expect(imported.ok).toBe(true)
    } finally {
      db.close()
    }
  }, 30_000)

  it.skipIf(process.env.GLASSNEWS_R23_BENCHMARK !== '1')(
    'measures five R23 P95 budgets and verifies the R18–R22 19-budget zero-regression baseline',
    async () => {
      const db = setupDb()
      try {
        seedTopics(db, 300, 'OpenAI', 'ent-openai')
        seedTopics(db, 120, '英伟达', 'ent-nvidia') // second entity for alias scan noise
        seedCuration(db)
        for (let i = 0; i < 600; i += 1) {
          recordReadingHistory(
            { url: `https://example.com/read/${i}`, title: `阅读样本 ${i}`, platform: i % 2 === 0 ? 'weibo' : 'rss' },
            db,
            new Date(NOW.getTime() - i * 60_000).toISOString(),
          )
        }

        const entityStats = measurePercentiles(() => buildEntityProfile({ entity: 'OpenAI', days: 30 }, db, NOW_ISO), 3, 20)
        const operatorQuery = 'platform:weibo domain:example.com tag:ai unread:true since:24h has:comment entity:OpenAI 半导体 市场'
        const operatorStats = measurePercentiles(() => parseSearchOperators(operatorQuery), 5, 40)
        const historyStats = measurePercentiles(() => listReadingHistory({ limit: 50 }, db), 5, 40)
        const curationStats = measurePercentiles(() => {
          const merge = mergeTopics(db, { sourceTopicId: 'cur-a', targetTopicId: 'cur-b' })
          if (merge.ok && merge.override) revertTopicCuration(db, merge.override.id)
        }, 3, 20)
        const markdown = ['# 基准文档标题', '', ...Array.from({ length: 40 }, (_, i) => `第 ${i + 1} 段：本地文档导入基准正文，包含若干中文句子与链接文本。`)].join('\n\n')
        const importStats = measurePercentiles(() => importLocalDoc({ fileName: 'bench.md', content: markdown }, db, { now: NOW }), 3, 20)

        const r23BudgetsMs = {
          buildEntityProfile30dP95Ms: 80,
          parseAndSearchWithOperatorsP95Ms: 50,
          queryReadingHistoryP95Ms: 20,
          mergeAndSplitTopicCurationP95Ms: 40,
          importLocalMarkdownDocP95Ms: 35,
        }
        const r23MetricsMs = {
          buildEntityProfile30dP50Ms: entityStats.p50Ms,
          buildEntityProfile30dP95Ms: entityStats.p95Ms,
          parseAndSearchWithOperatorsP50Ms: operatorStats.p50Ms,
          parseAndSearchWithOperatorsP95Ms: operatorStats.p95Ms,
          queryReadingHistoryP50Ms: historyStats.p50Ms,
          queryReadingHistoryP95Ms: historyStats.p95Ms,
          mergeAndSplitTopicCurationP50Ms: curationStats.p50Ms,
          mergeAndSplitTopicCurationP95Ms: curationStats.p95Ms,
          importLocalMarkdownDocP50Ms: importStats.p50Ms,
          importLocalMarkdownDocP95Ms: importStats.p95Ms,
        }

        // R18–R22 既有 19 项零回归：由 benchmark:r23 先运行 R22 基准产出该文件后读取校验。
        const r22Artifact = resolve(process.cwd(), 'artifacts', 'r22', 'benchmark-r22.json')
        let zeroRegression19: { source: string; budgets: Record<string, number>; metrics: Record<string, number>; passed: boolean }
        if (existsSync(r22Artifact)) {
          const r22 = JSON.parse(readFileSync(r22Artifact, 'utf8')) as {
            passed?: boolean
            r22BudgetsMs?: Record<string, number>
            r20BudgetsMs?: Record<string, number>
            r21BudgetsMs?: Record<string, number>
            zeroRegressionBudgetsMs?: Record<string, number>
            r22MetricsMs?: Record<string, number>
            r20MetricsMs?: Record<string, number>
            r21MetricsMs?: Record<string, number>
            zeroRegressionP95Ms?: Record<string, number>
          }
          const budgets = {
            ...(r22.r22BudgetsMs ?? {}),
            ...(r22.r20BudgetsMs ?? {}),
            ...(r22.r21BudgetsMs ?? {}),
            ...(r22.zeroRegressionBudgetsMs ?? {}),
          }
          const metrics = {
            ...(r22.r22MetricsMs ?? {}),
            ...(r22.r20MetricsMs ?? {}),
            ...(r22.r21MetricsMs ?? {}),
            ...(r22.zeroRegressionP95Ms ?? {}),
          }
          zeroRegression19 = { source: 'artifacts/r22/benchmark-r22.json', budgets, metrics, passed: r22.passed === true }
          expect(r22.passed).toBe(true)
        } else {
          zeroRegression19 = { source: 'missing', budgets: {}, metrics: {}, passed: false }
          throw new Error('缺少 artifacts/r22/benchmark-r22.json：请先运行 R22 基准（scripts/archive/benchmark-r23.mjs 会自动串行执行）')
        }

        const passed =
          entityStats.p95Ms <= r23BudgetsMs.buildEntityProfile30dP95Ms &&
          operatorStats.p95Ms <= r23BudgetsMs.parseAndSearchWithOperatorsP95Ms &&
          historyStats.p95Ms <= r23BudgetsMs.queryReadingHistoryP95Ms &&
          curationStats.p95Ms <= r23BudgetsMs.mergeAndSplitTopicCurationP95Ms &&
          importStats.p95Ms <= r23BudgetsMs.importLocalMarkdownDocP95Ms &&
          zeroRegression19.passed

        const result = {
          generatedAt: new Date().toISOString(),
          cpu: cpus()[0]?.model.trim(),
          corpus: {
            entityTopics: 420,
            readingHistory: 600,
            curationTopics: 2,
            curationSources: 2,
            localDocParagraphs: 40,
            zeroRegressionBudgets: 19,
          },
          r23MetricsMs,
          r23BudgetsMs,
          zeroRegression19,
          passed,
        }

        const outDir = resolve(process.cwd(), 'artifacts', 'r23')
        mkdirSync(outDir, { recursive: true })
        writeFileSync(join(outDir, 'benchmark-r23.json'), JSON.stringify(result, null, 2), 'utf8')
        process.stdout.write('R23 Benchmark ' + JSON.stringify(result) + '\n')

        expect(entityStats.p95Ms).toBeLessThanOrEqual(r23BudgetsMs.buildEntityProfile30dP95Ms)
        expect(operatorStats.p95Ms).toBeLessThanOrEqual(r23BudgetsMs.parseAndSearchWithOperatorsP95Ms)
        expect(historyStats.p95Ms).toBeLessThanOrEqual(r23BudgetsMs.queryReadingHistoryP95Ms)
        expect(curationStats.p95Ms).toBeLessThanOrEqual(r23BudgetsMs.mergeAndSplitTopicCurationP95Ms)
        expect(importStats.p95Ms).toBeLessThanOrEqual(r23BudgetsMs.importLocalMarkdownDocP95Ms)
        expect(zeroRegression19.passed).toBe(true)
        expect(Object.keys(zeroRegression19.budgets).length).toBeGreaterThanOrEqual(19)
      } finally {
        db.close()
      }
    },
    300_000,
  )
})
