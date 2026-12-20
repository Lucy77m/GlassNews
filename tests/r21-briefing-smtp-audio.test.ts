import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { migrateDatabase } from '../electron/backend/database'
import { generateDailyBriefing } from '../electron/backend/briefing'
import { generateWeeklyReview, getWeeklyReview, formatWeekKey } from '../electron/backend/weekly-review'
import {
  buildBroadsheetHtml,
  escapeHtml,
  exportBroadsheetPdf,
  renderStandaloneBroadsheetHtml,
  saveBroadsheetHtmlToVault,
  BROADSHEET_PAPER_THEMES,
} from '../electron/backend/broadsheet-html-exporter'
import { sendSmtpMail, type SmtpSocket } from '../electron/backend/smtp-client'
import { runDueScheduleSlots } from '../electron/backend/schedule-engine'
import { parseFeedXml } from '../electron/backend/feed-parser'
import { validatePodcastAudio } from '../electron/backend/podcast-audio'
import { computeLocalReadingStats } from '../electron/backend/reading-stats'
import {
  batchAddToDossier,
  batchMarkRead,
  disableDeadSources,
} from '../electron/backend/batch-triage'
import { rebuildFtsIndex, runDbDiagnostics, vacuumDatabase } from '../electron/backend/db-diagnostics'

const NOW = new Date('2026-12-17T12:00:00.000Z')
let tempDir = ''

beforeEach(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'gn-r21-briefing-'))
})

afterEach(() => {
  rmSync(tempDir, { recursive: true, force: true })
})

function openDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  migrateDatabase(db)
  return db
}

function seedCorpus(db: DatabaseSync, fixture: { now?: Date; secondReadAt?: Date } = {}): void {
  const now = fixture.now ?? NOW
  const nowIso = now.toISOString()
  const secondReadIso = (fixture.secondReadAt ?? new Date(now.getTime() - 20 * 3_600_000)).toISOString()
  const oldIso = new Date(now.getTime() - 40 * 3_600_000).toISOString()
  const recentIso = new Date(now.getTime() - 2 * 3_600_000).toISOString()

  db.prepare(`
    INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
    VALUES ('topic-1', '国产 GPU 良率提升至 72%', '多源报道显示产线良率提升', '[]', 'tech', 88, 0, '', '[]', ?)
  `).run(nowIso)
  db.prepare(`
    INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
    VALUES ('topic-old', '旧议题', '旧议题摘要', '[]', 'society', 20, 0, '', '[]', ?)
  `).run(oldIso)

  const insertSource = db.prepare(`
    INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label, category, engagement_score)
    VALUES (?, ?, ?, 'cn', ?, ?, ?, ?, ?, '{}', 'neutral', 'source-published', ?, ?, ?)
  `)
  insertSource.run('src-1', 'https://www.cls.cn/detail/1001', 'cls', '财联社：国产 GPU 良率提升至 72%', '供应链人士称产线良率达到 72%', nowIso, nowIso, 'h-1', '财联社', 'tech', 90)
  insertSource.run('src-old', 'https://news.example.com/old-1', 'rss', '旧闻标题', '旧闻摘要', oldIso, oldIso, 'h-old', '高噪源', 'society', 10)
  for (let i = 0; i < 5; i += 1) {
    insertSource.run(`src-noisy-${i}`, `https://noisy.example.com/n-${i}`, 'rss', `零点击源文章 ${i}`, '摘要', recentIso, recentIso, `h-noisy-${i}`, '零点击源', 'hot', 5)
  }
  db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('topic-1', 'src-1')
  db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('topic-old', 'src-old')
  db.prepare(`
    INSERT INTO topic_rumor_state(topic_id, rumor_domain, auto_state, updated_at)
    VALUES ('topic-1', 'tech-ai', 'unverified', ?)
  `).run(nowIso)
  db.prepare(`
    INSERT INTO topic_changes(id, topic_id, from_snapshot_id, to_snapshot_id, kind, summary, source_ids_json, evidence_quality, created_at)
    VALUES ('chg-1', 'topic-1', 's1', 's2', 'heat_surge', '热度上升 40%', '["src-1"]', 'strong', ?)
  `).run(nowIso)
  db.prepare(`INSERT INTO read_items(item_key, kind, read_at) VALUES ('url:https://www.cls.cn/detail/1001', 'url', ?)`).run(nowIso)
  db.prepare(`INSERT INTO read_items(item_key, kind, read_at) VALUES ('url:https://news.example.com/old-1', 'url', ?)`).run(secondReadIso)
  db.prepare(`
    INSERT INTO topic_dossiers (id, title, angle_note, target_platform, status, tags_json, draft_markdown, created_at, updated_at)
    VALUES ('dos-1', '选题一', '', 'wechat', 'inbox', '[]', '', ?, ?)
  `).run(nowIso, nowIso)
  db.prepare(`
    INSERT INTO source_adapters_state (adapter_id, enabled, consecutive_failures)
    VALUES ('weibo', 1, 0), ('dead-adapter', 1, 5)
  `).run()
  db.prepare(`
    INSERT INTO feeds (id, url, title, enabled, consecutive_failures)
    VALUES ('feed-dead', 'https://dead.example.com/rss', '死链源', 1, 4)
  `).run()
}

