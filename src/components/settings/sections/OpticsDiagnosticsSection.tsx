import { useEffect, useRef, useState } from 'react'
import { Copy, Download, ShieldOff, Trash2, Upload } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import {
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
  GlassSlideToConfirm,
} from '@/components/liquid-glass'
import type { LiquidGlassProbe } from '@/lib/liquid-glass-probe'
import { clearTranslationCache, useTranslationState } from '@/lib/translation-store'
import { getPlatformAdapter, type PlatformStorageBackend } from '@/platform'
import { DEFAULT_SETTINGS } from '@/settings/defaults'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import {
  clearAllCredentials,
  exportSettingsJson,
  importSettingsJson,
  resetAllSettings,
  updateSettings,
} from '@/settings/store'
import { SegmentedControl } from '../controls/SegmentedControl'
import { SettingRow } from '../SettingRow'

type OpticsDiagnosticsSectionProps = {
  settings: SettingsV1
  probe: LiquidGlassProbe | null
  storageBackend: PlatformStorageBackend
  credentialCount: number
  onToast: (message: string) => void
}

export function OpticsDiagnosticsSection({
  settings,
  probe,
  storageBackend,
  credentialCount,
  onToast,
}: OpticsDiagnosticsSectionProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [importError, setImportError] = useState<string | null>(null)
  const [confirmClearKeys, setConfirmClearKeys] = useState(false)
  const translationState = useTranslationState()
  const cachedTranslationCount = Object.keys(translationState.cache.entries).length
  const [meta, setMeta] = useState<{
    appVersion: string
    electronVersion: string
    chromeVersion: string
    nodeVersion: string
    platform: string
    safeStorageAvailable: boolean
    settingsFileReady: boolean
  } | null>(null)

  useEffect(() => {
    let active = true
    const desktop = getPlatformAdapter().desktop
    if (desktop?.getDiagnosticsMeta) {
      void desktop.getDiagnosticsMeta().then((res) => {
        if (active) setMeta(res)
      })
    }
    return () => {
      active = false
    }
  }, [])

  const handleExportConfig = () => {
    const json = exportSettingsJson()
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `glassnews-settings-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    URL.revokeObjectURL(url)
    onToast('配置文件已导出（已自动移除所有密钥）')
  }

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return
    setImportError(null)
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error('设置文件不能超过 5 MiB')
      const text = await file.text()
      const res = importSettingsJson(text)
      if (!res.ok) {
        setImportError(res.error)
        return
      }
      onToast('已校验并导入配置')
    } catch {
      setImportError('读取文件失败，当前配置未受影响')
    }
  }

  const handleCopyDiagnostics = async () => {
    const report = {
      app: 'GlassNews',
      version: meta?.appVersion ?? '0.1.0',
      license: 'MIT',
      storageBackend,
      safeStorageAvailable: meta?.safeStorageAvailable ?? false,
      electron: meta?.electronVersion ?? 'browser-preview',
      chrome: meta?.chromeVersion ?? navigator.userAgent,
      platform: meta?.platform ?? navigator.platform,
      liquidGlass: probe ?? 'unavailable',
      typography: {
        fontScale: settings.appearance.fontScale,
        density: settings.appearance.density,
        motion: settings.motion.mode,
      },
    }
    await navigator.clipboard?.writeText(JSON.stringify(report, null, 2))
    onToast('诊断信息已复制到剪贴板')
  }

  return (
    <div className="space-y-7">
      <section aria-label="动画与显示效果">
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
          动画与显示效果
        </h2>

        <SettingRow
          label="减弱界面动画"
          description="关闭位移与缩放过渡，仅保留轻量的颜色和状态反馈。"
          modified={settings.motion.mode !== DEFAULT_SETTINGS.motion.mode}
          onReset={() =>
            updateSettings((prev) => ({
              ...prev,
              motion: { mode: DEFAULT_SETTINGS.motion.mode },
            }))
          }
        >
          <SegmentedControl
            ariaLabel="减弱界面动画"
            value={settings.motion.mode}
            onChange={(mode) =>
              updateSettings((prev) => ({
                ...prev,
                motion: { mode },
              }))
            }
            options={[
              { value: 'system', label: '跟随系统' },
              { value: 'off', label: '强制减弱' },
            ]}
          />
        </SettingRow>
      </section>

      <section aria-label="配置备份与恢复">
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
          配置备份与恢复
        </h2>

        <SettingRow
          label="导出 / 导入配置"
          description="导出时会自动移除所有 API 密钥；导入前会校验文件格式，失败不影响当前配置。"
        >
          <div className="flex flex-col items-end gap-1.5">
            <GlassButtonGroup
              aria-label="配置导入导出操作"
              material="clear"
              size="sm"
              tint={0.55}
            >
              <GlassButtonGroupItem onClick={handleExportConfig}>
                <Download size={13} />
                <span>导出配置</span>
              </GlassButtonGroupItem>
              <GlassButtonGroupSeparator />
              <GlassButtonGroupItem onClick={() => fileInputRef.current?.click()}>
                <Upload size={13} />
                <span>导入配置</span>
              </GlassButtonGroupItem>
            </GlassButtonGroup>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(ev) => {
                void handleImportFile(ev.target.files?.[0])
                ev.target.value = ''
              }}
            />
            {importError && <div className="gn-meta text-[var(--vermilion)]">{importError}</div>}
          </div>
        </SettingRow>
      </section>

      <section aria-label="运行环境与诊断">
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
          运行环境与诊断
        </h2>

        <SettingRow
          label={`GlassNews v${meta?.appVersion ?? '0.1.0'} · MIT 开源协议`}
          description={`存储方式：${
            storageBackend === 'electron-ipc'
              ? `本机配置已启用（${meta?.safeStorageAvailable ? '系统钥匙串加密可用' : '系统钥匙串加密不可用'}）`
              : '浏览器预览存储'
          }`}
        >
          <EditorialButton
            variant="secondary"
            size="sm"
            icon={<Copy size={13} />}
            onClick={() => void handleCopyDiagnostics()}
          >
            复制诊断信息
          </EditorialButton>
        </SettingRow>

        <SettingRow
          label={`本地翻译缓存（当前 ${cachedTranslationCount} 条）`}
          description="已翻译的外文新闻条目缓存在本机，二次查看零消耗；清空后不影响已保存密钥与议题数据。"
        >
          <EditorialButton
            variant="secondary"
            size="sm"
            disabled={cachedTranslationCount === 0}
            icon={<Trash2 size={13} />}
            onClick={() => {
              void clearTranslationCache().then(() => {
                onToast('已清空本地翻译缓存')
              })
            }}
          >
            清空翻译缓存
          </EditorialButton>
        </SettingRow>
      </section>

      <section aria-label="危险操作与重置">
        <h2 className="gn-caption border-b border-[var(--vermilion-border)] pb-1.5 font-semibold text-[var(--vermilion)]">
          重置与密钥清理
        </h2>

        <div>
          <SettingRow
            label="清除所有已保存密钥"
            description={`当前已保存 ${credentialCount} 组密钥。此操作仅清空本地密钥存储，不影响排版与信源设置。`}
          >
            {!confirmClearKeys ? (
              <EditorialButton
                variant="danger"
                size="sm"
                disabled={credentialCount === 0}
                icon={<ShieldOff size={13} />}
                onClick={() => setConfirmClearKeys(true)}
              >
                清除所有密钥
              </EditorialButton>
            ) : (
              <div className="flex items-center gap-2">
                <EditorialButton
                  variant="danger"
                  size="sm"
                  onClick={() => {
                    void clearAllCredentials()
                    setConfirmClearKeys(false)
                    onToast('已清除所有已保存密钥')
                  }}
                >
                  确认永久清除
                </EditorialButton>
                <EditorialButton
                  variant="secondary"
                  size="sm"
                  onClick={() => setConfirmClearKeys(false)}
                >
                  取消
                </EditorialButton>
              </div>
            )}
          </SettingRow>

          <SettingRow
            label="恢复全部默认设置"
            description="将全部外观、阅读、导出、模型配置、信源与快捷键还原为出厂默认（保留本地已保存密钥）。"
          >
            <div className="w-[270px] max-w-full">
              <GlassSlideToConfirm
                size="sm"
                fillClassName="bg-[var(--vermilion)] text-[var(--surface)]"
                pendingLabel="还原中…"
                successLabel="已恢复默认"
                resetAfter={1200}
                onConfirm={async () => {
                  await resetAllSettings()
                  onToast('已恢复全部默认设置（本地密钥已保留）')
                }}
              >
                滑动确认 · 恢复全部默认设置
              </GlassSlideToConfirm>
            </div>
          </SettingRow>
        </div>
      </section>
    </div>
  )
}
