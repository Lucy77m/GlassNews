import { useEffect, useState } from 'react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type {
  TranslationDisplayMode,
  TranslationEngineKind,
  TranslationStyle,
  TranslationTargetLang,
} from '@/contracts/translation'
import { formatDateZh } from '@/lib/format'
import { isReminderMuted } from '@/lib/review-queue'
import { TRANSLATION_TARGET_LANG_OPTIONS } from '@/lib/translation-lang'
import { setSessionDisplayMode } from '@/lib/translation-store'
import { CATEGORY_LABELS, CATEGORY_ORDER } from '@/lib/workspace-filters'
import { getPlatformAdapter } from '@/platform'
import { DEFAULT_SETTINGS, formatExportFilename } from '@/settings/defaults'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { EditorialToggle } from '../controls/EditorialToggle'
import { SegmentedControl } from '../controls/SegmentedControl'
import { SettingRow } from '../SettingRow'

const TEMPLATE_TOKENS = ['{id}', '{date}', '{domain}', '{format}']

export function ReadingExportSection({ settings }: { settings: SettingsV1 }) {
  const r = settings.reading
  const dr = DEFAULT_SETTINGS.reading
  const tr = settings.translation
  const dtr = DEFAULT_SETTINGS.translation
  const e = settings.export
  const de = DEFAULT_SETTINGS.export
  const v = settings.vault
  const dv = DEFAULT_SETTINGS.vault
  const [glossaryDraft, setGlossaryDraft] = useState(tr.customGlossary)
  const [filenameDraft, setFilenameDraft] = useState(e.filenameTemplate)
  const [articlesDirDraft, setArticlesDirDraft] = useState(v.articlesDir)
  const [briefingsDirDraft, setBriefingsDirDraft] = useState(v.briefingsDir)
  const [topicsDirDraft, setTopicsDirDraft] = useState(v.topicsDir)
  const [pickingVault, setPickingVault] = useState(false)
  const [vaultFeedback, setVaultFeedback] = useState<string | null>(null)
  useEffect(() => setGlossaryDraft(tr.customGlossary), [tr.customGlossary])
  useEffect(() => setFilenameDraft(e.filenameTemplate), [e.filenameTemplate])
  useEffect(() => setArticlesDirDraft(v.articlesDir), [v.articlesDir])
  useEffect(() => setBriefingsDirDraft(v.briefingsDir), [v.briefingsDir])
  useEffect(() => setTopicsDirDraft(v.topicsDir), [v.topicsDir])
  const rem = settings.reminders
  const drem = DEFAULT_SETTINGS.reminders
  const b = settings.briefing
  const db = DEFAULT_SETTINGS.briefing
  const isMuted = isReminderMuted(rem.mutedUntil)
  const readerWebApi = getPlatformAdapter().desktop?.readerWeb
  const [clearingWebSession, setClearingWebSession] = useState(false)
  const [webSessionStatus, setWebSessionStatus] = useState<string | null>(null)

  const handleClearWebSession = async () => {
    if (!readerWebApi || clearingWebSession) return
    setClearingWebSession(true)
    setWebSessionStatus(null)
    try {
      const ok = await readerWebApi.clearSession()
      setWebSessionStatus(ok ? '已清除内嵌网页登录态与缓存。' : '未能清除缓存，请重试。')
    } finally {
      setClearingWebSession(false)
    }
  }

  const patchReading = (patch: Partial<SettingsV1['reading']>) => {
    updateSettings((prev) => ({
      ...prev,
      reading: { ...prev.reading, ...patch },
    }))
  }

  const patchTranslation = (patch: Partial<SettingsV1['translation']>) => {
    updateSettings((prev) => ({
      ...prev,
      translation: { ...prev.translation, ...patch },
    }))
  }

  const patchExport = (patch: Partial<SettingsV1['export']>) => {
    updateSettings((prev) => ({
      ...prev,
      export: { ...prev.export, ...patch },
    }))
  }

  const patchVault = (patch: Partial<SettingsV1['vault']>) => {
    updateSettings((prev) => ({
      ...prev,
      vault: { ...prev.vault, ...patch },
    }))
  }

  const handlePickVaultDirectory = async () => {
    if (pickingVault) return
    setPickingVault(true)
    setVaultFeedback(null)
    try {
      const res = await getPlatformAdapter().vault.pickDirectory()
      if (res.ok && res.directory) {
        patchVault({ directory: res.directory })
        setVaultFeedback(`已绑定本地笔记库目录：${res.directory}`)
      } else if (!res.canceled && res.error) {
        setVaultFeedback(res.error)
      }
    } finally {
      setPickingVault(false)
    }
  }

  const patchReminders = (patch: Partial<SettingsV1['reminders']>) => {
    updateSettings((prev) => ({
      ...prev,
      reminders: { ...prev.reminders, ...patch },
    }))
  }

  const patchBriefing = (patch: Partial<SettingsV1['briefing']>) => {
    updateSettings((prev) => ({
      ...prev,
      briefing: { ...prev.briefing, ...patch },
    }))
  }

  const filenamePreview = formatExportFilename(filenameDraft, {
    id: 'cluster-ai-compute',
    domain: 'ai',
    ext: e.defaultFormat === 'markdown' ? 'md' : 'png',
  })

  return (
    <div className="space-y-7">
      <section aria-label="阅读与视图默认">
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
          阅读与视图默认值
        </h2>

        <div>
          <SettingRow
            label="实时热点默认视角"
            description="进入多源对照专题时默认展开的对比标签。"
            modified={r.defaultLens !== dr.defaultLens}
            onReset={() => patchReading({ defaultLens: dr.defaultLens })}
          >
            <SegmentedControl
              ariaLabel="实时热点默认视角"
              compact
              value={r.defaultLens}
              onChange={(defaultLens) => patchReading({ defaultLens })}
              options={[
                { value: 'dual', label: '双语对照' },
                { value: 'cn', label: '中文观点' },
                { value: 'en', label: '英文观点' },
                { value: 'facts', label: '信源原文' },
              ]}
            />
          </SettingRow>

          <SettingRow
            label="热点列表默认排序"
            description="右侧热点列表的默认排序方式。"
            modified={r.liveWireSort !== dr.liveWireSort}
            onReset={() => patchReading({ liveWireSort: dr.liveWireSort })}
          >
            <SegmentedControl
              ariaLabel="热点列表默认排序"
              value={r.liveWireSort}
              onChange={(liveWireSort) => patchReading({ liveWireSort })}
              options={[
                { value: 'heat', label: '按热度' },
                { value: 'latest', label: '按最新' },
                { value: 'gap', label: '按温差' },
              ]}
            />
          </SettingRow>

          <SettingRow
            label="默认内容分类"
            description="启动时预选的内容分类标签，可在左侧栏随时切换。"
            modified={r.defaultDomain !== dr.defaultDomain}
            onReset={() => patchReading({ defaultDomain: dr.defaultDomain })}
          >
            <select
              aria-label="默认内容分类"
              value={r.defaultDomain}
              onChange={(ev) =>
                patchReading({
                  defaultDomain: ev.target.value as SettingsV1['reading']['defaultDomain'],
                })
              }
              className="gn-input gn-caption h-9 min-w-[180px] cursor-pointer font-medium"
            >
              {CATEGORY_ORDER.map((cat) => (
                <option key={cat} value={cat}>
                  {CATEGORY_LABELS[cat]}
                </option>
              ))}
              <option value="last">记住上次分类</option>
            </select>
          </SettingRow>

          <SettingRow
            label="趋势推演时间步长"
            description="控制趋势推演时间轴滑块步进与自动播放的时间跨度；推演锚点仍由所选深度决定。"
            modified={r.swarmStepHour !== dr.swarmStepHour}
            onReset={() => patchReading({ swarmStepHour: dr.swarmStepHour })}
          >
            <SegmentedControl
              ariaLabel="趋势推演时间步长"
              value={r.swarmStepHour}
              onChange={(swarmStepHour) => patchReading({ swarmStepHour })}
              options={[
                { value: 6, label: '6 小时精调' },
                { value: 12, label: '12 小时快进' },
              ]}
            />
          </SettingRow>

          <SettingRow
            label="正文提取失败或视频站自动切换至原貌网页"
            description="开启后遇到 B站/抖音 或正文结构过短的页面时自动在独立沙箱视图加载原貌网页；关闭时先展示纯净摘要与关联报道。"
            modified={r.autoWebViewOnFallback !== dr.autoWebViewOnFallback}
            onReset={() => patchReading({ autoWebViewOnFallback: dr.autoWebViewOnFallback })}
          >
            <EditorialToggle
              ariaLabel="正文提取失败或视频站自动切换至原貌网页"
              checked={r.autoWebViewOnFallback}
              onChange={(autoWebViewOnFallback) => patchReading({ autoWebViewOnFallback })}
            />
          </SettingRow>

          {readerWebApi && (
            <SettingRow
              label="内嵌网页登录态与缓存（persist:reader-web）"
              description="独立沙箱分区保存你在原貌网页模式中的站点 Cookie 与缓存，绝不与后台采集共用。"
            >
              <div className="space-y-1.5">
                <EditorialButton
                  variant="secondary"
                  size="sm"
                  disabled={clearingWebSession}
                  onClick={() => void handleClearWebSession()}
                >
                  {clearingWebSession ? '清理中…' : '清除内嵌网页缓存与登录态'}
                </EditorialButton>
                {webSessionStatus && (
                  <div className="gn-meta text-[var(--pine)]">{webSessionStatus}</div>
                )}
              </div>
            </SettingRow>
          )}
        </div>
      </section>

      <section aria-label="外语新闻翻译">
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
          外语新闻翻译
        </h2>

        <div>
          <SettingRow
            label="默认翻译引擎"
            description="免费直译零配置开箱可用；AI 精译与 DeepL 需在「模型配置」填写对应服务或本机 Ollama。"
            modified={tr.engine !== dtr.engine}
            onReset={() => patchTranslation({ engine: dtr.engine })}
          >
            <SegmentedControl<TranslationEngineKind>
              ariaLabel="默认翻译引擎"
              compact
              value={tr.engine}
              onChange={(engine) => patchTranslation({ engine })}
              options={[
                { value: 'free-direct', label: '免费直译（免密钥）' },
                { value: 'byok-llm', label: 'AI 精译' },
                { value: 'deepl', label: 'DeepL 官方' },
              ]}
            />
          </SettingRow>

          <SettingRow
            label="默认译文展示方式"
            description="控制阅读区外文引述与信源的默认排版形态，也可在阅读时随时切换。"
            modified={tr.displayMode !== dtr.displayMode}
            onReset={() => {
              patchTranslation({ displayMode: dtr.displayMode })
              setSessionDisplayMode(dtr.displayMode)
            }}
          >
            <SegmentedControl<TranslationDisplayMode>
              ariaLabel="默认译文展示方式"
              compact
              value={tr.displayMode}
              onChange={(displayMode) => {
                patchTranslation({ displayMode })
                setSessionDisplayMode(displayMode)
              }}
              options={[
                { value: 'bilingual', label: '双语对照' },
                { value: 'translated', label: '仅看译文' },
                { value: 'original', label: '仅看原文' },
              ]}
            />
          </SettingRow>

          <SettingRow
            label="目标翻译语言"
            description="外文新闻与导入素材将统一翻译为该目标语种。"
            modified={tr.targetLang !== dtr.targetLang}
            onReset={() => patchTranslation({ targetLang: dtr.targetLang })}
          >
            <select
              aria-label="目标翻译语言"
              value={tr.targetLang}
              onChange={(ev) =>
                patchTranslation({
                  targetLang: ev.target.value as TranslationTargetLang,
                })
              }
              className="gn-input gn-caption h-9 min-w-[180px] cursor-pointer font-medium"
            >
              {TRANSLATION_TARGET_LANG_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </SettingRow>

          <SettingRow
            label="翻译风格"
            description="新闻精炼偏自然编辑部行文；忠实直译保留原文修辞与限定词。"
            modified={tr.style !== dtr.style}
            onReset={() => patchTranslation({ style: dtr.style })}
          >
            <SegmentedControl<TranslationStyle>
              ariaLabel="翻译风格"
              value={tr.style}
              onChange={(style) => patchTranslation({ style })}
              options={[
                { value: 'editorial', label: '新闻精炼' },
                { value: 'literal', label: '忠实直译' },
              ]}
            />
          </SettingRow>

          <SettingRow
            label="打开议题时自动翻译"
            description="免费直译模式下默认开启（免密钥且带本地缓存）。切换至 AI 精译或 DeepL 时仅手动触发，避免意外消耗外部接口额度。"
            modified={tr.autoTranslateOnOpen !== dtr.autoTranslateOnOpen}
            onReset={() => patchTranslation({ autoTranslateOnOpen: dtr.autoTranslateOnOpen })}
          >
            <EditorialToggle
              ariaLabel="打开议题时自动翻译"
              checked={tr.engine === 'free-direct' && tr.autoTranslateOnOpen}
              disabled={tr.engine !== 'free-direct'}
              onChange={(autoTranslateOnOpen) => patchTranslation({ autoTranslateOnOpen })}
            />
          </SettingRow>

          <SettingRow
            label="自动翻译中栏外文标题"
            description="使用免费直译时，滚动停顿后翻译屏幕可见的外文标题。AI 精译和 DeepL 仅在手动触发时使用。"
            modified={tr.autoTranslateListTitles !== dtr.autoTranslateListTitles}
            onReset={() => patchTranslation({ autoTranslateListTitles: dtr.autoTranslateListTitles })}
          >
            <EditorialToggle
              ariaLabel="自动翻译中栏外文标题"
              checked={tr.engine === 'free-direct' && tr.autoTranslateListTitles}
              disabled={tr.engine !== 'free-direct'}
              onChange={(autoTranslateListTitles) => patchTranslation({ autoTranslateListTitles })}
            />
          </SettingRow>

          <SettingRow
            label="导出 Markdown 附带译文"
            description="导出报告附带参考信源时，为已翻译的外文标题附带中文译文与原文对照。"
            modified={tr.includeInMarkdownExport !== dtr.includeInMarkdownExport}
            onReset={() =>
              patchTranslation({ includeInMarkdownExport: dtr.includeInMarkdownExport })
            }
          >
            <EditorialToggle
              ariaLabel="导出 Markdown 附带译文"
              checked={tr.includeInMarkdownExport}
              onChange={(includeInMarkdownExport) => patchTranslation({ includeInMarkdownExport })}
            />
          </SettingRow>

          <SettingRow
            label="自定义术语表"
            description="每行一条：只写英文词（如 vLLM）表示原样保留；写「原文=译文」（如 priced in=已计入预期）表示固定译法。"
            modified={tr.customGlossary !== dtr.customGlossary}
            onReset={() => { setGlossaryDraft(dtr.customGlossary); patchTranslation({ customGlossary: dtr.customGlossary }) }}
          >
            <div className="w-[310px] max-w-full space-y-2">
            <textarea
              aria-label="自定义术语表"
              value={glossaryDraft}
              onChange={(ev) => setGlossaryDraft(ev.target.value)}
              placeholder={'vLLM\nTTFT\npriced in=已计入预期'}
              rows={3}
              className="gn-input gn-meta w-[310px] max-w-full resize-y py-2 font-mono leading-[1.5]"
            />
            <EditorialButton size="sm" disabled={glossaryDraft === tr.customGlossary} onClick={() => patchTranslation({ customGlossary: glossaryDraft })}>应用术语表</EditorialButton>
            </div>
          </SettingRow>
        </div>
      </section>

      <section aria-label="导出与归档默认值">
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
          导出与归档默认值
        </h2>

        <div>
          <SettingRow
            label="默认导出格式"
            description="打开「导出报告」时默认选中的格式。"
            modified={e.defaultFormat !== de.defaultFormat}
            onReset={() => patchExport({ defaultFormat: de.defaultFormat })}
          >
            <SegmentedControl
              ariaLabel="默认导出格式"
              value={e.defaultFormat}
              onChange={(defaultFormat) => patchExport({ defaultFormat })}
              options={[
                { value: 'poster', label: '专题图片 (PNG)' },
                { value: 'markdown', label: 'Markdown 文稿 (.md)' },
              ]}
            />
          </SettingRow>

          <SettingRow
            label="导出图片清晰度"
            description="导出图片的分辨率倍率，3 倍适合打印或高分屏展示。"
            modified={e.posterScale !== de.posterScale}
            onReset={() => patchExport({ posterScale: de.posterScale })}
          >
            <SegmentedControl
              ariaLabel="导出图片清晰度"
              value={e.posterScale}
              onChange={(posterScale) => patchExport({ posterScale })}
              options={[
                { value: 2, label: '2 倍 (1600×1180)' },
                { value: 3, label: '3 倍 (2400×1770)' },
              ]}
            />
          </SettingRow>

          <SettingRow
            label="导出附带参考信源"
            description="在导出图片底部与 Markdown 末尾保留编号参考信源列表。"
            modified={e.includeSourceFooter !== de.includeSourceFooter}
            onReset={() => patchExport({ includeSourceFooter: de.includeSourceFooter })}
          >
            <EditorialToggle
              ariaLabel="导出附带参考信源"
              checked={e.includeSourceFooter}
              onChange={(includeSourceFooter) => patchExport({ includeSourceFooter })}
            />
          </SettingRow>

          <SettingRow
            label="导出文件名模板"
            description="自动清理不支持的文件名字符，并按导出格式追加 .png 或 .md 后缀。"
            modified={e.filenameTemplate !== de.filenameTemplate}
            onReset={() => { setFilenameDraft(de.filenameTemplate); patchExport({ filenameTemplate: de.filenameTemplate }) }}
          >
            <div className="w-[310px] max-w-full space-y-2">
              <input
                type="text"
                aria-label="导出文件名模板"
                value={filenameDraft}
                onChange={(ev) => setFilenameDraft(ev.target.value)}
                placeholder="{id}-glassnews-{date}"
                className="gn-input gn-caption h-8 w-full font-mono"
              />
              <div className="gn-meta flex flex-wrap items-center gap-1.5">
                <span className="text-[var(--ink-subtle)]">变量：</span>
                {TEMPLATE_TOKENS.map((tok) => (
                  <EditorialButton
                    key={tok}
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      setFilenameDraft((draft) => draft.includes(tok) ? draft : `${draft}-${tok}`)
                    }
                    className="!h-6 px-2 font-mono text-[var(--ink-muted)]"
                  >
                    {tok}
                  </EditorialButton>
                ))}
              </div>
              <EditorialButton size="sm" disabled={filenameDraft === e.filenameTemplate} onClick={() => patchExport({ filenameTemplate: filenameDraft })}>应用文件名模板</EditorialButton>
              <div className="gn-meta truncate text-[var(--ink-subtle)] tabular-nums">
                预览：<span className="font-mono text-[var(--ink)]">{filenamePreview}</span>
              </div>
            </div>
          </SettingRow>
        </div>
      </section>

      <section aria-label="本地笔记库导出">
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
          本地笔记库导出
        </h2>

        <div>
          <SettingRow
            label="绑定本地笔记库文件夹"
            description="选择任意本机文件夹（兼容 Obsidian / Logseq 等本地 Markdown 文件夹），一键写入文章、摘录与分析报告；未绑定时也可直接使用「另存为 .md」。"
            modified={Boolean(v.directory)}
            onReset={() => {
              patchVault({ directory: '' })
              setVaultFeedback('已解绑本地笔记库文件夹。')
            }}
          >
            <div className="w-[340px] max-w-full space-y-2">
              <div className="gn-caption truncate rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] px-2.5 py-1.5 font-mono text-[var(--ink)]">
                {v.directory || '尚未绑定（仅使用另存为 .md）'}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <EditorialButton
                  variant="secondary"
                  size="sm"
                  disabled={pickingVault}
                  onClick={() => void handlePickVaultDirectory()}
                >
                  {pickingVault ? '选择中…' : v.directory ? '更换文件夹' : '选择文件夹'}
                </EditorialButton>
                {v.directory && (
                  <EditorialButton
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      patchVault({ directory: '' })
                      setVaultFeedback('已解绑本地笔记库文件夹。')
                    }}
                  >
                    解绑
                  </EditorialButton>
                )}
              </div>
              {vaultFeedback && (
                <p className="gn-meta text-[var(--ink-muted)]">{vaultFeedback}</p>
              )}
            </div>
          </SettingRow>

          <SettingRow
            label="目录组织方式"
            description="按类型分目录存放（Articles / Briefings / Topics / Highlights），或平铺保存在根目录。"
            modified={v.layout !== dv.layout}
            onReset={() => patchVault({ layout: dv.layout })}
          >
            <SegmentedControl
              ariaLabel="目录组织方式"
              value={v.layout}
              onChange={(layout) => patchVault({ layout })}
              options={[
                { value: 'subfolders', label: '按类型分子目录' },
                { value: 'flat', label: '平铺在根目录' },
              ]}
            />
          </SettingRow>

          {v.layout === 'subfolders' && (
            <SettingRow
              label="子目录名称"
              description="分别指定文章、速览与专题报告在本地笔记库中的子目录名（仅允许相对路径）。"
              modified={
                v.articlesDir !== dv.articlesDir ||
                v.briefingsDir !== dv.briefingsDir ||
                v.topicsDir !== dv.topicsDir
              }
              onReset={() => {
                setArticlesDirDraft(dv.articlesDir)
                setBriefingsDirDraft(dv.briefingsDir)
                setTopicsDirDraft(dv.topicsDir)
                patchVault({
                  articlesDir: dv.articlesDir,
                  briefingsDir: dv.briefingsDir,
                  topicsDir: dv.topicsDir,
                })
              }}
            >
              <div className="w-[340px] max-w-full space-y-2">
                <div className="grid grid-cols-3 gap-2">
                  <label className="space-y-1">
                    <span className="gn-meta block text-[var(--ink-subtle)]">文章目录</span>
                    <input
                      type="text"
                      value={articlesDirDraft}
                      onChange={(ev) => setArticlesDirDraft(ev.target.value)}
                      className="gn-input gn-caption h-8 w-full font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="gn-meta block text-[var(--ink-subtle)]">速览目录</span>
                    <input
                      type="text"
                      value={briefingsDirDraft}
                      onChange={(ev) => setBriefingsDirDraft(ev.target.value)}
                      className="gn-input gn-caption h-8 w-full font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="gn-meta block text-[var(--ink-subtle)]">专题目录</span>
                    <input
                      type="text"
                      value={topicsDirDraft}
                      onChange={(ev) => setTopicsDirDraft(ev.target.value)}
                      className="gn-input gn-caption h-8 w-full font-mono"
                    />
                  </label>
                </div>
                <EditorialButton
                  size="sm"
                  disabled={
                    articlesDirDraft === v.articlesDir &&
                    briefingsDirDraft === v.briefingsDir &&
                    topicsDirDraft === v.topicsDir
                  }
                  onClick={() =>
                    patchVault({
                      articlesDir: articlesDirDraft.trim() || dv.articlesDir,
                      briefingsDir: briefingsDirDraft.trim() || dv.briefingsDir,
                      topicsDir: topicsDirDraft.trim() || dv.topicsDir,
                    })
                  }
                >
                  应用子目录名称
                </EditorialButton>
              </div>
            </SettingRow>
          )}

          <SettingRow
            label="同名文件冲突策略"
            description="仅当已有文件包含同一条 glassnews_id 标记时才更新覆盖；外部手写笔记绝不会被覆盖，自动追加 -2 / -3 后缀。"
            modified={v.conflictPolicy !== dv.conflictPolicy}
            onReset={() => patchVault({ conflictPolicy: dv.conflictPolicy })}
          >
            <SegmentedControl
              ariaLabel="同名文件冲突策略"
              value={v.conflictPolicy}
              onChange={(conflictPolicy) => patchVault({ conflictPolicy })}
              options={[
                { value: 'update-owned', label: '同源更新覆盖' },
                { value: 'suffix', label: '始终追加序号' },
              ]}
            />
          </SettingRow>

          <SettingRow
            label="导出文章附带完整正文"
            description="开启后导出文章 Markdown 时会一并写入正文内容；关闭则仅导出元信息、个人备注与高亮摘录。"
            modified={v.includeBodyInExport !== dv.includeBodyInExport}
            onReset={() => patchVault({ includeBodyInExport: dv.includeBodyInExport })}
          >
            <EditorialToggle
              ariaLabel="导出文章附带完整正文"
              checked={v.includeBodyInExport}
              onChange={(includeBodyInExport) => patchVault({ includeBodyInExport })}
            />
          </SettingRow>

          <SettingRow
            label="导出文章附带缓存译文"
            description="若外语文章已在本机生成译文，导出 Markdown 时自动附带双语对照译文。"
            modified={v.includeTranslationInExport !== dv.includeTranslationInExport}
            onReset={() => patchVault({ includeTranslationInExport: dv.includeTranslationInExport })}
          >
            <EditorialToggle
              ariaLabel="导出文章附带缓存译文"
              checked={v.includeTranslationInExport}
              onChange={(includeTranslationInExport) => patchVault({ includeTranslationInExport })}
            />
          </SettingRow>
        </div>
      </section>

      <section aria-label="今日速览设置">
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
          今日速览设置
        </h2>

        <div>
          <SettingRow
            label="自动生成今日速览"
            description="每日到达设定时间后，纯本地零 AI 自动汇总头版热点、关键词命中、关注动态与 GitHub 新版。"
            modified={b.enabled !== db.enabled}
            onReset={() => patchBriefing({ enabled: db.enabled })}
          >
            <EditorialToggle
              ariaLabel="自动生成今日速览"
              checked={b.enabled}
              onChange={(enabled) => patchBriefing({ enabled })}
            />
          </SettingRow>

          <SettingRow
            label="每日生成时间"
            description="到达该本机时间后，在首次启动或后台同步时自动生成当日速览。"
            modified={b.scheduleTime !== db.scheduleTime}
            onReset={() => patchBriefing({ scheduleTime: db.scheduleTime })}
          >
            <input
              type="time"
              aria-label="每日生成时间"
              value={b.scheduleTime}
              onChange={(ev) => patchBriefing({ scheduleTime: ev.target.value || db.scheduleTime })}
              className="gn-input gn-caption h-8 w-28 font-mono"
            />
          </SettingRow>

          <SettingRow
            label="头版收录上限"
            description="今日速览中最多收录的高热议题条数。"
            modified={b.maxTopics !== db.maxTopics}
            onReset={() => patchBriefing({ maxTopics: db.maxTopics })}
          >
            <SegmentedControl
              ariaLabel="头版收录上限"
              value={b.maxTopics}
              onChange={(maxTopics) => patchBriefing({ maxTopics })}
              options={[
                { value: 5, label: '5 条' },
                { value: 8, label: '8 条' },
                { value: 12, label: '12 条' },
              ]}
            />
          </SettingRow>

          <SettingRow
            label="生成速览时自动离线缓存"
            description="速览生成后，后台自动为头版代表文章缓存正文与配图，方便断网精读。"
            modified={b.autoOfflineOnGenerate !== db.autoOfflineOnGenerate}
            onReset={() => patchBriefing({ autoOfflineOnGenerate: db.autoOfflineOnGenerate })}
          >
            <EditorialToggle
              ariaLabel="生成速览时自动离线缓存"
              checked={b.autoOfflineOnGenerate}
              onChange={(autoOfflineOnGenerate) => patchBriefing({ autoOfflineOnGenerate })}
            />
          </SettingRow>
        </div>
      </section>

      <section aria-label="本地提醒设置">
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
          本地提醒设置
        </h2>

        <div>
          <SettingRow
            label="应用内到期提醒"
            description="进入预测复盘时，若存在今日到期或逾期预测，在顶部显示克制提醒条。"
            modified={rem.inAppDueBanner !== drem.inAppDueBanner}
            onReset={() => patchReminders({ inAppDueBanner: drem.inAppDueBanner })}
          >
            <EditorialToggle
              ariaLabel="应用内到期提醒"
              checked={rem.inAppDueBanner}
              onChange={(inAppDueBanner) => patchReminders({ inAppDueBanner })}
            />
          </SettingRow>

          <SettingRow
            label="系统桌面通知（到期预测）"
            description="仅在本机到期时触发桌面提醒，不上传任何本地研究与预测记录。"
            modified={rem.desktopNotifications !== drem.desktopNotifications}
            onReset={() => patchReminders({ desktopNotifications: drem.desktopNotifications })}
          >
            <EditorialToggle
              ariaLabel="系统桌面通知（到期预测）"
              checked={rem.desktopNotifications}
              onChange={(desktopNotifications) => patchReminders({ desktopNotifications })}
            />
          </SettingRow>

          <SettingRow
            label="启动时汇总到期预测"
            description="开启系统桌面通知后，每日首次打开应用时汇总一次当日到期预测。"
            modified={rem.notifyOnStartup !== drem.notifyOnStartup}
            onReset={() => patchReminders({ notifyOnStartup: drem.notifyOnStartup })}
          >
            <EditorialToggle
              ariaLabel="启动时汇总到期预测"
              checked={rem.notifyOnStartup}
              onChange={(notifyOnStartup) => patchReminders({ notifyOnStartup })}
            />
          </SettingRow>

          <SettingRow
            label="仅提醒重点议题关联预测"
            description="仅在重点标记议题的预测到期时发送系统桌面通知。"
            modified={rem.onlyPinnedTopics !== drem.onlyPinnedTopics}
            onReset={() => patchReminders({ onlyPinnedTopics: drem.onlyPinnedTopics })}
          >
            <EditorialToggle
              ariaLabel="仅提醒重点议题关联预测"
              checked={rem.onlyPinnedTopics}
              onChange={(onlyPinnedTopics) => patchReminders({ onlyPinnedTopics })}
            />
          </SettingRow>

          <SettingRow
            label="关注关键词命中提醒"
            description="后台同步捕获到命中置顶关键词的新内容时，合并提示一次。"
            modified={rem.boostKeywordAlerts !== drem.boostKeywordAlerts}
            onReset={() => patchReminders({ boostKeywordAlerts: drem.boostKeywordAlerts })}
          >
            <EditorialToggle
              ariaLabel="关注关键词命中提醒"
              checked={rem.boostKeywordAlerts}
              onChange={(boostKeywordAlerts) => patchReminders({ boostKeywordAlerts })}
            />
          </SettingRow>

          <SettingRow
            label="关注议题更新提醒"
            description="已关注的议题出现新信源或热度变化时合并提醒。"
            modified={rem.watchedTopicAlerts !== drem.watchedTopicAlerts}
            onReset={() => patchReminders({ watchedTopicAlerts: drem.watchedTopicAlerts })}
          >
            <EditorialToggle
              ariaLabel="关注议题更新提醒"
              checked={rem.watchedTopicAlerts}
              onChange={(watchedTopicAlerts) => patchReminders({ watchedTopicAlerts })}
            />
          </SettingRow>

          <SettingRow
            label="GitHub 追踪仓库新版提醒"
            description="按需刷新追踪仓库时，如发现新 Release 则提醒。不会在后台轮询。"
            modified={rem.githubReleaseAlerts !== drem.githubReleaseAlerts}
            onReset={() => patchReminders({ githubReleaseAlerts: drem.githubReleaseAlerts })}
          >
            <EditorialToggle
              ariaLabel="GitHub 追踪仓库新版提醒"
              checked={rem.githubReleaseAlerts}
              onChange={(githubReleaseAlerts) => patchReminders({ githubReleaseAlerts })}
            />
          </SettingRow>

          <SettingRow
            label="今日速览就绪提醒"
            description="每日速览自动生成后发送一条轻量提示。"
            modified={rem.dailyBriefingAlerts !== drem.dailyBriefingAlerts}
            onReset={() => patchReminders({ dailyBriefingAlerts: drem.dailyBriefingAlerts })}
          >
            <EditorialToggle
              ariaLabel="今日速览就绪提醒"
              checked={rem.dailyBriefingAlerts}
              onChange={(dailyBriefingAlerts) => patchReminders({ dailyBriefingAlerts })}
            />
          </SettingRow>

          <SettingRow
            label="免打扰时段"
            description="在免打扰时段内暂停系统桌面通知，提醒仍保留在「今日速览」面板内。"
            modified={
              rem.quietHoursEnabled !== drem.quietHoursEnabled ||
              rem.quietHoursStart !== drem.quietHoursStart ||
              rem.quietHoursEnd !== drem.quietHoursEnd
            }
            onReset={() =>
              patchReminders({
                quietHoursEnabled: drem.quietHoursEnabled,
                quietHoursStart: drem.quietHoursStart,
                quietHoursEnd: drem.quietHoursEnd,
              })
            }
          >
            <div className="flex flex-wrap items-center gap-2">
              <EditorialToggle
                ariaLabel="开启免打扰时段"
                checked={rem.quietHoursEnabled}
                onChange={(quietHoursEnabled) => patchReminders({ quietHoursEnabled })}
              />
              {rem.quietHoursEnabled && (
                <>
                  <input
                    type="time"
                    aria-label="免打扰开始时间"
                    value={rem.quietHoursStart}
                    onChange={(ev) => patchReminders({ quietHoursStart: ev.target.value || drem.quietHoursStart })}
                    className="gn-input gn-caption h-8 w-24 font-mono"
                  />
                  <span className="gn-meta text-[var(--ink-subtle)]">至</span>
                  <input
                    type="time"
                    aria-label="免打扰结束时间"
                    value={rem.quietHoursEnd}
                    onChange={(ev) => patchReminders({ quietHoursEnd: ev.target.value || drem.quietHoursEnd })}
                    className="gn-input gn-caption h-8 w-24 font-mono"
                  />
                </>
              )}
            </div>
          </SettingRow>

          <SettingRow
            label="提醒静默控制"
            description={
              isMuted
                ? `当前已暂停应用内与桌面到期提醒，截止至 ${formatDateZh(rem.mutedUntil)}。`
                : '临时减少提醒时，可一键静音 7 天。'
            }
            modified={isMuted}
            onReset={() => patchReminders({ mutedUntil: '' })}
          >
            {isMuted ? (
              <EditorialButton
                variant="secondary"
                size="sm"
                onClick={() => patchReminders({ mutedUntil: '' })}
              >
                立即恢复提醒
              </EditorialButton>
            ) : (
              <EditorialButton
                variant="secondary"
                size="sm"
                onClick={() =>
                  patchReminders({
                    mutedUntil: new Date(Date.now() + 7 * 24 * 3_600_000).toISOString(),
                  })
                }
              >
                暂停提醒 7 天
              </EditorialButton>
            )}
          </SettingRow>
        </div>
      </section>
    </div>
  )
}
