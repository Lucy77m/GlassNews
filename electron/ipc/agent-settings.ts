import { DEFAULT_AGENT_PORT, type AgentApiSettings } from '../../src/contracts/agent'
import { readStoredSettings, writeStoredSettings } from '../settings-service'
import { type ToolEnvelope } from '../mcp/core-service'

export type JsonRecord = Record<string, unknown>

export function asRecord(value: unknown): JsonRecord {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonRecord) : {}
}

export function fail(code: string, message: string): ToolEnvelope {
  return { ok: false, error: { code, message } }
}

export function sanitizeAgentPatch(raw: unknown): AgentApiSettings {
  const rec = asRecord(raw)
  const patch: AgentApiSettings = {}
  if (typeof rec.enabled === 'boolean') patch.enabled = rec.enabled
  if (typeof rec.allowWrites === 'boolean') patch.allowWrites = rec.allowWrites
  if (typeof rec.allowAiExecution === 'boolean') patch.allowAiExecution = rec.allowAiExecution
  if (typeof rec.allowWebhookPush === 'boolean') patch.allowWebhookPush = rec.allowWebhookPush
  if (rec.port !== undefined) {
    const port = Number(rec.port)
    if (!Number.isInteger(port) || port < 1024 || port > 65535) {
      throw new Error('端口必须是 1024-65535 之间的整数')
    }
    patch.port = port
  }
  return patch
}

export function readNormalizedAgentSettings(rawSettings: unknown): Required<AgentApiSettings> {
  const raw = asRecord(asRecord(rawSettings).agentApi)
  const port = Number(raw.port)
  return {
    enabled: raw.enabled === true,
    port: Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : DEFAULT_AGENT_PORT,
    allowWrites: raw.allowWrites === true,
    allowAiExecution: raw.allowAiExecution === true,
    allowWebhookPush: raw.allowWebhookPush === true,
  }
}

export function writeAgentPatchToSettings(patch: AgentApiSettings): Promise<void> {
  const raw = readStoredSettings()
  const root = asRecord(raw)
  const current = readNormalizedAgentSettings(raw)
  const nextAgent = { ...current, ...patch }
  return writeStoredSettings({ ...root, agentApi: nextAgent })
}