describe('R21 Wave W4 · weekly review, broadsheet HTML/PDF, SMTP, schedule, podcast audio, stats, triage & DB diagnostics', () => {
  it('generates and persists a deterministic Zero-AI weekly review', () => {
    const db = openDb()
    try {
      seedCorpus(db)
      const review = generateWeeklyReview(db, { now: NOW })
      expect(review.weekKey).toBe(formatWeekKey(NOW))
      expect(review.payload.topTopics[0]).toMatchObject({ topicId: 'topic-1', isRumor: true })
      expect(review.payload.changes).toHaveLength(1)
      expect(review.payload.reading.readLast7d).toBe(2)
      expect(review.payload.dossiers).toMatchObject({ total: 1, updated: 1 })
      expect(review.payload.sourceHealth).toMatchObject({ total: 2, healthy: 1, failing: 1 })
      expect(review.payload.caveats.join(' ')).toContain('未调用任何 AI 模型')
      expect(review.topicIds).toContain('topic-1')

      const stored = getWeeklyReview(db, review.weekKey)
      expect(stored?.payload.headline).toContain(review.weekKey)
      expect(stored?.topicIds).toEqual(review.topicIds)
      const row = db.prepare('SELECT COUNT(*) AS n FROM weekly_reviews WHERE week_key = ?').get(review.weekKey) as { n: number }
      expect(Number(row.n)).toBe(1)
    } finally {
      db.close()
    }
  })

  it('renders zero-JS self-contained broadsheet HTML with escaping, 5 paper themes and print CSS', () => {
    expect(escapeHtml('<script>alert("x")</script>')).toBe('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;')
    for (const theme of BROADSHEET_PAPER_THEMES) {
      const res = renderStandaloneBroadsheetHtml({
        kind: 'article',
        title: `标题 <img src=x onerror=alert(1)> ${theme}`,
        subtitle: '副标题 <b>bold</b>',
        dateLine: '2026-12-17',
        lead: '导语 <script>alert(2)</script>',
        paperTheme: theme,
        sections: [
          {
            heading: '小节 <script>',
            paragraphs: ['正文 <iframe src="https://evil.example"></iframe>'],
            items: [{ title: '条目 <svg onload=alert(3)>', meta: '元信息', body: '摘要', url: 'javascript:alert(4)' }],
          },
        ],
      })
      expect(res.ok).toBe(true)
      const html = res.html ?? ''
      expect(html).toContain(`data-paper="${theme}"`)
      expect(html).toContain('@media print')
      expect(html).not.toMatch(/<script/i)
      expect(html).not.toMatch(/<[^>]+\son[a-z]+\s*=/i)
      expect(html).not.toMatch(/<link\b/i)
      expect(html).not.toContain('@import')
      expect(html).not.toContain('javascript:alert')
      expect(html).toContain('&lt;script&gt;alert(2)&lt;/script&gt;')
      expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;')
    }

    const db = openDb()
    try {
      seedCorpus(db)
      generateDailyBriefing({ dateKey: '2026-12-17', now: NOW }, db)
      const daily = buildBroadsheetHtml(db, { kind: 'daily', dateKey: '2026-12-17', paperTheme: 'newsprint-burgundy' }, { now: NOW })
      expect(daily.ok).toBe(true)
      expect(daily.html).toContain('每日晨报')
      expect(daily.html).toContain('data-paper="newsprint-burgundy"')
      expect(daily.html).not.toMatch(/<script/i)

      const weekly = buildBroadsheetHtml(db, { kind: 'weekly', weekKey: formatWeekKey(NOW), paperTheme: 'charcoal-ink' }, { now: NOW })
      expect(weekly.ok).toBe(true)
      expect(weekly.html).toContain('本地周报')
      expect(weekly.html).toContain('data-paper="charcoal-ink"')

      db.prepare(`
        INSERT INTO article_cache (url_hash, url, title, byline, site_name, published_at, blocks_json, plain_text, status, fetched_at)
        VALUES ('uh-1', 'https://www.cls.cn/detail/1001', ?, '记者张三', '财联社', ?, ?, '纯文本', 'ok', ?)
      `).run(
        '文章 <script>标题</script>',
        NOW.toISOString(),
        JSON.stringify([
          { type: 'heading', level: 2, text: '第一节' },
          { type: 'paragraph', text: '正文 <script>alert(9)</script>' },
          { type: 'blockquote', text: '引述' },
          { type: 'list', ordered: false, items: ['项一', '项二'] },
        ]),
        NOW.toISOString(),
      )
      const article = buildBroadsheetHtml(db, { kind: 'article', articleUrl: 'https://www.cls.cn/detail/1001', paperTheme: 'ivory-carbon' }, { now: NOW })
      expect(article.ok).toBe(true)
      expect(article.html).toContain('文章 &lt;script&gt;标题&lt;/script&gt;')
      expect(article.html).not.toMatch(/<script/i)
      expect(buildBroadsheetHtml(db, { kind: 'article', articleUrl: 'https://missing.example.com/x' }).ok).toBe(false)
      expect(buildBroadsheetHtml(db, { kind: 'daily', dateKey: '1999-01-01' }).ok).toBe(false)
    } finally {
      db.close()
    }
  })

  it('exports native PDF via a hidden sandboxed offscreen window and writes only into a bound vault subdir', async () => {
    const db = openDb()
    try {
      seedCorpus(db)
      let loadedUrl = ''
      let printOptions: Record<string, unknown> | null = null
      let destroyed = false
      let written: Uint8Array | null = null
      const result = await exportBroadsheetPdf(
        db,
        { kind: 'weekly', weekKey: formatWeekKey(NOW), filePath: join(tempDir, 'weekly.pdf') },
        {
          createWindow: async () => ({
            loadURL: async (url) => {
              loadedUrl = url
            },
            webContents: {
              printToPDF: async (options) => {
                printOptions = options
                return Buffer.from('%PDF-1.7 fixture')
              },
            },
            destroy: () => {
              destroyed = true
            },
          }),
          writeFile: (_path, data) => {
            written = data
          },
        },
      )
      expect(result.ok).toBe(true)
      expect(result.bytes).toBeGreaterThan(0)
      expect(loadedUrl.startsWith('data:text/html;charset=utf-8,')).toBe(true)
      expect((printOptions as Record<string, unknown> | null)?.printBackground).toBe(true)
      expect(destroyed).toBe(true)
      expect(Buffer.from(written ?? []).toString('utf8')).toContain('%PDF')

      const settings = { vault: { directory: join(tempDir, 'vault'), briefingsDir: 'Briefings' } }
      const saved = saveBroadsheetHtmlToVault(settings, '周报 2026-W51', '<html>ok</html>')
      expect(saved.ok).toBe(true)
      expect(saved.filePath).toContain('Briefings')
      expect(saveBroadsheetHtmlToVault({ vault: { directory: '' } }, 'x', '<html></html>').ok).toBe(false)
      expect(saveBroadsheetHtmlToVault({ vault: { directory: join(tempDir, 'vault'), briefingsDir: '../escape' } }, 'x', '<html></html>').ok).toBe(false)
    } finally {
      db.close()
    }
  })

  it('speaks SMTPS/STARTTLS with AUTH, RFC 2047 subject, multipart/alternative and rejects CRLF/oversize/quiet/rate', async () => {
    function makeSocket(script: string[]): { socket: SmtpSocket; writes: string[] } {
      const writes: string[] = []
      const queue = [...script]
      const socket: SmtpSocket = {
        write: (data) => {
          writes.push(data)
        },
        readLine: async () => {
          const next = queue.shift()
          if (next === undefined) throw new Error('unexpected read')
          return next
        },
        close: () => {},
      }
      return { socket, writes }
    }

    const baseConfig = {
      enabled: true,
      host: 'smtp.example.com',
      port: 465,
      security: 'tls' as const,
      username: 'bot@example.com',
      password: 'smtp-password-fixture',
      from: 'bot@example.com',
      to: ['reader@example.com'],
      subjectPrefix: '[GlassNews]',
      hasPasswordConfigured: true,
    }

    // SMTPS 465 + AUTH PLAIN + multipart
    const plain = makeSocket([
      '220 smtp.example.com ESMTP',
      '250-smtp.example.com',
      '250 AUTH PLAIN LOGIN',
      '235 2.7.0 Authentication successful',
      '250 OK MAIL',
      '250 OK RCPT',
      '354 End data with <CR><LF>.<CR><LF>',
      '250 Queued',
      '221 Bye',
    ])
    let capturedOptions: { host: string; port: number; secure: boolean; rejectUnauthorized: boolean } | null = null
    const sent = await sendSmtpMail(
      baseConfig,
      { subject: '每日晨报 · 测试', text: '纯文本正文', html: '<p>HTML 正文</p>' },
      {
        now: NOW,
        socketFactory: async (options) => {
          capturedOptions = options
          return plain.socket
        },
      },
    )
    expect(sent.ok).toBe(true)
    expect(capturedOptions).toEqual({ host: 'smtp.example.com', port: 465, secure: true, rejectUnauthorized: true })
    expect(sent.accepted).toEqual(['reader@example.com'])
    const joined = plain.writes.join('')
    expect(joined).toContain('AUTH PLAIN ')
    expect(joined).toContain('Subject: =?UTF-8?B?')
    expect(joined).toContain('multipart/alternative')
    expect(joined).toContain('MAIL FROM:<bot@example.com>')
    expect(joined).toContain('RCPT TO:<reader@example.com>')
    expect(plain.writes.some((w) => w.endsWith('\r\n.\r\n'))).toBe(true)

    // STARTTLS 587 + AUTH LOGIN fallback
    const beforeTls = makeSocket([
      '220 smtp.example.com ESMTP',
      '250-smtp.example.com',
      '250 STARTTLS',
      '220 Ready to start TLS',
    ])
    const afterTls = makeSocket([
      '250-smtp.example.com',
      '250 AUTH PLAIN LOGIN',
      '504 Unrecognized authentication type',
      '334 VXNlcm5hbWU6',
      '334 UGFzc3dvcmQ6',
      '235 Authenticated',
      '250 OK MAIL',
      '250 OK RCPT',
      '354 Go ahead',
      '250 Queued',
      '221 Bye',
    ])
    beforeTls.socket.upgradeTls = async () => afterTls.socket
    let upgradedHost = ''
    beforeTls.socket.upgradeTls = async (host) => {
      upgradedHost = host
      return afterTls.socket
    }
    let secureFlag: boolean | null = null
    const starttls = await sendSmtpMail(
      { ...baseConfig, port: 587, security: 'starttls' },
      { subject: 'Plain subject', text: 'hello' },
      {
        now: NOW,
        socketFactory: async (options) => {
          secureFlag = options.secure
          return beforeTls.socket
        },
      },
    )
    expect(starttls.ok).toBe(true)
    expect(secureFlag).toBe(false)
    expect(upgradedHost).toBe('smtp.example.com')
    expect(beforeTls.writes.join('')).toContain('STARTTLS\r\n')
    expect(afterTls.writes.join('')).toContain('AUTH LOGIN')

    // CRLF injection rejected
    const crlf = await sendSmtpMail(baseConfig, { subject: 'Hello\r\nBcc: evil@example.com', text: 'x' }, { now: NOW })
    expect(crlf.ok).toBe(false)
    expect(crlf.skippedReason).toBe('invalid_header')
    const crlfTo = await sendSmtpMail({ ...baseConfig, to: ['a@example.com\r\nBcc: x@example.com'] }, { subject: 'Hi', text: 'x' }, { now: NOW })
    expect(crlfTo.skippedReason).toBe('invalid_header')

    // Oversize rejected
    const huge = await sendSmtpMail(baseConfig, { subject: 'Big', text: 'a'.repeat(2 * 1024 * 1024 + 100) }, { now: NOW })
    expect(huge.ok).toBe(false)
    expect(huge.skippedReason).toBe('too_large')

    // Quiet hours & rate limit
    const quietNow = new Date(2026, 11, 17, 23, 30, 0)
    const quiet = await sendSmtpMail(
      { ...baseConfig, quietHours: { enabled: true, start: '22:00', end: '08:00' } },
      { subject: 'Night', text: 'x' },
      { now: quietNow },
    )
    expect(quiet.skippedReason).toBe('quiet_hours')
    const rate = await sendSmtpMail(baseConfig, { subject: 'Rate', text: 'x' }, { now: NOW, lastSentAt: NOW.getTime() - 1000 })
    expect(rate.skippedReason).toBe('rate_limited')
    const disabled = await sendSmtpMail({ ...baseConfig, enabled: false }, { subject: 'Off', text: 'x' }, { now: NOW })
    expect(disabled.skippedReason).toBe('disabled')
  })

  it('runs 24h schedule slots with slotId+dateKey dedupe and optional email callback', async () => {
    const db = openDb()
    try {
      seedCorpus(db)
      const slots = [
        { id: 'morning', time: '08:00', enabled: true, kind: 'briefing' as const, days: [1, 2, 3, 4, 5], emailEnabled: true },
        { id: 'weekly', time: '18:30', enabled: true, kind: 'weekly' as const, days: [5], emailEnabled: false },
        { id: 'off', time: '08:00', enabled: false, kind: 'briefing' as const, days: [0, 1, 2, 3, 4, 5, 6], emailEnabled: false },
      ]
      const morning = new Date(2026, 11, 15, 8, 0, 30) // Tuesday
      let briefingCalls = 0
      let emailCalls = 0
      const first = await runDueScheduleSlots(db, {
        slots,
        now: morning,
        generateBriefing: () => {
          briefingCalls += 1
          generateDailyBriefing({ dateKey: '2026-12-15', now: morning }, db)
        },
        sendEmail: async () => {
          emailCalls += 1
          return { ok: true }
        },
      })
      const morningResult = first.find((r) => r.slotId === 'morning')
      expect(morningResult).toMatchObject({ executed: true, ok: true, kind: 'briefing' })
      expect(first.find((r) => r.slotId === 'weekly')?.skippedReason).toBe('not_due')
      expect(first.find((r) => r.slotId === 'off')?.skippedReason).toBe('disabled')
      expect(briefingCalls).toBe(1)
      expect(emailCalls).toBe(1)

      const second = await runDueScheduleSlots(db, { slots, now: morning, generateBriefing: () => { briefingCalls += 1 } })
      expect(second.find((r) => r.slotId === 'morning')?.skippedReason).toBe('duplicate')
      expect(briefingCalls).toBe(1)

      const fridayEvening = new Date(2026, 11, 18, 18, 30, 10)
      const weeklyRun = await runDueScheduleSlots(db, { slots, now: fridayEvening })
      expect(weeklyRun.find((r) => r.slotId === 'weekly')).toMatchObject({ executed: true, ok: true, kind: 'weekly' })
      const reviewRow = db.prepare("SELECT COUNT(*) AS n FROM weekly_reviews WHERE week_key = ?").get(formatWeekKey(fridayEvening)) as { n: number }
      expect(Number(reviewRow.n)).toBe(1)
    } finally {
      db.close()
    }
  })

  it('parses podcast audio enclosures with whitelist validation and rejects private/local URLs', () => {
    const xml = `<?xml version="1.0"?><rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>Podcast</title>
      <item>
        <title>第 1 期：播客</title><link>https://podcast.example.com/ep1</link><guid>ep-1</guid>
        <pubDate>Wed, 16 Dec 2026 08:00:00 GMT</pubDate>
        <description>播客摘要</description>
        <enclosure url="https://cdn.example.com/audio/ep1.mp3" type="audio/mpeg" length="12345" />
        <itunes:duration>12:34</itunes:duration>
      </item>
      <item>
        <title>危险音频</title><link>https://podcast.example.com/ep2</link><guid>ep-2</guid>
        <enclosure url="http://192.168.1.5/internal.mp3" type="audio/mpeg" />
      </item>
      <item>
        <title>媒体扩展音频</title><link>https://podcast.example.com/ep3</link><guid>ep-3</guid>
        <media:content url="https://cdn.example.com/audio/ep3.m4a" type="audio/mp4" medium="audio" />
      </item>
      <item>
        <title>非音频附件</title><link>https://podcast.example.com/ep4</link><guid>ep-4</guid>
        <enclosure url="https://cdn.example.com/doc.pdf" type="application/pdf" />
      </item>
    </channel></rss>`
    const entries = parseFeedXml(xml)
    expect(entries).toHaveLength(4)
    expect(entries[0]).toMatchObject({ audioUrl: 'https://cdn.example.com/audio/ep1.mp3', audioMime: 'audio/mpeg', audioDurationSec: 754 })
    expect(entries[1]?.audioUrl).toBeUndefined()
    expect(entries[2]).toMatchObject({ audioUrl: 'https://cdn.example.com/audio/ep3.m4a', audioMime: 'audio/mp4' })
    expect(entries[3]?.audioUrl).toBeUndefined()

    expect(validatePodcastAudio({ url: 'https://cdn.example.com/x.mp3', mime: 'audio/mpeg' })?.audioMime).toBe('audio/mpeg')
    expect(validatePodcastAudio({ url: 'https://cdn.example.com/x.ogg', mime: '' })?.audioMime).toBe('audio/ogg')
    expect(validatePodcastAudio({ url: 'https://cdn.example.com/x.exe', mime: 'application/octet-stream' })).toBeNull()
    expect(validatePodcastAudio({ url: 'https://127.0.0.1/x.mp3', mime: 'audio/mpeg' })).toBeNull()
    expect(validatePodcastAudio({ url: 'file:///tmp/x.mp3', mime: 'audio/mpeg' })).toBeNull()
  })

  it('computes local reading stats, batch triage operations and DB diagnostics', () => {
    const db = openDb()
    try {
      // Fix the local calendar relationship, not the host timezone. Noon and
      // midnight are on the same local date, with the second read strictly earlier.
      const now = new Date(2026, 11, 17, 12)
      const earlierToday = new Date(now.getFullYear(), now.getMonth(), now.getDate())
      seedCorpus(db, { now, secondReadAt: earlierToday })
      const stats = computeLocalReadingStats(db, { days: 7, now })
      expect(stats.readLast7d).toBe(2)
      expect(stats.totalRead).toBe(2)
      expect(stats.byDomain.some((d) => d.domain === 'cls.cn')).toBe(true)
      expect(stats.byCategory.some((c) => c.category === 'tech')).toBe(true)
      expect(stats.topSources.some((s) => s.sourceLabel === '财联社')).toBe(true)
      const noisy = stats.noisySources.find((s) => s.sourceLabel === '零点击源')
      expect(noisy).toMatchObject({ clicked: 0 })
      expect(noisy?.total).toBe(5)
      expect(stats.daily).toHaveLength(7)
      expect(stats.daily[stats.daily.length - 1]?.count).toBe(2)

      // Batch mark read older than 24h only marks old items
      const marked = batchMarkRead(db, { scope: 'older_than_24h' }, now)
      expect(marked.ok).toBe(true)
      expect(marked.affected).toBeGreaterThan(0)
      const keys = (db.prepare('SELECT item_key FROM read_items').all() as Array<{ item_key: string }>).map((r) => r.item_key)
      expect(keys).toContain('url:https://news.example.com/old-1')

      // Batch add to dossier auto-creates and is idempotent
      const dossier = batchAddToDossier(db, { itemKeys: ['url:https://www.cls.cn/detail/1001', 'topic:topic-1'] }, now)
      expect(dossier.ok).toBe(true)
      expect(dossier.affected).toBe(2)
      expect(dossier.dossierId).toBeTruthy()
      const items = db.prepare('SELECT COUNT(*) AS n FROM dossier_items WHERE dossier_id = ?').get(dossier.dossierId ?? '') as { n: number }
      expect(Number(items.n)).toBe(2)

      // Disable dead sources
      const disabled = disableDeadSources(db)
      expect(disabled.disabled).toEqual(expect.arrayContaining(['dead-adapter', 'https://dead.example.com/rss']))
      const adapter = db.prepare("SELECT enabled FROM source_adapters_state WHERE adapter_id = 'dead-adapter'").get() as { enabled: number }
      expect(Number(adapter.enabled)).toBe(0)

      // Diagnostics + FTS rebuild + vacuum
      db.prepare(`INSERT INTO search_index_docs (doc_id, kind, entity_id, title, body, tags, updated_at) VALUES ('doc-1', 'source', 'src-1', '国产 GPU', '良率提升', 'tech', ?)`).run(now.toISOString())
      const rebuilt = rebuildFtsIndex(db)
      expect(rebuilt).toEqual({ ok: true, rebuilt: 1 })
      const report = runDbDiagnostics(db)
      expect(report.ok).toBe(true)
      expect(report.integrity).toBe('ok')
      expect(report.schemaVersion).toBe(23)
      expect(report.fts).toMatchObject({ docs: 1, ftsRows: 1, healthy: true })
      expect(report.tables.some((t) => t.name === 'sources' && t.rows >= 1)).toBe(true)
      const vacuumed = vacuumDatabase(db)
      expect(vacuumed.lastVacuumAt).toBeTruthy()
    } finally {
      db.close()
    }
  })
})
