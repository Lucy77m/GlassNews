import { formatShare } from '@/lib/cluster-metrics'
import { useState } from 'react'
import { CheckCircle2, KeyRound, Keyboard, Lock, RefreshCw, ShieldCheck } from 'lucide-react'
import { TemperatureSpectrumBar } from '@/components/charts/TemperatureSpectrumBar'
import { EditorialButton } from '@/components/common/EditorialButton'
import { RailColumn } from '@/components/common/RailColumn'
import { GlassTabs } from '@/components/liquid-glass'
import type { SourceAdapterStatus } from '@/contracts/backend'
import type { TopicCluster } from '@/contracts/glassnews'
import { computeRegionMetrics, getClusterCategoryTheme } from '@/lib/cluster-metrics'
import type { LiquidGlassProbe } from '@/lib/liquid-glass-probe'
import { cn } from '@/lib/utils'
import type { PlatformStorageBackend } from '@/platform'
import { computeEffectiveMinFontPx, formatAcceleratorForDisplay } from '@/settings/defaults'
import {
  CN_ADAPTER_CATALOG,
  GLOBAL_ADAPTER_CATALOG,
  type SettingsSectionId,
  type DesktopSettingsV1 as SettingsV1,
  type SlotKey,
} from '@/settings/schema'
import type { CredentialSummaryView } from '@/settings/store'
import { getPaperTheme } from '@/styles/palette'

const SAMPLE_CLUSTER: TopicCluster = {
  id: 'proof-sample',
  headline: '开源推理引擎吞吐优化引发中外社区基准争议',
  neutralSummary:
    '过去 24 小时内，中英文开发者社区围绕多并发下的延迟与显存占用展开密集实测对比，官方仓库已承诺补充可复现脚本。',
  domainTheme: 'ai',
  tags: ['开源推理', '基准评测'],
  heatIndex: 88,
  temperatureGapScore: 74,
  temperatureGapLabel: '中文关注落地性价比，英文审视复现边界',
  sparkline24h: [20, 28, 35, 42, 60, 74, 88],
  cnStances: [
    {
      platform: 'zhihu',
      region: 'cn',
      sentimentScore: 0.34,
      heatShare: 58,
      stanceSummary: '关注单卡部署成本显著下降',
      representativeQuotes: [
        {
          text: '如果在常规消费级显卡上就能跑通高并发，中小团队会立刻跟进迁移。',
          sourceId: 'S1',
          url: 'https://example.com/s1',
        },
      ],
    },
  ],
  enStances: [
    {
      platform: 'hn',
      region: 'en',
      sentimentScore: -0.18,
      heatShare: 42,
      stanceSummary: '要求公开全参数压测与长尾延迟分位',
      representativeQuotes: [
        {
          text: 'Need full p99 tail latency curves before calling it a production win.',
          sourceId: 'S2',
          url: 'https://example.com/s2',
        },
      ],
    },
  ],
  sources: [
    {
      id: 'S1',
      platform: 'zhihu',
      region: 'cn',
      title: '本地实测笔记',
      excerpt: '单卡吞吐表现摘要。',
      url: 'https://example.com/s1',
      publishedAt: new Date().toISOString(),
      engagementScore: 84,
      sentiment: 'positive',
    },
    {
      id: 'S2',
      platform: 'hn',
      region: 'en',
      title: 'Latency reproducibility thread',
      excerpt: 'Benchmark methodology discussion.',
      url: 'https://example.com/s2',
      publishedAt: new Date().toISOString(),
      engagementScore: 79,
      sentiment: 'mixed',
    },
  ],
  hasDebate: true,
  hasSwarm: true,
  updatedAt: new Date().toISOString(),
}

type SettingsInspectorProps = {
  section: SettingsSectionId
  settings: SettingsV1
  previewAppearance: Partial<SettingsV1['appearance']> | null
  cluster: TopicCluster | null
  credentials: Record<string, CredentialSummaryView>
  storageBackend: PlatformStorageBackend
  shortcutStatus: { activeAccelerator: string; error?: string }
  probe: LiquidGlassProbe | null
  adapterStatuses?: SourceAdapterStatus[]
  onRefreshProbe: () => void
  onOpenContrast: () => void
}

