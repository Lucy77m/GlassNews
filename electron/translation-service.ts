import { rm } from 'node:fs/promises'
import { serializeFileOperation, writeAtomicFile } from './atomic-file'
import { app } from 'electron'
import { existsSync, readFileSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { readDecryptedCredential } from './settings-service'
import { getBackendFetch } from './backend/net-client'
import { normalizeOllamaBaseUrl } from './backend/provider'
import { runFreeDirectTranslation } from './free-translation'

type TargetLang = 'zh-CN' | 'zh-TW' | 'en' | 'ja'
type TranslationStyle = 'editorial' | 'literal'
type GlossaryEntry = { source: string; target?: string }

type TranslationUnit = {
  unitId: string
  text: string
  fieldKind: 'title' | 'excerpt' | 'quote' | 'paragraph'
  sourceLangHint?: string
  contextHeadline?: string
}

type ProviderPayload = {
  id: string
  name: string
  kind: 'openai-compatible' | 'anthropic' | 'ollama'
  baseUrl: string
  model: string
}

const ANTHROPIC_VERSION = '2023-06-01'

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

function buildOpenAiCompatibleChatBody(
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

function extractAnthropicMessageText(payload: unknown): string {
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

type BatchRequest = {
  engine: 'free-direct' | 'byok-llm' | 'deepl'
  networkMode?: 'cn-direct' | 'global'
  targetLang: TargetLang
  style: TranslationStyle
  glossary: GlossaryEntry[]
  deeplTier: 'free' | 'pro'
  provider?: ProviderPayload
  units: TranslationUnit[]
}

type BatchResultItem = {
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

type BatchResponse =
  | { ok: true; engineLabel: string; engineTier?: 'free' | 'ai' | 'deepl'; items: BatchResultItem[] }
  | { ok: false; errorCode: ErrorCode; message: string }

const MAX_CACHE_ENTRIES = 5000

export function getTranslationsPath(): string {
  return join(app.getPath('userData'), 'translations.json')
}

function pruneDiskCache(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw
  const rec = raw as Record<string, unknown>
  if (rec.version !== 1 || !rec.entries || typeof rec.entries !== 'object' || Array.isArray(rec.entries)) {
    return raw
  }
  const entries = Object.entries(rec.entries as Record<string, Record<string, unknown>>)
  if (entries.length <= MAX_CACHE_ENTRIES) return raw

  entries.sort(([, a], [, b]) => {
    const ta = Date.parse(String(a?.lastAccessedAt ?? a?.createdAt ?? '')) || 0
    const tb = Date.parse(String(b?.lastAccessedAt ?? b?.createdAt ?? '')) || 0
    return tb - ta
  })

  return {
    ...rec,
    entries: Object.fromEntries(entries.slice(0, MAX_CACHE_ENTRIES)),
  }
}

export function readStoredTranslationCache(): unknown {
  const filePath = getTranslationsPath()
  if (!existsSync(filePath)) return null
  try {
    return JSON.parse(readFileSync(filePath, 'utf8')) as unknown
  } catch {
    try {
      renameSync(filePath, `${filePath}.bak.${Date.now()}`)
    } catch {
      // Best effort backup
    }
    return null
  }
}

/**
 * Build a read-only map of `sourceText.trim() -> translatedText.trim()` from the
 * persisted translation cache so local FTS5 search can match translated titles/excerpts.
 */
export function loadTranslationsByTextMap(customFilePath?: string): Map<string, string> {
  const result = new Map<string, string>()
  let filePath = customFilePath?.trim()
  if (!filePath) {
    try {
      filePath = getTranslationsPath()
    } catch {
      return result
    }
  }
  if (!filePath || !existsSync(filePath)) return result
  try {
    const raw = JSON.parse(readFileSync(filePath, 'utf8')) as unknown
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result
    const entries = (raw as { entries?: unknown }).entries
    if (!entries || typeof entries !== 'object' || Array.isArray(entries)) return result

    const timestamps = new Map<string, number>()
    for (const value of Object.values(entries as Record<string, unknown>)) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue
      const entry = value as Record<string, unknown>
      const sourceText = typeof entry.sourceText === 'string' ? entry.sourceText.trim() : ''
      const translatedText = typeof entry.translatedText === 'string' ? entry.translatedText.trim() : ''
      if (!sourceText || !translatedText) continue
      const ts = Date.parse(String(entry.lastAccessedAt ?? entry.createdAt ?? '')) || 0
      const prevTs = timestamps.get(sourceText)
      if (prevTs === undefined || ts >= prevTs) {
        result.set(sourceText, translatedText)
        timestamps.set(sourceText, ts)
      }
    }
  } catch {
    // Non-fatal: never block search index rebuild if translation cache is unreadable
  }
  return result
}

let localTranslationIndex: { path: string; mtimeMs: number; size: number; value: Map<string, string> } | undefined

export function loadLocalTranslationIndex(): ReadonlyMap<string, string> {
  try {
    const path = getTranslationsPath()
    const { mtimeMs, size } = statSync(path)
    if (localTranslationIndex?.path === path && localTranslationIndex.mtimeMs === mtimeMs &&
      localTranslationIndex.size === size) return localTranslationIndex.value
    const value = loadTranslationsByTextMap(path)
    localTranslationIndex = { path, mtimeMs, size, value }
    return value
  } catch {
    localTranslationIndex = undefined
    return new Map()
  }
}

export function writeStoredTranslationCache(data: unknown): Promise<void> {
  return writeAtomicFile(getTranslationsPath(), () => JSON.stringify(pruneDiskCache(data)))
}

export function clearStoredTranslationCache(): Promise<void> {
  const path = getTranslationsPath()
  return serializeFileOperation(path, () => rm(path, { force: true }))
}

function normalizeText(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function isValidHttpUrl(value: string): boolean {
  try {
    const u = new URL(value)
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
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

function buildMessages(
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

function parseLlmBatchResponse(rawContent: string, units: TranslationUnit[]): BatchResultItem[] {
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

function escapeXml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function unescapeXml(text: string): string {
  return text.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function wrapDeepLGlossary(
  text: string,
  glossary: GlossaryEntry[],
): { xmlText: string; replacements: Array<{ token: string; target: string }> } {
  const replacements: Array<{ token: string; target: string }> = []
  let working = text
  const sorted = glossary.slice().sort((a, b) => b.source.length - a.source.length)
  const preserveTokens: Array<{ placeholder: string; keepBody: string }> = []

  for (const entry of sorted) {
    const source = entry.source.trim()
    if (!source) continue
    const prefix = /^[A-Za-z0-9]/.test(source) ? '\\b' : ''
    const suffix = /[A-Za-z0-9]$/.test(source) ? '\\b' : ''
    const regex = new RegExp(`${prefix}${escapeRegExp(source)}${suffix}`, 'g')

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
      working = working.replace(regex, (hit) => {
        if (preserveTokens.every((item) => item.placeholder !== placeholder)) {
          preserveTokens.push({ placeholder, keepBody: hit })
        }
        return placeholder
      })
    }
  }

  let xmlText = escapeXml(working)
  for (const item of preserveTokens) {
    xmlText = xmlText.replaceAll(item.placeholder, `<keep>${escapeXml(item.keepBody)}</keep>`)
  }
  return { xmlText, replacements }
}

function unwrapDeepLGlossary(
  translatedXml: string,
  replacements: Array<{ token: string; target: string }>,
): string {
  let out = translatedXml.replace(/<\/?keep>/gi, '')
  out = unescapeXml(out)
  for (const item of replacements) {
    out = out.replaceAll(item.token, item.target)
  }
  return normalizeText(out)
}

function mapDeepLTargetLang(targetLang: TargetLang): string {
  switch (targetLang) {
    case 'zh-CN':
      return 'ZH-HANS'
    case 'zh-TW':
      return 'ZH-HANT'
    case 'en':
      return 'EN-US'
    case 'ja':
      return 'JA'
  }
}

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

async function runDeepL(req: BatchRequest): Promise<BatchResponse> {
  const secret = readDecryptedCredential('deepl')
  if (!secret) {
    return {
      ok: false,
      errorCode: 'missing_credential',
      message: '尚未配置 DeepL 密钥，请前往「设置 → 模型配置」填写。',
    }
  }

  const endpoint =
    req.deeplTier === 'pro'
      ? 'https://api.deepl.com/v2/translate'
      : 'https://api-free.deepl.com/v2/translate'

  const wrappedUnits = req.units.map((unit) => wrapDeepLGlossary(normalizeText(unit.text), req.glossary))
  const body: Record<string, unknown> = {
    text: wrappedUnits.map((w) => w.xmlText),
    target_lang: mapDeepLTargetLang(req.targetLang),
    tag_handling: 'xml',
    ignore_tags: ['keep'],
  }

  if (req.targetLang === 'ja' || req.targetLang === 'en') {
    body.formality = req.style === 'literal' ? 'more' : 'default'
  }

  try {
    const response = await getBackendFetch(endpoint)(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `DeepL-Auth-Key ${secret}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    })

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        return {
          ok: false,
          errorCode: 'auth_failed',
          message: 'DeepL 密钥无效或无权限，请检查套餐类型（免费版/专业版）与密钥是否正确。',
        }
      }
      if (response.status === 456) {
        return {
          ok: false,
          errorCode: 'rate_limited',
          message: 'DeepL 字符额度已用尽，请稍后再试或切换为大模型翻译。',
        }
      }
      if (response.status === 429) {
        return {
          ok: false,
          errorCode: 'rate_limited',
          message: 'DeepL 请求过于频繁，请稍后重试。',
        }
      }
      return {
        ok: false,
        errorCode: 'network_error',
        message: `DeepL 服务返回状态 ${response.status}。`,
      }
    }

    const data = (await response.json()) as {
      translations?: Array<{ text?: string }>
    }
    const translations = Array.isArray(data.translations) ? data.translations : []
    const items: BatchResultItem[] = []
    for (let i = 0; i < req.units.length; i += 1) {
      const translatedRaw = translations[i]?.text
      if (typeof translatedRaw === 'string' && translatedRaw.trim()) {
        items.push({
          unitId: req.units[i].unitId,
          translatedText: unwrapDeepLGlossary(translatedRaw, wrappedUnits[i].replacements),
        })
      }
    }

    if (items.length === 0) {
      return {
        ok: false,
        errorCode: 'parse_error',
        message: 'DeepL 返回结果为空，请稍后重试。',
      }
    }

    return {
      ok: true,
      engineLabel: req.deeplTier === 'pro' ? 'DeepL Pro' : 'DeepL',
      engineTier: 'deepl',
      items,
    }
  } catch (err) {
    const detail = err instanceof Error ? err.message : '网络请求失败'
    return {
      ok: false,
      errorCode: 'network_error',
      message: `无法连接 DeepL 服务（${detail}）。`,
    }
  }
}

async function runAnthropicMessages(
  provider: ProviderPayload,
  secret: string,
  messages: Array<{ role: 'system' | 'user'; content: string }>,
  units: TranslationUnit[],
): Promise<BatchResponse> {
  const system = messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n')
    .trim()
  const anthropicMessages = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({ role: m.role, content: m.content }))

  const endpoint = `${provider.baseUrl.replace(/\/+$/, '')}/messages`
  const body: Record<string, unknown> = {
    model: provider.model,
    max_tokens: 4096,
    messages: anthropicMessages,
  }
  if (system) body.system = system
  // 绝不发送 2026-10-21 起废弃的 temperature / top_p / top_k。

  try {
    const response = await getBackendFetch(endpoint)(endpoint, {
      method: 'POST',
      headers: {
        'x-api-key': secret,
        'anthropic-version': ANTHROPIC_VERSION,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(35_000),
    })

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        return {
          ok: false,
          errorCode: 'auth_failed',
          message: `${provider.name} 密钥鉴权失败，请检查密钥是否有效。`,
        }
      }
      if (response.status === 429) {
        return {
          ok: false,
          errorCode: 'rate_limited',
          message: `${provider.name} 请求达到速率限制，请稍后再试。`,
        }
      }
      return {
        ok: false,
        errorCode: 'network_error',
        message: `${provider.name} 接口返回状态 ${response.status}。`,
      }
    }

    const data = (await response.json()) as unknown
    const content = extractAnthropicMessageText(data)
    const items = parseLlmBatchResponse(content, units)
    if (items.length === 0) {
      return {
        ok: false,
        errorCode: 'parse_error',
        message: `${provider.name} 返回结果格式未能解析，请重试或切换模型。`,
      }
    }

    return {
      ok: true,
      engineLabel: `${provider.name} · ${provider.model}`,
      engineTier: 'ai',
      items,
    }
  } catch (err) {
    const detail = err instanceof Error ? err.message : '网络请求失败'
    return {
      ok: false,
      errorCode: 'network_error',
      message: `无法连接 ${provider.name}（${detail}）。`,
    }
  }
}

async function runByokLlm(req: BatchRequest): Promise<BatchResponse> {
  const provider = req.provider
  if (!provider || !isValidHttpUrl(provider.baseUrl) || !provider.model) {
    return {
      ok: false,
      errorCode: 'invalid_request',
      message: '当前翻译模型配置不完整，请在「设置 → 模型配置」确认服务商与模型。',
    }
  }

  const messages = buildMessages(req.units, req.targetLang, req.style, req.glossary, provider.model)

  if (provider.kind === 'ollama') {
    const endpoint = `${normalizeOllamaBaseUrl(provider.baseUrl)}/api/chat`
    const isSingleTranslateGemma = /translategemma/i.test(provider.model) && req.units.length === 1
    try {
      const response = await getBackendFetch(endpoint)(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: provider.model,
          stream: false,
          ...(isSingleTranslateGemma ? {} : { format: 'json' }),
          options: { temperature: 0.15 },
          messages,
        }),
        signal: AbortSignal.timeout(60_000),
      })

      if (!response.ok) {
        return {
          ok: false,
          errorCode: 'network_error',
          message: `本机 Ollama 返回状态 ${response.status}，请确认已拉取模型 ${provider.model}。`,
        }
      }

      const data = (await response.json()) as {
        message?: { content?: string }
      }
      const content = data.message?.content ?? ''
      const items = parseLlmBatchResponse(content, req.units)
      if (items.length === 0) {
        return {
          ok: false,
          errorCode: 'parse_error',
          message: `本机模型 ${provider.model} 返回格式未能解析，建议重试或改用 qwen3.5:9b、qwen4 或 translategemma:12b 模型。`,
        }
      }

      return {
        ok: true,
        engineLabel: `Ollama · ${provider.model}`,
        engineTier: 'ai',
        items,
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : '连接失败'
      return {
        ok: false,
        errorCode: 'network_error',
        message: `无法连接本机 Ollama，请确认服务已启动（${detail}）。`,
      }
    }
  }

  const secret = readDecryptedCredential(provider.id)
  if (!secret) {
    return {
      ok: false,
      errorCode: 'missing_credential',
      message: `尚未配置 ${provider.name} 的 API 密钥，请前往「设置 → 模型配置」填写。`,
    }
  }

  if (provider.kind === 'anthropic') {
    return runAnthropicMessages(provider, secret, messages, req.units)
  }

  const endpoint = `${provider.baseUrl.replace(/\/+$/, '')}/chat/completions`
  try {
    const response = await getBackendFetch(endpoint)(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secret}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(
        buildOpenAiCompatibleChatBody(provider.model, provider.baseUrl, messages),
      ),
      signal: AbortSignal.timeout(35_000),
    })

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        return {
          ok: false,
          errorCode: 'auth_failed',
          message: `${provider.name} 密钥鉴权失败，请检查密钥是否有效。`,
        }
      }
      if (response.status === 429) {
        return {
          ok: false,
          errorCode: 'rate_limited',
          message: `${provider.name} 请求达到速率限制，请稍后再试。`,
        }
      }
      return {
        ok: false,
        errorCode: 'network_error',
        message: `${provider.name} 接口返回状态 ${response.status}。`,
      }
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>
    }
    const content = data.choices?.[0]?.message?.content ?? ''
    const items = parseLlmBatchResponse(content, req.units)
    if (items.length === 0) {
      return {
        ok: false,
        errorCode: 'parse_error',
        message: `${provider.name} 返回结果格式未能解析，请重试或切换模型。`,
      }
    }

    return {
      ok: true,
      engineLabel: `${provider.name} · ${provider.model}`,
      engineTier: 'ai',
      items,
    }
  } catch (err) {
    const detail = err instanceof Error ? err.message : '网络请求失败'
    return {
      ok: false,
      errorCode: 'network_error',
      message: `无法连接 ${provider.name}（${detail}）。`,
    }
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
