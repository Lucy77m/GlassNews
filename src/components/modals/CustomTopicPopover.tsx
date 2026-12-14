import { useRef, useState, type FormEvent } from 'react'
import { X } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { matchCustomTopic, parseTopicKeywords, type buildCustomTopicIndex } from '@/lib/custom-topic-matcher'
import { useDialogFocus } from '@/lib/use-dialog-focus'
import { CATEGORY_LABELS } from '@/lib/workspace-filters'
import type { CustomTopicRule } from '@/settings/schema'

export function CustomTopicPopover({ rule, currentScope, index, atLimit, onOpenChange, onSave }: {
  rule?: CustomTopicRule
  currentScope: CustomTopicRule['scope']
  index: ReturnType<typeof buildCustomTopicIndex>
  atLimit: boolean
  onOpenChange: (open: boolean) => void
  onSave: (rule: CustomTopicRule) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const close = () => onOpenChange(false)
  useDialogFocus(ref, close)
  const [label, setLabel] = useState(rule?.label ?? '')
  const [include, setInclude] = useState(() => rule?.keywords.join('，') ?? '')
  const [exclude, setExclude] = useState(() => rule?.excludeKeywords?.join('，') ?? '')
  const [scope, setScope] = useState(rule?.scope ?? currentScope)
  const [promoted, setPromoted] = useState(rule?.promotedToSidebar ?? false)
  const { keywords, excludeKeywords } = parseTopicKeywords(include, exclude)
  const invalid = !label.trim() || Array.from(label.trim()).length > 16 || keywords.length < 1 ||
    keywords.length > 20 || excludeKeywords.length > 10 || (!rule && atLimit)
  const matches = matchCustomTopic({ keywords, excludeKeywords, scope }, index).length
  const namedScope = rule?.scope !== 'all' && rule?.scope ? rule.scope : currentScope

  function submit(event: FormEvent) {
    event.preventDefault()
    if (invalid) return
    onSave({
      id: rule?.id ?? crypto.randomUUID(), label: label.trim(), keywords, excludeKeywords, scope,
      promotedToSidebar: promoted, createdAt: rule?.createdAt ?? new Date().toISOString(),
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--scrim)] px-4 pt-11"
      onClick={(event) => { if (event.target === event.currentTarget) close() }}
      role="dialog" aria-modal="true" aria-labelledby="custom-topic-heading">
      <div ref={ref} className="gn-topic-popover w-full max-w-md rounded-[var(--r-lg)] border border-[var(--rule)] bg-[var(--sheet)] p-5 shadow-[var(--shadow-card)]">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-editorial gn-section-title font-semibold" id="custom-topic-heading">
            {rule ? '编辑自定义专题' : '新建自定义专题'}
          </h2>
          <button type="button" className="gn-icon-btn size-8" aria-label="关闭自定义专题" onClick={close}><X size={16} /></button>
        </div>
        <form className="gn-ui grid gap-3" onSubmit={submit}>
          <label>专题名称<input data-autofocus value={label}
            onChange={(event) => setLabel(Array.from(event.target.value).slice(0, 16).join(''))} required /></label>
          <label>包含关键词<textarea rows={2} value={include} onChange={(event) => setInclude(event.target.value)}
            aria-describedby="custom-topic-keyword-help" required /></label>
          <p id="custom-topic-keyword-help" className="gn-meta -mt-2 text-[var(--ink-muted)]">用逗号或换行分隔，命中任意一词即可；词前加减号可排除。</p>
          <label>排除关键词 <span className="text-[var(--ink-muted)]">（可选）</span>
            <input value={exclude} onChange={(event) => setExclude(event.target.value)} />
          </label>
          <label>作用范围
            <select value={scope} onChange={(event) => setScope(event.target.value as CustomTopicRule['scope'])}>
              {namedScope !== 'all' && <option value={namedScope}>当前板块 · {CATEGORY_LABELS[namedScope]}</option>}
              <option value="all">全站跨板块</option>
            </select>
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={promoted} onChange={(event) => setPromoted(event.target.checked)} />
            同时显示在左侧「内容分类」栏
          </label>
          <p className="gn-caption text-[var(--accent)]" aria-live="polite">当前本地缓存命中 {matches} 条热点</p>
          {(!rule && atLimit || keywords.length > 20 || excludeKeywords.length > 10) &&
            <p className="gn-meta text-[var(--vermilion)]">{!rule && atLimit ? '最多可保存 30 个自定义专题。' : '最多可填写 20 个包含词和 10 个排除词。'}</p>}
          <div className="mt-1 flex justify-end gap-2">
            <EditorialButton type="button" variant="secondary" onClick={close}>取消</EditorialButton>
            <EditorialButton type="submit" disabled={invalid}>保存专题</EditorialButton>
          </div>
        </form>
      </div>
    </div>
  )
}
