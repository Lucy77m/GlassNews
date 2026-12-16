import type {
  DetectedLanguage,
  GlossaryEntry,
  TranslationBatchResultItem,
  TranslationCacheEntry,
  TranslationStyle,
  TranslationTargetLang,
  TranslationUnitInput,
} from '@/contracts/translation'
import { tr } from '@/i18n/runtime'

export const TRANSLATION_TARGET_LANG_OPTIONS: Array<{
  value: TranslationTargetLang
  label: string
}> = [
  { value: 'zh-CN', get label() { return tr('language.zh-CN') } },
  { value: 'zh-TW', get label() { return tr('common.traditionalChinese') } },
  { value: 'en', label: 'English' },
  { value: 'ja', get label() { return tr('language.ja-JP') } },
]

export const DEFAULT_PRESERVED_TERMS: string[] = [
  'vLLM',
  'SGLang',
  'TTFT',
  'KV Cache',
  'Ollama',
  'DeepL',
  'OpenAI',
  'DeepSeek',
  'Anthropic',
  'Claude',
  'Gemini',
  'GPT-6',
  'Gemma',
  'Qwen',
  'TranslateGemma',
  'Hacker News',
  'GitHub',
  'Reddit',
  'HN',
  'DX',
  'API',
  'SDK',
  'JSON',
  'SQLite',
  'Q1',
  'Q2',
  'Q3',
  'Q4',
  'p99',
]

