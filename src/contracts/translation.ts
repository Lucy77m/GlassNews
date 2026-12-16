export type TranslationTargetLang = 'zh-CN' | 'zh-TW' | 'en' | 'ja' | 'ko'

export const TRANSLATION_TARGET_LANGS: readonly TranslationTargetLang[] = ['zh-CN', 'zh-TW', 'en', 'ja', 'ko']

export function isTranslationTargetLang(value: unknown): value is TranslationTargetLang {
  return value === 'zh-CN' || value === 'zh-TW' || value === 'en' || value === 'ja' || value === 'ko'
}

export type TranslationDisplayMode = 'bilingual' | 'translated' | 'original'

export type TranslationStyle = 'editorial' | 'literal'

export type TranslationEngineKind = 'free-direct' | 'byok-llm' | 'deepl'

export type TranslationEngineTier = 'free' | 'ai' | 'deepl' | 'sample'

export type DeepLTier = 'free' | 'pro'

export type DetectedLanguage = 'zh' | 'en' | 'ja' | 'ko' | 'other'

export interface GlossaryEntry {
  source: string
  target?: string
}

export interface TranslationUnitInput {
  unitId: string
  text: string
  fieldKind: 'title' | 'excerpt' | 'quote' | 'paragraph'
  sourceLangHint?: DetectedLanguage
  contextHeadline?: string
}

export interface TranslationCacheEntry {
  cacheKey: string
  sourceText: string
  translatedText: string
  detectedLang: DetectedLanguage
  targetLang: TranslationTargetLang
  style: TranslationStyle
  engineLabel: string
  engineTier?: TranslationEngineTier
  origin: 'live' | 'sample'
  createdAt: string
  lastAccessedAt: string
}

export interface TranslationCacheStoreV1 {
  version: 1
  updatedAt: string
  entries: Record<string, TranslationCacheEntry>
  /** 模型展示名归一版本；缺失或 <2 时水合会一次性归一并回写。 */
  labelVersion?: number
}

export type TranslationErrorCode =
  | 'missing_credential'
  | 'auth_failed'
  | 'rate_limited'
  | 'network_error'
  | 'cors_blocked'
  | 'desktop_only'
  | 'parse_error'
  | 'aborted'
  | 'invalid_request'

export interface TranslationBatchRequest {
  engine: TranslationEngineKind
  networkMode?: 'cn-direct' | 'global'
  targetLang: TranslationTargetLang
  style: TranslationStyle
  glossary: GlossaryEntry[]
  deeplTier: DeepLTier
  provider?: {
    id: string
    name: string
    kind: 'openai-compatible' | 'anthropic' | 'ollama'
    baseUrl: string
    model: string
  }
  units: TranslationUnitInput[]
}

export interface TranslationBatchResultItem {
  unitId: string
  translatedText: string
  detectedLang?: DetectedLanguage
}

export type TranslationBatchResponse =
  | {
      ok: true
      engineLabel: string
      engineTier?: 'free' | 'ai' | 'deepl'
      items: TranslationBatchResultItem[]
    }
  | {
      ok: false
      errorCode: TranslationErrorCode
      message: string
    }
