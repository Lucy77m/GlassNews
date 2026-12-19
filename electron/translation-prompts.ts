import { type TargetLang, type TranslationStyle, type GlossaryEntry, type TranslationUnit, type BatchResultItem } from './translation-types'
import { normalizeText } from './translation-text'

export const ANTHROPIC_VERSION = '2023-06-01'

/** 剥离网关前缀（如 openai/gpt-6.2-sol、anthropic/claude-sonnet-5-5）。 */
function stripModelVendorPrefix(model: string): string {
  const parts = model.trim().split('/')
  return (parts.length > 1 ? parts[parts.length - 1] : model.trim()).toLowerCase()
}

function isDeepSeekV4Model(model: string, baseUrl: string): boolean {
  const id = stripModelVendorPrefix(model)
  if (/^deepseek-(flash|v4)/.test(id)) return true
  try {
    const host = new URL(baseUrl).hostname.toLowerCase()
    return host === 'api.deepseek.com' || host.endsWith('.api.deepseek.com')
  } catch {
    return /api\.deepseek\.com/i.test(baseUrl)
  }
}

function isTemperatureForbiddenModel(model: string): boolean {
  const id = stripModelVendorPrefix(model)
  return (
    /^gpt-[56](?:[.\-]|$)/.test(id) ||
    /^o[1-4](?:[.\-]|$)/.test(id) ||
    /^claude/.test(id) ||
    /^gemini-[34](?:[.\-]|$)/.test(id)
  )
}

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

function targetLanguageLabel(targetLang: TargetLang): string {
  switch (targetLang) {
    case 'zh-CN':
      return 'Simplified Chinese (简体中文)'
    case 'zh-TW':
      return 'Traditional Chinese (繁體中文)'
    case 'en':
      return 'English'
    case 'ja':
      return 'Japanese (日本語)'
  }
}

export function buildMessages(
  units: TranslationUnit[],
  targetLang: TargetLang,
  style: TranslationStyle,
  glossary: GlossaryEntry[],
  model?: string,
): Array<{ role: 'system' | 'user'; content: string }> {
  const targetLabel = targetLanguageLabel(targetLang)
  const isTranslateGemmaSingle = Boolean(model && /translategemma/i.test(model) && units.length === 1)

  if (isTranslateGemmaSingle) {
    return [
      {
        role: 'user',
        content: `Translate the following news text into ${targetLabel}. Return only the translation.\n\n${normalizeText(units[0].text)}`,
      },
    ]
  }

  const styleInstruction =
    style === 'editorial'
      ? 'Use concise, natural journalistic newsroom prose suitable for a modern analytical publication. Keep factual tone and numbers exact.'
      : 'Translate faithfully and closely to the source wording without omitting qualifiers, hedging, or nuances.'

  const preserveTerms = glossary.filter((g) => !g.target).map((g) => g.source)
  const mappedTerms = glossary.filter((g) => Boolean(g.target))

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
    'You are a professional bilingual news translator for an analytical research desk.',
    `Translate every item into ${targetLabel}.`,
    styleInstruction,
    'Never invent facts, never add commentary, and preserve numbers, URLs, handles, and ticker symbols accurately.',
    ...glossaryLines,
    'Return ONLY valid JSON matching {"items":[{"unitId":"...","translation":"..."}]} with one entry per input unitId.',
  ].join('\n')

  return [
    { role: 'system', content: systemPrompt },
    {
      role: 'user',
      content: JSON.stringify({
        targetLang,
        items: units.map((unit) => ({
          unitId: unit.unitId,
          kind: unit.fieldKind,
          text: normalizeText(unit.text),
        })),
      }),
    },
  ]
}

export function parseLlmBatchResponse(rawContent: string, units: TranslationUnit[]): BatchResultItem[] {
  const withoutThink = rawContent.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
  const fenceMatch = withoutThink.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const candidate = (fenceMatch ? fenceMatch[1] : withoutThink).trim()

  const tryParse = (jsonStr: string): BatchResultItem[] | null => {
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
