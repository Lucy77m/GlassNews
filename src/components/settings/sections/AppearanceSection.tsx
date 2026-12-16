import { cn } from '@/lib/utils'
import { applyPreviewAppearance, applySettingsToDocument, resolveEffectivePaperTheme } from '@/settings/apply'
import { DEFAULT_SETTINGS, detectActivePreset } from '@/settings/defaults'
import { READING_PRESETS, type DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { getPaperTheme } from '@/styles/palette'
import { EditorialButton } from '@/components/common/EditorialButton'
import { useI18n } from '@/i18n/useI18n'
import type { I18nKey } from '@/i18n'
import type { LanguagePreference } from '@/i18n/types'
import { FontScaleRuler } from '../controls/FontScaleRuler'
import { EditorialToggle } from '../controls/EditorialToggle'
import { PaperSwatchBook } from '../controls/PaperSwatchBook'
import { SegmentedControl } from '../controls/SegmentedControl'
import { SettingRow } from '../SettingRow'

type AppearanceSectionProps = {
  settings: SettingsV1
  onPreviewChange: (override: Partial<SettingsV1['appearance']> | null) => void
}

const LANGUAGE_PREFS: LanguagePreference[] = ['system', 'zh-CN', 'en-US', 'ja-JP', 'ko-KR']

export function AppearanceSection({ settings, onPreviewChange }: AppearanceSectionProps) {
  const { t } = useI18n()
  const a = settings.appearance
  const d = DEFAULT_SETTINGS.appearance
  const activePreset = detectActivePreset(a)

  const patchAppearance = (patch: Partial<SettingsV1['appearance']>) => {
    onPreviewChange(null)
    updateSettings((prev) => ({
      ...prev,
      appearance: {
        ...prev.appearance,
        ...patch,
      },
    }))
  }

  const startPreview = (patch: Partial<SettingsV1['appearance']>) => {
    applyPreviewAppearance(settings, patch)
    onPreviewChange(patch)
  }

  const stopPreview = () => {
    applySettingsToDocument(settings)
    onPreviewChange(null)
  }

  const effectivePaperTheme = resolveEffectivePaperTheme(settings)
  const activePaper = getPaperTheme(effectivePaperTheme)

  return (
    <div className="space-y-6">
      <section aria-label="纸面与墨色">
        <div className="flex items-baseline justify-between gap-3 border-b border-[var(--rule-strong)] pb-2">
          <div>
            <h2 className="gn-caption font-semibold text-[var(--ink)]">纸面与墨色</h2>
            <p className="gn-meta mt-0.5 text-[var(--ink-subtle)]">
              按住纸样卡片可预览全站与导出底色，点击直接应用
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <span className="gn-meta font-medium text-[var(--accent)]">
              当前：{activePaper.label} · {activePaper.inkLabel}
            </span>
            {a.paperTheme !== d.paperTheme && (
              <EditorialButton
                variant="ghost"
                size="sm"
                onClick={() => patchAppearance({ paperTheme: d.paperTheme })}
              >
                恢复默认
              </EditorialButton>
            )}
          </div>
        </div>

        <PaperSwatchBook
          value={effectivePaperTheme}
          onChange={(paperTheme) =>
            patchAppearance({
              paperTheme,
              ...(paperTheme !== 'charcoal-ink' ? { preferredLightTheme: paperTheme } : {}),
              ...(a.followSystemDark ? { followSystemDark: false } : {}),
            })
          }
          onPreviewStart={(paperTheme) => startPreview({ paperTheme, ...(a.followSystemDark ? { followSystemDark: false } : {}) })}
          onPreviewEnd={stopPreview}
        />
        <div className="mt-3 rounded-[var(--r-md)] border border-[var(--rule)] px-3">
          <SettingRow
            label="跟随系统深浅色自动切换"
            description="默认关闭。开启后系统暗色时使用「暖炭黑墨」夜间纸面，系统亮色时回到所选亮色纸面；始终无纯黑、无霓虹。"
            modified={a.followSystemDark === true}
            onReset={() => patchAppearance({ followSystemDark: false })}
          >
            <EditorialToggle
              checked={a.followSystemDark === true}
              ariaLabel="跟随系统深浅色自动切换"
              onChange={(checked) => {
                const preferredLightTheme =
                  a.paperTheme === 'charcoal-ink' ? (a.preferredLightTheme ?? 'studio-white') : a.paperTheme
                patchAppearance({
                  followSystemDark: checked,
                  preferredLightTheme,
                  paperTheme: a.paperTheme === 'charcoal-ink' ? 'studio-white' : a.paperTheme,
                })
              }}
            />
          </SettingRow>
        </div>
      </section>

      <section aria-label="排版预设">
        <div className="flex items-baseline justify-between gap-3 border-b border-[var(--rule-strong)] pb-2">
          <div>
            <h2 className="gn-caption font-semibold text-[var(--ink)]">排版预设</h2>
            <p className="gn-meta mt-0.5 text-[var(--ink-subtle)]">
              按住可预览效果，点击直接应用
            </p>
          </div>
          {activePreset && (
            <span className="gn-meta font-medium text-[var(--accent)]">
              当前：{READING_PRESETS.find((p) => p.id === activePreset)?.label}
            </span>
          )}
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2.5">
          {READING_PRESETS.map((preset) => {
            const active = activePreset === preset.id
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={active}
                onClick={() => patchAppearance(preset.patch)}
                onPointerDown={() => {
                  if (!active) startPreview(preset.patch)
                }}
                onPointerUp={stopPreview}
                onPointerLeave={stopPreview}
                onPointerCancel={stopPreview}
                className={cn(
                  'relative cursor-pointer rounded-[var(--r-md)] border px-3.5 py-2.5 text-left transition-[background-color,border-color,box-shadow,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.99]',
                  active
                    ? 'border-[var(--accent)] bg-[var(--surface)] text-[var(--ink)] shadow-[var(--segment-shadow)] ring-1 ring-[var(--accent-border)]'
                    : 'border-[var(--rule)] bg-[var(--surface)]/75 text-[var(--ink-muted)] hover:border-[var(--rule-strong)] hover:bg-[var(--surface)] hover:text-[var(--ink)]',
                )}
              >
                <div className="gn-caption flex items-center justify-between gap-2 font-semibold">
                  <span>{preset.label}</span>
                  {active && <span aria-hidden className="size-2 rounded-full bg-[var(--accent)]" />}
                </div>
                <div className="gn-meta mt-0.5 text-[var(--ink-subtle)]">{preset.subtitle}</div>
              </button>
            )
          })}
        </div>
      </section>

      <section aria-label="字体与排版刻度">
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
          字体与排版尺度
        </h2>

        <div>
          <SettingRow
            label="正文字体"
            description="仅使用本机字体，不依赖外部网络加载；中英文混排基线对齐。"
            modified={a.sansFont !== d.sansFont}
            onReset={() => patchAppearance({ sansFont: d.sansFont })}
          >
            <SegmentedControl
              ariaLabel="正文字体"
              value={a.sansFont}
              onChange={(sansFont) => patchAppearance({ sansFont })}
              onPreviewStart={(sansFont) => startPreview({ sansFont })}
              onPreviewEnd={stopPreview}
              options={[
                { value: 'inter', label: 'Inter + 中文' },
                { value: 'system-sans', label: '系统无衬线' },
              ]}
            />
          </SettingRow>

          <SettingRow
            label="标题字体"
            description="用于焦点议题主标题与板块刊头；英文原声引述保留衬线混排。"
            modified={a.serifFont !== d.serifFont}
            onReset={() => patchAppearance({ serifFont: d.serifFont })}
          >
            <SegmentedControl
              ariaLabel="标题字体"
              value={a.serifFont}
              onChange={(serifFont) => patchAppearance({ serifFont })}
              onPreviewStart={(serifFont) => startPreview({ serifFont })}
              onPreviewEnd={stopPreview}
              options={[
                { value: 'same-as-sans', label: '瑞士无衬线' },
                { value: 'newsreader', label: 'Newsreader 混排' },
                { value: 'system-serif', label: '系统衬线' },
              ]}
            />
          </SettingRow>

          <SettingRow
            label="界面字号缩放"
            description="等比例调整界面文字大小，最小不低于 12px。"
            modified={a.fontScale !== d.fontScale}
            onReset={() => patchAppearance({ fontScale: d.fontScale })}
          >
            <FontScaleRuler
              value={a.fontScale}
              onChange={(fontScale) => patchAppearance({ fontScale })}
              onPreviewStart={(fontScale) => startPreview({ fontScale })}
              onPreviewEnd={stopPreview}
            />
          </SettingRow>

          <SettingRow
            label="正文行高"
            description="调节正文与讨论内容的行间距。"
            modified={a.bodyLeading !== d.bodyLeading}
            onReset={() => patchAppearance({ bodyLeading: d.bodyLeading })}
          >
            <SegmentedControl
              ariaLabel="正文行高"
              value={a.bodyLeading}
              onChange={(bodyLeading) => patchAppearance({ bodyLeading })}
              onPreviewStart={(bodyLeading) => startPreview({ bodyLeading })}
              onPreviewEnd={stopPreview}
              options={[
                { value: 1.6, label: '1.6' },
                { value: 1.7, label: '1.7 标准' },
                { value: 1.85, label: '1.85 舒展' },
              ]}
            />
          </SettingRow>

          <SettingRow
            label="阅读栏最大行宽"
            description="限制正文单行字符数，减少长文阅读疲劳。"
            modified={a.measureCh !== d.measureCh}
            onReset={() => patchAppearance({ measureCh: d.measureCh })}
          >
            <SegmentedControl
              ariaLabel="阅读栏最大行宽"
              value={a.measureCh}
              onChange={(measureCh) => patchAppearance({ measureCh })}
              onPreviewStart={(measureCh) => startPreview({ measureCh })}
              onPreviewEnd={stopPreview}
              options={[
                { value: 60, label: '60ch 窄版' },
                { value: 66, label: '66ch 标准' },
                { value: 72, label: '72ch 宽版' },
              ]}
            />
          </SettingRow>
        </div>
      </section>

      <section aria-label="密度与启动行为">
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
          密度与启动行为
        </h2>

        <div>
          <SettingRow
            label={t('appearance.language')}
            description={t('appearance.languageDesc')}
            modified={(a.language ?? 'system') !== (d.language ?? 'system')}
            onReset={() => patchAppearance({ language: d.language ?? 'system' })}
          >
            <select
              aria-label={t('appearance.languageAria')}
              className="gn-select h-8 rounded border border-[var(--rule)] bg-[var(--sheet)] px-2 text-[13px]"
              value={a.language ?? 'system'}
              onChange={(event) => patchAppearance({ language: event.target.value as LanguagePreference })}
            >
              {LANGUAGE_PREFS.map((pref) => (
                <option key={pref} value={pref}>{t(`language.${pref}` as I18nKey)}</option>
              ))}
            </select>
          </SettingRow>
          <SettingRow
            label="条目密度"
            description="仅调整列表与段落间距，保持整体布局比例不变。"
            modified={a.density !== d.density}
            onReset={() => patchAppearance({ density: d.density })}
          >
            <SegmentedControl
              ariaLabel="条目密度"
              value={a.density}
              onChange={(density) => patchAppearance({ density })}
              onPreviewStart={(density) => startPreview({ density })}
              onPreviewEnd={stopPreview}
              options={[
                { value: 'compact', label: '紧凑' },
                { value: 'standard', label: '标准' },
                { value: 'relaxed', label: '舒展' },
              ]}
            />
          </SettingRow>

          <SettingRow
            label="左侧导航栏默认状态"
            description="决定下次打开应用时左侧导航栏默认展开、收起或延续上次状态。"
            modified={a.sidebarDefault !== d.sidebarDefault}
            onReset={() => patchAppearance({ sidebarDefault: d.sidebarDefault })}
          >
            <SegmentedControl
              ariaLabel="左侧导航栏默认状态"
              value={a.sidebarDefault}
              onChange={(sidebarDefault) => patchAppearance({ sidebarDefault })}
              options={[
                { value: 'expanded', label: '展开' },
                { value: 'collapsed', label: '收起' },
                { value: 'remember', label: '记住上次' },
              ]}
            />
          </SettingRow>

          <SettingRow
            label="右侧辅栏默认状态"
            description="决定下次打开应用时工作台右侧辅栏默认展开、收起或延续上次状态。"
            modified={a.rightRailDefault !== d.rightRailDefault}
            onReset={() => patchAppearance({ rightRailDefault: d.rightRailDefault })}
          >
            <SegmentedControl
              ariaLabel="右侧辅栏默认状态"
              value={a.rightRailDefault}
              onChange={(rightRailDefault) => patchAppearance({ rightRailDefault })}
              options={[
                { value: 'expanded', label: '展开' },
                { value: 'collapsed', label: '收起' },
                { value: 'remember', label: '记住上次' },
              ]}
            />
          </SettingRow>

          <SettingRow
            label="启动默认视图"
            description="每次打开应用时默认进入「实时热点」或恢复上次离开时的视图。"
            modified={a.startupView !== d.startupView}
            onReset={() => patchAppearance({ startupView: d.startupView })}
          >
            <SegmentedControl
              ariaLabel="启动默认视图"
              value={a.startupView}
              onChange={(startupView) => patchAppearance({ startupView })}
              options={[
                { value: 'realtime', label: '实时热点' },
                { value: 'last', label: '记住上次' },
              ]}
            />
          </SettingRow>
        </div>
      </section>
    </div>
  )
}
