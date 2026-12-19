

export type TargetLang = 'zh-CN' | 'zh-TW' | 'en' | 'ja'
export type TranslationStyle = 'editorial' | 'literal'
export type GlossaryEntry = { source: string; target?: string }

export type TranslationUnit = {
  unitId: string
  text: string
  fieldKind: 'title' | 'excerpt' | 'quote' | 'paragraph'
  sourceLangHint?: string
  contextHeadline?: string
}

export type ProviderPayload = {
  id: string
  name: string
  kind: 'openai-compatible' | 'anthropic' | 'ollama'
  baseUrl: string
  model: string
}

export type BatchRequest = {
  engine: 'free-direct' | 'byok-llm' | 'deepl'
  networkMode?: 'cn-direct' | 'global'
  targetLang: TargetLang
  style: TranslationStyle
  glossary: GlossaryEntry[]
  deeplTier: 'free' | 'pro'
  provider?: ProviderPayload
  units: TranslationUnit[]
}

export type BatchResultItem = {
  unitId: string
  translatedText: string
}

type ErrorCode =
  | 'missing_credential'
  | 'auth_failed'
  | 'rate_limited'
  | 'network_error'
  | 'parse_error'
  | 'invalid_request'

export type BatchResponse =
  | { ok: true; engineLabel: string; engineTier?: 'free' | 'ai' | 'deepl'; items: BatchResultItem[] }
  | { ok: false; errorCode: ErrorCode; message: string }
