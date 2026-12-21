import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

import { migrateDatabase } from '../../electron/backend/database'
import { askGroundedCopilot, askLocalCopilot, resolveCopilotProvider } from '../../electron/backend/copilot-runner'
import { listCopilotMessages, listCopilotSessions } from '../../electron/backend/copilot-store'
import type { CopilotAskInput } from '@/contracts/r20'

const BEFORE = '2026-12-21T00:00:00Z'
const AFTER = '2026-12-21T01:00:00Z'
const modelId = 'news-analysis:12b'
const providers = [
  { id: 'first-cloud', kind: 'openai-compatible', name: 'First fixture', baseUrl: 'https://first.example.invalid/v1', enabled: true },
  { id: 'chosen-cloud', kind: 'anthropic', name: 'Chosen fixture', baseUrl: 'https://chosen.example.invalid/v1', enabled: true },
  { id: 'local', kind: 'ollama', name: 'Ollama fixture', baseUrl: 'http://127.0.0.1:11434', enabled: true },
]
const initialInput: CopilotAskInput = {
  query: 'Imported facts', scopeKind: 'selection', selectionText: 'Verifiable result from the local fixture.',
}

const modelConfig = (providerId: string, configured = providers) => ({
  byok: {
    catalogVersion: 2, providers: configured,
    slots: { reportModel: { providerId, model: modelId } }, copilotTokenBudget: 1800,
  },
})

let db: DatabaseSync
const stopUnroutedFetch = vi.fn(async () => { throw new Error('External connections are not part of this test') })

beforeEach(() => {
  db = new DatabaseSync(':memory:')
  migrateDatabase(db)
  vi.stubGlobal('fetch', stopUnroutedFetch)
})

afterEach(() => {
  db.close()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('R30 Copilot exact configured-slot guard (in-memory SQLite, injected transport)', () => {
  it('rejects missing, mismatched, and disabled report slots without reading credentials or creating data', async () => {
    const lookup = vi.fn(() => 'local-fixture-only')
    const callProvider = vi.fn()
    const disabled = providers.map((provider) => provider.id === 'chosen-cloud' ? { ...provider, enabled: false } : provider)
    for (const [input, settings] of [
      [initialInput, modelConfig('missing')],
      [initialInput, modelConfig('chosen-cloud', disabled)],
      [{ ...initialInput, providerId: 'first-cloud' }, modelConfig('chosen-cloud')],
      [initialInput, { byok: { activeProviderId: 'first-cloud', providers, slots: {} } }],
    ] as const) {
      expect(await askGroundedCopilot(db, input, { settings, secretLookup: lookup, callProvider }))
        .toMatchObject({ ok: false, errorCode: 'no_provider' })
    }
    expect(lookup).not.toHaveBeenCalled()
    expect(callProvider).not.toHaveBeenCalled()
    expect(listCopilotSessions(db)).toEqual([])
    expect(stopUnroutedFetch).not.toHaveBeenCalled()
  })

  it('refuses an unkeyed cloud without touching an existing session or falling back to another provider', async () => {
    const local = askLocalCopilot(db, initialInput, { now: BEFORE })
    expect(local.message.citations[0].excerpt).toContain('Verifiable result')
    expect(local.message.tokenBudget).toBe(0)
    const oldSessions = listCopilotSessions(db)
    const original = listCopilotMessages(db, local.session.id)
    const lookup = vi.fn((id: string) => id === 'first-cloud' ? 'unused-fake-value' : null)
    const callProvider = vi.fn()
    const settings = modelConfig('chosen-cloud')
    const response = await askGroundedCopilot(db, { ...initialInput, sessionId: local.session.id }, {
      now: AFTER, settings, secretLookup: lookup, callProvider,
    })
    expect(response).toMatchObject({ ok: false, errorCode: 'no_api_key' })
    expect(response).not.toHaveProperty('session')
    expect(response).not.toHaveProperty('localResult')
    expect(lookup.mock.calls).toEqual([['chosen-cloud']])
    expect(callProvider).not.toHaveBeenCalled()
    expect(listCopilotSessions(db)).toEqual(oldSessions)
    expect(listCopilotMessages(db, local.session.id)).toEqual(original)
    expect(stopUnroutedFetch).not.toHaveBeenCalled()
  })

  it('uses the exact configured keyed cloud and sends only through the injected caller', async () => {
    const lookup = vi.fn(() => 'synthetic-credential')
    const caller = vi.fn(async () => ({
      ok: true as const, text: 'Local citation [S1]',
      usage: { totalTokens: 12, promptTokens: 10, completionTokens: 2, estimated: false },
    }))
    const result = await askGroundedCopilot(db, { ...initialInput, providerId: 'chosen-cloud' }, {
      settings: modelConfig('chosen-cloud'), secretLookup: lookup, callProvider: caller,
    })
    expect(result).toMatchObject({ ok: true, assistantMessage: { model: modelId, providerId: 'chosen-cloud' } })
    expect(result.assistantMessage?.citations.map((item) => item.id)).toEqual(['S1'])
    expect(lookup.mock.calls).toEqual([['chosen-cloud']])
    expect(caller).toHaveBeenCalledExactlyOnceWith(
      { kind: 'anthropic', baseUrl: providers[1].baseUrl, model: modelId },
      expect.stringContaining('Verifiable result'), 'synthetic-credential',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    )
    expect(stopUnroutedFetch).not.toHaveBeenCalled()
  })

  it('uses configured Ollama without a key lookup or active discovery and preserves colon model tags', async () => {
    const lookup = vi.fn(() => { throw new Error('A local provider must never request a credential') })
    const settings = modelConfig('local')
    expect(resolveCopilotProvider(settings, lookup)).toMatchObject({ ok: true, provider: { kind: 'ollama', model: modelId, secret: undefined } })
    const caller = vi.fn(async () => ({
      ok: true as const, text: 'Evidence [S1]',
      usage: { totalTokens: 12, promptTokens: 10, completionTokens: 2, estimated: false },
    }))
    expect((await askGroundedCopilot(db, initialInput, { settings, secretLookup: lookup, callProvider: caller })).ok).toBe(true)
    expect(lookup).not.toHaveBeenCalled()
    expect(caller).toHaveBeenCalledOnce()
    expect(caller).toHaveBeenCalledWith(
      { kind: 'ollama', baseUrl: providers[2].baseUrl, model: modelId }, expect.any(String), undefined, expect.any(Object),
    )
    expect(stopUnroutedFetch).not.toHaveBeenCalled()
  })

  it('does not record a response as completed when the user has already cancelled', async () => {
    const controller = new AbortController()
    const lookup = vi.fn(() => 'synthetic-credential')
    const lateSuccess = vi.fn(async () => {
      controller.abort()
      return {
        ok: true as const, text: 'Late evidence [S1]',
        usage: { totalTokens: 12, promptTokens: 10, completionTokens: 2, estimated: false },
      }
    })
    const result = await askGroundedCopilot(db, initialInput, {
      settings: modelConfig('chosen-cloud'), signal: controller.signal, secretLookup: lookup, callProvider: lateSuccess,
    })
    expect(result).toMatchObject({ ok: false, errorCode: 'aborted', assistantMessage: { status: 'aborted' } })
    expect(result.assistantMessage?.content).not.toContain('Late evidence')
    expect(stopUnroutedFetch).not.toHaveBeenCalled()
  })
})
