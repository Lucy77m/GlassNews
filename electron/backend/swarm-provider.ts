import type { BackendSwarmInput } from '../../src/contracts/swarm'

export interface StoredSwarmProvider {
  id: string
  kind: BackendSwarmInput['kind']
  baseUrl: string
}

const KINDS: Array<BackendSwarmInput['kind']> = ['openai-compatible', 'anthropic', 'ollama']

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

/**
 * 主进程只信任已保存设置里的模型服务配置：
 * 渲染端只能指定 providerId，实际 `baseUrl / kind` 一律由主进程按 providerId 解析，
 * 防止“合法 providerId + 恶意 baseUrl”把已保存密钥发往站外。
 */
export function resolveStoredSwarmProvider(
  settings: unknown,
  providerId: string,
): StoredSwarmProvider | null {
  const id = providerId.trim()
  if (!id) return null
  const byok = asRecord(asRecord(settings)?.byok)
  const providers = Array.isArray(byok?.providers) ? byok.providers : []
  for (const raw of providers) {
    const provider = asRecord(raw)
    if (!provider || String(provider.id ?? '') !== id) continue
    if (provider.enabled !== true) return null
    const kind = KINDS.includes(provider.kind as BackendSwarmInput['kind'])
      ? (provider.kind as BackendSwarmInput['kind'])
      : null
    const baseUrl = typeof provider.baseUrl === 'string' ? provider.baseUrl.trim() : ''
    if (!kind || !/^https?:\/\//i.test(baseUrl)) return null
    return { id, kind, baseUrl }
  }
  return null
}
