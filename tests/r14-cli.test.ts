import { Readable } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { runCli, mapCliCommand, parseCliArgs, renderPlain, renderTable } from '../cli/index'
import { createR14Fixture } from './helpers/r14-fixture'

class CaptureWriter {
  text = ''
  write(chunk: string) { this.text += chunk; return true }
}

async function run(args: string[]) {
  const stdout = new CaptureWriter()
  const stderr = new CaptureWriter()
  const code = await runCli(args, { stdout, stderr })
  return { code, stdout: stdout.text, stderr: stderr.text }
}

describe('R14 CLI · argument mapping and formatting', () => {
  it('parses flags and maps subcommands to tool calls', () => {
    const parsed = parseCliArgs(['topics', '--limit', '5', '--category=ai', '--format', 'json'])
    expect(parsed.command).toBe('topics')
    expect(parsed.flags).toMatchObject({ limit: '5', category: 'ai', format: 'json' })
    expect(mapCliCommand(parsed)).toEqual({ tool: 'get_trending_topics', args: { limit: 5, category: 'ai' } })
    const readState = mapCliCommand(parseCliArgs(['read-state', '--keys', 'topic-1,url:a', '--unread']))
    expect(readState).toEqual({ tool: 'set_read_state', args: { keys: ['topic-1', 'url:a'], read: false } })
    const translate = mapCliCommand(parseCliArgs(['translate', 'hello', 'world', '--to', 'ko']))
    expect(translate).toEqual({ tool: 'translate_text', args: { text: 'hello world', targetLang: 'ko' } })
    expect(mapCliCommand(parseCliArgs(['unknown-command']))).toBeNull()
  })

  it('renders table and plain outputs deterministically', () => {
    const data = { topics: [{ id: 'topic-1', headline: 'AI 监管新规落地', heatIndex: 86.5 }] }
    const table = renderTable(data)
    expect(table).toContain('id')
    expect(table).toContain('topic-1')
    expect(table).toContain('AI 监管新规落地')
    expect(renderPlain({ ok: 1, label: 'x' })).toBe('ok: 1\nlabel: x')
  })
})