export function SettingsInspector({
  section,
  settings,
  previewAppearance,
  cluster,
  credentials,
  storageBackend,
  shortcutStatus,
  probe,
  adapterStatuses = [],
  onRefreshProbe,
  onOpenContrast,
}: SettingsInspectorProps) {
  const [forceProof, setForceProof] = useState(false)

  const hasContextualView =
    section === 'byok' ||
    section === 'sources' ||
    section === 'shortcuts' ||
    section === 'diagnostics'
  const showProof = !hasContextualView || forceProof

  const headerTitle = showProof
    ? '版面实时预览'
    : section === 'byok'
      ? '模型配置概览'
      : section === 'sources'
        ? '信源覆盖统计'
        : section === 'shortcuts'
          ? '快捷键状态'
          : '显示性能状态'

  return (
    <RailColumn
      ariaLabel="右侧预览与状态栏"
      header={
        <>
          <div className="gn-ui flex items-center gap-2 font-semibold text-[var(--ink)]">
            <h2>{headerTitle}</h2>
            {previewAppearance && showProof && (
              <span className="gn-meta rounded-full bg-[var(--accent-soft)] px-2 py-0.5 font-medium text-[var(--accent)]">
                预览中
              </span>
            )}
          </div>

          {hasContextualView && (
            <GlassTabs
              aria-label="右栏视图切换"
              size="sm"
              value={forceProof ? 'proof' : 'context'}
              onValueChange={(v) => setForceProof(v === 'proof')}
              options={[
                { value: 'context', label: '当前概览' },
                { value: 'proof', label: '版面预览' },
              ]}
              className="bg-[var(--segment-track)]"
              highlightClassName="bg-[var(--surface)] shadow-[var(--segment-shadow)]"
            />
          )}
        </>
      }
    >
      {showProof ? (
        <BroadsheetProofCard
          settings={settings}
          previewAppearance={previewAppearance}
          liveCluster={cluster}
          onOpenContrast={onOpenContrast}
        />
      ) : section === 'byok' ? (
        <ByokTopologyCard
          settings={settings}
          credentials={credentials}
          storageBackend={storageBackend}
        />
      ) : section === 'sources' ? (
        <SourcesCoverageCard settings={settings} adapterStatuses={adapterStatuses} />
      ) : section === 'shortcuts' ? (
        <ShortcutsOverviewCard
          settings={settings}
          shortcutStatus={shortcutStatus}
          storageBackend={storageBackend}
        />
      ) : (
        <OpticsLoadCard probe={probe} settings={settings} onRefreshProbe={onRefreshProbe} />
      )}
    </RailColumn>
  )
}

