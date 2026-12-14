import { useEffect, useRef, useState } from 'react'
import { Download, Globe, Globe2, Plus, RefreshCw, RotateCcw, ShieldAlert, Trash2, Upload, Wifi, X } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { BackendSyncStatus, SourceAdapterStatus } from '@/contracts/backend'
import type { NetworkMode, Platform, TopicCategory } from '@/contracts/glassnews'
import { buildOpmlDocument, parseOpmlUrls } from '@/lib/opml'
import { buildRsshubRouteUrl, RSSHUB_ROUTE_TEMPLATES } from '@/lib/rsshub-presets'
import { CATEGORY_LABELS } from '@/lib/workspace-filters'
import { cn } from '@/lib/utils'
import {
  DEFAULT_CN_RSS_PRESETS,
  DEFAULT_GLOBAL_RSS_PRESETS,
  DEFAULT_SETTINGS,
  isValidHttpUrl,
  isValidProxyUrl,
} from '@/settings/defaults'
import {
  CN_ADAPTER_CATALOG,
  GLOBAL_ADAPTER_CATALOG,
  type RssPreset,
  type DesktopSettingsV1 as SettingsV1,
} from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { EditorialToggle } from '../controls/EditorialToggle'
import { SegmentedControl } from '../controls/SegmentedControl'
import { SettingRow } from '../SettingRow'

type PresetTargetField = 'cnRssPresets' | 'globalRssPresets'

import { GitHubPatSettings } from './GitHubPatSettings'

