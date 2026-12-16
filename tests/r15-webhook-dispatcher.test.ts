import { createHmac } from 'node:crypto'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

let userDataDir = ''
vi.mock('electron', () => ({
  app: { getPath: () => userDataDir },
  dialog: {},
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (plain: string) => Buffer.from(`enc:${plain}`, 'utf8'),
    decryptString: (buf: Buffer) => buf.toString('utf8').replace(/^enc:/, ''),
    getSelectedStorageBackend: () => 'gnome_libsecret',
  },
}))

import { migrateDatabase } from '../electron/backend/database'
import {
  dispatchWebhookEvents,
  hasSuccessfulDelivery,
  listWebhookDeliveries,
  sendManualDigestToChannel,
  sendTestWebhook,
  validateWebhookEndpointUrl,
} from '../electron/backend/webhook-dispatcher'
import { buildWebhookRequest } from '../electron/backend/webhook-formatters'
import {
  clearAllCredentialsVault,
  deleteWebhookSecret,
  listCredentialSummaries,
  readDecryptedCredential,
  readWebhookSecret,
  saveCredential,
  saveWebhookSecret,
  writeStoredSettings,
} from '../electron/settings-service'
import { stripSecretsDeep } from '../electron/backup-service'
import { redactSensitivePayload, redactSensitiveText } from '../electron/mcp/redaction'
import type {
  WebhookChannelMeta,
  WebhookChannelType,
  WebhookDigest,
  WebhookSecretPayload,
} from '../src/contracts/automation'
import { WEBHOOK_CHANNEL_TYPES } from '../src/contracts/automation'

interface CapturedRequest {
  url: string
  method: string
  headers: Record<string, string | string[] | undefined>
  body: string
}

let server: Server
let port = 0
let captured: CapturedRequest[] = []
let respondStatus = 200

beforeAll(async () => {
  server = createServer((req: IncomingMessage, res) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      captured.push({
        url: req.url ?? '',
        method: req.method ?? '',
        headers: req.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      })
      res.statusCode = respondStatus
      res.setHeader('Content-Type', 'application/json')
      res.end(respondStatus >= 200 && respondStatus < 300 ? '{"ok":true}' : '{"ok":false,"msg":"mock failure"}')
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const address = server.address()
  if (address && typeof address === 'object') port = address.port
})

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
})

beforeEach(() => {
  captured = []
  respondStatus = 200
  userDataDir = mkdtempSync(join(tmpdir(), 'gn-r15-webhook-'))
})

afterEach(() => {
  rmSync(userDataDir, { recursive: true, force: true })
  vi.restoreAllMocks()
})

function endpoint(path = '/hook'): string {
  return `http://127.0.0.1:${port}${path}`
}

function makeChannel(type: WebhookChannelType, patch: Partial<WebhookChannelMeta> = {}): WebhookChannelMeta {
  return {
    id: `wh-${type}`,
    name: `渠道 ${type}`,
    type,
    enabled: true,
    triggers: { dailyBriefing: true, ruleMatches: true, watchedTopics: true, githubReleases: true },
    quietHoursMode: 'off',
    options: {
      telegramChatId: '12345',
      barkGroup: 'GlassNews',
      barkLevel: 'active',
      ntfyPriority: 4,
    },
    ...patch,
    createdAt: patch.createdAt ?? '2026-12-16T00:00:00.000Z',
    updatedAt: patch.updatedAt ?? '2026-12-16T00:00:00.000Z',
  }
}

const baseDigest: WebhookDigest = {
  eventKind: 'test',
  title: '测试摘要',
  summary: '摘要正文',
  items: [{ title: '条目一', url: 'https://example.org/a', sourceLabel: 'GlassNews' }],
  generatedAt: '2026-12-16T00:00:00.000Z',
}

