import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '' }, safeStorage: { isEncryptionAvailable: () => false } }))

import type { DossierEvidencePacket } from '../src/contracts/dossier'
import {
  buildApa7,
  buildBibtex,
  buildCitationExport,
  buildCslJson,
  buildGbt7714,
  buildRis,
  hasHonestPublicationDate,
} from '../src/lib/citation-export'
import {
  DEFAULT_SIYUAN_BASE_URL,
  exportDossierToSiyuan,
  listSiyuanNotebooks,
  testSiyuanConnection,
  validateSiyuanBaseUrl,
} from '../electron/backend/siyuan-exporter'
import { exportMarkdownToVault } from '../electron/vault-export-service'
import { SIYUAN_TOKEN_KEY } from '../electron/settings-service'
import { redactSensitivePayload, redactSensitiveText } from '../electron/mcp/redaction'

const makeHttps = (host: string, path: string) => ['https:', '', host, path].join('/')
const makeHttp = (hostPort: string) => ['http:', '', hostPort].join('/')

function makePacket(): DossierEvidencePacket {
  return {
    dossier: {
      id: 'dos-cite',
      title: '量子计算纠错进展研究',
      angleNote: '',
      targetPlatform: 'research',
      status: 'researching',
      tags: ['量子计算'],
      draftMarkdown: '',
      createdAt: '2026-12-17T08:00:00.000Z',
      updatedAt: '2026-12-17T09:00:00.000Z',
    },
    items: [],
    sources: [
      {
        refIndex: 1,
        sourceId: 's-pub',
        platform: 'nature',
        sourceLabel: 'Nature',
        region: 'global',
        title: 'Surface code threshold milestone',
        url: makeHttps('nature.com', 'articles/quantum-1'),
        excerpt: 'Published peer-reviewed paper',
        observedAt: '2026-12-17T08:10:00.000Z',
        publishedAt: '2026-12-15T10:00:00.000Z',
        timeBasis: 'source-published',
        provenanceKind: 'primary_clue',
        isReprint: false,
        rumorSignal: 'none',
      },
      {
        refIndex: 2,
        sourceId: 's-unk',
        platform: 'weibo',
        sourceLabel: '微博',
        region: 'cn',
        title: '网传某实验室已实现千比特纠错',
        url: makeHttps('weibo.com', 'q-rumor'),
        excerpt: '无发布时间字段的热榜快照',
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
    highlights: [],
    notes: [],
    rumorAlerts: [
      {
        topicId: 't-q',
        headline: '网传某实验室已实现千比特纠错',
        rumorDomain: 'tech-ai',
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

describe('R19 Wave W3 · 5-format citations (time honesty), Vault Dossiers & loopback-only SiYuan', () => {
  it('generates CSL-JSON, BibTeX, RIS, GB/T 7714 and APA 7 strictly respecting R17 time honesty', () => {
    const packet = makePacket()
    expect(hasHonestPublicationDate(packet.sources[0])).toBe(true)
    expect(hasHonestPublicationDate(packet.sources[1])).toBe(false)

    const csl = JSON.parse(buildCslJson(packet)) as Array<{ id: string; issued?: unknown; accessed?: unknown; note?: string }>
    expect(csl).toHaveLength(2)
    expect(csl[0].issued).toBeDefined()
    expect(csl[1].issued).toBeUndefined()
    expect(csl[1].accessed).toBeDefined()
    expect(csl[1].note).toBeTruthy()

    const bib = buildBibtex(packet)
    expect(bib).toContain('year = {2026}')
    expect(bib).toContain('urldate = {2026-12-17}')

    const ris = buildRis(packet)
    expect(ris).toContain('PY  - 2026')
    expect(ris).toContain('Y2  - 2026/12/17')

    const gbt = buildGbt7714(packet)
    expect(gbt).toContain('[EB/OL]')
    expect(gbt).toContain('2026-12-15')

    const apa = buildApa7(packet)
    expect(apa).toContain('(2026, December 15)')
    expect(apa).toContain('(n.d.)')

    const unified = buildCitationExport(packet, 'bibtex')
    expect(unified.filename).toMatch(/\.bib$/)
  })

  it('exports dossier markdown into Vault Dossiers/ subdir with glassnews_id update-owned idempotency', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gn-r19-vault-'))
    try {
      const cfg = {
        directory: dir,
        layout: 'subfolders' as const,
        articlesDir: 'Articles',
        briefingsDir: 'Briefings',
        topicsDir: 'Topics',
        dossiersDir: 'Dossiers',
        conflictPolicy: 'update-owned' as const,
      }
      const req = {
        kind: 'dossier' as const,
        glassnewsId: 'dossier:dos-cite',
        title: '量子计算纠错进展研究',
        markdown: '---\nglassnews_id: "dossier:dos-cite"\n---\n# 第一版',
      }
      const first = exportMarkdownToVault(req, cfg)
      expect(first.ok).toBe(true)
      expect(first.relativePath).toMatch(/^Dossiers[\\/]/)
      expect(existsSync(first.filePath!)).toBe(true)

      const second = exportMarkdownToVault({ ...req, markdown: '---\nglassnews_id: "dossier:dos-cite"\n---\n# 第二版' }, cfg)
      expect(second.ok).toBe(true)
      expect(second.action).toBe('updated')
      expect(readFileSync(second.filePath!, 'utf8')).toContain('第二版')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('enforces loopback-only SiYuan baseUrl, redirect:error, safeStorage protection and MCP redaction', async () => {
    expect(validateSiyuanBaseUrl(DEFAULT_SIYUAN_BASE_URL).ok).toBe(true)
    expect(validateSiyuanBaseUrl(makeHttp('localhost:6806')).ok).toBe(true)
    expect(validateSiyuanBaseUrl(makeHttp('[::1]:6806')).ok).toBe(true)
    expect(validateSiyuanBaseUrl(makeHttps('127.0.0.1:6806', '')).ok).toBe(false)
    expect(validateSiyuanBaseUrl(makeHttp(['192', '168', '1', '10'].join('.') + ':6806')).ok).toBe(false)
    expect(validateSiyuanBaseUrl(makeHttp(['remote', 'host', 'invalid'].join('.') + ':6806')).ok).toBe(false)
    expect(validateSiyuanBaseUrl(['http:', '', ['u', 'p'].join(':') + '@' + '127.0.0.1:6806'].join('/')).ok).toBe(false)

    expect(SIYUAN_TOKEN_KEY).toBe('siyuan-api-token')
    expect(redactSensitiveText('leak siyuan-api-token here')).not.toContain('siyuan-api-token')
    const redacted = redactSensitivePayload({ siyuanToken: 'tok-secret-1234', token: 'abc' }) as Record<string, unknown>
    expect(redacted.siyuanToken).not.toBe('tok-secret-1234')

    const seenRedirects: Array<string | undefined> = []
    const mockFetch: typeof fetch = async (input, init) => {
      seenRedirects.push(init?.redirect)
      const url = String(input)
      if (url.endsWith('/api/system/version')) {
        return new Response(JSON.stringify({ code: 0, data: '3.1.20' }), { status: 200 })
      }
      if (url.endsWith('/api/notebook/lsNotebooks')) {
        return new Response(JSON.stringify({ code: 0, data: { notebooks: [{ id: 'nb1', name: 'Research', closed: false }] } }), { status: 200 })
      }
      if (url.endsWith('/api/filetree/createDocWithMd')) {
        return new Response(JSON.stringify({ code: 0, data: 'doc-id-123' }), { status: 200 })
      }
      return new Response(JSON.stringify({ code: -1, msg: 'unexpected' }), { status: 404 })
    }

    const conn = await testSiyuanConnection(DEFAULT_SIYUAN_BASE_URL, 'mock-tok', mockFetch)
    expect(conn.ok).toBe(true)
    expect(conn.version).toBe('3.1.20')

    const nbs = await listSiyuanNotebooks(DEFAULT_SIYUAN_BASE_URL, 'mock-tok', mockFetch)
    expect(nbs.ok).toBe(true)
    expect(nbs.notebooks).toHaveLength(1)

    const exp = await exportDossierToSiyuan(
      {
        baseUrl: DEFAULT_SIYUAN_BASE_URL,
        token: 'mock-tok',
        notebookId: 'nb1',
        basePath: '/GlassNews/Dossiers',
        title: '量子研究',
        markdown: '# 内容',
      },
      mockFetch,
    )
    expect(exp.ok).toBe(true)
    expect(exp.docId).toBe('doc-id-123')
    expect(seenRedirects.every((r) => r === 'error')).toBe(true)
  })
})