export function normalizeTranslationText(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function detectTextLanguage(text: string): DetectedLanguage {
  const normalized = normalizeTranslationText(text)
  if (!normalized) return 'other'

  const stripped = normalized
    .replace(/https?:\/\/[^\s<>"']+/gi, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/@[A-Za-z0-9_.-]+/g, ' ')

  const hanCount = (stripped.match(/[\u4e00-\u9fff]/g) ?? []).length
  const kanaCount = (stripped.match(/[\u3040-\u30ff]/g) ?? []).length
  const hangulCount = (stripped.match(/[\uac00-\ud7af]/g) ?? []).length
  const latinCount = (stripped.match(/[A-Za-z]/g) ?? []).length

  if (kanaCount >= 2 && kanaCount >= hangulCount) {
    return 'ja'
  }
  if (hangulCount >= 2 && hangulCount > kanaCount) {
    return 'ko'
  }
  if (hanCount >= 2 && hanCount >= latinCount * 0.25) {
    return 'zh'
  }
  if (hanCount === 1 && latinCount < 4 && kanaCount === 0 && hangulCount === 0) {
    return 'zh'
  }
  if (latinCount >= 4) {
    return 'en'
  }
  return hanCount > 0 ? 'zh' : 'other'
}

export function needsTranslation(text: string, targetLang: TranslationTargetLang): boolean {
  const normalized = normalizeTranslationText(text)
  if (!normalized) return false

  const withoutUrls = normalized.replace(/https?:\/\/[^\s<>"']+/gi, '').trim()
  if (withoutUrls.length < 3) return false

  const lang = detectTextLanguage(normalized)
  if (lang === 'other') return false
  if ((targetLang === 'zh-CN' || targetLang === 'zh-TW') && lang === 'zh') return false
  if (targetLang === 'en' && lang === 'en') return false
  if (targetLang === 'ja' && lang === 'ja') return false
  return true
}

export function formatDetectedLanguageLabel(lang: DetectedLanguage): string {
  switch (lang) {
    case 'en':
      return tr('common.english')
    case 'ja':
      return tr('common.japanese')
    case 'ko':
      return tr('common.korean')
    case 'zh':
      return tr('common.chinese')
    default:
      return tr('common.foreignLanguage')
  }
}

export function parseCustomGlossary(raw: string): GlossaryEntry[] {
  if (!raw.trim()) return []
  const byKey = new Map<string, GlossaryEntry>()
  const lines = raw.replace(/\r\n/g, '\n').split('\n')

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue

    const arrowIdx = line.indexOf('->')
    const eqIdx = line.search(/[=＝]/)

    let source = ''
    let target: string | undefined

    if (eqIdx >= 0) {
      source = line.slice(0, eqIdx).trim()
      const candidateTarget = line.slice(eqIdx + 1).trim()
      target = candidateTarget || undefined
    } else if (arrowIdx >= 0) {
      source = line.slice(0, arrowIdx).trim()
      const candidateTarget = line.slice(arrowIdx + 2).trim()
      target = candidateTarget || undefined
    } else {
      source = line
    }

    if (!source) continue
    byKey.set(source.toLowerCase(), target ? { source, target } : { source })
    if (byKey.size >= 120) break
  }

  return Array.from(byKey.values())
}

export function mergeGlossaryEntries(customRaw: string): GlossaryEntry[] {
  const merged = new Map<string, GlossaryEntry>()
  for (const term of DEFAULT_PRESERVED_TERMS) {
    merged.set(term.toLowerCase(), { source: term })
  }
  for (const entry of parseCustomGlossary(customRaw)) {
    merged.set(entry.source.toLowerCase(), entry)
  }
  return Array.from(merged.values())
}

function fnv1a32(input: string, seed: number): string {
  let hash = seed >>> 0
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

export function computeGlossaryFingerprint(glossary: GlossaryEntry[]): string {
  if (glossary.length === 0) return 'none'
  const canonical = glossary
    .map((entry) => `${entry.source}=${entry.target ?? ''}`)
    .sort((a, b) => a.localeCompare(b))
    .join('\n')
  return `${fnv1a32(canonical, 0x811c9dc5)}${fnv1a32(canonical, 0x9e3779b9)}`
}

export function computeTranslationCacheKey(params: {
  text: string
  targetLang: TranslationTargetLang
  style: TranslationStyle
  glossaryFingerprint: string
}): string {
  const normalized = normalizeTranslationText(params.text)
  const payload = `${params.targetLang}\u0000${params.style}\u0000${params.glossaryFingerprint}\u0000${normalized}`
  return `tr_${fnv1a32(payload, 0x811c9dc5)}${fnv1a32(payload, 0x9e3779b9)}`
}

function targetLanguageLabelForPrompt(targetLang: TranslationTargetLang): string {
  switch (targetLang) {
    case 'zh-CN':
      return tr('common.simplifiedChinese')
    case 'zh-TW':
      return tr('common.traditionalChinese2')
    case 'en':
      return 'English'
    case 'ja':
      return tr('common.japanese2')
    case 'ko':
      return 'Korean (한국어)'
    default:
      return tr('common.simplifiedChinese')
  }
}

/** 剥离网关前缀（如 openai/gpt-6.2-sol、anthropic/claude-sonnet-5-5）。 */
function stripModelVendorPrefix(model: string): string {
  const parts = model.trim().split('/')
  return (parts.length > 1 ? parts[parts.length - 1] : model.trim()).toLowerCase()
}

/** DeepSeek V4（deepseek-flash / deepseek-v4-pro，或官方域名网关）默认开启思考，翻译需显式关闭。 */
export function isDeepSeekV4Model(model: string, baseUrl: string): boolean {
  const id = stripModelVendorPrefix(model)
  if (/^deepseek-(flash|v4)/.test(id)) return true
  try {
    const host = new URL(baseUrl).hostname.toLowerCase()
    return host === 'api.deepseek.com' || host.endsWith('.api.deepseek.com')
  } catch {
    return /api\.deepseek\.com/i.test(baseUrl)
  }
}

/**
 * 2026 已禁用/废弃 temperature 的推理型模型：GPT-6 / GPT-5 / o1-o4 / Claude / Gemini 3-4。
 * 传 temperature 会直接触发 HTTP 400，需在请求体中剥离。
 */
export function isTemperatureForbiddenModel(model: string): boolean {
  const id = stripModelVendorPrefix(model)
  return (
    /^gpt-[56](?:[.\-]|$)/.test(id) ||
    /^o[1-4](?:[.\-]|$)/.test(id) ||
    /^claude/.test(id) ||
    /^gemini-[34](?:[.\-]|$)/.test(id)
  )
}

/**
 * 构造 OpenAI 兼容 /chat/completions 请求体，按 2026 参数规则自适应：
 * - DeepSeek V4：显式关闭思考（thinking.disabled）并保留低温度，避免推理拖慢翻译；
 * - GPT-6 / Claude / Gemini 3-4 等推理模型：完全剥离 temperature，杜绝 HTTP 400；
 * - 其余传统兼容模型：保留 temperature: 0.15。
 */
export function buildOpenAiCompatibleChatBody(
  model: string,
  baseUrl: string,
  messages: Array<{ role: 'system' | 'user'; content: string }>,
): Record<string, unknown> {
  const body: Record<string, unknown> = { model, messages }
  if (isDeepSeekV4Model(model, baseUrl)) {
    body.thinking = { type: 'disabled' }
    body.temperature = 0.15
    return body
  }
  if (!isTemperatureForbiddenModel(model)) {
    body.temperature = 0.15
  }
  return body
}

/** 汇总 Anthropic Messages API 响应 content 数组中所有 text 文本块。 */
export function extractAnthropicMessageText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return ''
  const content = (payload as { content?: unknown }).content
  if (!Array.isArray(content)) return ''
  return content
    .filter((block) => Boolean(block) && typeof block === 'object')
    .map((block) => block as { type?: unknown; text?: unknown })
    .filter((block) => block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text as string)
    .join('')
}

export function buildLlmTranslationMessages(
  units: TranslationUnitInput[],
  opts: {
    targetLang: TranslationTargetLang
    style: TranslationStyle
    glossary: GlossaryEntry[]
  },
): Array<{ role: 'system' | 'user'; content: string }> {
  const targetLabel = targetLanguageLabelForPrompt(opts.targetLang)
  const styleInstruction =
    opts.style === 'editorial'
      ? 'Use concise, natural journalistic newsroom prose suitable for a modern analytical publication. Keep factual tone and numbers exact.'
      : 'Translate faithfully and closely to the source wording without omitting qualifiers, hedging, or nuances.'

  const preserveTerms = opts.glossary
    .filter((entry) => !entry.target)
    .map((entry) => entry.source)
  const mappedTerms = opts.glossary.filter((entry) => Boolean(entry.target))

  const glossaryLines: string[] = []
  if (preserveTerms.length > 0) {
    glossaryLines.push(`Keep these terms untranslated as-is when present: ${preserveTerms.join(', ')}.`)
  }
  if (mappedTerms.length > 0) {
    glossaryLines.push(
      `Use these exact term translations when applicable: ${mappedTerms
        .map((item) => `"${item.source}" -> "${item.target}"`)
        .join('; ')}.`,
    )
  }

  const systemPrompt = [
    `You are a professional bilingual news translator for an analytical research desk.`,
    `Translate every item into ${targetLabel}.`,
    styleInstruction,
    'Never invent facts, never add commentary, and preserve numbers, URLs, handles, and ticker symbols accurately.',
    ...glossaryLines,
    'Return ONLY valid JSON matching {"items":[{"unitId":"...","translation":"..."}]} with one entry per input unitId.',
  ].join('\n')

  const userPayload = JSON.stringify({
    targetLang: opts.targetLang,
    items: units.map((unit) => ({
      unitId: unit.unitId,
      kind: unit.fieldKind,
      text: normalizeTranslationText(unit.text),
    })),
  })

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPayload },
  ]
}

export function parseLlmBatchOutput(
  rawContent: string,
  units: TranslationUnitInput[],
): TranslationBatchResultItem[] {
  const withoutThink = rawContent.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
  const fenceMatch = withoutThink.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const candidate = (fenceMatch ? fenceMatch[1] : withoutThink).trim()

  const tryParse = (jsonStr: string): TranslationBatchResultItem[] | null => {
    try {
      const parsed = JSON.parse(jsonStr) as unknown
      const rawItems = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown }).items)
          ? (parsed as { items: unknown[] }).items
          : null
      if (!rawItems) return null

      const byId = new Map<string, string>()
      for (let i = 0; i < rawItems.length; i += 1) {
        const entry = rawItems[i]
        if (!entry || typeof entry !== 'object') continue
        const rec = entry as Record<string, unknown>
        const id =
          typeof rec.unitId === 'string'
            ? rec.unitId
            : typeof rec.id === 'string'
              ? rec.id
              : units[i]?.unitId
        const translated =
          typeof rec.translation === 'string'
            ? rec.translation
            : typeof rec.translatedText === 'string'
              ? rec.translatedText
              : typeof rec.text === 'string'
                ? rec.text
                : ''
        if (id && translated.trim()) {
          byId.set(id, translated.trim())
        }
      }

      const matched = units
        .filter((unit) => byId.has(unit.unitId))
        .map((unit) => ({
          unitId: unit.unitId,
          translatedText: byId.get(unit.unitId)!,
        }))

      return matched.length > 0 ? matched : null
    } catch {
      return null
    }
  }

  const direct = tryParse(candidate)
  if (direct) return direct

  const firstBrace = candidate.indexOf('{')
  const lastBrace = candidate.lastIndexOf('}')
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    const sliced = tryParse(candidate.slice(firstBrace, lastBrace + 1))
    if (sliced) return sliced
  }

  const firstBracket = candidate.indexOf('[')
  const lastBracket = candidate.lastIndexOf(']')
  if (firstBracket >= 0 && lastBracket > firstBracket) {
    const sliced = tryParse(candidate.slice(firstBracket, lastBracket + 1))
    if (sliced) return sliced
  }

  if (units.length === 1 && candidate && !candidate.startsWith('{') && !candidate.startsWith('[')) {
    return [{ unitId: units[0].unitId, translatedText: candidate }]
  }

  return []
}

