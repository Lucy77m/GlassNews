import { useRef, useState, type FormEvent } from 'react'
import { X } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { matchCustomTopic, parseTopicKeywords, type buildCustomTopicIndex } from '@/lib/custom-topic-matcher'
import { useDialogFocus } from '@/lib/use-dialog-focus'
import { CATEGORY_LABELS } from '@/lib/workspace-filters'
import type { CustomTopicRule } from '@/settings/schema'
import { useI18n } from '@/i18n/useI18n'

export function CustomTopicPopover({ rule, currentScope, index, atLimit, onOpenChange, onSave }: {
  rule?: CustomTopicRule
  currentScope: CustomTopicRule['scope']
  index: ReturnType<typeof buildCustomTopicIndex>
  atLimit: boolean
  onOpenChange: (open: boolean) => void
  onSave: (rule: CustomTopicRule) => void
}) {
  const { t } = useI18n()
  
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
    <dialog open className="fixed inset-0 z-50 m-0 flex h-full max-h-none w-full max-w-none items-center justify-center border-0 bg-[var(--scrim)] px-4 pt-11"
      aria-modal="true" aria-labelledby="custom-topic-heading">
      <button type="button" tabIndex={-1} aria-label={t('modals.closeCustomTopic')} onClick={close} className="absolute inset-0 cursor-default" />
      <div ref={ref} className="relative gn-topic-popover w-full max-w-md rounded-[var(--r-lg)] border border-[var(--rule)] bg-[var(--sheet)] p-5 shadow-[var(--shadow-card)]">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-editorial gn-section-title font-semibold" id="custom-topic-heading">
            {rule ? t('modals.editCustomTopics') : t('modals.createANewCustomTopic')}
          </h2>
          <button type="button" className="gn-icon-btn size-8" aria-label={t('modals.closeCustomTopic')} onClick={close}><X size={16} /></button>
        </div>
        <form className="gn-ui grid gap-3" onSubmit={submit}>
          <label>{t('modals.topicName')}<input data-autofocus value={label}
            onChange={(event) => setLabel(Array.from(event.target.value).slice(0, 16).join(''))} required /></label>
          <label>{t('modals.containsKeywords')}<textarea rows={2} value={include} onChange={(event) => setInclude(event.target.value)}
            aria-describedby="custom-topic-keyword-help" required /></label>
          <p id="custom-topic-keyword-help" className="gn-meta -mt-2 text-[var(--ink-muted)]">{t('modals.separateWithCommasOrNewlines')}</p>
          <label>{t('modals.excludeKeywords')}{' '}<span className="text-[var(--ink-muted)]">{t('modals.optional')}</span>
            <input value={exclude} onChange={(event) => setExclude(event.target.value)} />
          </label>
          <label>{t('modals.scope')}<select value={scope} onChange={(event) => setScope(event.target.value as CustomTopicRule['scope'])}>
              {namedScope !== 'all' && <option value={namedScope}>{t('modals.currentSection')}{' '}{CATEGORY_LABELS[namedScope]}</option>}
              <option value="all">{t('modals.wholeSiteAcrossSections')}</option>
            </select>
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={promoted} onChange={(event) => setPromoted(event.target.checked)} />{t('modals.alsoDisplayedInTheContent')}</label>
          <p className="gn-caption text-[var(--accent)]" aria-live="polite">{t('modals.currentLocalCacheHit')}{' '}{matches}{' '}{t('modals.hotSpots')}</p>
          {(!rule && atLimit || keywords.length > 20 || excludeKeywords.length > 10) &&
            <p className="gn-meta text-[var(--vermilion)]">{!rule && atLimit ? t('modals.upTo30CustomThemes') : t('modals.youCanEnterUpTo')}</p>}
          <div className="mt-1 flex justify-end gap-2">
            <EditorialButton type="button" variant="secondary" onClick={close}>{t('common.cancel')}</EditorialButton>
            <EditorialButton type="submit" disabled={invalid}>{t('modals.saveTopic')}</EditorialButton>
          </div>
        </form>
      </div>
    </dialog>
  )
}
