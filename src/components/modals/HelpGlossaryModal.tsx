import { useRef } from 'react'
import { X } from 'lucide-react'
import { GlassCard } from '@/components/liquid-glass'
import { useDialogFocus } from '@/lib/use-dialog-focus'
import { cn } from '@/lib/utils'
import { getLightGlassCardOptics, type PaperThemeId } from '@/styles/palette'
import { EditorialButton } from '../common/EditorialButton'

type HelpGlossaryModalProps = {
  captureShortcutLabel: string
  paperTheme?: PaperThemeId
  exiting?: boolean
  onClose: () => void
}

const GLOSSARY_ITEMS = [
  {
    term: '零门槛免费实时热点',
    desc: '无需注册或配置任何模型密钥，启动即直连国内公开热榜与新闻源，自动聚合跨平台热点并支持站内干净正文阅读。',
  },
  {
    term: '平台与频道',
    desc: '按平台查看完整榜单、实时健康状态与排名，点按任意条目即可阅读经本地清洗的正文，或一键跳转到原始网页。',
  },
  {
    term: 'GitHub 开源',
    desc: '浏览公开仓库榜单和搜索结果，双语精读 README，查看 Releases 并在本地追踪 Star 与版本变化。',
  },
  {
    term: '关注与收藏',
    desc: '跟踪关心热点的后续快照变化，并将长文收入本地收藏夹；全部操作零网络上传、零模型额度消耗。',
  },
  {
    term: '中外温差（跨语种模式）',
    desc: '当同一热点同时包含中文与英文社区讨论时自动点亮，用于对比双方声量比例与情绪分化。',
  },
  {
    term: 'AI 研判台（可选增强）',
    desc: '配置本地 Ollama 或自备模型密钥后，可按需对热点发起五方交叉讨论并沉淀预测复盘；所有事实论断严格回溯本地信源链接。',
  },
]

export function HelpGlossaryModal({
  captureShortcutLabel,
  paperTheme = 'studio-white',
  exiting = false,
  onClose,
}: HelpGlossaryModalProps) {
  const cardRef = useRef<HTMLDivElement>(null)
  useDialogFocus(cardRef, onClose, !exiting)

  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)
  const modKey = isMac ? '⌘' : 'Ctrl'

  return (
    <div
      className={cn(
        'fixed inset-0 z-50 flex items-center justify-center bg-[var(--scrim)] px-6 pt-[56px] pb-6 backdrop-blur-[4px]',
        exiting ? 'animate-scrim-out pointer-events-none' : 'animate-scrim-in',
      )}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="使用说明与术语速查"
    >
      <div ref={cardRef} onClick={(event) => event.stopPropagation()}>
        <GlassCard
          tint={0.78}
          blur={10}
          optics={getLightGlassCardOptics(paperTheme)}
          className={cn(
            'flex max-h-[calc(100vh-84px)] w-[min(680px,92vw)] flex-col rounded-[var(--r-xl)] text-[var(--ink)]',
            exiting ? 'animate-modal-out' : 'animate-modal-in',
          )}
        >
          <div className="flex items-start justify-between gap-4 border-b border-[var(--rule)] px-6 py-4">
            <div>
              <div className="gn-meta font-medium text-[var(--ink-subtle)]">使用指南</div>
              <h2 className="font-editorial gn-section-title mt-0.5 font-semibold text-[var(--ink)]">
                使用说明与术语速查
              </h2>
            </div>

            <button
              type="button"
              data-autofocus
              aria-label="关闭使用说明"
              onClick={onClose}
              className="gn-icon-btn size-8"
            >
              <X size={16} />
            </button>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
            <section aria-label="核心概念">
              <h3 className="gn-caption font-semibold text-[var(--ink-muted)]">核心概念</h3>
              <div className="mt-2.5 divide-y divide-[var(--rule)] rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-elevated)] px-4">
                {GLOSSARY_ITEMS.map((item) => (
                  <div key={item.term} className="py-3">
                    <div className="gn-ui font-semibold text-[var(--ink)]">{item.term}</div>
                    <p className="gn-caption mt-1 leading-[1.6] text-[var(--ink-muted)]">
                      {item.desc}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            <section aria-label="常用快捷键">
              <h3 className="gn-caption font-semibold text-[var(--ink-muted)]">常用快捷键</h3>
              <div className="mt-2.5 grid grid-cols-1 gap-2 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-elevated)] p-3.5 sm:grid-cols-2">
                <div className="flex items-center justify-between gap-2 gn-caption">
                  <span className="text-[var(--ink-muted)]">切换五个主视图</span>
                  <kbd className="gn-kbd tabular-nums">1 2 3 4 5</kbd>
                </div>
                <div className="flex items-center justify-between gap-2 gn-caption">
                  <span className="text-[var(--ink-muted)]">本地全文搜索</span>
                  <kbd className="gn-kbd tabular-nums">{modKey} + K</kbd>
                </div>
                <div className="flex items-center justify-between gap-2 gn-caption">
                  <span className="text-[var(--ink-muted)]">列表上下切条</span>
                  <kbd className="gn-kbd tabular-nums">J / K</kbd>
                </div>
                <div className="flex items-center justify-between gap-2 gn-caption">
                  <span className="text-[var(--ink-muted)]">浏览器打开原文</span>
                  <kbd className="gn-kbd tabular-nums">O</kbd>
                </div>
                <div className="flex items-center justify-between gap-2 gn-caption">
                  <span className="text-[var(--ink-muted)]">收藏 / 取消收藏</span>
                  <kbd className="gn-kbd tabular-nums">S</kbd>
                </div>
                <div className="flex items-center justify-between gap-2 gn-caption">
                  <span className="text-[var(--ink-muted)]">全局快速导入</span>
                  <kbd className="gn-kbd tabular-nums">{captureShortcutLabel}</kbd>
                </div>
                <div className="flex items-center justify-between gap-2 gn-caption">
                  <span className="text-[var(--ink-muted)]">打开 / 关闭设置</span>
                  <kbd className="gn-kbd tabular-nums">{modKey} + ,</kbd>
                </div>
                <div className="flex items-center justify-between gap-2 gn-caption">
                  <span className="text-[var(--ink-muted)]">折叠 / 展开左栏</span>
                  <kbd className="gn-kbd tabular-nums">{modKey} + \</kbd>
                </div>
                <div className="flex items-center justify-between gap-2 gn-caption">
                  <span className="text-[var(--ink-muted)]">折叠 / 展开右栏</span>
                  <kbd className="gn-kbd tabular-nums">{isMac ? '⌘ ⇧ \\' : 'Ctrl + Shift + \\'}</kbd>
                </div>
              </div>
            </section>
          </div>

          <div className="flex items-center justify-between border-t border-[var(--rule)] px-6 py-3.5">
            <span className="gn-meta text-[var(--ink-subtle)]">
              数据、收藏与配置均保存在本机 SQLite 与工作台文件中
            </span>
            <EditorialButton variant="primary" size="md" onClick={onClose}>
              知道了
            </EditorialButton>
          </div>
        </GlassCard>
      </div>
    </div>
  )
}
