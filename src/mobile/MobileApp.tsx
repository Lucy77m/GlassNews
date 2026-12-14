import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, ClipboardCheck, Newspaper, Plus, Scale, Settings } from 'lucide-react'
import type { TopicCluster } from '@/contracts/glassnews'
import { capsules as initialCapsules, clusters as baseClusters, getDebate } from '@/data/mock'
import { resumeCapsule, snoozeCapsule } from '@/lib/review-queue'
import { cn } from '@/lib/utils'
import { applyCapsuleVerification, type VerificationPayload } from '@/lib/workspace-filters'
import {
  getDueReviewCapsules,
  getEffectiveClusters,
  getTotalUnreadWatchingChanges,
  hydrateWorkspaceStore,
  resetWorkspaceStore,
  updateWorkspace,
  useWorkspace,
} from '@/lib/workspace-store'
import { hydrateTranslationStore } from '@/lib/translation-store'
import { resetAllSettings, useSettings } from '@/settings/store'
import { MobileQuickCaptureSheet } from './components/MobileQuickCaptureSheet'
import {
  capturePredictionToWorkspace,
  captureSourceToWorkspace,
  markTopicChangesRead,
  refreshTopicDemo,
  toggleTopicPinned,
  toggleTopicTracking,
  type CapturePredictionInput,
  type CaptureSourceInput,
} from './lib/mobile-actions'
import { MobileDebateTab } from './views/MobileDebateTab'
import { MobilePulseTab } from './views/MobilePulseTab'
import { MobileReviewTab } from './views/MobileReviewTab'
import { MobileSettingsTab } from './views/MobileSettingsTab'

type MobileTabId = 'pulse' | 'debate' | 'review' | 'settings'

const TAB_ITEMS: Array<{ id: MobileTabId; label: string }> = [
  { id: 'pulse', label: '脉冲' },
  { id: 'debate', label: '辩论' },
  { id: 'review', label: '复盘' },
  { id: 'settings', label: '设置' },
]

const TAB_TITLES: Record<MobileTabId, string> = {
  pulse: '今日脉动',
  debate: '多方研判',
  review: '预测复盘',
  settings: '手机端设置',
}