function BroadsheetProofCard({
  settings,
  previewAppearance,
  liveCluster,
  onOpenContrast,
}: {
  settings: SettingsV1
  previewAppearance: Partial<SettingsV1['appearance']> | null
  liveCluster: TopicCluster | null
  onOpenContrast: () => void
}) {
  const [sourceMode, setSourceMode] = useState<'live' | 'sample'>('live')
  const effective = { ...settings.appearance, ...previewAppearance }
  const activePaper = getPaperTheme(effective.paperTheme)
  const targetCluster = sourceMode === 'live' && liveCluster ? liveCluster : SAMPLE_CLUSTER
  const theme = getClusterCategoryTheme(targetCluster)
  const metrics = computeRegionMetrics(targetCluster)
  const minFont = computeEffectiveMinFontPx(effective.fontScale)

  return (
    <div className="space-y-4">
      <div className="gn-meta flex items-center justify-end text-[var(--ink-subtle)]">
        <EditorialButton
          variant="secondary"
          size="sm"
          onClick={() => setSourceMode((m) => (m === 'live' ? 'sample' : 'live'))}
          className="text-[var(--accent)]"
        >
          {sourceMode === 'live' ? '切至示例短文' : '用当前议题预览'}
        </EditorialButton>
      </div>

      <div className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--sheet)] p-5 shadow-[var(--shadow-card)]">
        <div className="gn-meta flex items-center justify-between border-b border-[var(--rule)] pb-2 text-[var(--ink-subtle)] tabular-nums">
          <span className="font-semibold text-[var(--accent)]">{theme.label} · 预览</span>
          <span>温差 {targetCluster.temperatureGapScore}/100</span>
        </div>

        <h3
          className="font-editorial mt-3 font-semibold tracking-[-0.02em] text-[var(--ink)]"
          style={{
            fontSize: `max(12px, calc(21px * ${effective.fontScale}))`,
            lineHeight: 1.25,
          }}
        >
          {targetCluster.headline}
        </h3>

        <p
          className="mt-2.5 text-[var(--ink-muted)]"
          style={{
            fontSize: `max(12px, calc(14px * ${effective.fontScale}))`,
            lineHeight: effective.bodyLeading,
            maxWidth: `${effective.measureCh}ch`,
          }}
        >
          {targetCluster.neutralSummary}
        </p>

        <div className="mt-4 border-y border-[var(--rule)] py-3">
          <TemperatureSpectrumBar
            cluster={targetCluster}
            onOpenContrast={onOpenContrast}
            variant="card"
          />
        </div>

        <div className="mt-3 divide-y divide-[var(--rule)]">
          <div className="gn-row-py first:pt-1">
            <div className="gn-meta font-semibold text-[var(--accent)]">
              中文观点 · {formatShare(metrics.cnSharePct)}
            </div>
            <p className="gn-prose mt-1 text-[var(--ink)]">{metrics.leadCnQuote?.text ?? '暂无可追溯的中文代表观点'}</p>
          </div>
          <div className="gn-row-py last:pb-1">
            <div className="gn-meta font-semibold text-[var(--ink-muted)]">
              英文观点 · {formatShare(metrics.enSharePct)}
            </div>
            <p className="font-quote gn-prose mt-1 italic text-[var(--ink)]">
              {metrics.leadEnQuote?.text ?? '暂无可追溯的英文代表观点'}
            </p>
          </div>
        </div>
      </div>

      <div className="gn-panel gn-meta grid grid-cols-2 gap-3 p-3.5 tabular-nums">
        <div>
          <div className="text-[var(--ink-subtle)]">纸面 / 墨色</div>
          <div className="mt-0.5 font-semibold text-[var(--ink)]">
            {activePaper.label} · {activePaper.inkLabel}
          </div>
        </div>
        <div>
          <div className="text-[var(--ink-subtle)]">缩放 / 底线</div>
          <div className="mt-0.5 font-semibold text-[var(--ink)]">
            {Math.round(effective.fontScale * 100)}% · ≥{minFont.toFixed(1)}px
          </div>
        </div>
        <div>
          <div className="text-[var(--ink-subtle)]">行高 / 行宽</div>
          <div className="mt-0.5 font-semibold text-[var(--ink)]">
            {effective.bodyLeading} · {effective.measureCh}ch
          </div>
        </div>
        <div>
          <div className="text-[var(--ink-subtle)]">界面密度</div>
          <div className="mt-0.5 font-semibold text-[var(--ink)]">
            {effective.density === 'compact'
              ? '紧凑'
              : effective.density === 'relaxed'
                ? '舒展'
                : '标准'}
          </div>
        </div>
      </div>
    </div>
  )
}

const SLOT_LABELS: Array<{ key: SlotKey; label: string }> = [
  { key: 'clusterModel', label: '热点归类与温差' },
  { key: 'translateModel', label: '外语新闻翻译' },
  { key: 'fastDebateModel', label: '多方研判' },
  { key: 'swarmAgentModel', label: '趋势推演' },
  { key: 'reportModel', label: '总结与复盘' },
]

