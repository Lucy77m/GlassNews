import type { ToastFn } from '@/lib/toast-store'
import type { DailyBriefing } from '@/contracts/r8'
import type { BroadsheetHtmlRequest, WeeklyReview } from '@/contracts/r21'
import type { useI18n } from '@/i18n/useI18n'
import { buildBriefingMarkdown } from '@/lib/export-markdown'
import { getPlatformAdapter } from '@/platform'
import { getR21Bridge } from '@/platform/r21-bridge'
import { saveGeneratedFile } from '@/platform/save-generated-file'

export interface BriefingExportTarget {
  tab: 'daily' | 'weekly'
  briefing: DailyBriefing | null
  weekly: WeeklyReview | null
  selectedDate: string
  paperTheme?: BroadsheetHtmlRequest['paperTheme']
  vaultDirectory: string
  t: ReturnType<typeof useI18n>['t']
  onToast: ToastFn
}

function broadsheetRequest(target: BriefingExportTarget): BroadsheetHtmlRequest {
  if (target.tab === 'weekly') {
    return { kind: 'weekly', weekKey: target.weekly?.weekKey, paperTheme: target.paperTheme }
  }
  return {
    kind: 'daily', dateKey: target.selectedDate || target.briefing?.dateKey,
    briefingPreviewRef: target.briefing?.previewRef, paperTheme: target.paperTheme,
  }
}

export async function exportBriefingHtml(target: BriefingExportTarget) {
  const { t, onToast } = target
  const bridge = getR21Bridge()
  if (!bridge) return
  const res = await bridge.briefing.exportBroadsheetHtml(broadsheetRequest(target))
  if (!res.ok || !res.html) {
    onToast(res.error ?? t('r21.export.failed'), 'error')
    return
  }
  try {
    const filename = (res.title ?? 'glassnews-broadsheet').replace(/[<>:"/\\|?*]+/g, ' ').trim().slice(0, 60) || 'glassnews-broadsheet'
    const result = await saveGeneratedFile(filename + '.html', res.html)
    if (result === 'canceled') return
    if (result === 'failed') return onToast(t('r21.export.failed'), 'error')
    onToast(t('r21.export.htmlSaved'), 'success')
  } catch {
    onToast(t('r21.export.failed'), 'error')
  }
}

export async function exportBriefingPdf(target: BriefingExportTarget) {
  const bridge = getR21Bridge()
  if (!bridge) return
  const res = await bridge.briefing.exportArticlePdf(broadsheetRequest(target))
  if (res.ok) target.onToast(target.t('r21.export.pdfSaved'), 'success')
  else if (res.error) target.onToast(res.error, 'error')
}

export async function sendBriefingEmail({ tab, selectedDate, briefing, weekly, t, onToast }: BriefingExportTarget) {
  const bridge = getR21Bridge()
  if (!bridge) return
  const subject = tab === 'weekly'
    ? (t('r21.export.emailSubjectWeekly') + ' ' + (weekly?.weekKey ?? '')).trim()
    : (t('r21.export.emailSubjectDaily') + ' ' + (selectedDate || briefing?.dateKey || '')).trim()
  const res = await bridge.briefing.sendEmail({ subject, text: t('r21.export.emailBody') })
  onToast(res.ok ? t('r21.export.emailSent') : (res.error ?? res.skippedReason ?? t('r21.export.emailFailed')), res.ok ? 'success' : 'error')
}

function briefingMarkdown({ tab, briefing, weekly, t }: BriefingExportTarget): string {
  if (tab === 'daily') return briefing ? buildBriefingMarkdown(briefing).markdown : ''
  if (!weekly) return ''
  return ['# ' + t('r21.export.weeklyTab') + ' · ' + weekly.weekKey, weekly.payload.overview,
    ...weekly.payload.topTopics.map(item => '- ' + item.headline),
    ...weekly.payload.changes.map(item => '- ' + item.detail),
    ...weekly.payload.caveats.map(text => '> ' + text)].join('\n\n')
}

export async function copyBriefingMarkdown(target: BriefingExportTarget) {
  const { onToast, t } = target
  const markdown = briefingMarkdown(target)
  if (!markdown) return
  try {
    await navigator.clipboard.writeText(markdown)
    onToast(t('modals.copiedTodaySQuickFact'), 'success')
  } catch {
    onToast(t('modals.copyFailedPleaseCheckClipboard'), 'error')
  }
}

export async function saveBriefingMarkdown({ briefing, t, onToast }: BriefingExportTarget) {
  if (!briefing) return
  const built = buildBriefingMarkdown(briefing)
  const res = await getPlatformAdapter().vault.saveAsMarkdown({
    title: t('modals.todaySQuickFacts', { dateKey: briefing.dateKey }),
    markdown: built.markdown,
  })
  if (res.ok) onToast(t('modals.savedTodaySQuickOverview'), 'success')
  else if (!res.canceled && res.error) onToast(res.error, 'error')
}

export async function writeBriefingToVault({ briefing, vaultDirectory, t, onToast }: BriefingExportTarget) {
  if (!briefing) return
  if (!vaultDirectory) {
    onToast(t('modals.pleaseFirstBindTheLocal'), 'warning')
    return
  }
  const built = buildBriefingMarkdown(briefing)
  const res = await getPlatformAdapter().vault.exportMarkdown({
    kind: 'briefing', glassnewsId: built.glassnewsId, title: briefing.dateKey, markdown: built.markdown,
  })
  if (res.ok) {
    const verb = res.action === 'updated' ? t('modals.updated')
      : res.action === 'suffixed' ? t('modals.newArticleSavedAs') : t('modals.hasBeenWritten')
    onToast(t('modals.localNoteLibrary', { verb, v1: res.relativePath || res.filePath || '' }), 'success')
  } else if (res.error) {
    onToast(res.error, 'error')
  }
}