function escapeXmlText(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function unescapeXmlText(text: string): string {
  return text.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function wrapGlossaryTagsForDeepL(
  text: string,
  glossary: GlossaryEntry[],
): { xmlText: string; replacements: Array<{ token: string; target: string }> } {
  const replacements: Array<{ token: string; target: string }> = []
  let working = text

  const sorted = glossary
    .slice()
    .sort((a, b) => b.source.length - a.source.length)

  const preserveTokens: Array<{ placeholder: string; keepBody: string }> = []

  for (const entry of sorted) {
    const source = entry.source.trim()
    if (!source) continue
    const boundaryPrefix = /^[A-Za-z0-9]/.test(source) ? '\\b' : ''
    const boundarySuffix = /[A-Za-z0-9]$/.test(source) ? '\\b' : ''
    const regex = new RegExp(`${boundaryPrefix}${escapeRegExp(source)}${boundarySuffix}`, 'g')

    if (entry.target) {
      const token = `__GN_GLOSS_${replacements.length}__`
      let matched = false
      working = working.replace(regex, () => {
        matched = true
        return token
      })
      if (matched) {
        replacements.push({ token, target: entry.target })
        preserveTokens.push({ placeholder: token, keepBody: token })
      }
    } else {
      const placeholder = `__GN_KEEP_${preserveTokens.length}__`
      let matched = false
      working = working.replace(regex, (hit) => {
        matched = true
        if (preserveTokens.every((item) => item.placeholder !== placeholder)) {
          preserveTokens.push({ placeholder, keepBody: hit })
        }
        return placeholder
      })
    }
  }

  let xmlText = escapeXmlText(working)
  for (const item of preserveTokens) {
    xmlText = xmlText.replaceAll(item.placeholder, `<keep>${escapeXmlText(item.keepBody)}</keep>`)
  }

  return { xmlText, replacements }
}

export function unwrapGlossaryTagsForDeepL(
  translatedXml: string,
  replacements: Array<{ token: string; target: string }>,
): string {
  let out = translatedXml.replace(/<\/?keep>/gi, '')
  out = unescapeXmlText(out)
  for (const item of replacements) {
    out = out.replaceAll(item.token, item.target)
  }
  return normalizeTranslationText(out)
}

export function pruneTranslationCacheEntries(
  entries: Record<string, TranslationCacheEntry>,
  maxEntries = 2000,
): Record<string, TranslationCacheEntry> {
  const list = Object.entries(entries)
  if (list.length <= maxEntries) return entries

  list.sort(([, a], [, b]) => {
    const ta = Date.parse(a.lastAccessedAt || a.createdAt) || 0
    const tb = Date.parse(b.lastAccessedAt || b.createdAt) || 0
    return tb - ta
  })

  return Object.fromEntries(list.slice(0, maxEntries))
}
