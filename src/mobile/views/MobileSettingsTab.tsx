import { useState } from 'react'
import { KeyRound, Languages, Plus, RotateCcw, ShieldCheck, Trash2 } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { EditorialToggle } from '@/components/settings/controls/EditorialToggle'
import type {
  TranslationDisplayMode,
  TranslationEngineKind,
  TranslationStyle,
  TranslationTargetLang,
} from '@/contracts/translation'
import { parseModelListDraft } from '@/lib/byok-helpers'
import { TRANSLATION_TARGET_LANG_OPTIONS } from '@/lib/translation-lang'
import {
  clearTranslationCache,
  setSessionDisplayMode,
  useTranslationState,
} from '@/lib/translation-store'
import { cn } from '@/lib/utils'
import { DEFAULT_SETTINGS, isValidHttpUrl } from '@/settings/defaults'
import type { ModelProviderConfig, SettingsV1 } from '@/settings/schema'
import {
  type CredentialSummaryView,
  removeProviderCredential,
  setProviderCredential,
  updateSettings,
} from '@/settings/store'
import { PAPER_THEMES } from '@/styles/palette'

type MobileSettingsTabProps = {
  settings: SettingsV1
  credentials: Record<string, CredentialSummaryView>
  onResetSettings: () => Promise<void>
  onResetWorkspace: () => Promise<void>
  onToast: (message: string) => void
}

const FONT_SCALE_OPTIONS: Array<{ value: SettingsV1['appearance']['fontScale']; label: string }> = [
  { value: 0.92, label: '紧凑 92%' },
  { value: 1, label: '标准 100%' },
  { value: 1.08, label: '舒适 108%' },
  { value: 1.18, label: '大字 118%' },
]