describe('Webhook URL 协议与 SSRF 护栏', () => {
  it('allows https public and explicit loopback http only', () => {
    expect(validateWebhookEndpointUrl('https://open.feishu.cn/open-apis/bot/v2/hook/abc').ok).toBe(true)
    expect(validateWebhookEndpointUrl(`${endpoint('/x')}`).ok).toBe(true)
    expect(validateWebhookEndpointUrl('http://localhost:8080/hook').ok).toBe(true)
    expect(validateWebhookEndpointUrl('http://[::1]:8080/hook').ok).toBe(true)
  })

  it('rejects unsafe schemes, metadata, private ranges and embedded credentials', () => {
    for (const url of [
      '',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'data:text/plain,hello',
      'http://169.254.169.254/latest/meta-data',
      'http://0.0.0.0/hook',
      'http://example.com/hook',
      'https://10.0.0.5/hook',
      'https://192.168.1.20/hook',
      'https://172.20.1.1/hook',
      'https://169.254.169.254/latest',
      'https://user:pass@example.com/hook',
      'ftp://example.com/hook',
    ]) {
      expect(validateWebhookEndpointUrl(url).ok, url).toBe(false)
    }
  })
})

describe('9 通道原生负载与 HMAC 签名', () => {
  it('sends native payloads for every channel type through loopback HTTP', async () => {
    const loopDb = new DatabaseSync(':memory:')
    migrateDatabase(loopDb)
    try {
    for (const type of WEBHOOK_CHANNEL_TYPES) {
      captured = []
      const channel = makeChannel(type)
      const secret: WebhookSecretPayload = {
        url: endpoint(`/${type}`),
        signingSecret: 'test-signing-secret',
        authHeader: 'X-Custom-Auth: gizmo-token',
      }
      const result = await sendTestWebhook(channel, secret, { db: loopDb, now: new Date('2026-12-16T01:02:03.000Z') })
      expect(result.sent, type).toBe(1)
      expect(captured, type).toHaveLength(1)
      const request = captured[0]!
      const body = request.body
      const parsed = type === 'ntfy' ? null : JSON.parse(body) as Record<string, unknown>
      if (type === 'feishu') {
        expect(parsed!.msg_type).toBe('interactive')
        expect(parsed!.timestamp).toBe(String(Math.floor(Date.parse('2026-12-16T01:02:03.000Z') / 1000)))
        const expected = createHmac('sha256', `${parsed!.timestamp}\ntest-signing-secret`).update('').digest('base64')
        expect(parsed!.sign).toBe(expected)
      } else if (type === 'dingtalk') {
        expect(parsed!.msgtype).toBe('markdown')
        const url = new URL(request.url, endpoint())
        const timestamp = url.searchParams.get('timestamp')!
        const sign = url.searchParams.get('sign')!
        const expected = createHmac('sha256', 'test-signing-secret').update(`${timestamp}\ntest-signing-secret`).digest('base64')
        expect(sign).toBe(encodeURIComponent(expected))
      } else if (type === 'wecom') {
        expect(parsed!.msgtype).toBe('markdown')
        expect(Buffer.byteLength((parsed!.markdown as { content: string }).content, 'utf8')).toBeLessThanOrEqual(4096)
      } else if (type === 'telegram') {
        expect(request.url).toMatch(/\/sendMessage$/)
        expect(parsed!.parse_mode).toBe('HTML')
        expect(parsed!.chat_id).toBe('12345')
        expect(parsed!.disable_web_page_preview).toBe(true)
        expect(String(parsed!.text)).toContain('<b>')
      } else if (type === 'bark') {
        expect(parsed!.group).toBe('GlassNews')
        expect(parsed!.level).toBe('active')
        expect(typeof parsed!.title).toBe('string')
      } else if (type === 'ntfy') {
        expect(request.headers.priority).toBe('4')
        expect(request.headers.title).toBeTruthy()
        expect(request.headers.tags).toContain('glassnews')
        expect(body).toContain('测试推送')
      } else if (type === 'discord') {
        expect(Array.isArray(parsed!.embeds)).toBe(true)
        expect((parsed!.embeds as Array<{ title: string }>)[0]!.title).toContain('测试推送')
      } else if (type === 'slack') {
        expect(Array.isArray(parsed!.blocks)).toBe(true)
        expect((parsed!.blocks as Array<{ type: string }>)[0]!.type).toBe('header')
      } else if (type === 'generic') {
        expect(parsed!.source).toBe('glassnews')
        expect(parsed!.version).toBe('0.1.1')
        const expected = `sha256=${createHmac('sha256', 'test-signing-secret').update(body).digest('hex')}`
        expect(request.headers['x-glassnews-signature-256']).toBe(expected)
      }
      expect(request.headers['x-custom-auth']).toBe('gizmo-token')
      expect(request.method).toBe('POST')
    }
    } finally { loopDb.close() }
  })

  it('escapes HTML in Telegram payloads to prevent injection', () => {
    const request = buildWebhookRequest(makeChannel('telegram'), { url: `${endpoint()}/sendMessage`, signingSecret: '' }, {
      ...baseDigest,
      title: '<script>alert("x")</script> & 摘要',
      summary: 'a < b > c',
    })
    const parsed = JSON.parse(request.body) as { text: string }
    expect(parsed.text).not.toContain('<script>')
    expect(parsed.text).toContain('&lt;script&gt;')
    expect(parsed.text).toContain('&amp;')
  })

  it('truncates WeCom markdown payloads to 4096 UTF-8 bytes', () => {
    const longItems = Array.from({ length: 30 }, (_, index) => ({ title: '很长的标题'.repeat(40) + index }))
    const request = buildWebhookRequest(makeChannel('wecom'), { url: endpoint() }, { ...baseDigest, items: longItems })
    const parsed = JSON.parse(request.body) as { markdown: { content: string } }
    expect(Buffer.byteLength(parsed.markdown.content, 'utf8')).toBeLessThanOrEqual(4096)
  })
})

