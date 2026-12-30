import { readDecryptedCredential } from './settings-service'
import { getBackendFetch } from './backend/net-client'
import { normalizeOllamaBaseUrl } from './backend/provider'
import { type TranslationUnit, type ProviderPayload, type BatchRequest, type BatchResponse } from './translation-types'
import { ANTHROPIC_VERSION, buildOpenAiCompatibleChatBody, extractAnthropicMessageText, buildMessages, parseLlmBatchResponse } from './translation-prompts'
import { checkSafeSelfHostedUrl } from '../src/core/url-safety'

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
      redirect: 'error',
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

export async function runByokLlm(req: BatchRequest): Promise<BatchResponse> {
  const provider = req.provider
  if (!provider || !provider.model) {
    return {
      ok: false,
      errorCode: 'invalid_request',
      message: '当前翻译模型配置不完整，请在「设置 → AI 与模型」确认服务商与模型。',
    }
  }
  const endpointCheck = checkSafeSelfHostedUrl(provider.baseUrl)
  if (!endpointCheck.ok) {
    return {
      ok: false,
      errorCode: 'invalid_request',
      message: `翻译模型地址不被允许：${endpointCheck.error}`,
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
        redirect: 'error',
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
      message: `尚未配置 ${provider.name} 的 API 密钥，请前往「设置 → AI 与模型」填写。`,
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
      redirect: 'error',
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
