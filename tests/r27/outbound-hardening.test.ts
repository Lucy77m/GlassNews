import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getPath: () => process.cwd(),
    getVersion: () => '0.1.1',
  },
  nativeTheme: {},
  dialog: {},
  shell: {},
  safeStorage: {
    isEncryptionAvailable: () => false,
    getSelectedStorageBackend: () => 'unknown',
  },
}))

import { migrateDatabase } from '../../electron/backend/database'
import { sendTestWebhook } from '../../electron/backend/webhook-dispatcher'
import { sendSmtpMail } from '../../electron/backend/smtp-client'
import { callStructuredProvider } from '../../src/core/byok-provider-pure'
import { runByokLlm } from '../../electron/translation-llm'
import { probeProviderModels } from '../../electron/settings-service'
import type { WebhookChannelMeta, WebhookSecretPayload } from '../../src/contracts/automation'

const NOW = new Date('2026-12-20T00:00:00.000Z')

function channel(): WebhookChannelMeta {
  return {
    id: 'wh-r27',
    name: 'R27 Webhook',
    type: 'generic',
    enabled: true,
    triggers: { dailyBriefing: true, ruleMatches: true, watchedTopics: true, githubReleases: true },
    quietHoursMode: 'off',
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
  }
}

function secret(): WebhookSecretPayload {
  return { url: 'https://example.org/webhook' }
}

describe('R27 A-03 · webhook redirect refusal and bounded error body', () => {
  it('sends with redirect:error and caps error bodies instead of reading unbounded text', async () => {
    const db = new DatabaseSync(':memory:')
    migrateDatabase(db)
    try {
      const fetchImpl = vi.fn(async (_input: unknown, _init?: RequestInit) =>
        new Response('x'.repeat(20_000), { status: 500 }),
      )
      const result = await sendTestWebhook(channel(), secret(), {
        db,
        fetchImpl,
        now: NOW,
      })
      expect(fetchImpl).toHaveBeenCalledTimes(1)
      const init = fetchImpl.mock.calls[0]?.[1] as RequestInit | undefined
      expect(init?.redirect).toBe('error')
      expect(result.failed).toBe(1)
      const error = result.channelResults[0]?.error ?? ''
      expect(error).toContain('HTTP 500')
      expect(error.length).toBeLessThanOrEqual('HTTP 500: '.length + 180)
    } finally {
      db.close()
    }
  })
})

describe('R27 A-04 · SMTP host guard and connect timeout', () => {
  const baseConfig = {
    enabled: true,
    host: 'smtp.example.com',
    port: 465,
    security: 'tls' as const,
    username: 'bot@example.com',
    password: 'fixture-password',
    from: 'bot@example.com',
    to: ['reader@example.com'],
    subjectPrefix: '[GlassNews]',
    hasPasswordConfigured: true,
  }

  it('rejects metadata, private LAN and malformed SMTP hosts before opening a socket', async () => {
    const factory = vi.fn(async () => {
      throw new Error('should not connect')
    })
    for (const host of [
      '169.254.169.254',
      '192.168.1.10',
      '10.0.0.5',
      'metadata.google.internal',
      'http://smtp.example.com',
      'smtp.example.com/path',
      '0.0.0.0',
    ]) {
      const result = await sendSmtpMail(
        { ...baseConfig, host },
        { subject: 'Hi', text: 'hello' },
        { now: NOW, socketFactory: factory },
      )
      expect(result.ok, host).toBe(false)
      expect(result.error, host).toBeTruthy()
    }
    expect(factory).not.toHaveBeenCalled()
  })

  it('allows explicit loopback SMTP hosts and public SMTP hosts', async () => {
    const factory = vi.fn(async () => {
      throw new Error('connect-stop')
    })
    for (const host of ['127.0.0.1', 'localhost', 'smtp.example.com']) {
      const result = await sendSmtpMail(
        { ...baseConfig, host },
        { subject: 'Hi', text: 'hello' },
        { now: NOW, socketFactory: factory },
      )
      expect(result.ok, host).toBe(false)
      expect(result.error, host).toBe('connect-stop')
    }
    expect(factory).toHaveBeenCalledTimes(3)
  })

  it('configures socket connect timeouts in the default transport', () => {
    const source = readFileSync(resolve(__dirname, '..', '..', 'electron', 'backend', 'smtp-client.ts'), 'utf8')
    expect(source).toContain('CONNECT_TIMEOUT_MS')
    expect(source).toMatch(/timeout:\s*CONNECT_TIMEOUT_MS/)
    expect(source).toContain('assertResolvedPublicHost')
  })
})

