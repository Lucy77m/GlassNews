import { useState } from 'react'
import { Send } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { cn } from '@/lib/utils'
import { useI18n } from '@/i18n/useI18n'

/** The question box of a demonstration run. Its answers never call a model. */
export function DebateFollowUp({ wide, onAsk }: { wide: boolean; onAsk: (question: string) => void }) {
  const { t } = useI18n()
  const [followUpInput, setFollowUpInput] = useState('')
  const submit = () => {
    const question = followUpInput.trim()
    if (!question) return
    onAsk(question)
    setFollowUpInput('')
  }
  return (
    <div className="shrink-0 border-t border-[var(--rule)] bg-[var(--surface-tint)]/65 px-8 py-3">
      <div
        className={cn(
          'gn-focus-frame flex items-center gap-2 rounded-[var(--r-md)] border border-[var(--input-border)] bg-[var(--surface)] py-1 pr-1.5 pl-3.5 shadow-[var(--shadow-card)]',
          wide && 'mx-auto w-full max-w-[840px]',
        )}
      >
        <input
          type="text"
          aria-label={t('aiDesk.enterTheQuestionContent')}
          value={followUpInput}
          onChange={(e) => setFollowUpInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return
            if (e.key === 'Enter') submit()
          }}
          placeholder={t('aiDesk.localDemonstrationNoModelCall')}
          className="gn-ui w-full bg-transparent text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:outline-none"
        />
        <EditorialButton
          variant="primary"
          size="sm"
          aria-label={t('aiDesk.submitAFollowUpQuestion')}
          icon={<Send size={14} />}
          disabled={!followUpInput.trim()}
          onClick={submit}
        >{t('aiDesk.demonstrationAndQuestioning')}</EditorialButton>
      </div>
    </div>
  )
}
