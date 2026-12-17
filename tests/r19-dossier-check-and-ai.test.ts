import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

import type { DossierEvidencePacket } from '../src/contracts/dossier'
import { runDossierSelfCheck } from '../src/lib/dossier-self-check'
import { migrateDatabase } from '../electron/backend/database'
import { createDossier, listDossierDrafts } from '../electron/backend/dossier-store'
import {
  abortDossierAiRun,
  DOSSIER_AI_NOTICE,
  runDossierAiFactCheck,
  runDossierAiOutline,
  type DossierAiProviderConfig,
  type StructuredProviderCaller,
} from '../electron/backend/dossier-ai-runner'

const makeUrl = (host: string, path: string) => ['https:', '', host, path].join('/')

function makePacket(): DossierEvidencePacket {
  return {
    dossier: {
      id: 'dos-ai',
      title: '新能源汽车电池回收政策专题',
      angleNote: '聚焦真实一手法规与行业数据',
      targetPlatform: 'wechat',
      status: 'drafting',
      tags: ['新能源'],
      draftMarkdown: '',
      createdAt: '2026-12-17T08:00:00.000Z',
      updatedAt: '2026-12-17T09:00:00.000Z',
    },
    items: [],
    sources: [
      {
        refIndex: 1,
        sourceId: 'src-valid-1',
        platform: 'cls',
        sourceLabel: '财联社',
        region: 'cn',
        title: '工信部发布电池回收新规，要求回收率达到 85%',
        url: makeUrl('cls.cn', 'battery-1'),
        excerpt: '新规明确要求 2027 年动力电池回收利用率达到 85%。',
        observedAt: '2026-12-17T08:10:00.000Z',
        publishedAt: '2026-12-17T07:00:00.000Z',
        timeBasis: 'source-published',
        provenanceKind: 'primary_clue',
        isReprint: false,
        rumorSignal: 'none',
      },
      {
        refIndex: 2,
        sourceId: 'src-unknown-2',
        platform: 'weibo',
        sourceLabel: '微博',
        region: 'cn',
        title: '网传部分车企拟退出换电联盟',
        url: makeUrl('weibo.com', 'swap-rumor'),
        excerpt: '消息尚未得到车企官方确认。',
        observedAt: '2026-12-17T08:20:00.000Z',
        timeBasis: 'unknown',
        provenanceKind: 'earliest_observed',
        isReprint: false,
        rumorSignal: 'rumor',
      },
    ],
    reprintCollapsedCount: 0,
    timeline: [],
    verifiableDifferences: [],
    multiPerspectiveQuotes: [],
    highlights: [
      {
        id: 'hl-valid-1',
        articleUrl: makeUrl('cls.cn', 'battery-1'),
        articleTitle: '工信部发布电池回收新规',
        quoteText: '动力电池回收利用率达到 85%',
        note: '核心指标',
        color: 'amber',
        createdAt: '2026-12-17T08:15:00.000Z',
      },
    ],
    notes: [],
    rumorAlerts: [
      {
        topicId: 't-swap',
        headline: '网传部分车企拟退出换电联盟',
        rumorDomain: 'finance-biz',
        effectiveState: 'unverified',
        disclaimer: '以下状态依据公开报道文本自动整理，仅供信息核对参考，不构成官方事实裁决。',
      },
    ],
    hasUnverifiedOrDebunked: true,
    drafts: [],
    generatedAt: '2026-12-17T09:00:00.000Z',
    disclaimer: '以下状态依据公开报道文本自动整理，仅供信息核对参考，不构成官方事实裁决。',
  }
}

