import { runFreeDirectTranslation } from './free-translation'
import { type GlossaryEntry, type TranslationUnit, type ProviderPayload, type BatchRequest, type BatchResponse } from './translation-types'
import { runDeepL } from './translation-deepl'
import { runByokLlm } from './translation-llm'

function validateRequest(rawReq: unknown): BatchRequest | null {
  if (!rawReq || typeof rawReq !== 'object' || Array.isArray(rawReq)) return null
  const rec = rawReq as Record<string, unknown>
  const engine =
    rec.engine === 'free-direct'
      ? 'free-direct'
      : rec.engine === 'deepl'
        ? 'deepl'
        : rec.engine === 'byok-llm'
          ? 'byok-llm'
          : null
  const networkMode = rec.networkMode === 'global' ? 'global' : 'cn-direct'
  const targetLang =
    rec.targetLang === 'zh-CN' ||
    rec.targetLang === 'zh-TW' ||
    rec.targetLang === 'en' ||
    rec.targetLang === 'ja'
      ? rec.targetLang
      : null
  const style = rec.style === 'literal' ? 'literal' : rec.style === 'editorial' ? 'editorial' : null
  if (!engine || !targetLang || !style || !Array.isArray(rec.units) || rec.units.length === 0) {
    return null
  }
  const units: TranslationUnit[] = []
  for (const item of rec.units.slice(0, 20)) {
    if (!item || typeof item !== 'object') continue
    const u = item as Record<string, unknown>
    if (typeof u.unitId !== 'string' || typeof u.text !== 'string' || !u.text.trim()) continue
    units.push({
      unitId: u.unitId,
      text: u.text,
      fieldKind:
        u.fieldKind === 'title' ||
        u.fieldKind === 'excerpt' ||
        u.fieldKind === 'quote' ||
        u.fieldKind === 'paragraph'
          ? u.fieldKind
          : 'excerpt',
      sourceLangHint: typeof u.sourceLangHint === 'string' ? u.sourceLangHint : undefined,
      contextHeadline: typeof u.contextHeadline === 'string' ? u.contextHeadline : undefined,
    })
  }
  if (units.length === 0) return null

  const glossary: GlossaryEntry[] = Array.isArray(rec.glossary)
    ? rec.glossary
        .filter(
          (g): g is GlossaryEntry =>
            Boolean(g) &&
            typeof g === 'object' &&
            typeof (g as GlossaryEntry).source === 'string' &&
            (g as GlossaryEntry).source.trim().length > 0,
        )
        .slice(0, 120)
    : []

  let provider: ProviderPayload | undefined
  if (rec.provider && typeof rec.provider === 'object') {
    const p = rec.provider as Record<string, unknown>
    if (
      typeof p.id === 'string' &&
      typeof p.name === 'string' &&
      (p.kind === 'openai-compatible' || p.kind === 'anthropic' || p.kind === 'ollama') &&
      typeof p.baseUrl === 'string' &&
      typeof p.model === 'string'
    ) {
      provider = {
        id: p.id.trim(),
        name: p.name.trim(),
        kind: p.kind,
        baseUrl: p.baseUrl.trim(),
        model: p.model.trim(),
      }
    }
  }

  return {
    engine,
    networkMode,
    targetLang,
    style,
    glossary,
    deeplTier: rec.deeplTier === 'pro' ? 'pro' : 'free',
    provider,
    units,
  }
}

export async function executeTranslationBatch(rawReq: unknown): Promise<BatchResponse> {
  const req = validateRequest(rawReq)
  if (!req) {
    return {
      ok: false,
      errorCode: 'invalid_request',
      message: '翻译请求参数无效。',
    }
  }

  if (req.engine === 'free-direct') {
    return runFreeDirectTranslation({
      targetLang: req.targetLang,
      glossary: req.glossary,
      networkMode: req.networkMode,
      units: req.units,
    })
  }
  if (req.engine === 'deepl') {
    return runDeepL(req)
  }
  return runByokLlm(req)
}

export { getTranslationsPath } from './translation-cache'
export { readStoredTranslationCache } from './translation-cache'
export { loadTranslationsByTextMap } from './translation-cache'
export { loadLocalTranslationIndex } from './translation-cache'
export { writeStoredTranslationCache } from './translation-cache'
export { clearStoredTranslationCache } from './translation-cache'
