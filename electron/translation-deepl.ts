import { readDecryptedCredential } from './settings-service'
import { getBackendFetch } from './backend/net-client'
import { type TargetLang, type GlossaryEntry, type BatchRequest, type BatchResultItem, type BatchResponse } from './translation-types'
import { normalizeText } from './translation-text'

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

export async function runDeepL(req: BatchRequest): Promise<BatchResponse> {
  const secret = readDecryptedCredential('deepl')
  if (!secret) {
    return {
      ok: false,
      errorCode: 'missing_credential',
      message: '尚未配置 DeepL 密钥，请前往「设置 → AI 与模型」填写。',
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
