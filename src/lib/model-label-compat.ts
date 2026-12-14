/**
 * 历史模型展示名 → 2026-12 现役展示名归一。
 *
 * 背景：M1.5 之前落盘的 workspace.json / translations.json 中，
 * `capsules[].modelUsed` 与 `entries[].engineLabel` 保存的是当时的展示名
 * （如 `DeepSeek-R1`、`GPT-4.1 · BYOK`、`DeepSeek · deepseek-chat`）。
 * 本模块在数据入口水合时一次性归一这些展示字段，统一全应用显示口径。
 *
 * 设计约束：
 * - 纯函数、零依赖，渲染层与测试可直接复用；
 * - 幂等：现役名与未知自定义名原样返回，绝不改写用户自定义服务商/模型；
 * - 仅做展示名归一，不触碰模型 ID 调用链路（那部分由 defaults.ts 的迁移负责）。
 */

/** 当前展示名版本；写入数据后不再重复归一。 */
export const MODEL_LABEL_VERSION = 2

/** 非模型来源标签：原样保留，不当作旧模型名处理。 */
const NON_MODEL_LABELS = new Set(['本地工作台', '示例译文', '手机速记'])

/**
 * 完整展示名精确映射。覆盖旧 mock 名、带 UI 后缀的快照名、旧 Ollama ID 与旧默认槽位名。
 * key 一律按小写 + 去多余空白匹配（见 normalizeKey）。
 */
const EXACT_LABEL_MAP: Record<string, string> = {
  // DeepSeek
  'deepseek-r1': 'DeepSeek-V4 Pro',
  'deepseek-v3': 'DeepSeek-V4 Pro',
  'deepseek-chat': 'DeepSeek-V4 Pro',
  'deepseek-reasoner': 'DeepSeek-V4 Pro',
  'deepseek-v4 pro': 'DeepSeek-V4 Pro',
  // OpenAI GPT
  'gpt-4.1': 'GPT-6.2 Sol',
  'gpt-4o': 'GPT-6.2 Sol',
  'gpt-4.1 mini': 'GPT-6.2 Sol',
  'gpt-4o mini': 'GPT-6.2 Sol',
  'gpt-6.2 sol': 'GPT-6.2 Sol',
  // 本地 Ollama（中文展示名）
  '本地 · qwen3-32b': '本地 · Qwen4',
  '本地 · qwen3:32b': '本地 · Qwen4',
  '本地 · qwen2.5:7b': '本地 · Qwen4',
  '本地 · qwen2.5:14b': '本地 · Qwen4',
  '本地 · llama3.1:8b': '本地 · Qwen4',
  '本地 · qwen4': '本地 · Qwen4',
  // 本地 Ollama（英文展示名，历史英文界面快照）
  'local · qwen3-32b': '本地 · Qwen4',
  'local · qwen3:32b': '本地 · Qwen4',
  'local · qwen2.5:7b': '本地 · Qwen4',
  'local · qwen2.5:14b': '本地 · Qwen4',
  'local · llama3.1:8b': '本地 · Qwen4',
  'local · qwen4': '本地 · Qwen4',
  // 裸模型 ID 形态
  'qwen3-32b': '本地 · Qwen4',
  'qwen3:32b': '本地 · Qwen4',
  'qwen2.5:7b': '本地 · Qwen4',
  'qwen2.5:14b': '本地 · Qwen4',
  'llama3.1:8b': '本地 · Qwen4',
  'qwen4': '本地 · Qwen4',
}

/** 模型 ID 片段映射，用于「服务商 · 模型ID」型 engineLabel 的右半段。 */
const ENGINE_MODEL_ID_MAP: Record<string, string> = {
  'deepseek-chat': 'deepseek-flash',
  'deepseek-v4-flash': 'deepseek-flash',
  'deepseek-reasoner': 'deepseek-v4-pro',
  'gpt-4.1': 'gpt-6.2-sol',
  'gpt-4o': 'gpt-6.2-sol',
  'gpt-4.1-mini': 'gpt-6-luna',
  'gpt-4o-mini': 'gpt-6-luna',
  'qwen2.5:7b': 'qwen3.5:9b',
  'qwen2.5:14b': 'qwen4',
  'llama3.1:8b': 'gemma4:12b',
}

function normalizeKey(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ')
}

/**
 * 剥离 UI badge 追加的 ` · BYOK` 后缀（快照中出现过 `DeepSeek-R1 · BYOK`）。
 * 仅剥离该确切后缀，不触碰其它「服务商 · 模型」结构。
 */
function stripByokSuffix(raw: string): string {
  return raw.replace(/\s*·\s*BYOK\s*$/i, '').trim()
}

/**
 * 归一「服务商 · 模型ID」型 engineLabel 的右半段模型 ID。
 * 左半段（服务商展示名）保留原样，避免改动用户自定义服务商名。
 * 返回 null 表示不是可识别的该形态。
 */
function normalizeEngineLabel(raw: string): string | null {
  const parts = raw.split('·').map((p) => p.trim())
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null
  const modelId = ENGINE_MODEL_ID_MAP[parts[1].toLowerCase()]
  if (!modelId) return null
  return `${parts[0]} · ${modelId}`
}

/**
 * 将历史模型展示名归一为 2026 现役展示名。
 * - 非模型来源标签、现役名、未知自定义名：原样返回；
 * - 带 ` · BYOK` 后缀：先剥离再映射；
 * - 「服务商 · 旧模型ID」型 engineLabel：仅替换右半段模型 ID。
 */
export function normalizeRecordModelLabel(raw: string | undefined | null): string {
  if (typeof raw !== 'string') return ''
  const trimmed = normalizeKey(raw)
  if (!trimmed) return ''
  if (NON_MODEL_LABELS.has(trimmed)) return trimmed

  const stripped = stripByokSuffix(trimmed)
  const exact = EXACT_LABEL_MAP[stripped.toLowerCase()]
  if (exact) return exact

  const engine = normalizeEngineLabel(stripped)
  if (engine) return engine

  return trimmed
}