function RssPresetPanel({
  ariaLabel,
  title,
  emptyHint,
  namePlaceholder,
  presets,
  syncStatuses,
  onToggle,
  onAdd,
  onRemove,
  onReset,
}: {
  ariaLabel: string
  title: string
  emptyHint: string
  namePlaceholder: string
  presets: RssPreset[]
  syncStatuses: BackendSyncStatus[]
  onToggle: (id: string, enabled: boolean) => void
  onAdd: (label: string, url: string, category: Exclude<TopicCategory, 'all'>) => string | null
  onRemove: (id: string) => void
  onReset: () => void
}) {
  const [labelDraft, setLabelDraft] = useState('')
  const [urlDraft, setUrlDraft] = useState('')
  const [categoryDraft, setCategoryDraft] = useState<Exclude<TopicCategory, 'all'>>('ai')
  const [error, setError] = useState<string | null>(null)

  const handleAdd = () => {
    const err = onAdd(labelDraft, urlDraft, categoryDraft)
    if (err) {
      setError(err)
      return
    }
    setError(null)
    setLabelDraft('')
    setUrlDraft('')
  }

  return (
    <section aria-label={ariaLabel} className="overflow-visible">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--rule-strong)] pb-1.5">
        <div className="flex items-center gap-2">
          <Globe2 size={14} className="text-[var(--ink-muted)]" aria-hidden />
          <h2 className="gn-caption font-semibold text-[var(--ink-muted)]">
            {title}（{presets.filter((p) => p.enabled).length}/{presets.length} 启用）
          </h2>
        </div>
        <EditorialButton
          variant="ghost"
          size="sm"
          icon={<RotateCcw size={12} />}
          onClick={() => {
            setError(null)
            onReset()
          }}
        >
          恢复默认预设
        </EditorialButton>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input
          type="text"
          aria-label={`${ariaLabel}-媒体名称`}
          value={labelDraft}
          onChange={(e) => setLabelDraft(e.target.value)}
          placeholder={namePlaceholder}
          className="gn-input gn-meta h-8 w-40"
        />
        <input
          type="url"
          aria-label={`${ariaLabel}-RSS地址`}
          value={urlDraft}
          onChange={(e) => setUrlDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleAdd()
          }}
          placeholder="https://example.com/feed.xml"
          className="gn-input gn-meta h-8 min-w-[200px] flex-1 font-mono"
        />
        <select
          aria-label={`${ariaLabel}-默认分类`}
          value={categoryDraft}
          onChange={(e) => setCategoryDraft(e.target.value as Exclude<TopicCategory, 'all'>)}
          className="gn-input gn-meta h-8 w-28"
        >
          <option value="ai">AI 圈</option>
          <option value="tech">科技与数码</option>
          <option value="finance">财经快讯</option>
          <option value="society">社会与民生</option>
          <option value="culture">文娱与社区</option>
          <option value="sports">体育</option>
          <option value="hot">综合热榜</option>
        </select>
        <EditorialButton variant="secondary" size="sm" icon={<Plus size={13} />} onClick={handleAdd}>
          添加预设
        </EditorialButton>
      </div>
      {error && (
        <div role="alert" className="gn-meta mt-1.5 text-[var(--vermilion)]">
          {error}
        </div>
      )}

      <div className="gn-panel mt-3 divide-y divide-[var(--rule)] overflow-visible px-4">
        {presets.length === 0 ? (
          <p className="gn-caption py-3 text-[var(--ink-subtle)]">{emptyHint}</p>
        ) : (
          presets.map((preset) => {
            const status = syncStatuses.find((item) => item.url === preset.url)
            return (
              <div
                key={preset.id}
                className="flex flex-wrap items-center justify-between gap-3 overflow-visible py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="gn-caption font-semibold text-[var(--ink)]">{preset.label}</span>
                    <span className="gn-meta rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[var(--ink-subtle)]">
                      {CATEGORY_LABELS[preset.category]}
                    </span>
                    <span className="gn-meta truncate font-mono text-[var(--ink-subtle)]">
                      {preset.url}
                    </span>
                  </div>
                  {status?.lastError ? (
                    <div className="gn-meta mt-0.5 text-[var(--vermilion)]">
                      同步异常 · {status.lastError}
                    </div>
                  ) : status?.lastSyncedAt ? (
                    <div className="gn-meta mt-0.5 text-[var(--ink-subtle)] tabular-nums">
                      更新于{' '}
                      {new Date(status.lastSyncedAt).toLocaleTimeString('zh-CN', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </div>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-2 overflow-visible">
                  <EditorialButton
                    variant="ghost"
                    size="sm"
                    aria-label={`删除预设 ${preset.label}`}
                    icon={<Trash2 size={13} />}
                    onClick={() => onRemove(preset.id)}
                    className="hover:bg-[var(--vermilion-soft)] hover:text-[var(--vermilion)]"
                  >
                    删除
                  </EditorialButton>
                  <EditorialToggle
                    ariaLabel={`启用 ${preset.label}`}
                    checked={preset.enabled}
                    onChange={(v) => onToggle(preset.id, v)}
                  />
                </div>
              </div>
            )
          })
        )}
      </div>
    </section>
  )
}

export function SourcesSection({
  settings,
  adapterStatuses = [],
  syncingAll = false,
  syncingAdapterId = null,
  onSyncAll,
  onSyncAdapter,
  onSwitchNetworkMode,
  onSyncFeeds,
  syncingFeeds,
  syncStatuses,
}: {
  settings: SettingsV1
  adapterStatuses?: SourceAdapterStatus[]
  syncingAll?: boolean
  syncingAdapterId?: Platform | null
  onSyncAll?: () => void
  onSyncAdapter?: (id: Platform) => void
  onSwitchNetworkMode?: (mode: NetworkMode) => void
  onSyncFeeds: () => void
  syncingFeeds: boolean
  syncStatuses: BackendSyncStatus[]
}) {
  const s = settings.sources
  const [category, setCategory] = useState<TopicCategory>('all')
  const distribution = [
    ...[...CN_ADAPTER_CATALOG, ...GLOBAL_ADAPTER_CATALOG].map(a => ({
      category: a.defaultCategory, enabled: s.enabledAdapters[a.id] ?? a.defaultEnabled,
    })),
    ...s.cnRssPresets, ...s.globalRssPresets,
  ]
  const ds = DEFAULT_SETTINGS.sources

  const [rsshubDraft, setRsshubDraft] = useState(s.externalRsshubUrl)
  const [rsshubError, setRsshubError] = useState<string | null>(null)
  const [rsshubTemplateId, setRsshubTemplateId] = useState(RSSHUB_ROUTE_TEMPLATES[0].id)
  const [rsshubParam, setRsshubParam] = useState('')
  const [rsshubNotice, setRsshubNotice] = useState<string | null>(null)
  const [proxyDraft, setProxyDraft] = useState(s.customProxyUrl)
  const [proxyError, setProxyError] = useState<string | null>(null)
  const [newRssUrl, setNewRssUrl] = useState('')
  const [rssError, setRssError] = useState<string | null>(null)
  const [opmlNotice, setOpmlNotice] = useState<string | null>(null)
  const [confirmRemoveRssUrl, setConfirmRemoveRssUrl] = useState<string | null>(null)
  const [mutedInput, setMutedInput] = useState('')
  const [boostInput, setBoostInput] = useState('')
  const opmlInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    setRsshubDraft(s.externalRsshubUrl)
  }, [s.externalRsshubUrl])

  useEffect(() => {
    setProxyDraft(s.customProxyUrl)
  }, [s.customProxyUrl])

  const statusMap = new Map(adapterStatuses.map((item) => [item.adapterId, item]))

  const toggleAdapter = (adapterId: Platform, value: boolean) => {
    updateSettings((prev) => ({
      ...prev,
      sources: {
        ...prev.sources,
        enabledAdapters: {
          ...prev.sources.enabledAdapters,
          [adapterId]: value,
        },
      },
    }))
  }

  const addKeyword = (field: 'mutedKeywords' | 'boostKeywords', raw: string) => {
    const trimmed = raw.trim().slice(0, 60)
    if (!trimmed) return
    updateSettings((prev) => {
      const current = prev.sources[field]
      if (current.some((item) => item.toLowerCase() === trimmed.toLowerCase())) {
        return prev
      }
      return {
        ...prev,
        sources: {
          ...prev.sources,
          [field]: [...current, trimmed],
        },
      }
    })
    if (field === 'mutedKeywords') setMutedInput('')
    else setBoostInput('')
  }

  const removeKeyword = (field: 'mutedKeywords' | 'boostKeywords', keyword: string) => {
    updateSettings((prev) => ({
      ...prev,
      sources: {
        ...prev.sources,
        [field]: prev.sources[field].filter((item) => item !== keyword),
      },
    }))
  }

  const commitProxy = () => {
    const trimmed = proxyDraft.trim()
    if (!trimmed) {
      setProxyError(null)
      updateSettings((prev) => ({
        ...prev,
        sources: { ...prev.sources, customProxyUrl: '' },
      }))
      return
    }
    if (!isValidProxyUrl(trimmed)) {
      setProxyError('请输入有效的 http://、https:// 或 socks5:// 代理地址')
      return
    }
    setProxyError(null)
    updateSettings((prev) => ({
      ...prev,
      sources: { ...prev.sources, customProxyUrl: trimmed },
    }))
  }

  const togglePreset = (field: PresetTargetField, presetId: string, enabled: boolean) => {
    updateSettings((prev) => ({
      ...prev,
      sources: {
        ...prev.sources,
        [field]: prev.sources[field].map((item) =>
          item.id === presetId ? { ...item, enabled } : item,
        ),
      },
    }))
  }

  const addPreset = (
    field: PresetTargetField,
    rawLabel: string,
    rawUrl: string,
    category: Exclude<TopicCategory, 'all'>,
  ): string | null => {
    const label = rawLabel.trim().slice(0, 48)
    const url = rawUrl.trim()
    if (s[field].length >= 80) return '每个预设包最多 80 个媒体'
    if (!label) return '请填写媒体名称'
    if (!isValidHttpUrl(url)) return '请输入合法的 http:// 或 https:// RSS 地址'
    if (s[field].some((item) => item.url === url)) return '该官方 RSS 预设已存在'
    updateSettings((prev) => ({
      ...prev,
      sources: {
        ...prev.sources,
        [field]: [
          ...prev.sources[field],
          {
            id: `preset-${Date.now()}`,
            label,
            url,
            category,
            enabled: true,
          },
        ],
      },
    }))
    return null
  }

  const removePreset = (field: PresetTargetField, presetId: string) => {
    updateSettings((prev) => ({
      ...prev,
      sources: {
        ...prev.sources,
        [field]: prev.sources[field].filter((item) => item.id !== presetId),
      },
    }))
  }

  const resetPresets = (field: PresetTargetField, fallbackList: RssPreset[]) => {
    updateSettings((prev) => ({
      ...prev,
      sources: {
        ...prev.sources,
        [field]: fallbackList.map((item) => ({ ...item })),
      },
    }))
  }

  const handleImportOpmlFile = async (file: File | undefined) => {
    if (!file) return
    try {
      const xml = await file.text()
      const parsed = parseOpmlUrls(xml)
      if (parsed.length === 0) {
        setOpmlNotice('未在 OPML 文件中检测到有效的 http/https 订阅链接')
        return
      }
      const existing = new Set([
        ...s.customRssUrls,
        ...s.cnRssPresets.map((item) => item.url),
        ...s.globalRssPresets.map((item) => item.url),
      ])
      const additions = parsed.map((item) => item.url).filter((url) => !existing.has(url))
      if (additions.length === 0) {
        setOpmlNotice(`解析到 ${parsed.length} 条订阅，均已在当前列表内`)
        return
      }
      updateSettings((prev) => ({
        ...prev,
        sources: {
          ...prev.sources,
          customRssUrls: [...prev.sources.customRssUrls, ...additions],
        },
      }))
      setOpmlNotice(`已导入 ${additions.length} 条新 RSS 订阅（点击右侧「同步 RSS」即可拉取）`)
    } catch {
      setOpmlNotice('读取 OPML 文件失败，请确认编码与格式正确')
    }
  }

  const handleExportOpml = () => {
    const xml = buildOpmlDocument({
      cnRssPresets: s.cnRssPresets,
      globalRssPresets: s.globalRssPresets,
      customRssUrls: s.customRssUrls,
    })
    const blob = new Blob([xml], { type: 'text/x-opml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `glassnews-feeds-${new Date().toISOString().slice(0, 10)}.opml`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
    setOpmlNotice('已导出 OPML 订阅清单')
  }

  const selectedRsshubTemplate =
    RSSHUB_ROUTE_TEMPLATES.find((item) => item.id === rsshubTemplateId) ?? RSSHUB_ROUTE_TEMPLATES[0]

  const appendRsshubSubscription = (paramOverride?: string) => {
    const targetParam = (paramOverride ?? rsshubParam).trim()
    const base = rsshubDraft.trim() || s.externalRsshubUrl
    if (!isValidHttpUrl(base)) {
      setRsshubNotice('请先在上方填写并应用有效的外部 RSSHub 实例地址')
      return
    }
    const builtUrl = buildRsshubRouteUrl(base, selectedRsshubTemplate.routeTemplate, targetParam)
    if (!builtUrl) {
      setRsshubNotice('参数不能为空，且不能包含空格或特殊路径字符')
      return
    }
    if (s.customRssUrls.includes(builtUrl)) {
      setRsshubNotice(`该订阅已存在：${builtUrl}`)
      return
    }
    updateSettings((prev) => ({
      ...prev,
      sources: {
        ...prev.sources,
        externalRsshubUrl: base,
        customRssUrls: [...prev.sources.customRssUrls, builtUrl],
      },
    }))
    if (!paramOverride) setRsshubParam('')
    setRsshubNotice(`已拼装并加入自定义订阅：${builtUrl}`)
  }

  const enabledCnAdapterCount = CN_ADAPTER_CATALOG.filter(
    (item) => s.enabledAdapters[item.id] ?? item.defaultEnabled,
  ).length

  const commitRsshub = () => {
    const trimmed = rsshubDraft.trim()
    if (!trimmed) {
      setRsshubError(null)
      updateSettings((prev) => ({
        ...prev,
        sources: { ...prev.sources, externalRsshubUrl: '' },
      }))
      return
    }
    if (!isValidHttpUrl(trimmed)) {
      setRsshubError('请输入有效的 http:// 或 https:// 地址')
      return
    }
    setRsshubError(null)
    updateSettings((prev) => ({
      ...prev,
      sources: { ...prev.sources, externalRsshubUrl: trimmed },
    }))
  }

  const addCustomRss = () => {
    const trimmed = newRssUrl.trim()
    if (!isValidHttpUrl(trimmed)) {
      setRssError('请输入合法的 http:// 或 https:// RSS 订阅地址')
      return
    }
    if (s.customRssUrls.includes(trimmed)) {
      setRssError('该订阅源已存在')
      return
    }
    setRssError(null)
    updateSettings((prev) => ({
      ...prev,
      sources: {
        ...prev.sources,
        customRssUrls: [...prev.sources.customRssUrls, trimmed],
      },
    }))
    setNewRssUrl('')
  }

  const removeCustomRss = (url: string) => {
    setConfirmRemoveRssUrl(null)
    updateSettings((prev) => ({
      ...prev,
      sources: {
        ...prev.sources,
        customRssUrls: prev.sources.customRssUrls.filter((u) => u !== url),
      },
    }))
  }

  return (
    <div className="space-y-7">
      <div className="gn-caption flex items-start gap-2.5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-4 py-3 leading-[1.6] text-[var(--ink-muted)]">
        <ShieldAlert size={16} className="mt-0.5 shrink-0 text-[var(--accent)]" />
        <div>
          <strong className="font-semibold text-[var(--ink)]">双网络模式 · 零密钥可用：</strong>
          默认启用 {enabledCnAdapterCount} 个国内直连核心源（共 {CN_ADAPTER_CATALOG.length} 个已验证）；切换至「全球全源」后自动叠加 Hacker News、GitHub Trending、Anthropic News、Product Hunt 与海外官方 RSS 并自动识别中英同题温差。不内建微博/X 登录墙爬虫，X 可通过下方外部 RSSHub 地址或常用路由模板拼装。
        </div>
      </div>

      <GitHubPatSettings />
      <div role="group" aria-label="信源分类分布" className="flex flex-wrap gap-2">
        <span className="gn-meta py-1">已启用 / 总数</span>
        {(Object.keys(CATEGORY_LABELS) as TopicCategory[]).map(id => {
          const rows = distribution.filter(row => id === 'all' || row.category === id)
          return <button key={id} aria-pressed={category === id} onClick={() => setCategory(id)}
            className="gn-meta cursor-pointer rounded border border-[var(--rule)] px-2 py-1 aria-pressed:bg-[var(--accent-soft)]">
            {CATEGORY_LABELS[id]} {rows.filter(r => r.enabled).length}/{rows.length}
          </button>
        })}
      </div>
      <section aria-label="网络模式">
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
          网络模式与访问策略
        </h2>

        <div>
          <SettingRow
            label="当前网络模式"
            description={
              s.networkMode === 'cn-direct'
                ? `纯国内直连：无需代理，当前启用 ${enabledCnAdapterCount} 个国内公开源，稳定低延迟。`
                : '全球全源模式：并发拉取国内源、Hacker News / GitHub Trending / Anthropic / Product Hunt 及海外官方公开 RSS，并自动识别中英同题温差。'
            }
            modified={s.networkMode !== ds.networkMode}
            onReset={() => {
              if (onSwitchNetworkMode) {
                onSwitchNetworkMode(ds.networkMode)
              } else {
                updateSettings((prev) => ({
                  ...prev,
                  sources: { ...prev.sources, networkMode: ds.networkMode },
                }))
              }
            }}
          >
            <SegmentedControl<NetworkMode>
              ariaLabel="网络模式"
              value={s.networkMode}
              onChange={(networkMode) => {
                if (onSwitchNetworkMode) {
                  onSwitchNetworkMode(networkMode)
                } else {
                  updateSettings((prev) => ({
                    ...prev,
                    sources: { ...prev.sources, networkMode },
                  }))
                }
              }}
              options={[
                { value: 'cn-direct', label: '纯国内直连' },
                { value: 'global', label: '全球全源' },
              ]}
            />
          </SettingRow>

          <SettingRow
            label="可选本地代理（留空自动跟随系统）"
            description="默认自动继承系统网络/代理环境；如需指定本地代理（HTTP/HTTPS/SOCKS5），可在此填写，局域网与本地服务自动直连。"
            modified={s.customProxyUrl !== ds.customProxyUrl}
            onReset={() => {
              setProxyDraft('')
              setProxyError(null)
              updateSettings((prev) => ({
                ...prev,
                sources: { ...prev.sources, customProxyUrl: '' },
              }))
            }}
          >
            <div className="w-[320px] max-w-full space-y-1">
              <div className="flex gap-1.5">
                <input
                  type="url"
                  aria-label="可选本地代理地址"
                  value={proxyDraft}
                  onChange={(e) => setProxyDraft(e.target.value)}
                  onBlur={commitProxy}
                  placeholder="http://127.0.0.1:7890 或 socks5://..."
                  className="gn-input gn-meta h-8 flex-1 font-mono"
                />
                <EditorialButton variant="secondary" size="sm" onClick={commitProxy}>
                  应用
                </EditorialButton>
              </div>
              {proxyError && <div className="gn-meta text-[var(--vermilion)]">{proxyError}</div>}
            </div>
          </SettingRow>
        </div>
      </section>

      <section aria-label="国内直连公开信源" className="overflow-visible">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--rule-strong)] pb-1.5">
          <div className="flex items-center gap-2">
            <Wifi size={14} className="text-[var(--pine)]" aria-hidden />
            <h2 className="gn-caption font-semibold text-[var(--ink-muted)]">
              国内直连免费公开源（{CN_ADAPTER_CATALOG.length} 个已验证 · {enabledCnAdapterCount} 个启用）
            </h2>
          </div>
          {onSyncAll && (
            <EditorialButton
              variant="secondary"
              size="sm"
              icon={<RefreshCw size={13} className={syncingAll ? 'animate-spin' : undefined} />}
              onClick={onSyncAll}
              disabled={syncingAll}
            >
              {syncingAll ? '同步中…' : '立即同步全部'}
            </EditorialButton>
          )}
        </div>

        <div className="gn-panel mt-3 divide-y divide-[var(--rule)] overflow-visible px-4">
          {CN_ADAPTER_CATALOG.filter(a => category === 'all' || a.defaultCategory === category).map((adapter) => {
            const enabled = s.enabledAdapters[adapter.id] !== false
            const status = statusMap.get(adapter.id)
            const isSyncingOne = syncingAdapterId === adapter.id
            const hasError = Boolean(status?.lastError)
            const count = status?.itemCount ?? 0
            return (
              <div
                key={adapter.id}
                className="flex flex-wrap items-center justify-between gap-3 overflow-visible py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="gn-caption font-semibold text-[var(--ink)]">
                      {adapter.label}
                    </span>
                    <span className="gn-meta rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[var(--ink-subtle)]">
                      {CATEGORY_LABELS[adapter.defaultCategory]}
                    </span>
                    <span
                      className={cn(
                        'gn-meta rounded-[var(--r-xs)] px-1.5 py-0.5',
                        adapter.hasFullText
                          ? 'bg-[var(--pine-soft)] text-[var(--pine)]'
                          : 'bg-[var(--surface-subtle)] text-[var(--ink-muted)]',
                      )}
                    >
                      {adapter.hasFullText ? '全文精读' : '热榜导语'}
                    </span>
                    <span className="gn-meta text-[var(--ink-subtle)]">
                      {adapter.defaultEnabled ? '核心默认' : '扩展可选'}
                    </span>
                  </div>
                  <div className="gn-meta mt-0.5 text-[var(--ink-subtle)] tabular-nums">
                    {hasError ? (
                      <span className="text-[var(--vermilion)]">
                        最近同步失败 · {status?.lastError}
                      </span>
                    ) : status?.lastSyncedAt ? (
                      <span>
                        已入库 {count} 条 · 更新于{' '}
                        {new Date(status.lastSyncedAt).toLocaleTimeString('zh-CN', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    ) : (
                      <span>等待首次同步</span>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-3 overflow-visible">
                  {onSyncAdapter && (
                    <EditorialButton
                      variant="ghost"
                      size="sm"
                      disabled={!enabled || isSyncingOne || syncingAll}
                      icon={<RefreshCw size={12} className={isSyncingOne ? 'animate-spin' : undefined} />}
                      onClick={() => onSyncAdapter(adapter.id)}
                      aria-label={`单源刷新 ${adapter.label}`}
                    >
                      {isSyncingOne ? '刷新中' : '刷新'}
                    </EditorialButton>
                  )}
                  <EditorialToggle
                    ariaLabel={`启用 ${adapter.label}`}
                    checked={enabled}
                    onChange={(v) => toggleAdapter(adapter.id, v)}
                  />
                </div>
              </div>
            )
          })}
        </div>
      </section>

      <section aria-label="海外免费公开源" className="overflow-visible">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--rule-strong)] pb-1.5">
          <div className="flex items-center gap-2">
            <Globe size={14} className="text-[var(--accent)]" aria-hidden />
            <h2 className="gn-caption font-semibold text-[var(--ink-muted)]">
              海外免费公开源（全球全源模式）
            </h2>
          </div>
          {s.networkMode !== 'global' ? (
            <EditorialButton
              variant="secondary"
              size="sm"
              onClick={() => {
                if (onSwitchNetworkMode) {
                  onSwitchNetworkMode('global')
                } else {
                  updateSettings((prev) => ({
                    ...prev,
                    sources: { ...prev.sources, networkMode: 'global' },
                  }))
                }
              }}
            >
              切换至全球全源
            </EditorialButton>
          ) : (
            <span className="gn-meta rounded-[var(--r-xs)] bg-[var(--pine-soft)] px-2 py-0.5 font-medium text-[var(--pine)]">
              全球全源已激活
            </span>
          )}
        </div>

        <div className="gn-panel mt-3 divide-y divide-[var(--rule)] overflow-visible px-4">
          {GLOBAL_ADAPTER_CATALOG.filter(a => category === 'all' || a.defaultCategory === category).map((adapter) => {
            const enabled = s.enabledAdapters[adapter.id] ?? adapter.defaultEnabled
            const status = statusMap.get(adapter.id)
            const isSyncingOne = syncingAdapterId === adapter.id
            const hasError = Boolean(status?.lastError)
            const count = status?.itemCount ?? 0
            return (
              <div
                key={adapter.id}
                className="flex flex-wrap items-center justify-between gap-3 overflow-visible py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="gn-caption font-semibold text-[var(--ink)]">
                      {adapter.label}
                    </span>
                    <span className="gn-meta rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[var(--ink-subtle)]">
                      {CATEGORY_LABELS[adapter.defaultCategory]}
                    </span>
                    <span
                      className={cn(
                        'gn-meta rounded-[var(--r-xs)] px-1.5 py-0.5',
                        adapter.hasFullText
                          ? 'bg-[var(--pine-soft)] text-[var(--pine)]'
                          : 'bg-[var(--surface-subtle)] text-[var(--ink-muted)]',
                      )}
                    >
                      {adapter.hasFullText ? '全文精读' : '社区榜单'}
                    </span>
                  </div>
                  <div className="gn-meta mt-0.5 text-[var(--ink-subtle)] tabular-nums">
                    {hasError ? (
                      <span className="text-[var(--vermilion)]">
                        最近同步失败 · {status?.lastError}
                      </span>
                    ) : status?.lastSyncedAt ? (
                      <span>
                        已入库 {count} 条 · 更新于{' '}
                        {new Date(status.lastSyncedAt).toLocaleTimeString('zh-CN', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    ) : s.networkMode === 'global' ? (
                      <span>等待首次全球同步</span>
                    ) : (
                      <span>当前处于纯国内直连，切换至全球全源后同步</span>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-3 overflow-visible">
                  {onSyncAdapter && s.networkMode === 'global' && (
                    <EditorialButton
                      variant="ghost"
                      size="sm"
                      disabled={!enabled || isSyncingOne || syncingAll}
                      icon={<RefreshCw size={12} className={isSyncingOne ? 'animate-spin' : undefined} />}
                      onClick={() => onSyncAdapter(adapter.id)}
                      aria-label={`单源刷新 ${adapter.label}`}
                    >
                      {isSyncingOne ? '刷新中' : '刷新'}
                    </EditorialButton>
                  )}
                  <EditorialToggle
                    ariaLabel={`启用 ${adapter.label}`}
                    checked={enabled}
                    onChange={(v) => toggleAdapter(adapter.id, v)}
                  />
                </div>
              </div>
            )
          })}
        </div>
      </section>

      <RssPresetPanel
        ariaLabel="国内精选与 AI 官方 RSS 预设"
        title="国内精选与 AI 官方 RSS 预设（国内直连同步）"
        emptyHint="已清空国内精选 RSS 预设，可随时点击右上角「恢复默认预设」。"
        namePlaceholder="媒体名称，如：爱范儿"
        presets={s.cnRssPresets.filter(p => category === 'all' || p.category === category)}
        syncStatuses={syncStatuses}
        onToggle={(id, enabled) => togglePreset('cnRssPresets', id, enabled)}
        onAdd={(label, url, category) => addPreset('cnRssPresets', label, url, category)}
        onRemove={(id) => removePreset('cnRssPresets', id)}
        onReset={() => resetPresets('cnRssPresets', DEFAULT_CN_RSS_PRESETS)}
      />

      <RssPresetPanel
        ariaLabel="海外主流官方公开 RSS 预设"
        title="海外与全球 AI 官方 RSS 预设（全球模式同步）"
        emptyHint="已清空海外官方 RSS 预设，可随时点击右上角「恢复默认预设」。"
        namePlaceholder="媒体名称，如：OpenAI News"
        presets={s.globalRssPresets.filter(p => category === 'all' || p.category === category)}
        syncStatuses={syncStatuses}
        onToggle={(id, enabled) => togglePreset('globalRssPresets', id, enabled)}
        onAdd={(label, url, category) => addPreset('globalRssPresets', label, url, category)}
        onRemove={(id) => removePreset('globalRssPresets', id)}
        onReset={() => resetPresets('globalRssPresets', DEFAULT_GLOBAL_RSS_PRESETS)}
      />

      <section aria-label="零AI关键词降噪与置顶">
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
          关键词过滤与置顶（纯本地即时生效）
        </h2>

        <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="gn-panel space-y-2.5 p-4">
            <div className="gn-caption font-semibold text-[var(--ink)]">
              屏蔽词（命中自动隐藏）
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                aria-label="添加屏蔽词"
                value={mutedInput}
                onChange={(e) => setMutedInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') addKeyword('mutedKeywords', mutedInput)
                }}
                placeholder="输入关键词回车添加"
                className="gn-input gn-meta h-8 flex-1"
              />
              <EditorialButton
                variant="secondary"
                size="sm"
                onClick={() => addKeyword('mutedKeywords', mutedInput)}
              >
                添加
              </EditorialButton>
            </div>
            {s.mutedKeywords.length === 0 ? (
              <p className="gn-meta text-[var(--ink-subtle)]">暂无屏蔽词</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {s.mutedKeywords.map((kw) => (
                  <span
                    key={kw}
                    className="gn-meta inline-flex items-center gap-1 rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface-subtle)] px-2 py-0.5 text-[var(--ink)]"
                  >
                    <span>{kw}</span>
                    <button
                      type="button"
                      aria-label={`移除屏蔽词 ${kw}`}
                      onClick={() => removeKeyword('mutedKeywords', kw)}
                      className="cursor-pointer text-[var(--ink-subtle)] hover:text-[var(--vermilion)]"
                    >
                      <X size={11} />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="gn-panel space-y-2.5 p-4">
            <div className="gn-caption font-semibold text-[var(--ink)]">
              关心词（命中置顶加亮）
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                aria-label="添加关心词"
                value={boostInput}
                onChange={(e) => setBoostInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') addKeyword('boostKeywords', boostInput)
                }}
                placeholder="如：DeepSeek、芯片、降息"
                className="gn-input gn-meta h-8 flex-1"
              />
              <EditorialButton
                variant="secondary"
                size="sm"
                onClick={() => addKeyword('boostKeywords', boostInput)}
              >
                添加
              </EditorialButton>
            </div>
            {s.boostKeywords.length === 0 ? (
              <p className="gn-meta text-[var(--ink-subtle)]">暂无关心词</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {s.boostKeywords.map((kw) => (
                  <span
                    key={kw}
                    className="gn-meta inline-flex items-center gap-1 rounded-[var(--r-xs)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 font-medium text-[var(--accent)]"
                  >
                    <span>{kw}</span>
                    <button
                      type="button"
                      aria-label={`移除关心词 ${kw}`}
                      onClick={() => removeKeyword('boostKeywords', kw)}
                      className="cursor-pointer hover:text-[var(--vermilion)]"
                    >
                      <X size={11} />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      <section aria-label="更新频率与话题归并">
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
          更新频率与话题归并
        </h2>

        <div>
          <SettingRow
            label="自动更新频率"
            description="决定后台自动拉取公开榜单与 RSS 订阅的频率。"
            modified={s.refreshIntervalMin !== ds.refreshIntervalMin}
            onReset={() =>
              updateSettings((prev) => ({
                ...prev,
                sources: { ...prev.sources, refreshIntervalMin: ds.refreshIntervalMin },
              }))
            }
          >
            <SegmentedControl
              ariaLabel="自动更新频率"
              value={s.refreshIntervalMin}
              onChange={(refreshIntervalMin) =>
                updateSettings((prev) => ({
                  ...prev,
                  sources: { ...prev.sources, refreshIntervalMin },
                }))
              }
              options={[
                { value: 0, label: '仅手动' },
                { value: 30, label: '每 30 分钟' },
                { value: 60, label: '每 1 小时' },
              ]}
            />
          </SettingRow>

          <SettingRow
            label="同题聚合灵敏度"
            description="控制跨平台相近热点自动合并为同一专题的宽松程度。"
            modified={s.clusterSensitivity !== ds.clusterSensitivity}
            onReset={() =>
              updateSettings((prev) => ({
                ...prev,
                sources: { ...prev.sources, clusterSensitivity: ds.clusterSensitivity },
              }))
            }
          >
            <SegmentedControl
              ariaLabel="同题聚合灵敏度"
              value={s.clusterSensitivity}
              onChange={(clusterSensitivity) =>
                updateSettings((prev) => ({
                  ...prev,
                  sources: { ...prev.sources, clusterSensitivity },
                }))
              }
              options={[
                { value: 'conservative', label: '保守聚合' },
                { value: 'balanced', label: '平衡' },
                { value: 'sensitive', label: '敏感捕捉' },
              ]}
            />
          </SettingRow>

          <SettingRow
            label="外部 RSSHub 地址（可选）"
            description="如需通过自建或外部 RSSHub 订阅 X 等站点，可在此填写地址；留空即不启用。"
            modified={s.externalRsshubUrl !== ds.externalRsshubUrl}
            onReset={() => {
              setRsshubDraft('')
              setRsshubError(null)
              updateSettings((prev) => ({
                ...prev,
                sources: { ...prev.sources, externalRsshubUrl: '' },
              }))
            }}
          >
            <div className="w-[300px] max-w-full space-y-1">
              <div className="flex gap-1.5">
                <input
                  type="url"
                  aria-label="自定义 RSSHub 地址"
                  value={rsshubDraft}
                  onChange={(e) => setRsshubDraft(e.target.value)}
                  onBlur={commitRsshub}
                  placeholder="https://rsshub.example.com（可选）"
                  className="gn-input gn-meta h-8 flex-1 font-mono"
                />
                <EditorialButton variant="secondary" size="sm" onClick={commitRsshub}>
                  应用
                </EditorialButton>
              </div>
              {rsshubError && <div className="gn-meta text-[var(--vermilion)]">{rsshubError}</div>}
            </div>
          </SettingRow>

          <SettingRow
            label="RSSHub 常用路由快捷拼装"
            description={selectedRsshubTemplate.hint}
          >
            <div className="w-[340px] max-w-full space-y-2">
              <div className="flex flex-wrap gap-1.5">
                <select
                  aria-label="选择 RSSHub 路由模板"
                  value={rsshubTemplateId}
                  onChange={(e) => setRsshubTemplateId(e.target.value)}
                  className="gn-input gn-meta h-8 w-36"
                >
                  {RSSHUB_ROUTE_TEMPLATES.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  aria-label="RSSHub 路由参数"
                  value={rsshubParam}
                  onChange={(e) => setRsshubParam(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') appendRsshubSubscription()
                  }}
                  placeholder={selectedRsshubTemplate.placeholder}
                  className="gn-input gn-meta h-8 min-w-[120px] flex-1 font-mono"
                />
                <EditorialButton
                  variant="secondary"
                  size="sm"
                  icon={<Plus size={12} />}
                  onClick={() => appendRsshubSubscription()}
                >
                  加入
                </EditorialButton>
              </div>
              {selectedRsshubTemplate.quickSamples && (
                <div className="flex flex-wrap items-center gap-1">
                  <span className="gn-meta text-[var(--ink-subtle)]">快捷：</span>
                  {selectedRsshubTemplate.quickSamples.map((sample) => (
                    <button
                      key={sample.param}
                      type="button"
                      onClick={() => appendRsshubSubscription(sample.param)}
                      className="gn-meta cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[var(--ink-muted)] transition-colors hover:border-[var(--accent-border)] hover:text-[var(--accent)]"
                    >
                      {sample.label}
                    </button>
                  ))}
                </div>
              )}
              {rsshubNotice && <div className="gn-meta text-[var(--ink-muted)]">{rsshubNotice}</div>}
            </div>
          </SettingRow>
        </div>
      </section>

      <section aria-label="自定义 RSS 订阅列表">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--rule-strong)] pb-1.5">
          <div className="flex items-center gap-2">
            <Globe2 size={14} className="text-[var(--ink-muted)]" aria-hidden />
            <h2 className="gn-caption font-semibold text-[var(--ink-muted)]">
              自定义 RSS / Atom 订阅 ({s.customRssUrls.length})
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              ref={opmlInputRef}
              type="file"
              accept=".opml,.xml,text/xml,application/xml"
              className="hidden"
              onChange={(e) => {
                void handleImportOpmlFile(e.target.files?.[0])
                e.currentTarget.value = ''
              }}
            />
            <EditorialButton
              variant="ghost"
              size="sm"
              icon={<Upload size={12} />}
              onClick={() => opmlInputRef.current?.click()}
            >
              导入 OPML
            </EditorialButton>
            <EditorialButton
              variant="ghost"
              size="sm"
              icon={<Download size={12} />}
              onClick={handleExportOpml}
            >
              导出 OPML
            </EditorialButton>
            <EditorialButton
              variant="secondary"
              size="sm"
              icon={<RefreshCw size={13} className={syncingFeeds ? 'animate-spin' : undefined} />}
              onClick={onSyncFeeds}
              disabled={syncingFeeds || s.customRssUrls.length === 0}
            >
              {syncingFeeds ? '同步中' : '同步 RSS'}
            </EditorialButton>
          </div>
        </div>
        {opmlNotice && <div className="gn-meta mt-2 text-[var(--accent)]">{opmlNotice}</div>}

        <div className="mt-3 flex items-center gap-2">
          <input
            type="url"
            aria-label="新增 RSS 订阅地址"
            value={newRssUrl}
            onChange={(e) => setNewRssUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') addCustomRss()
            }}
            placeholder="https://example.com/feed.xml"
            className="gn-input gn-meta h-8 flex-1 font-mono"
          />
          <EditorialButton
            variant="secondary"
            size="sm"
            icon={<Plus size={13} />}
            onClick={addCustomRss}
          >
            添加订阅
          </EditorialButton>
        </div>
        {rssError && <div className="gn-meta mt-1.5 text-[var(--vermilion)]">{rssError}</div>}

        {s.customRssUrls.length === 0 ? (
          <p className="gn-caption mt-3 text-[var(--ink-subtle)]">
            尚未添加自定义 RSS 订阅源。
          </p>
        ) : (
          <div className="gn-panel mt-3 divide-y divide-[var(--rule)] px-3.5">
            {s.customRssUrls.map((url) => {
              const confirming = confirmRemoveRssUrl === url
              const status = syncStatuses.find((item) => item.url === url)
              return (
                <div key={url} className="gn-caption flex items-center justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <span className="block truncate font-mono text-[var(--ink)]">{url}</span>
                    <span className="gn-meta mt-0.5 block text-[var(--ink-subtle)]">
                      {status?.lastSyncedAt
                        ? `上次同步 ${new Date(status.lastSyncedAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`
                        : '尚未成功同步'}
                      {status?.lastError ? (
                        <span className="ml-2 text-[var(--vermilion)]">
                          失败 · {status.lastError}
                        </span>
                      ) : null}
                    </span>
                  </div>
                  {confirming ? (
                    <div className="flex shrink-0 items-center gap-1.5">
                      <EditorialButton
                        variant="danger"
                        size="sm"
                        onClick={() => removeCustomRss(url)}
                      >
                        确认移除
                      </EditorialButton>
                      <EditorialButton
                        variant="ghost"
                        size="sm"
                        onClick={() => setConfirmRemoveRssUrl(null)}
                      >
                        取消
                      </EditorialButton>
                    </div>
                  ) : (
                    <EditorialButton
                      variant="ghost"
                      size="sm"
                      aria-label={`移除订阅 ${url}`}
                      icon={<Trash2 size={13} />}
                      onClick={() => setConfirmRemoveRssUrl(url)}
                      className="hover:bg-[var(--vermilion-soft)] hover:text-[var(--vermilion)]"
                    >
                      移除
                    </EditorialButton>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
