import { type ModelProviderConfig, type DesktopSettingsV1 as SettingsV1, type SlotKey } from './schema'
import { sanitizeEmbeddingRerankSettings } from './sanitize-preferences'
import { DEFAULT_PROVIDERS, DEFAULT_SETTINGS } from './constants'
import { asRecord, pickOne, isValidHttpUrl } from './settings-values'

/** 内置模型目录版本：升级现役模型 ID 并补齐新增内置服务商时 +1。 */
export const MODEL_CATALOG_VERSION = 2

const SLOT_KEYS: SlotKey[] = [
  'clusterModel',
  'translateModel',
  'fastDebateModel',
  'swarmAgentModel',
  'reportModel',
]

/** 2026-12 退役模型 ID → 现役 ID（仅用于内置服务商的一次性迁移）。 */
const LEGACY_MODEL_MAP: Record<string, string> = {
  'deepseek-chat': 'deepseek-flash',
  'deepseek-v4-flash': 'deepseek-flash',
  'deepseek-reasoner': 'deepseek-v4-pro',
  'gpt-4.1': 'gpt-6.2-sol',
  'gpt-4o': 'gpt-6.2-sol',
  'gpt-4.1-mini': 'gpt-6-luna',
  'gpt-4o-mini': 'gpt-6-luna',
  'qwen2.5:14b': 'qwen4',
  'qwen2.5:7b': 'qwen3.5:9b',
  'llama3.1:8b': 'gemma4:12b',
}

function mapLegacyModelId(model: string): string {
  return LEGACY_MODEL_MAP[model] ?? model
}

/**
 * 旧配置（catalogVersion < 2）一次性无损升级：
 * - 仅重写内置 ollama-local / deepseek / openai 的退役模型 ID，自定义服务商原样保留；
 * - 补齐 Anthropic 与 Google Gemini 两家新增内置服务商；
 * - 同步升级 5 槽位中指向退役 ID 的模型名，但不改动 providerId（避免强行切走用户原服务商）。
 * 迁移只在 catalogVersion < 2 时触发，升级后用户手动删除内置服务商不会回弹复活。
 */
function migrateByokCatalog(byok: Record<string, unknown>): Record<string, unknown> {
  const rawProviders = Array.isArray(byok.providers) ? byok.providers : []
  const providers = rawProviders.map((item) => {
    const rec = asRecord(item)
    const id = typeof rec.id === 'string' ? rec.id.trim() : ''
    if (id !== 'ollama-local' && id !== 'deepseek' && id !== 'openai') return item

    let models = Array.isArray(rec.models)
      ? rec.models.map((m) => (typeof m === 'string' ? mapLegacyModelId(m.trim()) : m))
      : rec.models
    const next: Record<string, unknown> = { ...rec, models }

    if (id === 'openai') {
      if (next.name === 'OpenAI 兼容服务') next.name = 'OpenAI' // i18n-exempt: legacy stored provider name
      if (Array.isArray(models)) {
        models = Array.from(
          new Set([...models.map(String), 'gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna']),
        )
        next.models = models
      }
    }
    if (id === 'ollama-local' && Array.isArray(models)) {
      next.models = Array.from(new Set([...models.map(String), 'translategemma:12b']))
    }
    return next
  })

  if (rawProviders.length > 0) {
    const existingIds = new Set(
      providers
        .map((item) => {
          const id = asRecord(item).id
          return typeof id === 'string' ? id.trim() : ''
        })
        .filter(Boolean),
    )
    for (const builtin of DEFAULT_PROVIDERS) {
      if (builtin.id !== 'anthropic' && builtin.id !== 'google-gemini') continue
      if (!existingIds.has(builtin.id)) {
        providers.push({ ...builtin, models: [...builtin.models] })
      }
    }
  }

  const rawSlots = asRecord(byok.slots)
  const slots: Record<string, unknown> = { ...rawSlots }
  for (const key of SLOT_KEYS) {
    const slot = asRecord(rawSlots[key])
    if (typeof slot.model !== 'string') continue
    const model = slot.model.trim()
    const migrated = mapLegacyModelId(model)
    if (migrated !== model) {
      slots[key] = { ...slot, model: migrated }
    }
  }

  return { ...byok, providers, slots, catalogVersion: MODEL_CATALOG_VERSION }
}

