import { useState } from 'react'
import { KeyRound, Plus, Radar, ShieldCheck, Trash2 } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { DeepLTier, TranslationEngineKind } from '@/contracts/translation'
import { parseModelListDraft } from '@/lib/byok-helpers'
import { cn } from '@/lib/utils'
import { getPlatformAdapter, type PlatformStorageBackend } from '@/platform'
import { DEFAULT_SETTINGS, isValidHttpUrl } from '@/settings/defaults'
import type { ModelProviderConfig, DesktopSettingsV1 as SettingsV1, SlotKey } from '@/settings/schema'
import {
  type CredentialSummaryView,
  removeProviderCredential,
  setProviderCredential,
  updateSettings,
} from '@/settings/store'
import { EditorialToggle } from '../controls/EditorialToggle'
import { SegmentedControl } from '../controls/SegmentedControl'
import { SettingRow } from '../SettingRow'

type ByokSectionProps = {
  settings: SettingsV1
  credentials: Record<string, CredentialSummaryView>
  storageBackend: PlatformStorageBackend
  onToast: (message: string) => void
}

const SLOT_META: Array<{ key: SlotKey; title: string; subtitle: string }> = [
  {
    key: 'clusterModel',
    title: '热点归类与温差分析',
    subtitle: '用于跨语种话题归类与情绪分析，推荐本机 Ollama 或高性价比轻量模型',
  },
  {
    key: 'translateModel',
    title: '外语新闻翻译',
    subtitle: '用于外文引述与信源标题/摘要翻译，推荐本机 Ollama 或轻量高速模型',
  },
  {
    key: 'fastDebateModel',
    title: '多方研判分析',
    subtitle: '用于生成 5 个视角的多轮观点讨论与结论',
  },
  {
    key: 'swarmAgentModel',
    title: '趋势推演模拟',
    subtitle: '用于模拟多群体趋势变化与访谈回复，推演与访谈分别计量',
  },
  {
    key: 'reportModel',
    title: '总结与复盘核验',
    subtitle: '用于生成分析小结、复盘记录与核验结果',
  },
]

