import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  dialog: {
    showOpenDialog: vi.fn(),
    showSaveDialog: vi.fn(),
  },
}))

import {
  exportMarkdownToVault,
  extractFrontmatterGlassnewsId,
  resolveSafeVaultPath,
  sanitizeVaultSubdir,
  sanitizeWindowsFilename,
} from '../electron/vault-export-service'
import type { ArticleDocument } from '../src/contracts/backend'
import type { SourceItem } from '../src/contracts/glassnews'
import type { ArticleHighlight, DailyBriefing } from '../src/contracts/r8'
import {
  buildArticleMarkdown,
  buildBriefingMarkdown,
  buildHighlightsDigestMarkdown,
} from '../src/lib/export-markdown'
import { DEFAULT_SETTINGS } from '../src/settings/defaults'

const tempDirs: string[] = []

function makeVaultDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'gn-vault-test-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch {
      // ignore cleanup race
    }
  }
})

describe('R8 Wave 3: Windows filename sanitization & path traversal guard', () => {
  it('sanitizes illegal characters, trailing dots/spaces, and Windows reserved device names', () => {
    expect(sanitizeWindowsFilename('AI: Next/Gen* <2026>?...  ')).toBe('AI Next Gen 2026')
    expect(sanitizeWindowsFilename('CON')).toBe('_CON')
    expect(sanitizeWindowsFilename('prn.md')).toBe('_prn')
    expect(sanitizeWindowsFilename('AUX')).toBe('_AUX')
    expect(sanitizeWindowsFilename('NUL')).toBe('_NUL')
    expect(sanitizeWindowsFilename('COM1')).toBe('_COM1')
    expect(sanitizeWindowsFilename('LPT9')).toBe('_LPT9')
    expect(sanitizeWindowsFilename('   ...   ', 'fallback')).toBe('fallback')
  })

  it('rejects path traversal and absolute subdirs in resolveSafeVaultPath', () => {
    const vaultDir = makeVaultDir()
    expect(sanitizeVaultSubdir('../escape')).toBeNull()
    expect(sanitizeVaultSubdir('Articles/../../escape')).toBeNull()
    expect(sanitizeVaultSubdir('C:\\Windows\\System32')).toBeNull()

    const traversal = resolveSafeVaultPath(vaultDir, '../outside', 'note')
    expect(traversal.ok).toBe(false)

    const relativeVault = resolveSafeVaultPath('relative/vault', 'Articles', 'note')
    expect(relativeVault.ok).toBe(false)

    const valid = resolveSafeVaultPath(vaultDir, 'Articles', 'Deep Dive: 2026')
    expect(valid.ok).toBe(true)
    if (valid.ok) {
      expect(valid.relativePath).toBe('Articles/Deep Dive 2026.md')
    }
  })

  it('extracts glassnews_id from YAML frontmatter safely', () => {
    expect(
      extractFrontmatterGlassnewsId('---\nglassnews_id: "article:https://example.com/a"\ntitle: "A"\n---\n# A'),
    ).toBe('article:https://example.com/a')
    expect(
      extractFrontmatterGlassnewsId("---\nglassnews_id: 'topic:t-1'\n---\nbody"),
    ).toBe('topic:t-1')
    expect(extractFrontmatterGlassnewsId('# Hand-written note without frontmatter')).toBeNull()
    expect(extractFrontmatterGlassnewsId('---\ntitle: "No id"\n---\nbody')).toBeNull()
  })
})