describe('合批、持久化去重、静默时段与速率限制', () => {
  let db: DatabaseSync
  beforeEach(() => {
    db = new DatabaseSync(':memory:')
    migrateDatabase(db)
  })
  afterEach(() => db.close())

  it('batches same-sync events per channel into one calm digest and persists dedupe across restart', async () => {
    const channel = makeChannel('generic', { quietHoursMode: 'off' })
    const secret = { url: endpoint('/batch') }
    const events = [
      { eventKind: 'rule_match' as const, dedupeKey: 'rule:r1:t1', title: '命中一', summary: 's1', items: [{ title: 'a', url: 'https://example.org/a' }] },
      { eventKind: 'rule_match' as const, dedupeKey: 'rule:r1:t2', title: '命中二', summary: 's2', items: [{ title: 'b', url: 'https://example.org/b' }] },
    ]
    const now = new Date('2026-12-16T10:00:00.000Z')
    const result = await dispatchWebhookEvents([channel], events, { db, now, secrets: { [channel.id]: secret } })
    expect(result.sent).toBe(1)
    expect(captured).toHaveLength(1)
    const payload = JSON.parse(captured[0]!.body) as { title: string; items: Array<{ title: string }> }
    expect(payload.title).toContain('2 条更新')
    expect(payload.items.map((item) => item.title)).toEqual(['a', 'b'])
    expect(hasSuccessfulDelivery('rule:r1:t1', channel.id, db)).toBe(true)
    expect(hasSuccessfulDelivery('rule:r1:t2', channel.id, db)).toBe(true)
    expect(listWebhookDeliveries(10, db)).toHaveLength(2)

    // 模拟重启后同一批 dedupe key 再次调度：不再发送
    captured = []
    const again = await dispatchWebhookEvents([channel], events, {
      db, now: new Date('2026-12-16T10:05:00.000Z'), secrets: { [channel.id]: secret },
    })
    expect(captured).toHaveLength(0)
    expect(again.sent).toBe(0)
    expect(again.skipped).toBe(1)
  })

  it('enforces quiet hours, global mute and per-channel cooldown while test push bypasses cooldown', async () => {
    const quietChannel = makeChannel('generic', {
      id: 'wh-quiet', quietHoursMode: 'custom', customQuietStart: '22:00', customQuietEnd: '08:00',
    })
    const secret = { url: endpoint('/quiet') }
    const night = new Date(2026, 11, 16, 23, 30, 0)
    const skipped = await dispatchWebhookEvents([quietChannel], [
      { eventKind: 'rule_match', dedupeKey: 'rule:q:1', title: '夜间命中', items: [] },
    ], { db, now: night, secrets: { [quietChannel.id]: secret } })
    expect(skipped.skipped).toBe(1)
    expect(captured).toHaveLength(0)
    expect(listWebhookDeliveries(10, db).find((row) => row.dedupeKey === 'rule:q:1')).toMatchObject({ status: 'skipped', errorMessage: 'quiet_hours' })

    const day = new Date(2026, 11, 16, 12, 0, 0)
    const ok = await dispatchWebhookEvents([quietChannel], [
      { eventKind: 'rule_match', dedupeKey: 'rule:q:2', title: '白天命中', items: [] },
    ], { db, now: day, secrets: { [quietChannel.id]: secret } })
    expect(ok.sent).toBe(1)
    expect(captured).toHaveLength(1)
    // 30s 冷却窗口内新事件被限流
    const limited = await dispatchWebhookEvents([quietChannel], [
      { eventKind: 'rule_match', dedupeKey: 'rule:q:3', title: '五秒后命中', items: [] },
    ], { db, now: new Date(day.getTime() + 5_000), secrets: { [quietChannel.id]: secret } })
    expect(limited.skipped).toBe(1)
    expect(listWebhookDeliveries(10, db).find((row) => row.dedupeKey === 'rule:q:3')).toMatchObject({ status: 'skipped', errorMessage: 'rate_limited' })
    // 冷却结束后恢复
    const afterCooldown = await dispatchWebhookEvents([quietChannel], [
      { eventKind: 'rule_match', dedupeKey: 'rule:q:4', title: '三十五秒后命中', items: [] },
    ], { db, now: new Date(day.getTime() + 35_000), secrets: { [quietChannel.id]: secret } })
    expect(afterCooldown.sent).toBe(1)

    // 测试推送绕过冷却与静默
    captured = []
    const testPush = await sendTestWebhook(quietChannel, secret, { db, now: new Date(day.getTime() + 36_000), force: true })
    expect(testPush.sent).toBe(1)

    // 全局静音 mutedUntil
    const muted = await dispatchWebhookEvents([makeChannel('generic', { id: 'wh-global' })], [
      { eventKind: 'rule_match', dedupeKey: 'rule:g:1', title: '全局静音', items: [] },
    ], {
      db, now: day, secrets: { 'wh-global': secret },
      globalSettings: { quietHoursEnabled: false, quietHoursStart: '22:00', quietHoursEnd: '08:00', mutedUntil: '2026-12-17T00:00:00.000Z' },
    })
    expect(muted.skipped).toBe(1)
  })

  it('blocks invalid endpoints and records redacted delivery errors', async () => {
    const channel = makeChannel('generic', { id: 'wh-invalid' })
    const blocked = await dispatchWebhookEvents([channel], [
      { eventKind: 'rule_match', dedupeKey: 'rule:bad:1', title: '非法地址', items: [] },
    ], { db, now: new Date('2026-12-16T10:00:00.000Z'), secrets: { 'wh-invalid': { url: 'http://169.254.169.254/latest' } } })
    expect(blocked.blocked).toBe(1)
    expect(captured).toHaveLength(0)
    expect(listWebhookDeliveries(10, db)[0]).toMatchObject({ status: 'blocked' })

    const failing = makeChannel('generic', { id: 'wh-fail' })
    respondStatus = 500
    const failed = await dispatchWebhookEvents([failing], [
      { eventKind: 'rule_match', dedupeKey: 'rule:fail:1', title: '失败投递', items: [] },
    ], { db, now: new Date('2026-12-16T10:00:00.000Z'), secrets: { 'wh-fail': { url: endpoint('/fail') } } })
    expect(failed.failed).toBe(1)
    const row = listWebhookDeliveries(10, db).find((item) => item.title === '失败投递')!
    expect(row.status).toBe('failed')
    expect(row.httpStatus).toBe(500)
    expect(row.errorMessage).not.toMatch(/test-signing-secret/)
  })

  it('handles manual digest for MCP push through enabled configured channel only', async () => {
    const channel = makeChannel('generic', { id: 'wh-manual', quietHoursMode: 'off' })
    const secret = { url: endpoint('/manual') }
    const sent = await sendManualDigestToChannel('wh-manual', {
      ...baseDigest,
      eventKind: 'manual',
      dedupeKey: 'manual:mcp:1',
    }, {
      db, now: new Date('2026-12-16T11:00:00.000Z'), channels: [channel], secrets: { 'wh-manual': secret },
    })
    expect(sent.sent).toBe(1)
    const missing = await sendManualDigestToChannel('wh-missing', baseDigest, { db, channels: [channel], secrets: {} })
    expect(missing.blocked).toBe(1)
  })
})