describe('R14 CLI · offline read commands with unified JSON envelope', () => {
  it('serves topics/topic/search/read/status/health/feeds from local SQLite without desktop', async () => {
    const fixture = createR14Fixture()
    try {
      const topics = await run(['topics', '--limit', '1', '--format', 'json', '--data-dir', fixture.dir])
      expect(topics.code).toBe(0)
      const topicsEnvelope = JSON.parse(topics.stdout) as { ok: boolean; data: { topics: Array<{ id: string; headline: string }> }; error: null }
      expect(topicsEnvelope.ok).toBe(true)
      expect(topicsEnvelope.error).toBeNull()
      expect(topicsEnvelope.data.topics).toHaveLength(1)
      expect(topicsEnvelope.data.topics[0]).toMatchObject({ id: 'topic-1', headline: 'AI 监管新规落地' })

      const detail = await run(['topic', 'topic-1', '--format', 'json', '--data-dir', fixture.dir])
      expect(detail.code).toBe(0)
      expect(JSON.parse(detail.stdout).data.sources).toHaveLength(2)

      const search = await run(['search', '监管', '--format', 'json', '--data-dir', fixture.dir])
      expect(search.code).toBe(0)
      expect(JSON.parse(search.stdout).data.results.length).toBeGreaterThan(0)

      const article = await run(['read', 'https://example.com/ai/eu-rules', '--format', 'json', '--data-dir', fixture.dir])
      expect(article.code).toBe(0)
      expect(JSON.parse(article.stdout).data.plainText).toContain('European lawmakers')

      const missing = await run(['read', 'https://example.org/missing', '--format', 'json', '--data-dir', fixture.dir])
      expect(missing.code).toBe(1)
      const missingEnvelope = JSON.parse(missing.stdout) as { ok: boolean; data: null; error: { code: string } }
      expect(missingEnvelope.ok).toBe(false)
      expect(missingEnvelope.data).toBeNull()
      expect(missingEnvelope.error.code).toBe('ARTICLE_NOT_CACHED')

      const status = await run(['status', '--format', 'json', '--data-dir', fixture.dir])
      expect(status.code).toBe(0)
      expect(JSON.parse(status.stdout).data).toMatchObject({ app: 'GlassNews', version: '0.1.1', dbReady: true })
      expect(status.stdout).not.toContain('sk-super-secret')

      const health = await run(['health', '--format', 'json', '--data-dir', fixture.dir])
      expect(health.code).toBe(0)
      expect(JSON.parse(health.stdout).data.adapters[0].adapterId).toBe('cls')

      const feeds = await run(['feeds', '--data-dir', fixture.dir])
      expect(feeds.code).toBe(0)
      expect(feeds.stdout).toContain('https://example.com/rss')

      const table = await run(['topics', '--format', 'table', '--data-dir', fixture.dir])
      expect(table.code).toBe(0)
      expect(table.stdout).toContain('AI 监管新规落地')

      const plain = await run(['resolve-range', '--period', 'last_7_days', '--format', 'plain', '--data-dir', fixture.dir])
      expect(plain.code).toBe(0)
      expect(plain.stdout).toContain('period: last_7_days')

      const translateEmpty = await run(['translate', '--to', 'ko', '--format', 'json', '--data-dir', fixture.dir])
      expect(translateEmpty.code).toBe(1)
      expect(JSON.parse(translateEmpty.stdout).error.code).toBe('INVALID_ARGUMENT')

      const unknown = await run(['nope', '--format', 'json', '--data-dir', fixture.dir])
      expect(unknown.code).toBe(1)
      expect(JSON.parse(unknown.stdout).error.code).toBe('UNKNOWN_COMMAND')
    } finally {
      fixture.cleanup()
    }
  })

  it('reports WRITE_DISABLED for gated cli commands by default', async () => {
    const fixture = createR14Fixture()
    try {
      const sync = await run(['sync', '--format', 'json', '--data-dir', fixture.dir])
      expect(sync.code).toBe(1)
      expect(JSON.parse(sync.stdout)).toMatchObject({ ok: false, data: null, error: { code: 'WRITE_DISABLED' } })
      const bookmark = await run(['bookmark', 'https://example.com/a', '--format', 'json', '--data-dir', fixture.dir])
      expect(bookmark.code).toBe(1)
      expect(JSON.parse(bookmark.stdout).error.code).toBe('WRITE_DISABLED')
      const debate = await run(['debate', 'topic-1', '--format', 'json', '--data-dir', fixture.dir])
      expect(debate.code).toBe(1)
      expect(JSON.parse(debate.stdout).error.code).toBe('AI_DISABLED')
    } finally {
      fixture.cleanup()
    }
  })

  it('runs Stdio MCP (`glassnews mcp`) line-delimited JSON-RPC', async () => {
    const fixture = createR14Fixture()
    try {
      const input = Readable.from([
        JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }) + '\n',
        JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n',
        JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) + '\n',
        JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_trending_topics', arguments: { limit: 1 } } }) + '\n',
      ])
      const stdout = new CaptureWriter()
      const stderr = new CaptureWriter()
      const code = await runCli(['mcp', '--data-dir', fixture.dir], { stdout, stderr, stdin: input as never })
      expect(code).toBe(0)
      const lines = stdout.text.trim().split(/\r?\n/).map((line) => JSON.parse(line) as Record<string, unknown>)
      expect(lines).toHaveLength(3)
      expect((lines[0].result as { serverInfo: { name: string } }).serverInfo.name).toBe('glassnews')
      expect((lines[1].result as { tools: unknown[] }).tools).toHaveLength(43)
      const callResult = lines[2].result as { structuredContent: { ok: boolean; data: { topics: Array<{ id: string }> } } }
      expect(callResult.structuredContent.ok).toBe(true)
      expect(callResult.structuredContent.data.topics[0].id).toBe('topic-1')
    } finally {
      fixture.cleanup()
    }
  })
})
