import { welcomeProgress } from '@/lib/welcome-progress'
import { useState, useSyncExternalStore } from 'react'
import type { NetworkMode } from '@/contracts/glassnews'
import type { SourcePackId } from '@/contracts/desktop-source-packs'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { showToast } from '@/lib/toast-store'
import { EditorialButton } from '@/components/common/EditorialButton'
import { useI18n } from '@/i18n/useI18n'
import { cn } from '@/lib/utils'

type SetupPresetId = 'cn-daily' | 'global-tech' | 'creator'

const PRESET_PACKS: Record<Exclude<SetupPresetId, 'cn-daily'>, SourcePackId[]> = {
  'global-tech': ['ai-research', 'global-tech-engineering'],
  creator: ['ai-research', 'cn-tech-indie', 'cn-culture-community'],
}

type QuickSetupStripProps = {
  settings: SettingsV1
  /** 切换网络模式时优先复用工作区的统一入口（触发重新同步与提示）。 */
  onSwitchNetworkMode?: (mode: NetworkMode) => void
  /** 设置页里常驻，不受首页收起状态影响，也没有跳过和不再显示。 */
  embedded?: boolean
}

/**
 * 首页顶部零玻璃轻量「场景快配条」：首次冷启动绝不弹居中/全屏模态；
 * 任何网络模式切换都必须由用户在条内显式确认，严禁静默修改。
 */
export function QuickSetupStrip({ settings, onSwitchNetworkMode, embedded = false }: QuickSetupStripProps) {
  const { t } = useI18n()
  const welcomeState = useSyncExternalStore(welcomeProgress.subscribe, welcomeProgress.snapshot, welcomeProgress.snapshot)
  const [pendingConfirm, setPendingConfirm] = useState<SetupPresetId | null>(null)

  if (!embedded && (welcomeState === 'collapsed' || (settings.reading.onboardingDismissed && welcomeState !== 'opened'))) return null

  const dismissForever = () => {
    welcomeProgress.skip()
    updateSettings((prev) => ({
      ...prev,
      reading: { ...prev.reading, onboardingDismissed: true },
    }))
  }

  const applyPreset = (preset: SetupPresetId) => {
    welcomeProgress.skip()
    setPendingConfirm(null)
    if (preset === 'creator') {
      updateSettings((prev) => ({
        ...prev,
        reading: { ...prev.reading, onboardingDismissed: true },
        sources: {
          ...prev.sources,
          enabledSourcePacks: {
            ...(prev.sources.enabledSourcePacks ?? {}),
            ...Object.fromEntries(PRESET_PACKS.creator.map((id) => [id, true])),
          },
        },
      }))
      showToast(t('r23.setup.creatorApplied'), 'success')
      return
    }
    const nextMode: NetworkMode = preset === 'global-tech' ? 'global' : 'cn-direct'
    const currentMode = settings.sources.networkMode
    if (nextMode !== currentMode && onSwitchNetworkMode) {
      onSwitchNetworkMode(nextMode)
    }
    updateSettings((prev) => ({
      ...prev,
      reading: { ...prev.reading, onboardingDismissed: true },
      sources: {
        ...prev.sources,
        ...(onSwitchNetworkMode ? {} : { networkMode: nextMode }),
        enabledSourcePacks:
          preset === 'global-tech'
            ? {
                ...(prev.sources.enabledSourcePacks ?? {}),
                ...Object.fromEntries(PRESET_PACKS['global-tech'].map((id) => [id, true])),
              }
            : {},
      },
    }))
    showToast(
      preset === 'global-tech'
        ? t('r23.setup.globalApplied')
        : t('r23.setup.cnApplied'), 'success',
    )
  }

  const requestPreset = (preset: SetupPresetId) => {
    if (preset === 'creator') {
      applyPreset('creator')
      return
    }
    if (preset === 'global-tech') {
      setPendingConfirm('global-tech')
      return
    }
    const mode = settings.sources.networkMode
    const hasEnabledPacks = Object.values(settings.sources.enabledSourcePacks ?? {}).some(Boolean)
    if (mode === 'cn-direct' && !hasEnabledPacks) {
      applyPreset('cn-daily')
      return
    }
    setPendingConfirm('cn-daily')
  }

  const confirmMessage =
    pendingConfirm === 'global-tech'
      ? t('r23.setup.confirmSwitchToGlobal')
      : pendingConfirm === 'cn-daily'
        ? t('r23.setup.confirmSwitchToCn')
        : ''

  return (
    <section
      aria-label={t('r23.setup.title')}
      {...(embedded ? { 'data-scene-presets': '' } : { 'data-quick-setup-strip': '' })}
      className={cn('flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-[var(--rule)] py-2', !embedded && 'bg-[var(--surface-tint)] px-4')}
    >
      {pendingConfirm ? (
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2" role="status">
          <span className="gn-caption min-w-0 text-[var(--ink)]">{confirmMessage}</span>
          <EditorialButton variant="primary" size="sm" onClick={() => applyPreset(pendingConfirm)}>
            {t('r23.setup.confirm')}
          </EditorialButton>
          <EditorialButton variant="ghost" size="sm" onClick={() => setPendingConfirm(null)}>
            {t('r23.setup.cancel')}
          </EditorialButton>
        </div>
      ) : (
        <>
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="gn-caption shrink-0 font-semibold text-[var(--ink)]">{t('r23.setup.title')}</span>
            <span className="gn-meta min-w-0 text-[var(--ink-subtle)]">{t('r23.setup.description')}</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <EditorialButton
              variant="secondary"
              size="sm"
              title={t('r23.setup.cnDailyDesc')}
              onClick={() => requestPreset('cn-daily')}
            >
              {t('r23.setup.cnDaily')}
            </EditorialButton>
            <EditorialButton
              variant="secondary"
              size="sm"
              title={t('r23.setup.globalTechAiDesc')}
              onClick={() => requestPreset('global-tech')}
            >
              {t('r23.setup.globalTechAi')}
            </EditorialButton>
            <EditorialButton
              variant="secondary"
              size="sm"
              title={t('r23.setup.creatorDesc')}
              onClick={() => requestPreset('creator')}
            >
              {t('r23.setup.creator')}
            </EditorialButton>
            {!embedded && <>
              <EditorialButton variant="ghost" size="sm" onClick={welcomeProgress.skip}>
                {t('r23.setup.skip')}
              </EditorialButton>
              <EditorialButton variant="ghost" size="sm" onClick={dismissForever}>
                {t('r23.setup.dismiss')}
              </EditorialButton>
            </>}
          </div>
        </>
      )}
    </section>
  )
}