describe('凭据隔离、备份与脱敏', () => {
  it('keeps webhook secrets in safeStorage vault and preserves protected keys on clear', () => {
    expect(saveCredential('openai', 'sk-test-1234567890abcdef').ok).toBe(true)
    expect(saveCredential('local-agent-token', 'agent-token-1234567890').ok).toBe(true)
    const saved = saveWebhookSecret('wh-secret-1', {
      url: 'https://open.feishu.cn/open-apis/bot/v2/hook/abc-123',
      signingSecret: 'signing-secret-xyz',
      authHeader: 'Bearer auth-token-xyz',
    })
    expect(saved.ok).toBe(true)
    expect(saveWebhookSecret('wh-bad', { url: 'http://169.254.169.254/latest' }).ok).toBe(false)

    const summaries = listCredentialSummaries()
    expect(Object.keys(summaries)).toEqual(['openai'])
    expect(JSON.stringify(summaries)).not.toContain('webhook-secret')
    expect(JSON.stringify(summaries)).not.toContain('local-agent-token')
    expect(readWebhookSecret('wh-secret-1')).toMatchObject({
      url: 'https://open.feishu.cn/open-apis/bot/v2/hook/abc-123',
      signingSecret: 'signing-secret-xyz',
    })
    expect(deleteWebhookSecret('wh-not-exist').ok).toBe(true)

    clearAllCredentialsVault()
    expect(readDecryptedCredential('openai')).toBeNull()
    expect(readDecryptedCredential('local-agent-token')).toBe('agent-token-1234567890')
    expect(readWebhookSecret('wh-secret-1')?.url).toContain('feishu.cn')
    expect(readWebhookSecret('wh-secret-1')?.signingSecret).toBe('signing-secret-xyz')
    expect(deleteWebhookSecret('wh-secret-1').ok).toBe(true)
    expect(readWebhookSecret('wh-secret-1')).toBeNull()
  })

  it('strips webhook secrets from backups and redacts all webhook URL patterns', async () => {
    const settings = {
      automation: {
        webhooks: [{
          id: 'wh-1', name: '飞书', type: 'feishu', enabled: true,
          hasSecretConfigured: true, maskedEndpoint: 'https://open.feishu.cn/…****',
        }],
        rules: [],
      },
      provider: { apiKey: 'sk-secret-123456789', note: 'https://open.feishu.cn/open-apis/bot/v2/hook/abc-123' },
    }
    const cleaned = stripSecretsDeep(settings) as unknown as Record<string, unknown>
    const automation = cleaned.automation as { webhooks: Array<Record<string, unknown>> }
    expect(automation.webhooks[0]!.hasSecretConfigured).toBe(false)
    expect(JSON.stringify(cleaned)).not.toContain('open-apis/bot')
    expect(JSON.stringify(cleaned)).not.toContain('sk-secret-123456789')
    expect((cleaned.provider as Record<string, unknown>).apiKey).toBeUndefined()

    await writeStoredSettings({ automation: { webhooks: [{ id: 'wh-1', name: '飞书', type: 'feishu', enabled: true, hasSecretConfigured: true, maskedEndpoint: 'https://open.feishu.cn/…****' }], rules: [] } })
    const onDisk = readFileSync(join(userDataDir, 'settings.json'), 'utf8')
    expect(onDisk).not.toContain('open-apis/bot')
    expect(onDisk).not.toContain('signingSecret')

    const urls = [
      'https://open.feishu.cn/open-apis/bot/v2/hook/abc-123',
      'https://oapi.dingtalk.com/robot/send?access_token=abc123',
      'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abc-123',
      'https://api.telegram.org/bot123456:ABCdef/sendMessage',
      'https://discord.com/api/webhooks/123456/abcDEF',
      'https://hooks.slack.com/services/T000/B000/XXXX',
      'https://api.day.app/abc123',
    ]
    for (const url of urls) {
      expect(redactSensitiveText(`endpoint=${url} done`)).not.toContain(url)
      expect(redactSensitiveText(`endpoint=${url} done`)).toContain('[REDACTED_WEBHOOK_URL]')
    }
    expect(redactSensitiveText('key webhook-secret:wh-1 value')).not.toContain('webhook-secret:wh-1')
    expect(redactSensitivePayload({ url: urls[0], token: 'abc' })).toMatchObject({ token: '••••' })
  })
})