export function ByokSection({
  settings,
  credentials,
  storageBackend,
  onToast,
}: ByokSectionProps) {
  const { byok, translation } = settings
  const dByok = DEFAULT_SETTINGS.byok
  const dTranslation = DEFAULT_SETTINGS.translation
  const deeplCred = credentials.deepl
  const [editingDeepLKey, setEditingDeepLKey] = useState(false)
  const [deeplKeyDraft, setDeeplKeyDraft] = useState('')
  const [deeplKeyError, setDeeplKeyError] = useState<string | null>(null)
  const [confirmClearDeepL, setConfirmClearDeepL] = useState(false)

  const [editingKeyProviderId, setEditingKeyProviderId] = useState<string | null>(null)
  const [keyDraft, setKeyDraft] = useState('')
  const [keyError, setKeyError] = useState<string | null>(null)
  const [savingKeyProviderId, setSavingKeyProviderId] = useState<string | null>(null)
  const [savingDeepLKey, setSavingDeepLKey] = useState(false)
  const [modelsDraftById, setModelsDraftById] = useState<Record<string, string>>({})
  const [baseUrlDraftById, setBaseUrlDraftById] = useState<Record<string, string>>({})
  const [baseUrlErrorById, setBaseUrlErrorById] = useState<Record<string, string>>({})
  const [confirmDeleteProviderId, setConfirmDeleteProviderId] = useState<string | null>(null)
  const [confirmClearKeyProviderId, setConfirmClearKeyProviderId] = useState<string | null>(null)
  const [probeBusyById, setProbeBusyById] = useState<Record<string, boolean>>({})
  const [probeStateById, setProbeStateById] = useState<
    Record<string, { ok: boolean; message: string }>
  >({})

  const [addingProvider, setAddingProvider] = useState(false)
  const [newName, setNewName] = useState('')
  const [newBaseUrl, setNewBaseUrl] = useState('')
  const [newModels, setNewModels] = useState('')
  const [newKind, setNewKind] = useState<'openai-compatible' | 'anthropic'>('openai-compatible')
  const [addError, setAddError] = useState<string | null>(null)

  const patchProvider = (id: string, patch: Partial<ModelProviderConfig>) => {
    updateSettings((prev) => ({
      ...prev,
      byok: {
        ...prev.byok,
        providers: prev.byok.providers.map((p) => (p.id === id ? { ...p, ...patch } : p)),
      },
    }))
  }

  const isProbeBusy = (id: string) => probeBusyById[id] === true

  const setProbeBusy = (id: string, busy: boolean) => {
    setProbeBusyById((prev) => {
      const next = { ...prev }
      if (busy) next[id] = true
      else delete next[id]
      return next
    })
  }

  const setProbeState = (id: string, ok: boolean, message: string) => {
    setProbeStateById((prev) => ({ ...prev, [id]: { ok, message } }))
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

  const deleteProvider = async (id: string) => {
    if (byok.providers.length <= 1) return
    try {
      await removeProviderCredential(id)
    } catch (error) {
      onToast(
        `已移除服务配置，但本地密钥清理失败：${error instanceof Error ? error.message : '未知错误'}`,
      )
    }
    updateSettings((prev) => ({
      ...prev,
      byok: {
        ...prev.byok,
        providers: prev.byok.providers.filter((p) => p.id !== id),
      },
    }))
    setConfirmDeleteProviderId(null)
    onToast('已移除模型服务配置')
  }

  const handleClearKey = async (providerId: string, providerName: string) => {
    try {
      await removeProviderCredential(providerId)
      onToast(`已清除 ${providerName} 的本地密钥`)
    } catch (error) {
      onToast(`清除 ${providerName} 密钥失败：${error instanceof Error ? error.message : '未知错误'}`)
    } finally {
      setConfirmClearKeyProviderId(null)
    }
  }

  const handleSaveKey = async (providerId: string) => {
    if (savingKeyProviderId) return
    setKeyError(null)
    if (!keyDraft.trim()) {
      setKeyError('请先粘贴 API 密钥，空密钥不会保存')
      return
    }
    setSavingKeyProviderId(providerId)
    try {
      const res = await setProviderCredential(providerId, keyDraft)
      if (!res.ok) {
        setKeyError(res.error ?? '保存失败')
        return
      }
      setKeyDraft('')
      setEditingKeyProviderId(null)
      onToast(
        storageBackend === 'electron-ipc'
          ? 'API 密钥已通过系统钥匙串加密保存'
          : 'API 密钥已存至当前浏览会话内存（关闭页面后清除）',
      )
    } catch (error) {
      setKeyError(error instanceof Error ? error.message : '保存失败')
    } finally {
      setSavingKeyProviderId(null)
    }
  }

  const handleSaveDeepLKey = async () => {
    if (savingDeepLKey) return
    setDeeplKeyError(null)
    if (!deeplKeyDraft.trim()) {
      setDeeplKeyError('请先粘贴 DeepL Auth Key，空密钥不会保存')
      return
    }
    setSavingDeepLKey(true)
    try {
      const res = await setProviderCredential('deepl', deeplKeyDraft)
      if (!res.ok) {
        setDeeplKeyError(res.error ?? '保存失败')
        return
      }
      setDeeplKeyDraft('')
      setEditingDeepLKey(false)
      onToast(
        storageBackend === 'electron-ipc'
          ? 'DeepL 密钥已通过系统钥匙串加密保存'
          : 'DeepL 密钥已存至当前浏览会话内存',
      )
    } catch (error) {
      setDeeplKeyError(error instanceof Error ? error.message : '保存失败')
    } finally {
      setSavingDeepLKey(false)
    }
  }

  const handleProbeOllama = async (provider: ModelProviderConfig) => {
    if (isProbeBusy(provider.id)) return
    const desktop = getPlatformAdapter().desktop
    if (!desktop?.probeOllama) {
      setProbeState(
        provider.id,
        false,
        '当前为浏览器预览模式，无法直连本机检测；请在桌面应用内点击探测，或确认已启动 Ollama。',
      )
      return
    }
    setProbeBusy(provider.id, true)
    try {
      const res = await desktop.probeOllama(provider.baseUrl)
      if (!res.ok) {
        setProbeState(
          provider.id,
          false,
          `${res.error ?? '未检测到本机 Ollama'}。请确认本机已启动服务并核对接口地址。`,
        )
        return
      }
      if (res.models.length === 0) {
        setProbeState(
          provider.id,
          true,
          `已连接本机 Ollama（${res.latencyMs}ms），但暂未拉取任何模型。`,
        )
        return
      }
      const merged = Array.from(new Set([...res.models, ...provider.models]))
      setModelsDraftById((prev) => {
        const next = { ...prev }
        delete next[provider.id]
        return next
      })
      patchProvider(provider.id, { models: merged })
      setProbeState(
        provider.id,
        true,
        `探测成功（${res.latencyMs}ms）：已同步 ${res.models.length} 个本地模型`,
      )
      onToast(`Ollama 探测到 ${res.models.length} 个可用模型`)
    } catch (error) {
      setProbeState(
        provider.id,
        false,
        `探测本机 Ollama 失败：${error instanceof Error ? error.message : '未知错误'}`,
      )
    } finally {
      setProbeBusy(provider.id, false)
    }
  }

  const handleProbeCloudModels = async (provider: ModelProviderConfig) => {
    if (isProbeBusy(provider.id)) return
    const desktop = getPlatformAdapter().desktop
    if (!desktop?.probeProviderModels) {
      setProbeState(
        provider.id,
        false,
        '受跨域与密钥隔离限制，请在桌面客户端中拉取，或手动逗号填写。',
      )
      return
    }
    setProbeBusy(provider.id, true)
    try {
      const res = await desktop.probeProviderModels({
        providerId: provider.id,
        kind: provider.kind === 'anthropic' ? 'anthropic' : 'openai-compatible',
        baseUrl: provider.baseUrl,
      })
      if (!res.ok) {
        setProbeState(provider.id, false, res.error ?? '拉取失败，请检查接口地址与密钥。')
        return
      }
      const merged = Array.from(new Set([...res.models, ...provider.models]))
      setModelsDraftById((prev) => {
        const next = { ...prev }
        delete next[provider.id]
        return next
      })
      patchProvider(provider.id, { models: merged })
      setProbeState(provider.id, true, `拉取成功（${res.latencyMs}ms）：已同步 ${res.models.length} 个模型`)
      onToast(`已从 ${provider.name} 同步 ${res.models.length} 个模型`)
    } catch (error) {
      setProbeState(
        provider.id,
        false,
        `拉取模型失败：${error instanceof Error ? error.message : '未知错误'}`,
      )
    } finally {
      setProbeBusy(provider.id, false)
    }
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
        setAddError('接口地址必须以 http:// 或 https:// 开头')
        return
      }
    } catch {
      setAddError('请输入有效的接口地址')
      return
    }
    const id = `custom-${Date.now()}`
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
    <div className="space-y-7">
      <div className="gn-caption flex items-start gap-2.5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-4 py-3 leading-[1.6] text-[var(--ink-muted)]">
        <ShieldCheck size={16} className="mt-0.5 shrink-0 text-[var(--pine)]" />
        <div>
          <strong className="font-semibold text-[var(--ink)]">密钥仅保存在本机：</strong>
          {storageBackend === 'electron-ipc'
            ? 'API 密钥通过系统钥匙串加密保存，不会上传至任何第三方服务器。'
            : '当前为浏览器预览模式，密钥仅在本次会话中临时生效，关闭页面后自动清除。'}
        </div>
      </div>

      <section aria-label="模型服务列表">
        <div className="flex items-center justify-between border-b border-[var(--rule-strong)] pb-2">
          <h2 className="gn-caption font-semibold text-[var(--ink-muted)]">
            模型服务列表 ({byok.providers.length})
          </h2>
          <EditorialButton
            variant="secondary"
            size="sm"
            icon={<Plus size={13} />}
            onClick={() => {
              setAddError(null)
              setAddingProvider((v) => !v)
            }}
            className="text-[var(--accent)]"
          >
            添加模型服务
          </EditorialButton>
        </div>

        {addingProvider && (
          <div className="mt-3 space-y-2.5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] p-4">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <input
                type="text"
                aria-label="新模型服务名称"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="名称（如：硅基流动 / OpenRouter）"
                className="gn-input gn-caption h-8"
              />
              <input
                type="url"
                aria-label="新模型服务接口地址"
                value={newBaseUrl}
                onChange={(e) => setNewBaseUrl(e.target.value)}
                placeholder="https://api.example.com/v1"
                className="gn-input gn-meta h-8 font-mono"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="gn-meta flex items-center gap-1.5 text-[var(--ink-subtle)]">
                协议
                <select
                  aria-label="新模型服务协议"
                  value={newKind}
                  onChange={(e) => setNewKind(e.target.value as 'openai-compatible' | 'anthropic')}
                  className="gn-input gn-meta h-8 cursor-pointer"
                >
                  <option value="openai-compatible">OpenAI 兼容</option>
                  <option value="anthropic">Claude 原生</option>
                </select>
              </label>
              <input
                type="text"
                aria-label="模型列表"
                value={newModels}
                onChange={(e) => setNewModels(e.target.value)}
                placeholder="可用模型 ID，英文逗号分隔（如 openai/gpt-6.2-sol, anthropic/claude-sonnet-5-5, deepseek-flash）"
                className="gn-input gn-meta h-8 min-w-[240px] flex-1 font-mono"
              />
              <EditorialButton variant="primary" size="sm" onClick={handleAddProvider}>
                确认添加
              </EditorialButton>
              <EditorialButton
                variant="secondary"
                size="sm"
                onClick={() => setAddingProvider(false)}
              >
                取消
              </EditorialButton>
            </div>
            {addError && (
              <div role="alert" className="gn-meta text-[var(--vermilion)]">
                {addError}
              </div>
            )}
          </div>
        )}

        <div className="divide-y divide-[var(--rule)]">
          {byok.providers.map((provider) => {
            const cred = credentials[provider.id]
            const isEditingKey = editingKeyProviderId === provider.id
            const isConfirmingDelete = confirmDeleteProviderId === provider.id
            const isConfirmingClearKey = confirmClearKeyProviderId === provider.id
            const probeState = probeStateById[provider.id]
            const modelDraftValue = modelsDraftById[provider.id] ?? provider.models.join(', ')
            const baseUrlDraftValue = baseUrlDraftById[provider.id] ?? provider.baseUrl
            const baseUrlError = baseUrlErrorById[provider.id]

            return (
              <div key={provider.id} className="space-y-3 overflow-visible py-4">
                <div className="flex flex-wrap items-center justify-between gap-3 overflow-visible">
                  <div className="flex items-center gap-2.5">
                    <span className="gn-ui font-semibold text-[var(--ink)]">
                      {provider.name}
                    </span>
                    <span className="gn-meta rounded-full border border-[var(--rule)] bg-[var(--surface-subtle)] px-2.5 py-0.5 font-medium text-[var(--ink-muted)]">
                      {provider.kind === 'ollama'
                        ? '本机 Ollama'
                        : provider.kind === 'anthropic'
                          ? 'Claude 原生'
                          : 'OpenAI 兼容'}
                    </span>
                    {provider.kind !== 'ollama' && (
                      <span
                        className={cn(
                          'gn-meta font-medium tabular-nums',
                          cred?.configured ? 'text-[var(--pine)]' : 'text-[var(--ink-subtle)]',
                        )}
                      >
                        {cred?.configured
                          ? `已配置 (${cred.masked}${cred.storage === 'session-only' ? ' · 仅会话' : ' · 已加密'})`
                          : '未配置密钥'}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2.5 overflow-visible">
                    {byok.providers.length > 1 && (
                      isConfirmingDelete ? (
                        <div className="flex items-center gap-1.5">
                          <span className="gn-meta text-[var(--vermilion)]">
                            {cred?.configured ? '连同密钥一起移除？' : '确认移除？'}
                          </span>
                          <EditorialButton
                            variant="danger"
                            size="sm"
                            onClick={() => void deleteProvider(provider.id)}
                          >
                            确认移除
                          </EditorialButton>
                          <EditorialButton
                            variant="ghost"
                            size="sm"
                            onClick={() => setConfirmDeleteProviderId(null)}
                          >
                            取消
                          </EditorialButton>
                        </div>
                      ) : (
                        <EditorialButton
                          variant="ghost"
                          size="sm"
                          aria-label={`移除 ${provider.name}`}
                          icon={<Trash2 size={13} />}
                          onClick={() => setConfirmDeleteProviderId(provider.id)}
                          className="hover:bg-[var(--vermilion-soft)] hover:text-[var(--vermilion)]"
                        >
                          移除
                        </EditorialButton>
                      )
                    )}
                    <EditorialToggle
                      ariaLabel={`启用 ${provider.name}`}
                      checked={provider.enabled}
                      onChange={(enabled) => patchProvider(provider.id, { enabled })}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label htmlFor={`provider-url-${provider.id}`} className="gn-meta block text-[var(--ink-subtle)]">
                      接口地址（失焦或回车保存）
                    </label>
                    <input
                      id={`provider-url-${provider.id}`}
                      type="url"
                      aria-label={`${provider.name} 接口地址`}
                      aria-invalid={baseUrlError ? true : undefined}
                      value={baseUrlDraftValue}
                      onChange={(e) => {
                        const value = e.target.value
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
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          commitBaseUrlDraft(provider)
                          e.currentTarget.blur()
                        }
                      }}
                      className="gn-input gn-meta mt-1 h-8 w-full font-mono"
                    />
                    {baseUrlError && (
                      <div role="alert" className="gn-meta mt-1 text-[var(--vermilion)]">
                        {baseUrlError}
                      </div>
                    )}
                  </div>
                  <div>
                    <label htmlFor={`provider-models-${provider.id}`} className="gn-meta block text-[var(--ink-subtle)]">
                      可用模型（英文逗号分隔，失焦或回车保存）
                    </label>
                    <input
                      id={`provider-models-${provider.id}`}
                      type="text"
                      aria-label={`${provider.name} 模型列表`}
                      value={modelDraftValue}
                      onChange={(e) =>
                        setModelsDraftById((prev) => ({
                          ...prev,
                          [provider.id]: e.target.value,
                        }))
                      }
                      onBlur={() => commitModelsDraft(provider)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          commitModelsDraft(provider)
                          e.currentTarget.blur()
                        }
                      }}
                      className="gn-input gn-meta mt-1 h-8 w-full font-mono"
                    />
                  </div>
                </div>

                {provider.kind !== 'ollama' ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <EditorialButton
                        variant="secondary"
                        size="sm"
                        icon={<KeyRound size={13} />}
                        onClick={() => {
                          setKeyError(null)
                          setKeyDraft('')
                          setConfirmClearKeyProviderId(null)
                          setEditingKeyProviderId(isEditingKey ? null : provider.id)
                        }}
                      >
                        {cred?.configured ? '更换 API 密钥' : '配置 API 密钥'}
                      </EditorialButton>

                      {cred?.configured && (
                        isConfirmingClearKey ? (
                          <div className="flex items-center gap-1.5">
                            <span className="gn-meta text-[var(--vermilion)]">清除已保存密钥？</span>
                            <EditorialButton
                              variant="danger"
                              size="sm"
                              onClick={() => void handleClearKey(provider.id, provider.name)}
                            >
                              确认清除
                            </EditorialButton>
                            <EditorialButton
                              variant="ghost"
                              size="sm"
                              onClick={() => setConfirmClearKeyProviderId(null)}
                            >
                              取消
                            </EditorialButton>
                          </div>
                        ) : (
                          <EditorialButton
                            variant="danger"
                            size="sm"
                            onClick={() => setConfirmClearKeyProviderId(provider.id)}
                          >
                            清除密钥
                          </EditorialButton>
                        )
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <EditorialButton
                        variant="secondary"
                        size="sm"
                        disabled={isProbeBusy(provider.id)}
                        icon={<Radar size={13} />}
                        onClick={() => void handleProbeCloudModels(provider)}
                      >
                        {isProbeBusy(provider.id) ? '拉取中…' : '拉取可用模型'}
                      </EditorialButton>
                      {probeState && (
                        <span
                          className={cn(
                            'gn-meta rounded-full px-2.5 py-0.5 font-medium',
                            probeState.ok
                              ? 'bg-[var(--pine-soft)] text-[var(--pine)]'
                              : 'bg-[var(--vermilion-soft)] text-[var(--vermilion)]',
                          )}
                        >
                          {probeState.message}
                        </span>
                      )}
                    </div>

                    {isEditingKey && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <input
                          type="password"
                          aria-label={`${provider.name} API 密钥`}
                          value={keyDraft}
                          onChange={(e) => setKeyDraft(e.target.value)}
                          placeholder="粘贴 sk-... 密钥（保存后仅保留脱敏掩码）"
                          autoComplete="off"
                          className="gn-input gn-meta h-8 min-w-[240px] flex-1 border-[var(--accent)] font-mono"
                        />
                        <EditorialButton
                          variant="primary"
                          size="sm"
                          disabled={savingKeyProviderId === provider.id}
                          onClick={() => void handleSaveKey(provider.id)}
                        >
                          {savingKeyProviderId === provider.id ? '保存中…' : '加密保存'}
                        </EditorialButton>
                        <EditorialButton
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setEditingKeyProviderId(null)
                            setKeyDraft('')
                            setKeyError(null)
                          }}
                        >
                          取消
                        </EditorialButton>
                        {keyError && (
                          <div role="alert" className="gn-meta w-full text-[var(--vermilion)]">
                            {keyError}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-3">
                    <EditorialButton
                      variant="secondary"
                      size="sm"
                      disabled={isProbeBusy(provider.id)}
                      icon={<Radar size={13} />}
                      onClick={() => void handleProbeOllama(provider)}
                    >
                      {isProbeBusy(provider.id) ? '探测中…' : '探测本机模型'}
                    </EditorialButton>
                    {probeState && (
                      <span
                        className={cn(
                          'gn-meta rounded-full px-2.5 py-0.5 font-medium',
                          probeState.ok
                            ? 'bg-[var(--pine-soft)] text-[var(--pine)]'
                            : 'bg-[var(--vermilion-soft)] text-[var(--vermilion)]',
                        )}
                      >
                        {probeState.message}
                      </span>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </section>

      <section aria-label="各环节模型设置">
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
          各环节模型设置
        </h2>

        <div>
          {SLOT_META.map((slot) => {
            const current = byok.slots[slot.key]
            const def = dByok.slots[slot.key]
            const activeProvider =
              byok.providers.find((p) => p.id === current.providerId) ?? byok.providers[0]
            const isModified =
              current.providerId !== def.providerId || current.model !== def.model

            return (
              <SettingRow
                key={slot.key}
                label={slot.title}
                description={slot.subtitle}
                modified={isModified}
                onReset={() =>
                  updateSettings((prev) => ({
                    ...prev,
                    byok: {
                      ...prev.byok,
                      slots: { ...prev.byok.slots, [slot.key]: def },
                    },
                  }))
                }
              >
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label={`${slot.title} 服务`}
                    value={activeProvider.id}
                    onChange={(ev) => {
                      const nextProv =
                        byok.providers.find((p) => p.id === ev.target.value) ?? byok.providers[0]
                      updateSettings((prev) => ({
                        ...prev,
                        byok: {
                          ...prev.byok,
                          slots: {
                            ...prev.byok.slots,
                            [slot.key]: {
                              providerId: nextProv.id,
                              model: nextProv.models[0] ?? 'default-model',
                            },
                          },
                        },
                      }))
                    }}
                    className="gn-input gn-caption h-8 cursor-pointer font-medium"
                  >
                    {byok.providers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label={`${slot.title} 模型`}
                    value={current.model}
                    onChange={(ev) =>
                      updateSettings((prev) => ({
                        ...prev,
                        byok: {
                          ...prev.byok,
                          slots: {
                            ...prev.byok.slots,
                            [slot.key]: {
                              providerId: activeProvider.id,
                              model: ev.target.value,
                            },
                          },
                        },
                      }))
                    }
                    className="gn-input gn-meta h-8 min-w-[160px] cursor-pointer font-mono"
                  >
                    {activeProvider.models.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </SettingRow>
            )
          })}
        </div>
      </section>

      <section aria-label="翻译引擎与 DeepL 配置">
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
          翻译引擎与 DeepL 配置
        </h2>

        <div>
          <SettingRow
            label="外语翻译服务通道"
            description="默认「免费直译」无需配置任何密钥即可在应用内免费翻译；「AI 精译」支持结合术语表与语境润色；「DeepL」专注快速专业机翻。"
            modified={translation.engine !== dTranslation.engine}
            onReset={() =>
              updateSettings((prev) => ({
                ...prev,
                translation: { ...prev.translation, engine: dTranslation.engine },
              }))
            }
          >
            <SegmentedControl<TranslationEngineKind>
              ariaLabel="外语翻译服务通道"
              compact
              value={translation.engine}
              onChange={(engine) =>
                updateSettings((prev) => ({
                  ...prev,
                  translation: { ...prev.translation, engine },
                }))
              }
              options={[
                { value: 'free-direct', label: '免费直译（免密钥）' },
                { value: 'byok-llm', label: 'AI 精译' },
                { value: 'deepl', label: 'DeepL 官方' },
              ]}
            />
          </SettingRow>

          <SettingRow
            label="DeepL 套餐类型"
            description="免费版（api-free.deepl.com，每月 50 万字符）密钥通常以 :fx 结尾。"
            modified={translation.deeplTier !== dTranslation.deeplTier}
            onReset={() =>
              updateSettings((prev) => ({
                ...prev,
                translation: { ...prev.translation, deeplTier: dTranslation.deeplTier },
              }))
            }
          >
            <SegmentedControl<DeepLTier>
              ariaLabel="DeepL 套餐类型"
              value={translation.deeplTier}
              onChange={(deeplTier) =>
                updateSettings((prev) => ({
                  ...prev,
                  translation: { ...prev.translation, deeplTier },
                }))
              }
              options={[
                { value: 'free', label: '免费版 (Free)' },
                { value: 'pro', label: '专业版 (Pro)' },
              ]}
            />
          </SettingRow>

          <SettingRow
            label="DeepL API 密钥"
            description={
              deeplCred?.configured
                ? `已保存 (${deeplCred.masked}${deeplCred.storage === 'session-only' ? ' · 仅会话' : ' · 已加密'})`
                : '未配置密钥。与上方模型密钥共用本机加密保险箱保存。'
            }
          >
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <EditorialButton
                  variant="secondary"
                  size="sm"
                  icon={<KeyRound size={13} />}
                  onClick={() => {
                    setDeeplKeyError(null)
                    setDeeplKeyDraft('')
                    setConfirmClearDeepL(false)
                    setEditingDeepLKey((v) => !v)
                  }}
                >
                  {deeplCred?.configured ? '更换 DeepL 密钥' : '配置 DeepL 密钥'}
                </EditorialButton>

                {deeplCred?.configured &&
                  (confirmClearDeepL ? (
                    <div className="flex items-center gap-1.5">
                      <EditorialButton
                        variant="danger"
                        size="sm"
                        onClick={() => {
                          void removeProviderCredential('deepl')
                            .then(() => onToast('已清除 DeepL 本地密钥'))
                            .catch((error: unknown) =>
                              onToast(
                                `清除 DeepL 密钥失败：${error instanceof Error ? error.message : '未知错误'}`,
                              ),
                            )
                            .finally(() => setConfirmClearDeepL(false))
                        }}
                      >
                        确认清除
                      </EditorialButton>
                      <EditorialButton
                        variant="ghost"
                        size="sm"
                        onClick={() => setConfirmClearDeepL(false)}
                      >
                        取消
                      </EditorialButton>
                    </div>
                  ) : (
                    <EditorialButton
                      variant="danger"
                      size="sm"
                      onClick={() => setConfirmClearDeepL(true)}
                    >
                      清除密钥
                    </EditorialButton>
                  ))}
              </div>

              {editingDeepLKey && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    type="password"
                    aria-label="DeepL API 密钥"
                    value={deeplKeyDraft}
                    onChange={(e) => setDeeplKeyDraft(e.target.value)}
                    placeholder="粘贴 DeepL Auth Key（保存后仅保留脱敏掩码）"
                    autoComplete="off"
                    className="gn-input gn-meta h-8 min-w-[240px] flex-1 border-[var(--accent)] font-mono"
                  />
                  <EditorialButton
                    variant="primary"
                    size="sm"
                    disabled={savingDeepLKey}
                    onClick={() => void handleSaveDeepLKey()}
                  >
                    {savingDeepLKey ? '保存中…' : '加密保存'}
                  </EditorialButton>
                  <EditorialButton
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setEditingDeepLKey(false)
                      setDeeplKeyDraft('')
                      setDeeplKeyError(null)
                    }}
                  >
                    取消
                  </EditorialButton>
                  {deeplKeyError && (
                    <div role="alert" className="gn-meta w-full text-[var(--vermilion)]">
                      {deeplKeyError}
                    </div>
                  )}
                </div>
              )}
            </div>
          </SettingRow>
        </div>
      </section>

      <section aria-label="讨论轮数与消耗上限">
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
          讨论轮数与消耗上限
        </h2>

        <div>
          <SettingRow
            label="多方研判默认轮数"
            description="限制观点讨论轮数，控制单次分析耗时与费用。"
            modified={byok.debateMaxRounds !== dByok.debateMaxRounds}
            onReset={() =>
              updateSettings((prev) => ({
                ...prev,
                byok: { ...prev.byok, debateMaxRounds: dByok.debateMaxRounds },
              }))
            }
          >
            <SegmentedControl
              ariaLabel="多方研判默认轮数"
              value={byok.debateMaxRounds}
              onChange={(debateMaxRounds) =>
                updateSettings((prev) => ({
                  ...prev,
                  byok: { ...prev.byok, debateMaxRounds },
                }))
              }
              options={[
                { value: 2, label: '2 轮（较快）' },
                { value: 3, label: '3 轮（深入）' },
              ]}
            />
          </SettingRow>

          <SettingRow label="单次访谈 Token 预算" description="每次单独计量。提示词估算可能偏低，已发出的请求可能超出预算并产生费用。">
            <SegmentedControl ariaLabel="访谈预算" value={byok.interviewTokenBudget}
              onChange={interviewTokenBudget=>updateSettings(prev=>({...prev,byok:{...prev.byok,interviewTokenBudget}}))}
              options={[2000,4000,8000].map(value=>({value,label:String(value)}))}/>
          </SettingRow>
          <SettingRow
            label="单次推演 Token 上限"
            description="单次趋势推演达到该上限后自动停止，保留已完成步骤，避免产生过高费用。"
            modified={byok.swarmTokenBudget !== dByok.swarmTokenBudget}
            onReset={() =>
              updateSettings((prev) => ({
                ...prev,
                byok: { ...prev.byok, swarmTokenBudget: dByok.swarmTokenBudget },
              }))
            }
          >
            <SegmentedControl
              ariaLabel="单次推演 Token 上限"
              value={byok.swarmTokenBudget}
              onChange={(swarmTokenBudget) =>
                updateSettings((prev) => ({
                  ...prev,
                  byok: { ...prev.byok, swarmTokenBudget },
                }))
              }
              options={[
                { value: 8000, label: '8,000' },
                { value: 16000, label: '16,000' },
                { value: 32000, label: '32,000' },
              ]}
            />
          </SettingRow>
        </div>
      </section>
    </div>
  )
}
