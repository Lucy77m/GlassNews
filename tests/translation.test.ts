import { readModuleSource } from './module-source'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { clusters } from '@/data/mock/clusters'
import { getDebate } from '@/data/mock'
import { lookupSampleTranslation } from '@/data/mock/translations'
import { buildReviewMarkdown } from '@/lib/export-markdown'
import {
  buildLlmTranslationMessages,
  buildOpenAiCompatibleChatBody,
  computeGlossaryFingerprint,
  computeTranslationCacheKey,
  detectTextLanguage,
  extractAnthropicMessageText,
  isDeepSeekV4Model,
  isTemperatureForbiddenModel,
  mergeGlossaryEntries,
  needsTranslation,
  parseCustomGlossary,
  parseLlmBatchOutput,
  pruneTranslationCacheEntries,
  unwrapGlossaryTagsForDeepL,
  wrapGlossaryTagsForDeepL,
} from '@/lib/translation-lang'
import {
  clearTranslationCache,
  collectClusterTranslatableUnits,
  countUntranslatedUnits,
  getTranslationCacheCount,
  hydrateTranslationStore,
  resetTranslationStoreForTests,
  resolveTranslationEntry,
  setSampleTranslations,
  translateUnits,
} from '@/lib/translation-store'
import {
  createBrowserPlatformAdapter,
  resetPlatformAdapter,
  setPlatformAdapter,
} from '@/platform'
import { cloneDefaultSettings } from '@/settings/defaults'
import type { TranslationCacheEntry, TranslationCacheStoreV1 } from '@/contracts/translation'