function ByokTopologyCard({
  settings,
  credentials,
  storageBackend,
}: {
  settings: SettingsV1
  credentials: Record<string, CredentialSummaryView>
  storageBackend: PlatformStorageBackend
}) {
  const { byok, translation } = settings
  const providerById = new Map(byok.providers.map((p) => [p.id, p]))
  const configuredCount = byok.providers.filter(
    (p) => p.kind === 'ollama' || credentials[p.id]?.configured,
  ).length
  const deeplConfigured = Boolean(credentials.deepl?.configured)

  return (
    <div className="space-y-4">
      <div className="gn-panel space-y-3 p-4">
        <div className="gn-caption flex items-center justify-between">
          <span className="font-semibold text-[var(--ink)]">各环节模型设置</span>
          <span className="rounded-full bg-[var(--pine-soft)] px-2 py-0.5 font-medium text-[var(--pine)] tabular-nums">
            {configuredCount}/{byok.providers.length} 项可用
          </span>
        </div>

        <div className="divide-y divide-[var(--rule)]">
          {SLOT_LABELS.map(({ key, label }) => {
            const slot = byok.slots[key]
            const prov = providerById.get(slot.providerId)
            const hasAuth = prov?.kind === 'ollama' || Boolean(credentials[slot.providerId]?.configured)
            return (
              <div key={key} className="gn-caption py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--ink)]">{label}</span>
                  <span
                    className={cn(
                      'gn-meta inline-flex items-center gap-1 font-medium',
                      hasAuth ? 'text-[var(--pine)]' : 'text-[var(--amber)]',
                    )}
                  >
                    {hasAuth ? <Lock size={12} /> : <KeyRound size={12} />}
                    <span>{prov?.kind === 'ollama' ? '本机免密' : hasAuth ? '密钥已保存' : '待填密钥'}</span>
                  </span>
                </div>
                <div className="gn-meta mt-1 truncate font-mono text-[var(--ink-muted)]">
                  {prov?.name ?? slot.providerId} → {slot.model}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      <div className="gn-panel gn-caption space-y-2 p-4 tabular-nums">
        <div className="flex items-center gap-1.5 font-semibold text-[var(--ink)]">
          <ShieldCheck size={14} className="text-[var(--pine)]" />
          <span>费用与安全保护</span>
        </div>
        <div className="flex justify-between text-[var(--ink-muted)]">
          <span>密钥保存方式</span>
          <span className="font-medium text-[var(--ink)]">
            {storageBackend === 'electron-ipc' ? '系统钥匙串加密' : '仅本次会话'}
          </span>
        </div>
        <div className="flex justify-between text-[var(--ink-muted)]">
          <span>研判默认轮数</span>
          <span className="font-medium text-[var(--ink)]">{byok.debateMaxRounds} 轮</span>
        </div>
        <div className="flex justify-between text-[var(--ink-muted)]">
          <span>当前翻译通道</span>
          <span className="font-medium text-[var(--ink)]">
            {translation.engine === 'free-direct'
              ? '免费直译（免密钥）'
              : translation.engine === 'deepl'
                ? `DeepL (${deeplConfigured ? '已配密钥' : '待填密钥'})`
                : 'AI 精译（大模型）'}
          </span>
        </div>
        <div className="flex justify-between text-[var(--ink-muted)]">
          <span>单次推演 Token 上限</span>
          <span className="font-medium text-[var(--ink)]">
            {byok.swarmTokenBudget.toLocaleString()} tokens
          </span>
        </div>
      </div>
    </div>
  )
}

function SourcesCoverageCard({
  settings,
  adapterStatuses,
}: {
  settings: SettingsV1
  adapterStatuses: SourceAdapterStatus[]
}) {
  const s = settings.sources
  const enabledCnCount = CN_ADAPTER_CATALOG.filter(
    (item) => s.enabledAdapters[item.id] !== false,
  ).length
  const enabledGlobalCount = GLOBAL_ADAPTER_CATALOG.filter(
    (item) => s.enabledAdapters[item.id] ?? item.defaultEnabled,
  ).length
  const enabledPresetRssCount = s.globalRssPresets.filter((item) => item.enabled).length
  const visibleStatuses =
    s.networkMode === 'global'
      ? adapterStatuses
      : adapterStatuses.filter((item) => item.networkTier === 'cn-direct')
  const healthyCount = visibleStatuses.filter(
    (item) =>
      item.enabled &&
      Boolean(item.lastSuccessAt) &&
      !item.lastError &&
      item.consecutiveFailures === 0,
  ).length
  const totalItems = visibleStatuses.reduce((sum, item) => sum + (item.itemCount || 0), 0)

  return (
    <div className="space-y-4">
      <div className="gn-panel space-y-3 p-4 tabular-nums">
        <div className="gn-caption font-semibold text-[var(--ink)]">实时信源覆盖统计</div>
        <div className="grid grid-cols-2 gap-3 border-t border-[var(--rule)] pt-3">
          <div>
            <div className="gn-meta text-[var(--ink-subtle)]">国内 / 海外启用源</div>
            <div className="mt-0.5 text-[20px] font-bold text-[var(--accent)]">
              {enabledCnCount}/{CN_ADAPTER_CATALOG.length} · {enabledGlobalCount}+{enabledPresetRssCount}
            </div>
          </div>
          <div>
            <div className="gn-meta text-[var(--ink-subtle)]">当前健康 / 已入库</div>
            <div className="mt-0.5 text-[20px] font-bold text-[var(--ink)]">
              {healthyCount} · {totalItems}条
            </div>
          </div>
        </div>
        <div className="gn-caption space-y-1.5 border-t border-[var(--rule)] pt-3 text-[var(--ink-muted)]">
          <div className="flex justify-between">
            <span>网络模式</span>
            <span className="font-semibold text-[var(--ink)]">
              {s.networkMode === 'global' ? '全球全源' : '纯国内直连'}
            </span>
          </div>
          <div className="flex justify-between">
            <span>屏蔽词 / 关心词</span>
            <span className="font-semibold text-[var(--ink)]">
              {s.mutedKeywords.length} / {s.boostKeywords.length} 个
            </span>
          </div>
          <div className="flex justify-between">
            <span>自定义 RSS 源</span>
            <span className="font-semibold text-[var(--ink)]">{s.customRssUrls.length} 条</span>
          </div>
          <div className="flex justify-between">
            <span>更新频率</span>
            <span className="font-semibold text-[var(--ink)]">
              {s.refreshIntervalMin === 0 ? '仅手动' : `每 ${s.refreshIntervalMin} 分钟`}
            </span>
          </div>
        </div>
      </div>

      <div className="gn-panel gn-caption space-y-2 p-4 text-[var(--ink-muted)]">
        <div className="flex items-center gap-1.5 font-semibold text-[var(--ink)]">
          <CheckCircle2 size={14} className="text-[var(--pine)]" />
          <span>零密钥隐私说明</span>
        </div>
        <p className="leading-[1.6]">
          全部国内热点与正文抽取均在本机直连完成，外部图片经本地安全代理中转。
        </p>
      </div>
    </div>
  )
}

function ShortcutsOverviewCard({
  settings,
  shortcutStatus,
  storageBackend,
}: {
  settings: SettingsV1
  shortcutStatus: { activeAccelerator: string; error?: string }
  storageBackend: PlatformStorageBackend
}) {
  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)
  const modKey = isMac ? '⌘' : 'Ctrl'
  const activeDisplay = formatAcceleratorForDisplay(
    shortcutStatus.activeAccelerator || settings.shortcuts.globalCapture,
    isMac,
  )

  return (
    <div className="space-y-4">
      <div className="gn-panel space-y-3 p-4 tabular-nums">
        <div className="flex items-center justify-between gap-2">
          <span className="gn-caption flex items-center gap-1.5 font-semibold text-[var(--ink)]">
            <Keyboard size={14} className="text-[var(--accent)]" />
            <span>全局快速导入</span>
          </span>
          <span
            className={cn(
              'gn-meta rounded-full px-2 py-0.5 font-medium',
              shortcutStatus.error
                ? 'bg-[var(--vermilion-soft)] text-[var(--vermilion)]'
                : 'bg-[var(--pine-soft)] text-[var(--pine)]',
            )}
          >
            {!shortcutStatus.activeAccelerator
              ? '仅应用内生效'
              : shortcutStatus.error
                ? '保留原快捷键'
                : storageBackend === 'electron-ipc'
                  ? '系统级已注册'
                  : '页面内生效'}
          </span>
        </div>

        <div className="rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper)] px-3.5 py-2.5">
          <div className="gn-meta text-[var(--ink-subtle)]">
            {shortcutStatus.activeAccelerator ? '当前生效组合键' : '应用内快捷键'}
          </div>
          <div className="mt-1.5">
            <kbd className="gn-kbd">{activeDisplay}</kbd>
          </div>
          {shortcutStatus.error && (
            <p className="gn-meta mt-2 text-[var(--vermilion)]">{shortcutStatus.error}</p>
          )}
        </div>
      </div>

      <div className="gn-panel gn-caption space-y-2 p-4">
        <div className="font-semibold text-[var(--ink)]">常用导航快捷键</div>
        <div className="divide-y divide-[var(--rule)]">
          <div className="flex items-center justify-between py-2 text-[var(--ink-muted)]">
            <span>切换主视图</span>
            <kbd className="gn-kbd tabular-nums">1 – 4</kbd>
          </div>
          <div className="flex items-center justify-between py-2 text-[var(--ink-muted)]">
            <span>打开 / 关闭设置</span>
            <kbd className="gn-kbd tabular-nums">{modKey} + ,</kbd>
          </div>
          <div className="flex items-center justify-between py-2 text-[var(--ink-muted)]">
            <span>折叠左侧导航栏</span>
            <kbd className="gn-kbd tabular-nums">{modKey} + \</kbd>
          </div>
          <div className="flex items-center justify-between py-2 text-[var(--ink-muted)]">
            <span>折叠右侧辅栏</span>
            <kbd className="gn-kbd tabular-nums">{isMac ? '⌘ ⇧ \\' : 'Ctrl + Shift + \\'}</kbd>
          </div>
          <div className="flex items-center justify-between pt-2 text-[var(--ink-muted)]">
            <span>关闭当前浮层</span>
            <kbd className="gn-kbd">Esc</kbd>
          </div>
        </div>
      </div>
    </div>
  )
}

function OpticsLoadCard({
  probe,
  settings,
  onRefreshProbe,
}: {
  probe: LiquidGlassProbe | null
  settings: SettingsV1
  onRefreshProbe: () => void
}) {
  const hosts = probe?.activeHosts ?? 0
  const hostPct = Math.min(100, Math.round((hosts / 8) * 100))

  return (
    <div className="space-y-4">
      <div className="gn-panel space-y-3.5 p-4 tabular-nums">
        <div className="flex items-center justify-between">
          <span className="gn-caption font-semibold text-[var(--ink)]">显示性能状态</span>
          <EditorialButton
            variant="secondary"
            size="sm"
            icon={<RefreshCw size={12} />}
            onClick={onRefreshProbe}
            className="text-[var(--accent)]"
          >
            刷新
          </EditorialButton>
        </div>

        <div>
          <div className="gn-meta flex justify-between text-[var(--ink-muted)]">
            <span>毛玻璃控件数</span>
            <span className="font-semibold text-[var(--ink)]">{hosts} / 8 上限</span>
          </div>
          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[var(--track-well)]">
            <div
              className={cn(
                'h-full rounded-full transition-all',
                hosts > 8 ? 'bg-[var(--vermilion)]' : 'bg-[var(--accent)]',
              )}
              style={{ width: `${hostPct}%` }}
            />
          </div>
        </div>

        <div className="gn-caption divide-y divide-[var(--rule)] border-t border-[var(--rule)]">
          <div className="flex justify-between py-2">
            <span className="text-[var(--ink-muted)]">图形渲染状态</span>
            <span
              className={probe?.webgl2 ? 'font-semibold text-[var(--pine)]' : 'font-semibold text-[var(--amber)]'}
              title={probe?.webgl2 ? 'WebGL2 可由硬件或软件提供，不代表已启用硬件加速' : undefined}
            >
              {!probe ? '检测中…' : probe.webgl2 ? 'WebGL2 可用' : '基础渲染模式'}
            </span>
          </div>
          <div className="flex justify-between py-2">
            <span className="text-[var(--ink-muted)]">交互控件渲染</span>
            <span className="font-semibold text-[var(--ink)]">
              {probe?.controlCanvases ?? 0} 个活跃 · {probe?.avgControlRenderMs ?? 0}ms/帧
            </span>
          </div>
          <div className="flex justify-between py-2">
            <span className="text-[var(--ink-muted)]">后台暂停控件</span>
            <span className="font-semibold text-[var(--ink)]">
              {probe?.backgroundHiddenHosts ?? 0} 个（不占用渲染资源）
            </span>
          </div>
          <div className="flex justify-between py-2">
            <span className="text-[var(--ink-muted)]">动画策略</span>
            <span className="font-semibold text-[var(--ink)]">
              {settings.motion.mode === 'off'
                ? '已减弱'
                : probe?.reducedMotion
                  ? '跟随系统（已减弱）'
                  : '标准动画'}
            </span>
          </div>
        </div>
      </div>

      <p className="gn-meta px-1 leading-[1.6] text-[var(--ink-subtle)]">
        界面仅对关键悬浮控件启用毛玻璃效果，并将同屏数量控制在 8 个以内，以保持滚动与阅读流畅。
      </p>
    </div>
  )
}