describe('R27 A-05 · BYOK / LLM endpoint validation and redirect refusal', () => {
  it('rejects public HTTP and metadata BYOK endpoints before fetch', async () => {
    const fetchImpl = vi.fn(async (_input: unknown, _init?: RequestInit) => new Response('{}'))
    const httpCall = await callStructuredProvider(
      { kind: 'openai-compatible', baseUrl: 'http://api.example.com/v1', model: 'm' },
      'prompt',
      'sk-secret',
      { fetchImpl },
    )
    expect(httpCall.ok).toBe(false)
    if (!httpCall.ok) expect(httpCall.error).toContain('不被允许')

    const metadataCall = await callStructuredProvider(
      { kind: 'openai-compatible', baseUrl: 'https://169.254.169.254/latest', model: 'm' },
      'prompt',
      'sk-secret',
      { fetchImpl },
    )
    expect(metadataCall.ok).toBe(false)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('keeps loopback Ollama allowed and sends redirect:error', async () => {
    const fetchImpl = vi.fn(async (_input: unknown, _init?: RequestInit) =>
      Response.json({ message: { content: 'answer' }, prompt_eval_count: 1, eval_count: 1 }),
    )
    const result = await callStructuredProvider(
      { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434', model: 'qwen' },
      'prompt',
      undefined,
      { fetchImpl },
    )
    expect(result.ok).toBe(true)
    const init = fetchImpl.mock.calls[0]?.[1] as RequestInit | undefined
    expect(init?.redirect).toBe('error')
  })

  it('rejects invalid translation LLM base URLs and sends redirect:error for loopback Ollama', async () => {
    const invalid = await runByokLlm({
      provider: {
        id: 'p1',
        name: 'BYOK',
        kind: 'openai-compatible',
        baseUrl: 'http://api.example.com/v1',
        model: 'm',
      },
      units: [],
    } as unknown as Parameters<typeof runByokLlm>[0])
    expect(invalid.ok).toBe(false)
    if (!invalid.ok) expect(invalid.errorCode).toBe('invalid_request')

    const fetchSpy = vi.fn(async (_input: unknown, _init?: RequestInit) => new Response('unavailable', { status: 500 }))
    vi.stubGlobal('fetch', fetchSpy)
    try {
      const ollama = await runByokLlm({
        provider: {
          id: 'local',
          name: 'Ollama',
          kind: 'ollama',
          baseUrl: 'http://127.0.0.1:11434',
          model: 'qwen',
        },
        units: [{ unitId: 'u1', text: 'Hello', fieldKind: 'title' }],
        targetLang: 'zh-CN',
        style: 'editorial',
        glossary: [],
      } as unknown as Parameters<typeof runByokLlm>[0])
      expect(ollama.ok).toBe(false)
      expect(fetchSpy).toHaveBeenCalledTimes(1)
      const init = fetchSpy.mock.calls[0]?.[1] as RequestInit | undefined
      expect(init?.redirect).toBe('error')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('rejects metadata or invalid schemes in provider model probing', async () => {
    const metadata = await probeProviderModels({
      providerId: 'p1',
      kind: 'openai-compatible',
      baseUrl: 'https://169.254.169.254/latest',
    })
    expect(metadata.ok).toBe(false)
    const insecure = await probeProviderModels({
      providerId: 'p1',
      kind: 'openai-compatible',
      baseUrl: 'http://api.example.com/v1',
    })
    expect(insecure.ok).toBe(false)
  })
})
