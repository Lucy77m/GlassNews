/**
 * R29 W2 shared pure core: 5-slot BYOK model readiness precheck.
 * Zero Node / Electron / DOM imports — Ollama stays password-free (no port probing).
 */

export type ModelSlotKey =
  | 'clusterModel'
  | 'translateModel'
  | 'fastDebateModel'
  | 'swarmAgentModel'
  | 'reportModel'

export const MODEL_SLOT_KEYS: readonly ModelSlotKey[] = [
  'clusterModel',
  'translateModel',
  'fastDebateModel',
  'swarmAgentModel',
  'reportModel',
]

export type ModelProviderKind = 'openai-compatible' | 'anthropic' | 'ollama'

export type ModelSlotProviderLike = {
  id: string
  name?: string
  label?: string
  kind: ModelProviderKind
  baseUrl?: string
  enabled: boolean
  models?: string[]
}

export type ModelSlotByokLike = {
  providers: readonly ModelSlotProviderLike[]
  slots: Partial<Record<ModelSlotKey, { providerId: string; model: string }>>
}

export type ModelCredentialLike = Record<string, { configured?: boolean } | undefined>

export type ModelSlotReason =
  | 'ready'
  | 'slot_missing'
  | 'provider_missing'
  | 'provider_disabled'
  | 'credential_missing'

export type ModelSlotReadiness = {
  slotKey: ModelSlotKey
  providerId: string
  providerName: string
  model: string
  kind?: ModelProviderKind
  /** Ollama 写死本机免密可用（不做端口探测）。 */
  isOllama: boolean
  requiresCredential: boolean
  ready: boolean
  reason: ModelSlotReason
}

export function resolveModelSlotReadiness(
  byok: ModelSlotByokLike,
  credentials: ModelCredentialLike,
  slotKey: ModelSlotKey,
): ModelSlotReadiness {
  const slot = byok.slots?.[slotKey]
  if (!slot || !slot.providerId) {
    return {
      slotKey,
      providerId: '',
      providerName: '',
      model: slot?.model ?? '',
      isOllama: false,
      requiresCredential: false,
      ready: false,
      reason: 'slot_missing',
    }
  }
  const provider = byok.providers.find((item) => item.id === slot.providerId)
  if (!provider) {
    return {
      slotKey,
      providerId: slot.providerId,
      providerName: slot.providerId,
      model: slot.model,
      isOllama: false,
      requiresCredential: true,
      ready: false,
      reason: 'provider_missing',
    }
  }
  const isOllama = provider.kind === 'ollama'
  const base = {
    slotKey,
    providerId: provider.id,
    providerName: provider.label?.trim() || provider.name?.trim() || provider.id,
    model: slot.model,
    kind: provider.kind,
    isOllama,
    requiresCredential: !isOllama,
  }
  if (!provider.enabled) return { ...base, ready: false, reason: 'provider_disabled' }
  if (isOllama) return { ...base, ready: true, reason: 'ready' }
  if (credentials[provider.id]?.configured === true) return { ...base, ready: true, reason: 'ready' }
  return { ...base, ready: false, reason: 'credential_missing' }
}

export function summariseModelSlots(
  byok: ModelSlotByokLike,
  credentials: ModelCredentialLike,
): { readyCount: number; total: number; items: ModelSlotReadiness[] } {
  const items = MODEL_SLOT_KEYS.map((slotKey) => resolveModelSlotReadiness(byok, credentials, slotKey))
  return {
    readyCount: items.filter((item) => item.ready).length,
    total: MODEL_SLOT_KEYS.length,
    items,
  }
}