describe('R19 Wave W4 · Zero-AI deterministic self-check & evidence-bound mock AI runner', () => {
  it('flags invalid [n] refs, unverified numbers, missing rumor disclaimer and unknown-time assertions', () => {
    const packet = makePacket()
    const draft = [
      '据最新消息，行业补贴金额将高达 999 亿元 [99]。',
      '据报道，[2] 发布于 2026-12-10 指出车企已退出联盟。',
    ].join('\n')
    const report = runDossierSelfCheck(draft, packet)
    const kinds = new Set(report.issues.map((i) => i.kind))
    expect(kinds.has('invalid_citation_ref')).toBe(true)
    expect(kinds.has('missing_rumor_disclaimer')).toBe(true)
    expect(kinds.has('unverified_number_or_date')).toBe(true)
    expect(kinds.has('unknown_time_assertion')).toBe(true)
    expect(report.passed).toBe(false)

    // observed-only & feed-fallback must also trigger unknown_time_assertion, and platform reference headings must be skipped
    const observedPacket = makePacket()
    observedPacket.sources[1] = {
      ...observedPacket.sources[1],
      timeBasis: 'observed-only' as DossierEvidencePacket['sources'][number]['timeBasis'],
    }
    const observedDraft = [
      '⚠️ 风险提示：含未证实传闻。',
      '据报道，[2] 发布于 2026-12-10 指出车企已退出联盟。',
      '## 参考来源与可核对出处',
      '- [1] 2026-12-17 收录：工信部发布电池回收新规，预算 777 亿元。',
    ].join('\n')
    const observedReport = runDossierSelfCheck(observedDraft, observedPacket)
    expect(observedReport.issues.some((i) => i.kind === 'unknown_time_assertion')).toBe(true)
    expect(observedReport.issues.some((i) => i.kind === 'unverified_number_or_date' && i.message.includes('777'))).toBe(false)
  })

  it('runs AI outline & fact-check via 100% local Mock, strips hallucinated IDs and supports abort', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gn-r19-ai-'))
    const db = new DatabaseSync(join(dir, 'glassnews.db'))
    try {
      migrateDatabase(db)
      const created = createDossier(db, { title: '电池回收专题', targetPlatform: 'wechat' })
      const packet = makePacket()
      packet.dossier.id = created.id

      const provider: DossierAiProviderConfig = {
        providerId: 'mock-local',
        kind: 'ollama',
        baseUrl: ['http:', '', '127.0.0.1:11434'].join('/'),
        model: 'mock-model',
        tokenBudget: 8000,
      }

      const mockOutlineCaller: StructuredProviderCaller = async () => ({
        ok: true,
        text: JSON.stringify({
          titleSuggestions: ['电池回收新规深度拆解'],
          leadHook: '对照官文与行业传闻',
          sections: [
            {
              heading: '一、85% 回收率硬指标',
              points: ['工信部明确 2027 年回收率 85%'],
              citedSourceIds: ['src-valid-1', 'HALLUCINATED_SRC_999'],
              citedHighlightIds: ['hl-valid-1', 'HALLUCINATED_HL_888'],
              needsVerification: false,
            },
          ],
          rumorCaution: '换电联盟消息仍未证实',
        }),
        usage: { promptTokens: 200, completionTokens: 220, totalTokens: 420, estimated: false },
      })

      const outlineRes = await runDossierAiOutline(db, packet, 'wechat', provider, mockOutlineCaller)
      expect(outlineRes.ok).toBe(true)
      expect(outlineRes.payload?.aiNotice).toBe(DOSSIER_AI_NOTICE)
      expect(outlineRes.payload?.sections[0].citedSourceIds).toEqual(['src-valid-1'])
      expect(outlineRes.payload?.sections[0].citedHighlightIds).toEqual(['hl-valid-1'])
      expect(outlineRes.payload?.strippedHallucinatedIds).toContain('HALLUCINATED_SRC_999')
      expect(outlineRes.payload?.strippedHallucinatedIds).toContain('HALLUCINATED_HL_888')

      const mockFactCheckCaller: StructuredProviderCaller = async () => ({
        ok: true,
        text: JSON.stringify({
          summary: '发现 1 处数字无来源支撑',
          claims: [
            {
              claim: '补贴 999 亿元',
              verdict: 'missing_evidence',
              reason: '证据包中未见该金额',
              sourceId: 'FAKE_ID',
            },
            {
              claim: '2027 年回收率达到 85%',
              verdict: 'supported',
              reason: '财联社原文明确提及',
              sourceId: 'src-valid-1',
            },
          ],
        }),
        usage: { promptTokens: 150, completionTokens: 160, totalTokens: 310, estimated: false },
      })

      const fcRes = await runDossierAiFactCheck(db, packet, '补贴 999 亿元 [1]', provider, mockFactCheckCaller)
      expect(fcRes.ok).toBe(true)
      expect(fcRes.payload?.aiNotice).toBe(DOSSIER_AI_NOTICE)
      expect(fcRes.payload?.claims[0].sourceId).toBeUndefined()
      expect(fcRes.payload?.claims[1].sourceId).toBe('src-valid-1')
      expect(fcRes.payload?.strippedHallucinatedIds).toContain('FAKE_ID')

      // Verify abort handling
      const abortableCaller: StructuredProviderCaller = async (_in, _p, _s, options) => {
        return new Promise((resolve) => {
          options?.signal?.addEventListener('abort', () => {
            resolve({ ok: false, aborted: true, errorCode: undefined, error: '用户已取消' })
          })
          setTimeout(() => abortDossierAiRun(created.id), 10)
        })
      }
      const aborted = await runDossierAiOutline(db, packet, 'wechat', provider, abortableCaller)
      expect(aborted.ok).toBe(false)
      expect(aborted.status).toBe('aborted')

      // Unexpected throw in provider caller must finalize draft row as 'failed' (never stuck 'running')
      const throwingCaller: StructuredProviderCaller = async () => {
        throw new Error('ECONNRESET secret=sk-leak-999')
      }
      const failedRes = await runDossierAiOutline(
        db,
        packet,
        'wechat',
        { ...provider, secret: 'sk-leak-999' },
        throwingCaller,
      )
      expect(failedRes.ok).toBe(false)
      expect(failedRes.status).toBe('failed')
      expect(failedRes.errorCode).toBe('unexpected_error')
      expect(failedRes.errorMessage).not.toContain('sk-leak-999')

      // Token budget hard cap trims oversized prompt and caps maxOutputTokens
      let capturedPrompt = ''
      let capturedMaxOutput = 0
      const budgetCaller: StructuredProviderCaller = async (_in, prompt, _s, options) => {
        capturedPrompt = prompt
        capturedMaxOutput = options?.maxOutputTokens ?? 0
        return {
          ok: true,
          text: JSON.stringify({ summary: 'ok', claims: [] }),
          usage: { promptTokens: 500, completionTokens: 100, totalTokens: 600, estimated: false },
        }
      }
      const hugeDraft = '这是一段超长调研草稿内容，用于测试硬预算截断机制。'.repeat(600)
      const budgetRes = await runDossierAiFactCheck(
        db,
        packet,
        hugeDraft,
        { ...provider, tokenBudget: 2048 },
        budgetCaller,
      )
      expect(budgetRes.ok).toBe(true)
      expect(capturedPrompt).toContain('dossierTokenBudget 硬上限截断')
      expect(capturedMaxOutput).toBeLessThanOrEqual(2048)

      const drafts = listDossierDrafts(db, created.id)
      expect(drafts.length).toBeGreaterThanOrEqual(5)
      expect(drafts.some((d) => d.status === 'running')).toBe(false)
    } finally {
      db.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
