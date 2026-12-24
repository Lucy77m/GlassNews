import type { MouseEvent } from 'react'
import { Copy, Download, FolderOutput } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { useI18n } from '@/i18n/useI18n'
import { useRequestScope } from '@/lib/use-request-scope'
import { getR21Bridge } from '@/platform/r21-bridge'
import { BriefingExportMenu } from './BriefingExportMenu'
import {
  copyBriefingMarkdown, exportBriefingHtml, exportBriefingPdf, saveBriefingMarkdown, sendBriefingEmail, writeBriefingToVault,
  type BriefingExportTarget,
} from './briefing-exports'

export function BriefingExportActions(props: Omit<BriefingExportTarget, 't'>) {
  const { t } = useI18n()
  const live = useRequestScope()
  const target: BriefingExportTarget = { ...props, t }
  const isDaily = props.tab === 'daily'
  const disabled = isDaily ? !props.briefing : !props.weekly

  function runExport(event: MouseEvent<HTMLButtonElement>, save: (target: BriefingExportTarget) => Promise<void>) {
    const menu = event.currentTarget.closest('details')
    if (menu) {
      menu.open = false
      menu.querySelector('summary')?.focus()
    }
    void save(target).catch(() => {
      if (live.active()) props.onToast(t('r21.export.failed'), 'error')
    })
  }

  return (
    <>
      <EditorialButton variant="primary" size="sm" icon={<Copy size={13} />} disabled={disabled}
        onClick={() => void copyBriefingMarkdown(target)}>{t('common.copyMarkdown')}</EditorialButton>
      <BriefingExportMenu>
        {isDaily && (
          <>
            <EditorialButton variant="secondary" size="sm" icon={<Download size={13} />} disabled={disabled}
              onClick={event => runExport(event, saveBriefingMarkdown)}>{t('modals.saveAsMd')}</EditorialButton>
            <EditorialButton variant="secondary" size="sm" icon={<FolderOutput size={13} />} disabled={disabled}
              onClick={event => runExport(event, writeBriefingToVault)}>{t('modals.writeToNoteLibrary')}</EditorialButton>
          </>
        )}
        {getR21Bridge() && (
          <>
            <EditorialButton variant="secondary" size="sm" disabled={disabled}
              onClick={event => runExport(event, exportBriefingHtml)}>{t('r21.export.exportHtml')}</EditorialButton>
            <EditorialButton variant="secondary" size="sm" disabled={disabled}
              onClick={event => runExport(event, exportBriefingPdf)}>{t('r21.export.printPdf')}</EditorialButton>
            <EditorialButton variant="secondary" size="sm" disabled={disabled}
              onClick={event => runExport(event, sendBriefingEmail)}>{t('r21.export.sendEmail')}</EditorialButton>
          </>
        )}
      </BriefingExportMenu>
    </>
  )
}
