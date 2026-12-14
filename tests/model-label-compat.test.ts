import { describe, expect, it } from 'vitest'
import {
  MODEL_LABEL_VERSION,
  normalizeRecordModelLabel,
} from '@/lib/model-label-compat'
import { createWorkspaceFromSeeds, sanitizeWorkspace } from '@/lib/workspace-store'
import {
  needsTranslationLabelWriteback,
  sanitizeTranslationCacheStore,
} from '@/lib/translation-store'
import { capsules } from '@/data/mock/capsules'
import { clusters } from '@/data/mock/clusters'

describe('历史模型展示名归一（model-label-compat）', () => {
  it('maps legacy debate/capsule display names to 2026 names', () => {
    expect(normalizeRecordModelLabel('DeepSeek-R1')).toBe('DeepSeek-V4 Pro')
    expect(normalizeRecordModelLabel('DeepSeek-V3')).toBe('DeepSeek-V4 Pro')
    expect(normalizeRecordModelLabel('GPT-4.1')).toBe('GPT-6.2 Sol')
    expect(normalizeRecordModelLabel('本地 · Qwen3-32B')).toBe('本地 · Qwen4')
    expect(normalizeRecordModelLabel('Local · Qwen3-32B')).toBe('本地 · Qwen4')
  })

  it('strips the UI · BYOK suffix before mapping', () => {
    expect(normalizeRecordModelLabel('DeepSeek-R1 · BYOK')).toBe('DeepSeek-V4 Pro')
    expect(normalizeRecordModelLabel('GPT-4.1 · BYOK')).toBe('GPT-6.2 Sol')
    expect(normalizeRecordModelLabel('本地 · Qwen3-32B · BYOK')).toBe('本地 · Qwen4')
  })

  it('normalizes only the model-id half of provider · model engine labels', () => {
    expect(normalizeRecordModelLabel('DeepSeek · deepseek-chat')).toBe('DeepSeek · deepseek-flash')
    expect(normalizeRecordModelLabel('DeepSeek · deepseek-reasoner')).toBe('DeepSeek · deepseek-v4-pro')
    expect(normalizeRecordModelLabel('OpenAI · gpt-4o')).toBe('OpenAI · gpt-6.2-sol')
    expect(normalizeRecordModelLabel('OpenAI · gpt-4.1-mini')).toBe('OpenAI · gpt-6-luna')
    // provider name is preserved verbatim, including custom ones
    expect(normalizeRecordModelLabel('My Gateway · gpt-4.1')).toBe('My Gateway · gpt-6.2-sol')
  })

  it('is idempotent for already-current names', () => {
    for (const name of [
      'DeepSeek-V4 Pro',
      'GPT-6.2 Sol',
      '本地 · Qwen4',
      'DeepSeek · deepseek-flash',
      'Anthropic Claude · claude-sonnet-5-5',
    ]) {
      expect(normalizeRecordModelLabel(name)).toBe(name)
    }
  })

  it('preserves non-model provenance labels and unknown custom models verbatim', () => {
    expect(normalizeRecordModelLabel('本地工作台')).toBe('本地工作台')
    expect(normalizeRecordModelLabel('示例译文')).toBe('示例译文')
    expect(normalizeRecordModelLabel('手机速记')).toBe('手机速记')
    expect(normalizeRecordModelLabel('Model-A')).toBe('Model-A')
    expect(normalizeRecordModelLabel('custom/qwen-2026-special')).toBe('custom/qwen-2026-special')
    expect(normalizeRecordModelLabel('My Gateway · my-private-model')).toBe('My Gateway · my-private-model')
  })

  it('handles empty / whitespace / nullish input safely', () => {
    expect(normalizeRecordModelLabel('')).toBe('')
    expect(normalizeRecordModelLabel('   ')).toBe('')
    expect(normalizeRecordModelLabel(undefined)).toBe('')
    expect(normalizeRecordModelLabel(null)).toBe('')
    expect(normalizeRecordModelLabel('  DeepSeek-R1  ')).toBe('DeepSeek-V4 Pro')
    expect(MODEL_LABEL_VERSION).toBe(2)
  })
})

describe('历史展示名归一：持久化入口一次性归一', () => {
  const now = new Date('2026-12-13T00:00:00.000Z')

  it('normalizes capsule modelUsed on workspace hydration, keeps originalModelUsed, marks labelVersion', () => {
    const base = createWorkspaceFromSeeds(clusters, capsules, now)
    const legacy = {
      ...base,
      labelVersion: undefined,
      capsules: [
        { ...capsules[0], id: 'old-1', modelUsed: 'DeepSeek-R1' },
        { ...capsules[1], id: 'old-2', modelUsed: 'GPT-4.1 · BYOK' },
        { ...capsules[2], id: 'keep-1', modelUsed: '本地 · Qwen4' },
        { ...capsules[3], id: 'custom-1', modelUsed: 'My Private Model' },
      ],
    }
    const migrated = sanitizeWorkspace(legacy, clusters, capsules, now)
    expect(migrated.labelVersion).toBe(2)
    const byId = new Map(migrated.capsules.map((c) => [c.id, c]))
    expect(byId.get('old-1')?.modelUsed).toBe('DeepSeek-V4 Pro')
    expect(byId.get('old-1')?.originalModelUsed).toBe('DeepSeek-R1')
    expect(byId.get('old-2')?.modelUsed).toBe('GPT-6.2 Sol')
    expect(byId.get('old-2')?.originalModelUsed).toBe('GPT-4.1 · BYOK')
    expect(byId.get('keep-1')?.modelUsed).toBe('本地 · Qwen4')
    expect(byId.get('keep-1')?.originalModelUsed).toBeUndefined()
    expect(byId.get('custom-1')?.modelUsed).toBe('My Private Model')

    // Second pass with labelVersion=2 must not re-touch anything.
    const second = sanitizeWorkspace(migrated, clusters, capsules, now)
    expect(second.capsules.find((c) => c.id === 'old-1')?.modelUsed).toBe('DeepSeek-V4 Pro')
    expect(second.capsules.find((c) => c.id === 'old-1')?.originalModelUsed).toBe('DeepSeek-R1')
  })

  it('normalizes translation engineLabel and signals one-time writeback', () => {
    const legacy = {
      version: 1 as const,
      updatedAt: now.toISOString(),
      entries: {
        k1: {
          cacheKey: 'k1',
          sourceText: 'hello',
          translatedText: '你好',
          detectedLang: 'en' as const,
          targetLang: 'zh-CN' as const,
          style: 'editorial' as const,
          engineLabel: 'DeepSeek · deepseek-chat',
          origin: 'live' as const,
          createdAt: now.toISOString(),
          lastAccessedAt: now.toISOString(),
        },
      },
    }
    expect(needsTranslationLabelWriteback(legacy)).toBe(true)
    const migrated = sanitizeTranslationCacheStore(legacy)
    expect(migrated.labelVersion).toBe(2)
    expect(migrated.entries.k1.engineLabel).toBe('DeepSeek · deepseek-flash')
    expect(needsTranslationLabelWriteback(migrated)).toBe(false)

    // Already-marked store keeps custom labels verbatim.
    const custom = {
      ...legacy,
      labelVersion: 2,
      entries: { ...legacy.entries, k1: { ...legacy.entries.k1, engineLabel: 'My Gateway · my-model' } },
    }
    expect(needsTranslationLabelWriteback(custom)).toBe(false)
    expect(sanitizeTranslationCacheStore(custom).entries.k1.engineLabel).toBe('My Gateway · my-model')
  })
})