export default function MobileApp() {
  const { settings, credentials } = useSettings()
  const { workspace } = useWorkspace()

  const [activeTab, setActiveTab] = useState<MobileTabId>('pulse')
  const [selectedClusterId, setSelectedClusterId] = useState(baseClusters[0].id)
  const [captureOpen, setCaptureOpen] = useState(false)
  const [captureMode, setCaptureMode] = useState<'source' | 'prediction'>('source')
  const [toast, setToast] = useState<string | null>(null)

  const showToast = useCallback((message: string) => {
    setToast(message)
  }, [])

  useEffect(() => {
    void hydrateWorkspaceStore(baseClusters, initialCapsules)
    void hydrateTranslationStore()
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 2600)
    return () => window.clearTimeout(timer)
  }, [toast])

  const effectiveClusters = useMemo(
    () => getEffectiveClusters(workspace, baseClusters),
    [workspace],
  )

  const activeCluster = useMemo(
    () =>
      effectiveClusters.find((item) => item.id === selectedClusterId) ??
      effectiveClusters[0] ??
      baseClusters[0],
    [effectiveClusters, selectedClusterId],
  )

  const activeDebate = getDebate(activeCluster.id)
  const totalUnreadWatching = useMemo(
    () => getTotalUnreadWatchingChanges(workspace),
    [workspace],
  )
  const dueReviewCount = useMemo(
    () => getDueReviewCapsules(workspace, settings).length,
    [workspace, settings],
  )

  const openQuickCapture = (mode: 'source' | 'prediction', targetClusterId?: string) => {
    if (targetClusterId) {
      setSelectedClusterId(targetClusterId)
    }
    setCaptureMode(mode)
    setCaptureOpen(true)
  }

  const handleToggleTrack = (topicId: string) => {
    updateWorkspace((current) => toggleTopicTracking(current, topicId))
    const nextWatching = workspace.trackings[topicId]?.status !== 'watching'
    showToast(nextWatching ? '已开始关注该议题' : '已暂停关注')
  }

  const handleTogglePin = (topicId: string) => {
    updateWorkspace((current) => toggleTopicPinned(current, topicId))
    const nextPinned = !(workspace.trackings[topicId]?.pinned ?? false)
    showToast(nextPinned ? '已置顶议题' : '已取消置顶')
  }

  const handleDemoRefresh = (cluster: TopicCluster) => {
    updateWorkspace((current) => refreshTopicDemo(current, cluster))
    showToast('已模拟抓取 1 条新信源并生成变化摘要')
  }

  const handleMarkRead = (topicId: string) => {
    updateWorkspace((current) => markTopicChangesRead(current, topicId))
    showToast('已将本议题变化标为已读')
  }

  const handleCaptureSource = (input: CaptureSourceInput) => {
    let resolvedId = input.clusterId
    updateWorkspace((current) => {
      const next = captureSourceToWorkspace(current, baseClusters, input)
      resolvedId = next.targetClusterId
      return next.workspace
    })
    setSelectedClusterId(resolvedId)
    showToast('已收录素材并生成最新变化')
  }

  const handleCapturePrediction = (input: CapturePredictionInput) => {
    updateWorkspace((current) => capturePredictionToWorkspace(current, input).workspace)
    showToast('已记入预测复盘')
  }

  const handleVerifyCapsule = (id: string, payload: VerificationPayload) => {
    updateWorkspace((current) => ({
      ...current,
      capsules: applyCapsuleVerification(current.capsules, id, payload),
    }))
    showToast('核验结果已更新')
  }

  const handleSnoozeCapsule = (id: string, days: number) => {
    updateWorkspace((current) => ({
      ...current,
      capsules: current.capsules.map((item) =>
        item.id === id ? snoozeCapsule(item, days) : item,
      ),
    }))
    showToast(`已延后 ${days} 天复盘`)
  }

  const handleResumeCapsule = (id: string) => {
    updateWorkspace((current) => ({
      ...current,
      capsules: current.capsules.map((item) => (item.id === id ? resumeCapsule(item) : item)),
    }))
    showToast('已恢复至待验证队列')
  }

  const handleDeleteCapsule = (id: string) => {
    updateWorkspace((current) => ({
      ...current,
      capsules: current.capsules.filter((item) => item.id !== id),
    }))
    showToast('已删除该预测记录')
  }

  const handleResetSettings = async () => {
    await resetAllSettings()
    showToast('已恢复手机默认设置')
  }

  const handleResetWorkspace = async () => {
    await resetWorkspaceStore(baseClusters, initialCapsules)
    setSelectedClusterId(baseClusters[0].id)
    showToast('已重置手机本地研究数据')
  }

  return (
    <div className="gn-mobile-shell">
      <header className="gn-mobile-header px-4 pb-3">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="gn-meta text-[var(--ink-subtle)]">GlassNews · 独立移动端</div>
            <h1 className="font-editorial gn-section-title truncate font-semibold text-[var(--ink)]">
              {TAB_TITLES[activeTab]}
            </h1>
          </div>

          <button
            type="button"
            onClick={() => openQuickCapture('source')}
            className="gn-mobile-touch gn-caption inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 font-medium text-[var(--surface)] shadow-[var(--shadow-card)]"
          >
            <Plus size={15} />
            <span>速记</span>
          </button>
        </div>
      </header>

      <main className="gn-mobile-main mx-auto w-full max-w-lg px-4 pt-4">
        {activeTab === 'pulse' && (
          <MobilePulseTab
            clusters={effectiveClusters}
            workspace={workspace}
            settings={settings}
            selectedClusterId={activeCluster.id}
            dueReviewCount={dueReviewCount}
            onSelectCluster={setSelectedClusterId}
            onOpenDebate={(clusterId) => {
              setSelectedClusterId(clusterId)
              setActiveTab('debate')
            }}
            onOpenReview={() => setActiveTab('review')}
            onQuickCapturePrediction={(clusterId) => openQuickCapture('prediction', clusterId)}
            onToggleTrack={handleToggleTrack}
            onTogglePin={handleTogglePin}
            onDemoRefresh={handleDemoRefresh}
            onMarkRead={handleMarkRead}
            onOpenSettings={() => setActiveTab('settings')}
            onToast={showToast}
          />
        )}

        {activeTab === 'debate' && (
          <MobileDebateTab
            clusters={effectiveClusters}
            activeCluster={activeCluster}
            debate={activeDebate}
            onSelectCluster={setSelectedClusterId}
            onSavePrediction={handleCapturePrediction}
          />
        )}

        {activeTab === 'review' && (
          <MobileReviewTab
            capsules={workspace.capsules}
            onVerify={handleVerifyCapsule}
            onSnooze={handleSnoozeCapsule}
            onResume={handleResumeCapsule}
            onDelete={handleDeleteCapsule}
            onOpenCapturePrediction={() => openQuickCapture('prediction')}
          />
        )}

        {activeTab === 'settings' && (
          <MobileSettingsTab
            settings={settings}
            credentials={credentials}
            onResetSettings={handleResetSettings}
            onResetWorkspace={handleResetWorkspace}
            onToast={showToast}
          />
        )}
      </main>

      <nav aria-label="手机端底部导航" className="gn-mobile-tabbar px-2 pt-1.5">
        <div className="mx-auto grid max-w-lg grid-cols-4 gap-1">
          {TAB_ITEMS.map((tab) => {
            const active = activeTab === tab.id
            const badgeCount =
              tab.id === 'pulse'
                ? totalUnreadWatching
                : tab.id === 'review'
                  ? dueReviewCount
                  : 0
            const Icon =
              tab.id === 'pulse'
                ? Newspaper
                : tab.id === 'debate'
                  ? Scale
                  : tab.id === 'review'
                    ? ClipboardCheck
                    : Settings

            return (
              <button
                key={tab.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  'gn-mobile-touch relative flex flex-col items-center justify-center gap-0.5 rounded-[var(--r-sm)] py-1 transition-colors',
                  active ? 'text-[var(--accent)]' : 'text-[var(--ink-muted)]',
                )}
              >
                <span className="relative inline-flex items-center justify-center">
                  <Icon size={18} />
                  {badgeCount > 0 && (
                    <span className="gn-meta absolute -top-1.5 -right-3.5 min-w-[18px] rounded-full bg-[var(--vermilion)] px-1 text-center leading-[16px] font-semibold text-[var(--surface)] tabular-nums">
                      {badgeCount > 99 ? '99+' : badgeCount}
                    </span>
                  )}
                </span>
                <span className={cn('gn-meta', active ? 'font-semibold' : 'font-medium')}>
                  {tab.label}
                </span>
              </button>
            )
          })}
        </div>
      </nav>

      <MobileQuickCaptureSheet
        open={captureOpen}
        initialMode={captureMode}
        clusters={effectiveClusters}
        defaultClusterId={activeCluster.id}
        onClose={() => setCaptureOpen(false)}
        onSubmitSource={handleCaptureSource}
        onSubmitPrediction={handleCapturePrediction}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="animate-toast-in gn-caption fixed bottom-24 left-1/2 z-50 flex max-w-[90vw] -translate-x-1/2 items-center gap-2 rounded-full border border-[var(--rule-strong)] bg-[var(--sheet)] px-4 py-2 font-medium text-[var(--ink)] shadow-[var(--shadow-popover)]"
        >
          <Check size={14} className="shrink-0 text-[var(--pine)]" />
          <span className="truncate">{toast}</span>
        </div>
      )}
    </div>
  )
}