describe('Translation language detection, glossary, DeepL/LLM helpers & store', () => {
  afterEach(() => {
    resetTranslationStoreForTests()
    resetPlatformAdapter()
    vi.unstubAllGlobals()
  })

  it('detects Chinese, English, mixed Chinese tech text, Japanese, Korean, and pure URLs accurately', () => {
    expect(detectTextLanguage('开源模型降本叙事升温，但基准口径仍有温差')).toBe('zh')
    expect(detectTextLanguage('团队使用 vLLM 和 KV Cache 将 TTFT 压低了一半')).toBe('zh')
    expect(detectTextLanguage('Independent inference engineers compare vLLM serving runs.')).toBe('en')
    expect(detectTextLanguage('新しい推論エンジンのベンチマークが公開されました。')).toBe('ja')
    expect(detectTextLanguage('새로운 오픈소스 추론 엔진이 공개되었습니다.')).toBe('ko')
    expect(detectTextLanguage('https://example.com/news/vllm-serving')).toBe('other')
  })

  it('evaluates needsTranslation cleanly across target languages', () => {
    expect(needsTranslation('中文新闻不需要再译为简中', 'zh-CN')).toBe(false)
    expect(needsTranslation('使用 vLLM 与 SGLang 进行推理压测', 'zh-CN')).toBe(false)
    expect(needsTranslation('Independent serving latency will be the real proof.', 'zh-CN')).toBe(true)
    expect(needsTranslation('Independent serving latency will be the real proof.', 'en')).toBe(false)
    expect(needsTranslation('日本語のニュース記事です。', 'ja')).toBe(false)
    expect(needsTranslation('https://example.com/only-link', 'zh-CN')).toBe(false)
  })

  it('parses custom glossary and invalidates cache keys on targetLang, style, or glossary changes', () => {
    const entries = parseCustomGlossary(
      '# comment line\nvLLM\npriced in=已计入预期\nKV Cache -> KV 缓存\n',
    )
    expect(entries).toEqual([
      { source: 'vLLM' },
      { source: 'priced in', target: '已计入预期' },
      { source: 'KV Cache', target: 'KV 缓存' },
    ])

    const fp1 = computeGlossaryFingerprint(mergeGlossaryEntries(''))
    const fp2 = computeGlossaryFingerprint(mergeGlossaryEntries('priced in=已计入预期'))

    const k1 = computeTranslationCacheKey({
      text: 'Markets priced in the beat.',
      targetLang: 'zh-CN',
      style: 'editorial',
      glossaryFingerprint: fp1,
    })
    const k2 = computeTranslationCacheKey({
      text: '  Markets   priced in the beat. ',
      targetLang: 'zh-CN',
      style: 'editorial',
      glossaryFingerprint: fp1,
    })
    const k3 = computeTranslationCacheKey({
      text: 'Markets priced in the beat.',
      targetLang: 'zh-CN',
      style: 'literal',
      glossaryFingerprint: fp1,
    })
    const k4 = computeTranslationCacheKey({
      text: 'Markets priced in the beat.',
      targetLang: 'zh-CN',
      style: 'editorial',
      glossaryFingerprint: fp2,
    })

    expect(k1).toBe(k2)
    expect(k1).not.toBe(k3)
    expect(k1).not.toBe(k4)
  })

  it('wraps and unwraps DeepL XML keep tags and custom term targets without losing entities', () => {
    const glossary = mergeGlossaryEntries('priced in=已计入预期')
    const { xmlText, replacements } = wrapGlossaryTagsForDeepL(
      'vLLM & SGLang gains are already priced in <Q4>.',
      glossary,
    )
    expect(xmlText).toContain('<keep>vLLM</keep>')
    expect(xmlText).toContain('<keep>SGLang</keep>')
    expect(xmlText).toContain('&amp;')
    expect(xmlText).toContain('&lt;<keep>Q4</keep>&gt;')

    const restored = unwrapGlossaryTagsForDeepL(
      xmlText.replace('gains are already', '收益已经').replace(' &amp; ', ' 与 '),
      replacements,
    )
    expect(restored).toContain('vLLM')
    expect(restored).toContain('SGLang')
    expect(restored).toContain('已计入预期')
    expect(restored).toContain('<Q4>')
  })

  it('parses LLM JSON responses with <think> tags, markdown fences, or single-unit plain fallback', () => {
    const units = [
      { unitId: 'u1', text: 'First headline', fieldKind: 'title' as const },
      { unitId: 'u2', text: 'Second excerpt', fieldKind: 'excerpt' as const },
    ]
    const msgs = buildLlmTranslationMessages(units, {
      targetLang: 'zh-CN',
      style: 'editorial',
      glossary: mergeGlossaryEntries(''),
    })
    expect(msgs).toHaveLength(2)
    expect(msgs[0].content).toContain('Simplified Chinese')

    const parsedFenced = parseLlmBatchOutput(
      '<think>reasoning</think>\n```json\n{"items":[{"unitId":"u1","translation":"第一条标题"},{"unitId":"u2","translation":"第二条摘要"}]}\n```',
      units,
    )
    expect(parsedFenced).toEqual([
      { unitId: 'u1', translatedText: '第一条标题' },
      { unitId: 'u2', translatedText: '第二条摘要' },
    ])

    const singleFallback = parseLlmBatchOutput('单独一条纯文本译文', [units[0]])
    expect(singleFallback).toEqual([{ unitId: 'u1', translatedText: '单独一条纯文本译文' }])
  })

  it('prunes LRU cache entries to maxEntries keeping newest lastAccessedAt', () => {
    const entries: Record<string, TranslationCacheEntry> = {}
    for (let i = 0; i < 10; i += 1) {
      entries[`k${i}`] = {
        cacheKey: `k${i}`,
        sourceText: `text ${i}`,
        translatedText: `译文 ${i}`,
        detectedLang: 'en',
        targetLang: 'zh-CN',
        style: 'editorial',
        engineLabel: 'DeepSeek',
        origin: 'live',
        createdAt: `2026-12-01T00:0${i}:00.000Z`,
        lastAccessedAt: `2026-12-01T00:0${i}:00.000Z`,
      }
    }
    const pruned = pruneTranslationCacheEntries(entries, 3)
    expect(Object.keys(pruned).sort()).toEqual(['k7', 'k8', 'k9'])
  })

  it('covers the mock clusters with sample translations only once the browser preview provides them', () => {
    const [first] = collectClusterTranslatableUnits(clusters[0], 'zh-CN')
    expect(countUntranslatedUnits([first], cloneDefaultSettings(), { treatSampleAsTranslated: true })).toBe(1)
    setSampleTranslations(lookupSampleTranslation)
    onTestFinished(() => setSampleTranslations(null))
    const settings = cloneDefaultSettings()
    for (const cluster of clusters) {
      const units = collectClusterTranslatableUnits(cluster, 'zh-CN')
      expect(units.length).toBeGreaterThanOrEqual(4)
      for (const unit of units) {
        const sample = lookupSampleTranslation(unit.text, 'zh-CN')
        expect(sample).not.toBeNull()
        expect(sample?.engineLabel).toBe('示例译文')
      }
      expect(countUntranslatedUnits(units, settings, { treatSampleAsTranslated: true })).toBe(0)
      expect(countUntranslatedUnits(units, settings, { treatSampleAsTranslated: false })).toBe(
        units.length,
      )
    }
  })

  it('renders bilingual reference sources in Markdown export when includeTranslations is enabled', () => {
    setSampleTranslations(lookupSampleTranslation)
    onTestFinished(() => setSampleTranslations(null))
    const settings = cloneDefaultSettings()
    const cluster = clusters[0]
    const debate = getDebate(cluster.id)

    const mdPlain = buildReviewMarkdown(cluster, debate, {
      includeSourceFooter: true,
      includeTranslations: false,
    })
    expect(mdPlain).toContain('Open-source serving claims draw careful verification')
    expect(mdPlain).not.toContain('译文 · 示例译文')

    const mdBilingual = buildReviewMarkdown(cluster, debate, {
      includeSourceFooter: true,
      includeTranslations: true,
      resolveTranslation: (text) => resolveTranslationEntry(text, settings),
    })
    expect(mdBilingual).toContain('开源推理服务降本声明引发工程界审慎复核')
    expect(mdBilingual).toContain('（译文 · 示例译文）')
    expect(mdBilingual).toContain('原文：Open-source serving claims draw careful verification')
  })

  it('uses cache hits without network calls, supports force re-translate, and clears cache', async () => {
    let savedCache: TranslationCacheStoreV1 | null = null
    const translateBatchMock = vi.fn().mockResolvedValue({
      ok: true as const,
      engineLabel: 'DeepSeek · deepseek-flash',
      items: [{ unitId: 'u-custom', translatedText: '实时接口返回的译文' }],
    })

    const baseAdapter = createBrowserPlatformAdapter()
    setPlatformAdapter({
      ...baseAdapter,
      translation: {
        loadCache: vi.fn().mockResolvedValue(savedCache),
        saveCache: vi.fn().mockImplementation(async (store) => {
          savedCache = store
        }),
        clearCache: vi.fn().mockImplementation(async () => {
          savedCache = null
        }),
        translateBatch: translateBatchMock,
      },
    })

    await hydrateTranslationStore()
    const settings = cloneDefaultSettings()

    const first = await translateUnits(
      [{ unitId: 'u-custom', text: 'Brand new foreign sentence for test.', fieldKind: 'excerpt' }],
      settings,
    )
    expect(first.translatedCount).toBe(1)
    expect(translateBatchMock).toHaveBeenCalledTimes(1)
    expect(getTranslationCacheCount()).toBe(1)

    const resolved = resolveTranslationEntry('Brand new foreign sentence for test.', settings)
    expect(resolved?.translatedText).toBe('实时接口返回的译文')
    expect(resolved?.origin).toBe('live')

    const second = await translateUnits(
      [{ unitId: 'u-custom', text: 'Brand new foreign sentence for test.', fieldKind: 'excerpt' }],
      settings,
    )
    expect(second.translatedCount).toBe(0)
    expect(second.skippedCount).toBe(1)
    expect(translateBatchMock).toHaveBeenCalledTimes(1)

    const forced = await translateUnits(
      [{ unitId: 'u-custom', text: 'Brand new foreign sentence for test.', fieldKind: 'excerpt' }],
      settings,
      { force: true },
    )
    expect(forced.translatedCount).toBe(1)
    expect(translateBatchMock).toHaveBeenCalledTimes(2)

    await clearTranslationCache()
    expect(getTranslationCacheCount()).toBe(0)
  })

  it('adapts 2026 request params: strips temperature for reasoning models, disables DeepSeek V4 thinking', () => {
    const messages = [{ role: 'user' as const, content: 'hello' }]

    // GPT-6 / Claude 5 / Gemini 4 reasoning models must not carry temperature (HTTP 400 otherwise).
    for (const model of [
      'gpt-6.3-astra',
      'gpt-6.2-sol',
      'openai/gpt-6-luna',
      'gpt-5.2',
      'o4-mini',
      'claude-sonnet-5-5',
      'anthropic/claude-haiku-5-5',
      'gemini-4-carbon',
    ]) {
      expect(isTemperatureForbiddenModel(model)).toBe(true)
      const body = buildOpenAiCompatibleChatBody(model, 'https://api.example.com/v1', messages)
      expect('temperature' in body).toBe(false)
      expect(body.model).toBe(model)
    }

    // Legacy / gateway-hosted models keep the low temperature.
    expect(isTemperatureForbiddenModel('gpt-4.1')).toBe(false)
    expect(isTemperatureForbiddenModel('qwen3.5:9b')).toBe(false)
    expect(buildOpenAiCompatibleChatBody('qwen3.5:9b', 'http://127.0.0.1:11434/v1', messages)).toMatchObject({
      temperature: 0.15,
    })

    // DeepSeek V4 defaults to thinking mode; translation explicitly disables it.
    expect(isDeepSeekV4Model('deepseek-flash', 'https://api.deepseek.com/v1')).toBe(true)
    expect(isDeepSeekV4Model('deepseek-v4-pro', 'https://gateway.example.com/v1')).toBe(true)
    expect(isDeepSeekV4Model('qwen4', 'https://api.deepseek.com/v1')).toBe(true)
    expect(isDeepSeekV4Model('deepseek-flash', 'https://gateway.example.com/v1')).toBe(true)
    const deepSeekBody = buildOpenAiCompatibleChatBody(
      'deepseek-flash',
      'https://api.deepseek.com/v1',
      messages,
    )
    expect(deepSeekBody.thinking).toEqual({ type: 'disabled' })
    expect(deepSeekBody.temperature).toBe(0.15)
  })

  it('extracts Anthropic Messages text blocks and ignores non-text blocks', () => {
    const payload = {
      content: [
        { type: 'text', text: '{"items":[{"unitId":"u1","translation":"译文"}]}' },
        { type: 'thinking', thinking: 'internal reasoning' },
        { type: 'text', text: '' },
      ],
    }
    expect(extractAnthropicMessageText(payload)).toBe(
      '{"items":[{"unitId":"u1","translation":"译文"}]}',
    )
    expect(extractAnthropicMessageText({ content: 'plain string' })).toBe('')
    expect(extractAnthropicMessageText(null)).toBe('')
  })

  it('routes every backend translation call through the shared proxy-aware fetch wrapper', () => {
    const service = readModuleSource('electron/translation-service.ts')
    // DeepL / Anthropic / OpenAI 兼容 / 本机 Ollama 四条通道都必须继承系统代理与自定义代理，
    // 绝不能再出现裸 fetch() 导致代理环境下云端与本机调用双双失联。
    expect(service).toContain("from './backend/net-client'")
    expect(service).not.toMatch(/[^.\w]fetch\(/)
    expect(service.match(/getBackendFetch\(endpoint\)\(endpoint,/g)?.length).toBe(4)
    // Ollama 原生接口必须先归一化去掉 /v1。
    expect(service).toContain('normalizeOllamaBaseUrl(provider.baseUrl)')
  })
})
