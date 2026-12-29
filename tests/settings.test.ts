import { readdirSync, readFileSync } from 'node:fs'
import { InMemoryMobileRepository } from '../src/mobile/storage/driver'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { hasSectionModifications } from '@/lib/byok-helpers'
import { applyPreviewAppearance, applySettingsToDocument, type DocumentLike } from '@/settings/apply'
import {
  cloneDefaultSettings,
  computeEffectiveMinFontPx,
  DEFAULT_SETTINGS,
  detectActivePreset,
  formatAcceleratorForDisplay,
  formatExportFilename,
  isValidHttpUrl,
  isValidProxyUrl,
  migrateSettings,
  sanitizeSettings,
  serializeSettingsForExport,
  validateAccelerator,
  validateSettingsImportJson,
} from '@/settings/defaults'
import { READING_PRESETS } from '@/settings/schema'
import { getPaperPalette, PAPER_THEMES } from '@/styles/palette'

function createMockDoc(): DocumentLike & { vars: Record<string, string> } {
  const vars: Record<string, string> = {}
  return {
    vars,
    documentElement: {
      dataset: {},
      style: {
        setProperty(name: string, value: string) {
          vars[name] = value
        },
      },
    },
  }
}

describe('GlassNews settings schema, safety, and invariants', () => {
  it('guards baseUrl edits with a draft so intermediate invalid input never deletes a provider', () => {
    // Shared validator accepts only http(s) URLs — the same rule sanitizeProviders uses.
    expect(isValidHttpUrl('https://api.openai.com/v1')).toBe(true)
    expect(isValidHttpUrl('http://127.0.0.1:11434')).toBe(true)
    expect(isValidHttpUrl('https://')).toBe(false)
    expect(isValidHttpUrl('')).toBe(false)
    expect(isValidHttpUrl('ftp://host')).toBe(false)

    const root = resolve(__dirname, '..')
    for (const file of [
      'src/components/settings/sections/ByokSection.tsx',
    ]) {
      const source = file.endsWith('ByokSection.tsx')
        ? [
            readFileSync(resolve(root, file), 'utf8'),
            ...readdirSync(resolve(root, 'src/components/settings/sections/byok')).map((name) =>
              readFileSync(resolve(root, 'src/components/settings/sections/byok', name), 'utf8'),
            ),
          ].join('\n')
        : readFileSync(resolve(root, file), 'utf8')
      // The old destructive pattern wrote each keystroke straight into settings,
      // and sanitizeProviders dropped any provider whose baseUrl was mid-edit.
      expect(source).not.toMatch(/onChange=\{\(e\) => patchProvider\([^)]*baseUrl/)
      expect(source).not.toMatch(/onChange=\{\(ev\) => patchProvider\([^)]*baseUrl/)
      expect(source).toContain('baseUrlDraftById')
      expect(source).toContain('commitBaseUrlDraft')
      expect(source).toContain('role="alert"')
    }
  })

  it('keeps the active mobile BYOK provider when its URL field is incomplete', async () => {
    // MobileByokCard replaced the previous desktop-style draft/sanitizer pair.
    // Its repository must preserve the provider across each draft-like URL state.
    const repo = new InMemoryMobileRepository()
    await repo.init()
    const provider = { id: 'fixture-byok', kind: 'openai-compatible' as const, label: 'Fixture', model: 'fixture-model', baseUrl: 'https://example.test/v1' }
    await repo.saveSettings({ byokActiveProviderId: provider.id, byokProviders: [provider] })
    for (const baseUrl of ['', 'https://', provider.baseUrl]) {
      const before = await repo.getSettings()
      await repo.saveSettings({ byokProviders: before.byokProviders.map((entry) => entry.id === provider.id ? { ...entry, baseUrl } : entry) })
      const after = await repo.getSettings()
      expect(after.byokActiveProviderId).toBe(provider.id)
      expect(after.byokProviders).toEqual([{ ...provider, baseUrl }])
    }
  })

  it('provides valid defaults and falls back cleanly on malformed input', () => {
    expect(DEFAULT_SETTINGS.version).toBe(1)
    expect(DEFAULT_SETTINGS.byok.providers.length).toBeGreaterThanOrEqual(3)

    const corrupted = sanitizeSettings({
      version: 99,
      appearance: {
        fontScale: 0.2,
        bodyLeading: 9,
        measureCh: 10,
        density: 'ultra-dense',
      },
      byok: {
        providers: [
          { id: 'bad', name: 'Bad', kind: 'openai-compatible', baseUrl: 'ftp://invalid', models: [] },
        ],
        swarmTokenBudget: 999999999,
      },
      sources: {
        externalRsshubUrl: 'javascript:alert(1)',
        customRssUrls: ['not-a-url', 'https://example.com/rss.xml'],
      },
      shortcuts: {
        globalCapture: 'Escape',
      },
    })

    expect(corrupted.appearance.fontScale).toBe(DEFAULT_SETTINGS.appearance.fontScale)
    expect(corrupted.appearance.density).toBe('standard')
    expect(corrupted.byok.providers.length).toBeGreaterThanOrEqual(1)
    expect(corrupted.byok.swarmTokenBudget).toBe(100000)
    expect(corrupted.sources.externalRsshubUrl).toBe('')
    expect(corrupted.sources.customRssUrls).toEqual(['https://example.com/rss.xml'])
    expect(corrupted.shortcuts.globalCapture).toBe(DEFAULT_SETTINGS.shortcuts.globalCapture)
    expect(migrateSettings(corrupted)).toEqual(corrupted)
  })

  it('enforces >= 12px minimum font floor across all fontScale stops and extremes', () => {
    for (const scale of [0.5, 0.92, 1, 1.08, 1.18, 1.5]) {
      expect(computeEffectiveMinFontPx(scale)).toBeGreaterThanOrEqual(12)
    }
    expect(computeEffectiveMinFontPx(0.92)).toBe(12)
    expect(computeEffectiveMinFontPx(1.18)).toBe(14.2)
  })

  it('round-trips all three reading presets cleanly', () => {
    for (const preset of READING_PRESETS) {
      const next = cloneDefaultSettings()
      next.appearance = { ...next.appearance, ...preset.patch }
      expect(detectActivePreset(next.appearance)).toBe(preset.id)
    }
  })

  it('formats export filenames safely and enforces extension', () => {
    const fixedDate = new Date('2026-12-12T10:00:00Z')
    expect(
      formatExportFilename('{id}-{domain}-{date}', {
        id: 'cluster-1',
        domain: 'ai',
        ext: 'png',
        date: fixedDate,
      }),
    ).toBe('cluster-1-ai-2026-12-12.png')

    expect(
      formatExportFilename('bad/name:with*illegal?chars', {
        id: 'c2',
        domain: 'finance',
        ext: 'md',
        date: fixedDate,
      }),
    ).toBe('bad-name-with-illegal-chars.md')

    expect(
      formatExportFilename('   ', {
        id: 'c3',
        domain: 'creator',
        ext: 'md',
        date: fixedDate,
      }),
    ).toBe('c3-glassnews-2026-12-12.md')
  })

  it('strips secrets on export and rejects invalid import JSON', () => {
    const exported = serializeSettingsForExport(DEFAULT_SETTINGS)
    expect(exported).not.toContain('apiKey')
    const validRes = validateSettingsImportJson(exported)
    expect(validRes.ok).toBe(true)

    const withLeakedKey = JSON.stringify({
      version: 1,
      apiKey: 'sk-secret-123',
      appearance: { fontScale: 1.08 },
    })
    const strippedRes = validateSettingsImportJson(withLeakedKey)
    expect(strippedRes.ok).toBe(true)
    if (strippedRes.ok) {
      expect(strippedRes.settings.appearance.fontScale).toBe(1.08)
      expect('apiKey' in (strippedRes.settings as unknown as Record<string, unknown>)).toBe(false)
    }

    expect(validateSettingsImportJson('{broken').ok).toBe(false)
    expect(validateSettingsImportJson('{"foo":"bar"}').ok).toBe(false)
  })

  it('validates and formats desktop accelerators for Windows and macOS', () => {
    expect(validateAccelerator('CommandOrControl+Shift+G').valid).toBe(true)
    expect(validateAccelerator('G').valid).toBe(false)
    expect(validateAccelerator('CommandOrControl+Escape').valid).toBe(false)

    expect(formatAcceleratorForDisplay('CommandOrControl+Shift+G', false)).toBe('Ctrl + Shift + G')
    expect(formatAcceleratorForDisplay('CommandOrControl+Shift+G', true)).toBe('⌘ ⇧ G')
  })

  it('falls back 5-slot routing cleanly when a referenced provider is removed', () => {
    const custom = cloneDefaultSettings()
    custom.byok.providers = [custom.byok.providers[0]]
    const sanitized = sanitizeSettings(custom)
    expect(sanitized.byok.slots.translateModel.providerId).toBe(sanitized.byok.providers[0].id)
    expect(sanitized.byok.slots.fastDebateModel.providerId).toBe(sanitized.byok.providers[0].id)
    expect(sanitized.byok.slots.reportModel.providerId).toBe(sanitized.byok.providers[0].id)
  })

  it('applies document datasets and CSS variables idempotently', () => {
    const doc = createMockDoc()
    const custom = cloneDefaultSettings()
    custom.appearance.fontScale = 1.08
    custom.appearance.density = 'relaxed'
    custom.motion.mode = 'off'

    applySettingsToDocument(custom, doc)
    expect(doc.documentElement.dataset.fontScale).toBeUndefined()
    expect(doc.documentElement.dataset.density).toBe('relaxed')
    expect(doc.documentElement.dataset.motion).toBe('off')
    expect(doc.vars['--font-scale']).toBe('1.08')
    expect(doc.vars['--measure-body']).toBe('66ch')

    applyPreviewAppearance(custom, { fontScale: 0.92, measureCh: 72 }, doc)
    expect(doc.vars['--font-scale']).toBe('0.92')
    expect(doc.vars['--measure-body']).toBe('72ch')

    applySettingsToDocument(custom, doc)
    expect(doc.vars['--font-scale']).toBe('1.08')
    expect(doc.vars['--measure-body']).toBe('66ch')
  })

  it('sanitizes paperTheme and rightRailDefault safely, migrates legacy paper IDs, preserves paperTheme across typography presets, and syncs --glass-surface', () => {
    expect(DEFAULT_SETTINGS.appearance.paperTheme).toBe('studio-white')
    expect(DEFAULT_SETTINGS.appearance.serifFont).toBe('newsreader')
    expect(DEFAULT_SETTINGS.appearance.rightRailDefault).toBe('expanded')
    expect(DEFAULT_SETTINGS.sessionMemory.lastRightRailCollapsed).toBe(false)

    // Backward-compatible import of legacy settings lacking Step 2 fields
    const legacy = validateSettingsImportJson(
      JSON.stringify({
        version: 1,
        appearance: { fontScale: 1.08, paperTheme: 'invalid-paper', rightRailDefault: 'bogus' },
      }),
    )
    expect(legacy.ok).toBe(true)
    if (legacy.ok) {
      expect(legacy.settings.appearance.paperTheme).toBe('studio-white')
      expect(legacy.settings.appearance.rightRailDefault).toBe('expanded')
      expect(legacy.settings.sessionMemory.lastRightRailCollapsed).toBe(false)
    }

    // Legacy mineral paper IDs migrate cleanly to new Paper & Ink IDs
    const legacyMigrations: Array<[string, string]> = [
      ['warm-porcelain', 'studio-white'],
      ['smoky-quartz', 'newsprint-burgundy'],
      ['moonstone', 'ivory-carbon'],
      ['tourmaline', 'stone-pine'],
    ]
    for (const [oldId, nextId] of legacyMigrations) {
      const migrated = sanitizeSettings({ version: 1, appearance: { paperTheme: oldId } })
      expect(migrated.appearance.paperTheme).toBe(nextId)
    }

    // Typography presets stay orthogonal to selected paper theme
    for (const preset of READING_PRESETS) {
      expect('paperTheme' in preset.patch).toBe(false)
    }

    const doc = createMockDoc()
    const custom = cloneDefaultSettings()
    custom.appearance.paperTheme = 'newsprint-burgundy'
    applySettingsToDocument(custom, doc)
    expect(doc.documentElement.dataset.paper).toBe('newsprint-burgundy')
    expect(doc.vars['--glass-surface']).toBe(getPaperPalette('newsprint-burgundy').sheet)

    // Press-and-hold preview changes and restores paperTheme cleanly
    for (const theme of PAPER_THEMES) {
      applyPreviewAppearance(custom, { paperTheme: theme.id }, doc)
      expect(doc.documentElement.dataset.paper).toBe(theme.id)
      expect(doc.vars['--glass-surface']).toBe(theme.palette.sheet)
    }
    applySettingsToDocument(custom, doc)
    expect(doc.documentElement.dataset.paper).toBe('newsprint-burgundy')
  })

  it('provides safe reminder defaults, migrates legacy configs without reminders, and tracks reminder modifications', () => {
    expect(DEFAULT_SETTINGS.reminders).toEqual({
      inAppDueBanner: true,
      desktopNotifications: false,
      notifyOnStartup: false,
      onlyPinnedTopics: false,
      mutedUntil: '',
      boostKeywordAlerts: true,
      watchedTopicAlerts: true,
      githubReleaseAlerts: true,
      dailyBriefingAlerts: true,
      quietHoursEnabled: true,
      quietHoursStart: '22:00',
      quietHoursEnd: '08:00',
    })

    const legacy = sanitizeSettings({
      version: 1,
      reading: { defaultLens: 'cn' },
      reminders: { desktopNotifications: true, mutedUntil: 'invalid-iso' },
    })
    expect(legacy.reminders.inAppDueBanner).toBe(true)
    expect(legacy.reminders.desktopNotifications).toBe(true)
    expect(legacy.reminders.mutedUntil).toBe('')

    const modified = cloneDefaultSettings()
    expect(hasSectionModifications(modified, 'automation')).toBe(false)
    modified.reminders.desktopNotifications = true
    expect(hasSectionModifications(modified, 'automation')).toBe(true)
  })

  it('sanitizes translation settings safely and tracks reading/byok translation modifications', () => {
    expect(DEFAULT_SETTINGS.reading.autoWebViewOnFallback).toBe(false)
    expect(DEFAULT_SETTINGS.translation).toEqual({
      engineMigrationVersion: 1,
      engine: 'free-direct',
      targetLang: 'zh-CN',
      displayMode: 'bilingual',
      style: 'editorial',
      autoTranslateOnOpen: true,
      autoTranslateListTitles: true,
      includeInMarkdownExport: true,
      deeplTier: 'free',
      customGlossary: '',
    })

    const malformed = sanitizeSettings({
      version: 1,
      translation: {
        engine: 'invalid-engine',
        targetLang: 'fr',
        displayMode: 'split',
        style: 'poetic',
        autoTranslateOnOpen: 'yes',
        deeplTier: 'enterprise',
        customGlossary: 'vLLM\r\nTTFT',
      },
    })
    expect(malformed.translation.engine).toBe('free-direct')
    expect(malformed.translation.targetLang).toBe('zh-CN')
    expect(malformed.translation.displayMode).toBe('bilingual')
    expect(malformed.translation.style).toBe('editorial')
    expect(malformed.translation.autoTranslateOnOpen).toBe(true)
    expect(malformed.translation.deeplTier).toBe('free')
    expect(malformed.translation.customGlossary).toBe('vLLM\nTTFT')

    // Preserves legacy user-configured engines losslessly
    expect(sanitizeSettings({ version: 1, translation: { engine: 'byok-llm' } }).translation.engine).toBe('free-direct')
    expect(sanitizeSettings({ version: 1, translation: { engine: 'deepl' } }).translation.engine).toBe('free-direct')

    const modReading = cloneDefaultSettings()
    expect(hasSectionModifications(modReading, 'appearance')).toBe(false)
    modReading.translation.targetLang = 'ja'
    expect(hasSectionModifications(modReading, 'appearance')).toBe(true)

    const modReadingWeb = cloneDefaultSettings()
    modReadingWeb.reading.autoWebViewOnFallback = true
    expect(hasSectionModifications(modReadingWeb, 'appearance')).toBe(true)

    const modByok = cloneDefaultSettings()
    expect(hasSectionModifications(modByok, 'byok')).toBe(false)
    modByok.translation.engine = 'deepl'
    expect(hasSectionModifications(modByok, 'byok')).toBe(true)
  })

  it('ships 5 built-in providers, catalogVersion 2, and the 2026 default slot routing', () => {
    expect(DEFAULT_SETTINGS.byok.catalogVersion).toBe(2)
    expect(DEFAULT_SETTINGS.byok.providers.map((p) => p.id)).toEqual([
      'ollama-local',
      'deepseek',
      'openai',
      'anthropic',
      'google-gemini',
    ])
    expect(DEFAULT_SETTINGS.byok.providers.find((p) => p.id === 'anthropic')?.kind).toBe('anthropic')
    expect(DEFAULT_SETTINGS.byok.slots.translateModel).toEqual({
      providerId: 'deepseek',
      model: 'deepseek-flash',
    })
    expect(DEFAULT_SETTINGS.byok.slots.reportModel).toEqual({
      providerId: 'anthropic',
      model: 'claude-sonnet-5-5',
    })
    for (const provider of DEFAULT_SETTINGS.byok.providers) {
      for (const model of provider.models) {
        expect(model).not.toMatch(/gpt-4\.1|deepseek-(chat|reasoner)|qwen2\.5|llama3\.1/)
      }
    }
  })

  it('one-time migrates legacy catalog: maps retired IDs, adds Claude/Gemini, preserves custom providers, never resurrects deleted built-ins', () => {
    const legacy = {
      version: 1,
      byok: {
        providers: [
          {
            id: 'ollama-local',
            name: '本地 Ollama',
            kind: 'ollama',
            baseUrl: 'http://127.0.0.1:11434',
            models: ['qwen2.5:14b', 'qwen2.5:7b', 'llama3.1:8b'],
            enabled: true,
          },
          {
            id: 'deepseek',
            name: 'DeepSeek API',
            kind: 'openai-compatible',
            baseUrl: 'https://api.deepseek.com/v1',
            models: ['deepseek-reasoner', 'deepseek-chat'],
            enabled: true,
          },
          {
            id: 'openai',
            name: 'OpenAI 兼容服务',
            kind: 'openai-compatible',
            baseUrl: 'https://api.openai.com/v1',
            models: ['gpt-4.1', 'gpt-4.1-mini'],
            enabled: true,
          },
          {
            id: 'custom-gateway',
            name: 'My Gateway',
            kind: 'openai-compatible',
            baseUrl: 'https://gw.example.com/v1',
            models: ['gpt-4.1', 'my-custom-model'],
            enabled: true,
          },
        ],
        slots: {
          clusterModel: { providerId: 'ollama-local', model: 'qwen2.5:7b' },
          translateModel: { providerId: 'deepseek', model: 'deepseek-chat' },
          fastDebateModel: { providerId: 'deepseek', model: 'deepseek-reasoner' },
          swarmAgentModel: { providerId: 'ollama-local', model: 'qwen2.5:14b' },
          reportModel: { providerId: 'openai', model: 'gpt-4.1' },
        },
        debateMaxRounds: 2,
        swarmTokenBudget: 16000,
      },
    }

    const migrated = sanitizeSettings(legacy)
    expect(migrated.byok.catalogVersion).toBe(2)

    const ollama = migrated.byok.providers.find((p) => p.id === 'ollama-local')!
    expect(ollama.models).toContain('qwen4')
    expect(ollama.models).toContain('qwen3.5:9b')
    expect(ollama.models).toContain('translategemma:12b')
    expect(ollama.models).not.toContain('qwen2.5:7b')

    const deepseek = migrated.byok.providers.find((p) => p.id === 'deepseek')!
    expect(deepseek.models).toEqual(expect.arrayContaining(['deepseek-flash', 'deepseek-v4-pro']))
    expect(deepseek.models).not.toContain('deepseek-chat')

    const openai = migrated.byok.providers.find((p) => p.id === 'openai')!
    expect(openai.name).toBe('OpenAI')
    expect(openai.models).toEqual(
      expect.arrayContaining(['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna']),
    )
    expect(openai.models).not.toContain('gpt-4.1')

    // New built-ins are topped up exactly once.
    expect(migrated.byok.providers.find((p) => p.id === 'anthropic')).toBeDefined()
    expect(migrated.byok.providers.find((p) => p.id === 'google-gemini')).toBeDefined()

    // Custom providers and their model IDs are preserved verbatim.
    const custom = migrated.byok.providers.find((p) => p.id === 'custom-gateway')!
    expect(custom.models).toContain('gpt-4.1')
    expect(custom.models).toContain('my-custom-model')

    // Slots are upgraded in place without switching providerId.
    expect(migrated.byok.slots.clusterModel).toEqual({ providerId: 'ollama-local', model: 'qwen3.5:9b' })
    expect(migrated.byok.slots.translateModel).toEqual({ providerId: 'deepseek', model: 'deepseek-flash' })
    expect(migrated.byok.slots.fastDebateModel).toEqual({ providerId: 'deepseek', model: 'deepseek-v4-pro' })
    expect(migrated.byok.slots.swarmAgentModel).toEqual({ providerId: 'ollama-local', model: 'qwen4' })
    expect(migrated.byok.slots.reportModel).toEqual({ providerId: 'openai', model: 'gpt-6.2-sol' })

    // After migration (catalogVersion 2), deleting a built-in must not resurrect it.
    const afterDelete = cloneDefaultSettings()
    afterDelete.byok.providers = afterDelete.byok.providers.filter((p) => p.id !== 'anthropic')
    const sanitizedAfterDelete = sanitizeSettings(afterDelete)
    expect(sanitizedAfterDelete.byok.providers.find((p) => p.id === 'anthropic')).toBeUndefined()
  })

  it('defaults to Plan B realtime cn-direct mode and losslessly migrates legacy views & domains', () => {
    expect(DEFAULT_SETTINGS.appearance.startupView).toBe('realtime')
    expect(DEFAULT_SETTINGS.sessionMemory.lastView).toBe('realtime')
    expect(DEFAULT_SETTINGS.sources.networkMode).toBe('cn-direct')
    expect(Object.keys(DEFAULT_SETTINGS.sources.enabledAdapters)).toHaveLength(33)
    expect(DEFAULT_SETTINGS.sources.enabledAdapters.cls).toBe(true)
    expect(DEFAULT_SETTINGS.sources.enabledAdapters.qbitai).toBe(true)
    expect(DEFAULT_SETTINGS.sources.enabledAdapters.jin10).toBe(true)
    expect(DEFAULT_SETTINGS.sources.enabledAdapters.hn).toBe(true)
    expect(DEFAULT_SETTINGS.sources.enabledAdapters.anthropic).toBe(true)
    expect(DEFAULT_SETTINGS.sources.enabledAdapters.googletrends).toBe(true)
    expect(DEFAULT_SETTINGS.sources.cnRssPresets).toHaveLength(8)
    expect(DEFAULT_SETTINGS.sources.globalRssPresets).toHaveLength(48)

    expect(isValidProxyUrl('socks5://127.0.0.1:7891')).toBe(true)
    expect(isValidProxyUrl('http://127.0.0.1:7890')).toBe(true)
    expect(isValidProxyUrl('ftp://invalid-proxy')).toBe(false)

    const migratedPulse = sanitizeSettings({
      version: 1,
      appearance: { startupView: 'pulse' },
      reading: { defaultDomain: 'ai' },
      sessionMemory: { lastView: 'pulse', lastDomain: 'governance' },
      sources: {
        networkMode: 'invalid',
        enabledAdapters: { cls: false, bilibili: true },
        mutedKeywords: [' 广告 ', '推广', '广告', ''],
        boostKeywords: ['DeepSeek', 'deepseek', ' 芯片 '],
        customProxyUrl: 'ftp://invalid-proxy',
      },
    })
    expect(migratedPulse.appearance.startupView).toBe('realtime')
    expect(migratedPulse.reading.defaultDomain).toBe('ai')
    expect(migratedPulse.sessionMemory.lastView).toBe('realtime')
    expect(migratedPulse.sessionMemory.lastDomain).toBe('society')
    expect(migratedPulse.sources.networkMode).toBe('cn-direct')
    expect(migratedPulse.sources.enabledAdapters.cls).toBe(false)
    expect(migratedPulse.sources.enabledAdapters.zhihu).toBe(true)
    expect(migratedPulse.sources.enabledAdapters.hn).toBe(true)
    expect(migratedPulse.sources.enabledAdapters.googletrends).toBe(true)
    expect(migratedPulse.sources.cnRssPresets).toHaveLength(8)
    expect(migratedPulse.sources.globalRssPresets).toHaveLength(48)
    expect(migratedPulse.sources.mutedKeywords).toEqual(['广告', '推广'])
    expect(migratedPulse.sources.boostKeywords).toEqual(['DeepSeek', '芯片'])
    expect(migratedPulse.sources.customProxyUrl).toBe('')

    const withSocksProxy = sanitizeSettings({
      version: 1,
      sources: {
        rssCatalogVersion: 3,
        customProxyUrl: 'socks5://127.0.0.1:7891',
        globalRssPresets: [],
      },
    })
    expect(withSocksProxy.sources.customProxyUrl).toBe('socks5://127.0.0.1:7891')
    expect(withSocksProxy.sources.globalRssPresets).toEqual([])

    const upgradedFromR4 = sanitizeSettings({
      version: 1,
      sources: {
        globalRssPresets: [
          {
            id: 'bbc-world',
            label: 'BBC World News',
            url: 'https://feeds.bbci.co.uk/news/world/rss.xml',
            category: 'society',
            enabled: false,
          },
        ],
      },
    })
    expect(upgradedFromR4.sources.rssCatalogVersion).toBe(5)
    expect(upgradedFromR4.sources.globalRssPresets.some((p) => p.id === 'openai-news')).toBe(true)
    expect(upgradedFromR4.sources.globalRssPresets.find((p) => p.id === 'bbc-world')?.enabled).toBe(false)

    expect(
      sanitizeSettings({
        version: 1,
        reading: { defaultDomain: 'creator' },
        sessionMemory: { lastView: 'ledger', lastDomain: 'finance' },
      }),
    ).toMatchObject({
      reading: { defaultDomain: 'culture' },
      sessionMemory: { lastView: 'ai_desk', lastDomain: 'finance' },
    })

    const withMuted = cloneDefaultSettings()
    expect(hasSectionModifications(withMuted, 'sources')).toBe(false)
    withMuted.sources.mutedKeywords = ['热搜广告']
    expect(hasSectionModifications(withMuted, 'sources')).toBe(true)
  })

  it('provides backward-compatible defaults and sanitization for R7 desktop, updates, and storage settings', () => {
    expect(DEFAULT_SETTINGS.desktop).toEqual({
      lowLoadMode: false,
      closeBehavior: 'tray',
      trayHintShown: false,
      launchAtLogin: false,
      startHiddenInTray: false,
      enableProtocolHandler: true,
    })
    expect(DEFAULT_SETTINGS.updates).toEqual({
      autoCheckOnStartup: true,
      includePrerelease: false,
    })
    expect(DEFAULT_SETTINGS.storage).toEqual({
      retentionDays: 30,
      offlineMediaLimitMb: 200,
    })

    // Legacy config without desktop/updates/storage migrates cleanly
    const fromLegacy = sanitizeSettings({ version: 1, appearance: { fontScale: 1 } })
    expect(fromLegacy.desktop).toEqual(DEFAULT_SETTINGS.desktop)
    expect(fromLegacy.updates).toEqual(DEFAULT_SETTINGS.updates)
    expect(fromLegacy.storage).toEqual(DEFAULT_SETTINGS.storage)

    // Invalid values fall back safely while valid overrides are preserved
    const mixed = sanitizeSettings({
      version: 1,
      desktop: {
        closeBehavior: 'invalid-mode',
        trayHintShown: true,
        launchAtLogin: true,
        startHiddenInTray: 'yes',
      },
      updates: {
        autoCheckOnStartup: false,
        includePrerelease: true,
      },
      storage: {
        retentionDays: 45,
      },
    })
    expect(mixed.desktop).toEqual({
      lowLoadMode: false,
      closeBehavior: 'tray',
      trayHintShown: true,
      launchAtLogin: true,
      startHiddenInTray: false,
      enableProtocolHandler: true,
    })
    expect(mixed.updates).toEqual({
      autoCheckOnStartup: false,
      includePrerelease: true,
    })
    expect(mixed.storage.retentionDays).toBe(30)

    const validOverrides = sanitizeSettings({
      version: 1,
      desktop: { closeBehavior: 'quit', startHiddenInTray: true },
      storage: { retentionDays: 90 },
    })
    expect(validOverrides.desktop.closeBehavior).toBe('quit')
    expect(validOverrides.desktop.startHiddenInTray).toBe(true)
    expect(validOverrides.storage.retentionDays).toBe(90)
  })
})