describe('R8 Wave 3: Local vault export ownership & conflict policies', () => {
  it('updates owned files atomically when glassnews_id matches under update-owned', () => {
    const vaultDir = makeVaultDir()
    const vault = { ...DEFAULT_SETTINGS.vault, directory: vaultDir, conflictPolicy: 'update-owned' as const }

    const first = exportMarkdownToVault(
      {
        kind: 'article',
        glassnewsId: 'article:https://example.com/post-1',
        title: 'AI Chip Roadmap',
        markdown: '---\nglassnews_id: "article:https://example.com/post-1"\n---\n# v1\n',
      },
      vault,
    )
    expect(first.ok).toBe(true)
    expect(first.action).toBe('created')
    expect(first.relativePath).toBe('Articles/AI Chip Roadmap.md')

    const second = exportMarkdownToVault(
      {
        kind: 'article',
        glassnewsId: 'article:https://example.com/post-1',
        title: 'AI Chip Roadmap',
        markdown: '---\nglassnews_id: "article:https://example.com/post-1"\n---\n# v2\n',
      },
      vault,
    )
    expect(second.ok).toBe(true)
    expect(second.action).toBe('updated')
    expect(second.filePath).toBe(first.filePath)
    expect(readFileSync(second.filePath!, 'utf8')).toContain('# v2')
  })

  it('never overwrites non-owned user files and suffixes -2 / -3 instead', () => {
    const vaultDir = makeVaultDir()
    const vault = { ...DEFAULT_SETTINGS.vault, directory: vaultDir, layout: 'flat' as const }
    const manualFile = join(vaultDir, 'My Note.md')
    writeFileSync(manualFile, '# User hand-written note\nDo not overwrite me.\n', 'utf8')

    const first = exportMarkdownToVault(
      {
        kind: 'article',
        glassnewsId: 'article:https://example.com/manual-collision',
        title: 'My Note',
        markdown: '---\nglassnews_id: "article:https://example.com/manual-collision"\n---\n# Export 1\n',
      },
      vault,
    )
    expect(first.ok).toBe(true)
    expect(first.action).toBe('suffixed')
    expect(first.relativePath).toBe('My Note-2.md')
    expect(readFileSync(manualFile, 'utf8')).toContain('Do not overwrite me.')

    const second = exportMarkdownToVault(
      {
        kind: 'article',
        glassnewsId: 'article:https://example.com/other-id',
        title: 'My Note',
        markdown: '---\nglassnews_id: "article:https://example.com/other-id"\n---\n# Export 2\n',
      },
      vault,
    )
    expect(second.ok).toBe(true)
    expect(second.action).toBe('suffixed')
    expect(second.relativePath).toBe('My Note-3.md')
    expect(existsSync(join(vaultDir, 'My Note-3.md'))).toBe(true)
  })

  it('always suffixes when conflictPolicy is suffix even if glassnews_id matches', () => {
    const vaultDir = makeVaultDir()
    const vault = { ...DEFAULT_SETTINGS.vault, directory: vaultDir, conflictPolicy: 'suffix' as const }
    const req = {
      kind: 'briefing' as const,
      glassnewsId: 'briefing:2026-04-17',
      title: '2026-04-17',
      markdown: '---\nglassnews_id: "briefing:2026-04-17"\n---\n# Briefing\n',
    }

    const first = exportMarkdownToVault(req, vault)
    const second = exportMarkdownToVault(req, vault)
    expect(first.ok && first.action === 'created').toBe(true)
    expect(second.ok && second.action === 'suffixed').toBe(true)
    expect(second.relativePath).toBe('Briefings/2026-04-17-2.md')
  })
})