export function MobileSettingsTab({
  settings,
  credentials,
  onResetSettings,
  onResetWorkspace,
  onToast,
}: MobileSettingsTabProps) {
  const [editingKeyProviderId, setEditingKeyProviderId] = useState<string | null>(null)
  const [keyDraft, setKeyDraft] = useState('')
  const [keyError, setKeyError] = useState<string | null>(null)
  const [modelsDraftById, setModelsDraftById] = useState<Record<string, string>>({})
  const [baseUrlDraftById, setBaseUrlDraftById] = useState<Record<string, string>>({})
  const [baseUrlErrorById, setBaseUrlErrorById] = useState<Record<string, string>>({})

  const [addingProvider, setAddingProvider] = useState(false)
  const [newName, setNewName] = useState('')
  const [newBaseUrl, setNewBaseUrl] = useState('')
  const [newModels, setNewModels] = useState('')
  const [newKind, setNewKind] = useState<'openai-compatible' | 'anthropic'>('openai-compatible')
  const [addError, setAddError] = useState<string | null>(null)

  const [confirmResetSettings, setConfirmResetSettings] = useState(false)
  const [confirmResetWorkspace, setConfirmResetWorkspace] = useState(false)
  const translationState = useTranslationState()
  const cachedTranslationCount = Object.keys(translationState.cache.entries).length

  // Mobile standalone view hides desktop-only local Ollama probe/items.
  const cloudProviders = settings.byok.providers.filter((p) => p.kind !== 'ollama')

  const patchProvider = (id: string, patch: Partial<ModelProviderConfig>) => {
    updateSettings((prev) => ({
      ...prev,
      byok: {
        ...prev.byok,
        providers: prev.byok.providers.map((p) => (p.id === id ? { ...p, ...patch } : p)),
      },
    }))
  }

  const commitModelsDraft = (provider: ModelProviderConfig) => {
    const raw = modelsDraftById[provider.id]
    if (raw === undefined) return
    const parsed = parseModelListDraft(raw)
    setModelsDraftById((prev) => {
      const next = { ...prev }
      delete next[provider.id]
      return next
    })
    patchProvider(provider.id, {
      models: parsed.length > 0 ? parsed : provider.models.length > 0 ? provider.models : ['default-model'],
    })
  }

  const commitBaseUrlDraft = (provider: ModelProviderConfig) => {
    const raw = baseUrlDraftById[provider.id]
    if (raw === undefined) return
    const trimmed = raw.trim()
    if (!isValidHttpUrl(trimmed)) {
      setBaseUrlErrorById((prev) => ({
        ...prev,
        [provider.id]: '接口地址须以 http:// 或 https:// 开头且为有效 URL',
      }))
      return
    }
    setBaseUrlErrorById((prev) => {
      const next = { ...prev }
      delete next[provider.id]
      return next
    })
    setBaseUrlDraftById((prev) => {
      const next = { ...prev }
      delete next[provider.id]
      return next
    })
    if (trimmed !== provider.baseUrl) patchProvider(provider.id, { baseUrl: trimmed })
  }

  const handleSaveKey = async (providerId: string) => {
    setKeyError(null)
    const res = await setProviderCredential(providerId, keyDraft)
    if (!res.ok) {
      setKeyError(res.error ?? '保存失败')
      return
    }
    setKeyDraft('')
    setEditingKeyProviderId(null)
    onToast('API 密钥已存至当前手机会话内存（不会明文写入本地缓存）')
  }

  const handleAddProvider = () => {
    setAddError(null)
    const name = newName.trim()
    const baseUrl = newBaseUrl.trim()
    const models = parseModelListDraft(newModels)
    if (!name) {
      setAddError('请填写服务名称')
      return
    }
    try {
      const u = new URL(baseUrl)
      if (u.protocol !== 'http:' && u.protocol !== 'https:') {
        setAddError('接口地址须以 http:// 或 https:// 开头')
        return
      }
    } catch {
      setAddError('请输入有效的接口地址')
      return
    }

    const id = `mobile-custom-${Date.now()}`
    updateSettings((prev) => ({
      ...prev,
      byok: {
        ...prev.byok,
        providers: [
          ...prev.byok.providers,
          {
            id,
            name,
            kind: newKind,
            baseUrl,
            models: models.length > 0 ? models : ['gpt-6-luna'],
            enabled: true,
          },
        ],
      },
    }))
    setNewName('')
    setNewBaseUrl('')
    setNewModels('')
    setNewKind('openai-compatible')
    setAddingProvider(false)
    onToast(`已添加 ${name}`)
  }

  return (
    <div className="space-y-4">
      <section aria-label="纸张与阅读" className="gn-mobile-card space-y-4 p-4">
        <h2 className="gn-ui font-semibold text-[var(--ink)]">纸张与阅读</h2>

        <div className="space-y-2">
          <div className="gn-meta text-[var(--ink-subtle)]">亮色矿物纸张配色</div>
          <div className="grid grid-cols-2 gap-2">
            {PAPER_THEMES.map((theme) => {
              const active = settings.appearance.paperTheme === theme.id
              return (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() =>
                    updateSettings((prev) => ({
                      ...prev,
                      appearance: { ...prev.appearance, paperTheme: theme.id },
                    }))
                  }
                  className={cn(
                    'gn-mobile-touch flex items-center justify-between gap-2 rounded-[var(--r-sm)] border px-3 py-2 text-left',
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--ink)]'
                      : 'border-[var(--rule)] bg-[var(--surface)] text-[var(--ink-muted)]',
                  )}
                >
                  <div>
                    <div className="gn-caption font-semibold text-[var(--ink)]">{theme.label}</div>
                    <div className="gn-meta text-[var(--ink-subtle)]">{theme.inkLabel}</div>
                  </div>
                  <span
                    aria-hidden
                    className="size-5 shrink-0 rounded-full border border-[var(--rule-strong)]"
                    style={{ backgroundColor: theme.palette.canvas }}
                  />
                </button>
              )
            })}
          </div>
        </div>

        <div className="space-y-2">
          <div className="gn-meta text-[var(--ink-subtle)]">阅读字号</div>
          <div className="grid grid-cols-2 gap-2">
            {FONT_SCALE_OPTIONS.map((opt) => {
              const active = settings.appearance.fontScale === opt.value
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() =>
                    updateSettings((prev) => ({
                      ...prev,
                      appearance: { ...prev.appearance, fontScale: opt.value },
                    }))
                  }
                  className={cn(
                    'gn-mobile-touch gn-caption rounded-[var(--r-sm)] border font-medium',
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--surface)]'
                      : 'border-[var(--rule)] bg-[var(--surface-tint)] text-[var(--ink-muted)]',
                  )}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-[var(--rule-subtle)] pt-3">
          <div>
            <div className="gn-caption font-medium text-[var(--ink)]">减弱界面动画</div>
            <div className="gn-meta text-[var(--ink-muted)]">仅保留轻量的颜色和状态切换</div>
          </div>
          <EditorialToggle
            ariaLabel="减弱界面动画"
            checked={settings.motion.mode === 'off'}
            onChange={(checked) =>
              updateSettings((prev) => ({
                ...prev,
                motion: { mode: checked ? 'off' : DEFAULT_SETTINGS.motion.mode },
              }))
            }
          />
        </div>
      </section>

      <section aria-label="复盘提醒" className="gn-mobile-card space-y-3 p-4">
        <h2 className="gn-ui font-semibold text-[var(--ink)]">复盘提醒</h2>

        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="gn-caption font-medium text-[var(--ink)]">应用内到期横幅</div>
            <div className="gn-meta text-[var(--ink-muted)]">
              在今日脉动顶部显示到期预测数量提醒
            </div>
          </div>
          <EditorialToggle
            ariaLabel="应用内到期横幅"
            checked={settings.reminders.inAppDueBanner}
            onChange={(inAppDueBanner) =>
              updateSettings((prev) => ({
                ...prev,
                reminders: { ...prev.reminders, inAppDueBanner },
              }))
            }
          />
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-[var(--rule-subtle)] pt-3">
          <div>
            <div className="gn-caption font-medium text-[var(--ink)]">仅提醒置顶议题</div>
            <div className="gn-meta text-[var(--ink-muted)]">减少非重点议题的到期角标干扰</div>
          </div>
          <EditorialToggle
            ariaLabel="仅提醒置顶议题"
            checked={settings.reminders.onlyPinnedTopics}
            onChange={(onlyPinnedTopics) =>
              updateSettings((prev) => ({
                ...prev,
                reminders: { ...prev.reminders, onlyPinnedTopics },
              }))
            }
          />
        </div>
      </section>

      <section aria-label="模型服务配置" className="gn-mobile-card space-y-3.5 p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="gn-ui font-semibold text-[var(--ink)]">模型服务配置</h2>
          <EditorialButton
            size="sm"
            variant="secondary"
            icon={<Plus size={13} />}
            onClick={() => {
              setAddError(null)
              setAddingProvider((v) => !v)
            }}
          >
            添加服务
          </EditorialButton>
        </div>

        <div className="gn-meta flex items-start gap-2 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] p-3 leading-[1.55] text-[var(--ink-muted)]">
          <ShieldCheck size={15} className="mt-0.5 shrink-0 text-[var(--pine)]" />
          <span>
            当前为手机浏览器预览模式，API 密钥仅保存在当前页面会话内存中，绝不明文写入本地缓存，刷新或关闭后清除；接入原生外壳后将改用系统钥匙串加密保存。
          </span>
        </div>

        {addingProvider && (
          <div className="space-y-2.5 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] p-3">
            <input
              type="text"
              value={newName}
              onChange={(ev) => setNewName(ev.target.value)}
              placeholder="服务名称（如：OpenRouter / 硅基流动）"
              className="gn-input gn-caption h-10 w-full"
            />
            <input
              type="url"
              value={newBaseUrl}
              onChange={(ev) => setNewBaseUrl(ev.target.value)}
              placeholder="https://api.example.com/v1"
              className="gn-input gn-meta h-10 w-full font-mono"
            />
            <label className="gn-meta flex items-center gap-2 text-[var(--ink-subtle)]">
              协议
              <select
                aria-label="新模型服务协议"
                value={newKind}
                onChange={(ev) => setNewKind(ev.target.value as 'openai-compatible' | 'anthropic')}
                className="gn-input gn-meta h-10 flex-1 cursor-pointer"
              >
                <option value="openai-compatible">OpenAI 兼容</option>
                <option value="anthropic">Claude 原生</option>
              </select>
            </label>
            <input
              type="text"
              value={newModels}
              onChange={(ev) => setNewModels(ev.target.value)}
              placeholder="可用模型 ID，英文逗号分隔（如 gpt-6-luna, claude-sonnet-5-5）"
              className="gn-input gn-meta h-10 w-full font-mono"
            />
            {addError && <div className="gn-meta text-[var(--vermilion)]">{addError}</div>}
            <div className="flex justify-end gap-2">
              <EditorialButton size="sm" variant="ghost" onClick={() => setAddingProvider(false)}>
                取消
              </EditorialButton>
              <EditorialButton size="sm" variant="primary" onClick={handleAddProvider}>
                确认添加
              </EditorialButton>
            </div>
          </div>
        )}

        <div className="divide-y divide-[var(--rule)]">
          {cloudProviders.map((provider) => {
            const cred = credentials[provider.id]
            const isEditingKey = editingKeyProviderId === provider.id
            const draftModels = modelsDraftById[provider.id] ?? provider.models.join(', ')
            const draftBaseUrl = baseUrlDraftById[provider.id] ?? provider.baseUrl
            const baseUrlError = baseUrlErrorById[provider.id]

            return (
              <div key={provider.id} className="space-y-2.5 py-3 first:pt-0 last:pb-0">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="gn-caption font-semibold text-[var(--ink)]">{provider.name}</div>
                    <div
                      className={cn(
                        'gn-meta tabular-nums',
                        cred?.configured ? 'text-[var(--pine)]' : 'text-[var(--ink-subtle)]',
                      )}
                    >
                      {cred?.configured ? `已配置 (${cred.masked})` : '未配置密钥'}
                    </div>
                  </div>
                  <EditorialToggle
                    ariaLabel={`启用 ${provider.name}`}
                    checked={provider.enabled}
                    onChange={(enabled) => patchProvider(provider.id, { enabled })}
                  />
                </div>

                <div>
                  <label className="gn-meta block text-[var(--ink-subtle)]">接口地址（回车或失焦保存）</label>
                  <input
                    type="url"
                    aria-label={`${provider.name} 接口地址`}
                    aria-invalid={baseUrlError ? true : undefined}
                    value={draftBaseUrl}
                    onChange={(ev) => {
                      const value = ev.target.value
                      setBaseUrlDraftById((prev) => ({ ...prev, [provider.id]: value }))
                      if (baseUrlError) {
                        setBaseUrlErrorById((prev) => {
                          const next = { ...prev }
                          delete next[provider.id]
                          return next
                        })
                      }
                    }}
                    onBlur={() => commitBaseUrlDraft(provider)}
                    onKeyDown={(ev) => {
                      if (ev.key === 'Enter') {
                        commitBaseUrlDraft(provider)
                        ev.currentTarget.blur()
                      }
                    }}
                    className="gn-input gn-meta mt-1 h-10 w-full font-mono"
                  />
                  {baseUrlError && (
                    <div role="alert" className="gn-meta mt-1 text-[var(--vermilion)]">
                      {baseUrlError}
                    </div>
                  )}
                </div>

                <div>
                  <label className="gn-meta block text-[var(--ink-subtle)]">可用模型列表</label>
                  <input
                    type="text"
                    value={draftModels}
                    onChange={(ev) =>
                      setModelsDraftById((prev) => ({ ...prev, [provider.id]: ev.target.value }))
                    }
                    onBlur={() => commitModelsDraft(provider)}
                    className="gn-input gn-meta mt-1 h-10 w-full font-mono"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <EditorialButton
                    size="sm"
                    variant="secondary"
                    icon={<KeyRound size={13} />}
                    onClick={() => {
                      setKeyError(null)
                      setKeyDraft('')
                      setEditingKeyProviderId(isEditingKey ? null : provider.id)
                    }}
                  >
                    {cred?.configured ? '更换密钥' : '配置密钥'}
                  </EditorialButton>

                  {cred?.configured && (
                    <EditorialButton
                      size="sm"
                      variant="danger"
                      onClick={() => {
                        void removeProviderCredential(provider.id)
                        onToast(`已清除 ${provider.name} 的会话密钥`)
                      }}
                    >
                      清除密钥
                    </EditorialButton>
                  )}
                </div>

                {isEditingKey && (
                  <div className="space-y-2 rounded-[var(--r-sm)] border border-[var(--accent-border)] bg-[var(--surface-tint)] p-2.5">
                    <input
                      type="password"
                      value={keyDraft}
                      onChange={(ev) => setKeyDraft(ev.target.value)}
                      placeholder="粘贴 sk-... 密钥"
                      autoComplete="off"
                      className="gn-input gn-meta h-10 w-full font-mono"
                    />
                    {keyError && <div className="gn-meta text-[var(--vermilion)]">{keyError}</div>}
                    <div className="flex justify-end gap-2">
                      <EditorialButton
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setEditingKeyProviderId(null)
                          setKeyDraft('')
                        }}
                      >
                        取消
                      </EditorialButton>
                      <EditorialButton
                        size="sm"
                        variant="primary"
                        onClick={() => void handleSaveKey(provider.id)}
                      >
                        暂存密钥
                      </EditorialButton>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </section>

      <section aria-label="外语新闻翻译" className="gn-mobile-card space-y-3.5 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Languages size={16} className="text-[var(--accent)]" />
            <h2 className="gn-ui font-semibold text-[var(--ink)]">外语新闻翻译</h2>
          </div>
          <span className="gn-meta text-[var(--ink-subtle)] tabular-nums">
            已缓存 {cachedTranslationCount} 条
          </span>
        </div>

        <div className="space-y-1.5">
          <div className="gn-meta text-[var(--ink-subtle)]">默认显示模式</div>
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                { value: 'bilingual', label: '双语对照' },
                { value: 'translated', label: '仅看译文' },
                { value: 'original', label: '仅看原文' },
              ] as Array<{ value: TranslationDisplayMode; label: string }>
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  updateSettings((prev) => ({
                    ...prev,
                    translation: { ...prev.translation, displayMode: opt.value },
                  }))
                  setSessionDisplayMode(opt.value)
                }}
                className={cn(
                  'gn-mobile-touch gn-meta rounded-[var(--r-sm)] border px-2 font-medium transition-colors',
                  settings.translation.displayMode === opt.value
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                    : 'border-[var(--rule)] bg-[var(--surface-tint)] text-[var(--ink-muted)]',
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="gn-meta block text-[var(--ink-subtle)]">目标语言</label>
            <select
              aria-label="目标翻译语言"
              value={settings.translation.targetLang}
              onChange={(ev) =>
                updateSettings((prev) => ({
                  ...prev,
                  translation: {
                    ...prev.translation,
                    targetLang: ev.target.value as TranslationTargetLang,
                  },
                }))
              }
              className="gn-input gn-caption mt-1 h-10 w-full"
            >
              {TRANSLATION_TARGET_LANG_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="gn-meta block text-[var(--ink-subtle)]">翻译风格</label>
            <select
              aria-label="翻译风格"
              value={settings.translation.style}
              onChange={(ev) =>
                updateSettings((prev) => ({
                  ...prev,
                  translation: {
                    ...prev.translation,
                    style: ev.target.value as TranslationStyle,
                  },
                }))
              }
              className="gn-input gn-caption mt-1 h-10 w-full"
            >
              <option value="editorial">新闻精炼</option>
              <option value="literal">忠实直译</option>
            </select>
          </div>
        </div>

        <div className="space-y-1.5 border-t border-[var(--rule-subtle)] pt-3">
          <div className="gn-meta text-[var(--ink-subtle)]">翻译服务通道</div>
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                { value: 'byok-llm', label: '云端大模型' },
                { value: 'deepl', label: 'DeepL 官方接口' },
              ] as Array<{ value: TranslationEngineKind; label: string }>
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() =>
                  updateSettings((prev) => ({
                    ...prev,
                    translation: { ...prev.translation, engine: opt.value },
                  }))
                }
                className={cn(
                  'gn-mobile-touch gn-meta rounded-[var(--r-sm)] border px-2 font-medium transition-colors',
                  settings.translation.engine === opt.value
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                    : 'border-[var(--rule)] bg-[var(--surface-tint)] text-[var(--ink-muted)]',
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {settings.translation.engine === 'deepl' && (
            <p className="gn-meta text-[var(--amber)]">
              手机浏览器预览受跨域策略限制无法直连 DeepL，建议切换为支持跨域的云端大模型或使用桌面客户端。
            </p>
          )}
        </div>

        <EditorialButton
          size="md"
          variant="secondary"
          disabled={cachedTranslationCount === 0}
          icon={<Trash2 size={14} />}
          onClick={() => {
            void clearTranslationCache().then(() => {
              onToast('已清空本地翻译缓存')
            })
          }}
          className="gn-mobile-touch w-full"
        >
          清空本地翻译缓存 ({cachedTranslationCount})
        </EditorialButton>
      </section>

      <section aria-label="手机端本地数据维护" className="gn-mobile-card space-y-3 p-4">
        <h2 className="gn-ui font-semibold text-[var(--ink)]">本地数据维护</h2>
        <p className="gn-meta text-[var(--ink-muted)]">
          手机端数据与桌面端完全独立存储，以下操作仅影响当前手机端本地记录。
        </p>

        <div className="space-y-2.5">
          {!confirmResetSettings ? (
            <EditorialButton
              size="md"
              variant="secondary"
              icon={<RotateCcw size={14} />}
              onClick={() => setConfirmResetSettings(true)}
              className="gn-mobile-touch w-full"
            >
              恢复手机默认设置
            </EditorialButton>
          ) : (
            <div className="flex items-center gap-2">
              <EditorialButton
                size="md"
                variant="danger"
                onClick={() => {
                  void onResetSettings()
                  setConfirmResetSettings(false)
                }}
                className="gn-mobile-touch flex-1"
              >
                确认恢复默认设置
              </EditorialButton>
              <EditorialButton
                size="md"
                variant="ghost"
                onClick={() => setConfirmResetSettings(false)}
                className="gn-mobile-touch"
              >
                取消
              </EditorialButton>
            </div>
          )}

          {!confirmResetWorkspace ? (
            <EditorialButton
              size="md"
              variant="danger"
              icon={<Trash2 size={14} />}
              onClick={() => setConfirmResetWorkspace(true)}
              className="gn-mobile-touch w-full"
            >
              重置手机本地研究数据
            </EditorialButton>
          ) : (
            <div className="flex items-center gap-2">
              <EditorialButton
                size="md"
                variant="danger"
                onClick={() => {
                  void onResetWorkspace()
                  setConfirmResetWorkspace(false)
                }}
                className="gn-mobile-touch flex-1"
              >
                确认重置研究数据
              </EditorialButton>
              <EditorialButton
                size="md"
                variant="ghost"
                onClick={() => setConfirmResetWorkspace(false)}
                className="gn-mobile-touch"
              >
                取消
              </EditorialButton>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