function sanitizeProviders(raw: unknown): ModelProviderConfig[] {
  if (!Array.isArray(raw)) {
    return DEFAULT_PROVIDERS.map((p) => ({ ...p, models: [...p.models] }))
  }
  const seen = new Set<string>()
  const cleaned: ModelProviderConfig[] = []
  for (const item of raw) {
    const rec = asRecord(item)
    const id = typeof rec.id === 'string' ? rec.id.trim() : ''
    const name = typeof rec.name === 'string' ? rec.name.trim() : ''
    const kind = pickOne(
      rec.kind,
      ['openai-compatible', 'anthropic', 'ollama'] as const,
      'openai-compatible',
    )
    const baseUrl = typeof rec.baseUrl === 'string' ? rec.baseUrl.trim() : ''
    if (!id || !name || seen.has(id) || !isValidHttpUrl(baseUrl)) continue
    seen.add(id)
    const models = Array.isArray(rec.models)
      ? Array.from(
          new Set(
            rec.models
              .map((m) => (typeof m === 'string' ? m.trim() : ''))
              .filter(Boolean),
          ),
        )
      : []
    cleaned.push({
      id,
      name,
      kind,
      baseUrl,
      models: models.length > 0 ? models : ['default-model'],
      enabled: typeof rec.enabled === 'boolean' ? rec.enabled : true,
    })
  }
  return cleaned.length > 0
    ? cleaned
    : DEFAULT_PROVIDERS.map((p) => ({ ...p, models: [...p.models] }))
}
export function sanitizeByok(root: Record<string, unknown>): SettingsV1['byok'] {
  const rawByok = asRecord(root.byok)
  const rawCatalogVersion =
    typeof rawByok.catalogVersion === 'number' && Number.isFinite(rawByok.catalogVersion)
      ? rawByok.catalogVersion
      : 0
  const byok = rawCatalogVersion < MODEL_CATALOG_VERSION ? migrateByokCatalog(rawByok) : rawByok
  const catalogVersion = MODEL_CATALOG_VERSION

  const providers = sanitizeProviders(byok.providers)
  const providerMap = new Map(providers.map((p) => [p.id, p]))
  const fallbackProvider = providers[0]

  const rawSlots = asRecord(byok.slots)
  const slots = {} as SettingsV1['byok']['slots']
  for (const key of SLOT_KEYS) {
    const defaultSlot = DEFAULT_SETTINGS.byok.slots[key]
    const rawSlot = asRecord(rawSlots[key])
    const requestedProviderId =
      typeof rawSlot.providerId === 'string' ? rawSlot.providerId.trim() : defaultSlot.providerId
    const targetProvider =
      providerMap.get(requestedProviderId) ??
      providerMap.get(defaultSlot.providerId) ??
      fallbackProvider
    const requestedModel =
      typeof rawSlot.model === 'string' && rawSlot.model.trim()
        ? rawSlot.model.trim()
        : defaultSlot.model
    const model = targetProvider.models.includes(requestedModel)
      ? requestedModel
      : targetProvider.models[0] ?? requestedModel
    slots[key] = {
      providerId: targetProvider.id,
      model,
    }
  }

  const rawBudget =
    typeof byok.swarmTokenBudget === 'number' && Number.isFinite(byok.swarmTokenBudget)
      ? Math.round(byok.swarmTokenBudget)
      : DEFAULT_SETTINGS.byok.swarmTokenBudget
  const swarmTokenBudget = Math.min(100000, Math.max(4000, rawBudget))

  return {
    catalogVersion,
    providers,
    slots,
    debateMaxRounds: pickOne(
      byok.debateMaxRounds,
      [2, 3] as const,
      DEFAULT_SETTINGS.byok.debateMaxRounds,
    ),
    interviewTokenBudget: [2000,4000,8000].includes(Number(byok.interviewTokenBudget)) ? Number(byok.interviewTokenBudget) : 4000,
    swarmTokenBudget,
    dossierTokenBudget:
      typeof byok.dossierTokenBudget === 'number' && Number.isFinite(byok.dossierTokenBudget)
        ? Math.min(32000, Math.max(2000, Math.round(byok.dossierTokenBudget)))
        : DEFAULT_SETTINGS.byok.dossierTokenBudget ?? 6000,
    copilotTokenBudget:
      typeof byok.copilotTokenBudget === 'number' && Number.isFinite(byok.copilotTokenBudget)
        ? Math.min(32000, Math.max(1000, Math.round(byok.copilotTokenBudget)))
        : DEFAULT_SETTINGS.byok.copilotTokenBudget ?? 6000,
    commentSynthesisTokenBudget:
      typeof byok.commentSynthesisTokenBudget === 'number' && Number.isFinite(byok.commentSynthesisTokenBudget)
        ? Math.min(32000, Math.max(1000, Math.round(byok.commentSynthesisTokenBudget)))
        : DEFAULT_SETTINGS.byok.commentSynthesisTokenBudget ?? 4000,
    embeddingRerank: sanitizeEmbeddingRerankSettings(byok.embeddingRerank),
  }
}