describe('R8 Wave 3: Markdown builders (article, briefing, highlights digest)', () => {
  it('builds article markdown with frontmatter glassnews_id, note, quote callouts, body & translations', () => {
    const source: SourceItem = {
      id: 'src-1',
      platform: 'hn',
      sourceLabel: 'Hacker News',
      region: 'global',
      title: 'Open Models in 2026',
      excerpt: 'Summary excerpt',
      url: 'https://example.com/open-models',
      publishedAt: '2026-04-17T08:00:00.000Z',
      engagementScore: 90,
      sentiment: 'neutral',
    }
    const doc: Pick<ArticleDocument, 'title' | 'byline' | 'siteName' | 'publishedAt' | 'blocks' | 'plainText'> = {
      title: 'Open Models in 2026',
      byline: 'Jane Doe',
      siteName: 'Example Tech',
      publishedAt: '2026-04-17T08:00:00.000Z',
      blocks: [
        { type: 'heading', level: 2, text: 'Key Findings' },
        { type: 'paragraph', text: 'Local inference is faster than ever.' },
      ],
      plainText: 'Key Findings Local inference is faster than ever.',
    }
    const highlights: ArticleHighlight[] = [
      {
        id: 'hl-1',
        articleUrl: source.url,
        normalizedUrl: 'https://example.com/open-models',
        articleTitle: source.title,
        platform: 'hn',
        sourceLabel: 'Hacker News',
        blockIndex: 1,
        startOffset: 0,
        endOffset: 15,
        quoteText: 'Local inference is faster than ever.',
        prefixText: '',
        suffixText: '',
        color: 'amber',
        note: 'Core trend',
        createdAt: '2026-04-17T09:00:00.000Z',
        updatedAt: '2026-04-17T09:00:00.000Z',
      },
    ]

    const built = buildArticleMarkdown({
      source,
      doc,
      highlights,
      note: 'Read again next week',
      tags: ['AI', 'Local'],
      includeBody: true,
      includeTranslation: true,
      resolveTranslation: (text) =>
        text === 'Open Models in 2026'
          ? { translatedText: '2026 年开源模型进展', engineLabel: '免费词典' }
          : text === 'Local inference is faster than ever.'
            ? { translatedText: '本地推理速度前所未有。', engineLabel: '免费词典' }
            : null,
      exportedAt: '2026-04-17T10:00:00.000Z',
    })

    expect(built.glassnewsId).toBe('article:https://example.com/open-models')
    expect(extractFrontmatterGlassnewsId(built.markdown)).toBe(built.glassnewsId)
    expect(built.markdown).toContain('## 个人备注')
    expect(built.markdown).toContain('Read again next week')
    expect(built.markdown).toContain('> [!quote]')
    expect(built.markdown).toContain('Core trend')
    expect(built.markdown).toContain('2026 年开源模型进展')
    expect(built.markdown).toContain('本地推理速度前所未有。')
  })

  it('builds briefing and highlights digest markdown with valid glassnews_id', () => {
    const briefing: DailyBriefing = {
      id: 'briefing:2026-04-17',
      dateKey: '2026-04-17',
      generatedAt: '2026-04-17T07:30:00.000Z',
      leadSummary: '今日共有 12 条高热动态。',
      totalItems: 12,
      topTopics: [
        {
          topicId: 't-1',
          headline: '开源模型新里程碑',
          category: 'ai',
          sourceCount: 5,
          heatIndex: 92,
          leadUrl: 'https://example.com/1',
          sourceLabels: ['Hacker News', 'GitHub'],
        },
      ],
      keywordHits: [],
      watchedUpdates: [],
      githubReleases: [],
    }
    const briefMd = buildBriefingMarkdown(briefing, { exportedAt: '2026-04-17T08:00:00.000Z' })
    expect(briefMd.glassnewsId).toBe('briefing:2026-04-17')
    expect(extractFrontmatterGlassnewsId(briefMd.markdown)).toBe('briefing:2026-04-17')
    expect(briefMd.markdown).toContain('开源模型新里程碑')

    const digestMd = buildHighlightsDigestMarkdown(
      [
        {
          id: 'hl-2',
          articleUrl: 'https://example.com/2',
          normalizedUrl: 'https://example.com/2',
          articleTitle: 'Design Systems',
          platform: 'rss',
          blockIndex: 0,
          startOffset: 0,
          endOffset: 10,
          quoteText: 'Clarity over ornament.',
          prefixText: '',
          suffixText: '',
          color: 'pine',
          note: 'Good rule',
          createdAt: '2026-04-17T08:00:00.000Z',
          updatedAt: '2026-04-17T08:00:00.000Z',
        },
      ],
      { dateKey: '2026-04-17', exportedAt: '2026-04-17T09:00:00.000Z' },
    )
    expect(digestMd.glassnewsId).toBe('highlights:2026-04-17')
    expect(extractFrontmatterGlassnewsId(digestMd.markdown)).toBe('highlights:2026-04-17')
    expect(digestMd.markdown).toContain('> [!quote]')
    expect(digestMd.markdown).toContain('Clarity over ornament.')
  })
})
