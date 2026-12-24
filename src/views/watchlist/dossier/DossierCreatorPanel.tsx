import { useMemo } from 'react'
import { Copy, Download, FileCode, FolderOutput, Send } from 'lucide-react'
import type { ToastFn } from '@/lib/toast-store'
import type { DossierEvidencePacket, DossierPlatform } from '@/contracts/dossier'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { buildCreatorBrief } from '@/lib/creator-briefs'
import { useI18n } from '@/i18n/useI18n'
import { getDossierBridge } from '@/platform/dossier-bridge'
import { EditorialButton } from '@/components/common/EditorialButton'
import { cn } from '@/lib/utils'
import { DossierEmpty, DossierFailureNotice, DossierProgress } from './DossierFeedback'
import { copyDossierText, expectDossierOk, requireDossierBridge, useDossierAction } from './use-dossier-action'

interface DossierCreatorPanelProps {
  packet: DossierEvidencePacket
  platform: DossierPlatform
  onChangePlatform: (platform: DossierPlatform) => void
  platformBusy: boolean
  settings?: DesktopSettingsV1
  onToast?: ToastFn
  onMaterials: () => void
}

const PLATFORMS = [
  ['wechat', 'dossier.platformWechat'],
  ['bilibili', 'dossier.platformBilibili'],
  ['xiaohongshu', 'dossier.platformXiaohongshu'],
  ['research', 'dossier.platformResearch'],
] as const

export function DossierCreatorPanel({ packet, platform, onChangePlatform, platformBusy, settings, onToast, onMaterials }: DossierCreatorPanelProps) {
  const { t } = useI18n()
  const actions = useDossierAction(packet.dossier.id + '/' + platform, t('dossier.exportFailed'))
  const hasContent = packet.items.length > 0
  const brief = useMemo(() => hasContent ? buildCreatorBrief(packet, platform) : null, [hasContent, packet, platform])

  const copyMarkdown = () => {
    if (brief) void actions.run((current) => copyDossierText(brief.content, current), () => onToast?.(t('dossier.copiedSuccess'), 'success'))
  }
  const copyWechatHtml = () => {
    const html = brief?.safeHtml
    if (!html || !brief) return
    void actions.run(async () => {
      const bridge = getDossierBridge()
      if (bridge) expectDossierOk(await bridge.writeRichClipboard({ html, text: brief.content }))
      else await navigator.clipboard.writeText(html)
    }, () => onToast?.(t('dossier.copiedSuccess'), 'success'))
  }
  const saveFile = () => {
    if (!brief) return
    void actions.run(async () => {
      const isHtml = platform === 'wechat' && Boolean(brief.safeHtml)
      const result = await requireDossierBridge().saveTextFile({
        title: packet.dossier.title,
        content: isHtml ? brief.safeHtml ?? brief.content : brief.content,
        suggestedFilename: packet.dossier.title + '-' + platform + '.' + (isHtml ? 'html' : 'md'),
        filterName: isHtml ? 'WeChat HTML' : 'Markdown',
        extensions: isHtml ? ['html'] : ['md'],
      })
      if (result.canceled) return false
      expectDossierOk(result)
      return true
    }, (saved) => { if (saved) onToast?.(t('dossier.savedSuccess'), 'success') })
  }
  const exportVault = () => {
    if (!brief) return
    void actions.run(async () => {
      const result = await requireDossierBridge().exportVault(packet.dossier.id, brief.content)
      if (result.canceled) return null
      expectDossierOk(result)
      return result
    }, (result) => { if (result) onToast?.(t('dossier.exportedVault') + (result.relativePath ? ' (' + result.relativePath + ')' : ''), 'success') })
  }
  const exportSiyuan = () => {
    if (!brief || !settings?.vault.siyuan?.enabled) return
    void actions.run(async () => {
      const result = await requireDossierBridge().siyuanExportDossier({ dossierId: packet.dossier.id, markdown: brief.content })
      expectDossierOk(result)
      return result
    }, (result) => onToast?.(t('dossier.exportedSiyuan') + (result.docPath ? ' (' + result.docPath + ')' : ''), 'success'))
  }

  return (
    <div className="min-w-0 space-y-3" aria-busy={actions.busy || platformBusy}>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {PLATFORMS.map(([id, label]) => (
            <button key={id} type="button" aria-pressed={platform === id} disabled={platformBusy || actions.busy}
              onClick={() => { if (id !== platform) onChangePlatform(id) }}
              className={cn(
                'max-w-full rounded-[var(--radius-sm)] border px-2.5 py-1 text-xs transition-colors',
                platform === id ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--surface)]'
                  : 'border-[var(--rule)] bg-[var(--surface-tint)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
              )}
            >
              {t(label)}
            </button>
          ))}
        </div>
        {brief && (
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            {brief.safeHtml && <EditorialButton variant="primary" disabled={actions.busy || platformBusy} icon={<FileCode className="h-3.5 w-3.5" />} onClick={copyWechatHtml}>{t('dossier.copyWechatHtml')}</EditorialButton>}
            <EditorialButton disabled={actions.busy || platformBusy} icon={<Copy className="h-3.5 w-3.5" />} onClick={copyMarkdown}>{t('dossier.copyMarkdown')}</EditorialButton>
            <EditorialButton disabled={actions.busy || platformBusy} icon={<Download className="h-3.5 w-3.5" />} onClick={saveFile}>{t('dossier.saveFile')}</EditorialButton>
            <EditorialButton disabled={actions.busy || platformBusy} icon={<FolderOutput className="h-3.5 w-3.5" />} onClick={exportVault}>{t('dossier.exportVault')}</EditorialButton>
            {settings?.vault.siyuan?.enabled && <EditorialButton disabled={actions.busy || platformBusy} icon={<Send className="h-3.5 w-3.5" />} onClick={exportSiyuan}>{t('dossier.exportSiyuan')}</EditorialButton>}
          </div>
        )}
      </div>
      {actions.busy && <DossierProgress>{t('common.loading')}</DossierProgress>}
      {actions.failure && <DossierFailureNotice failure={actions.failure} />}
      {!brief ? <DossierEmpty testId="dossier-empty-creator" action={<EditorialButton onClick={onMaterials}>{t('dossier.materialsTab')}</EditorialButton>}>
        {t('dossier.emptyCreator')}
      </DossierEmpty> : <>
        {platform === 'wechat' && <p className="rounded-[var(--radius-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] px-3 py-1.5 text-xs text-[var(--ink-muted)] [overflow-wrap:anywhere]">{t('dossier.wechatPreviewNote')}</p>}
        <pre className="gn-dossier-code-preview max-h-[56vh] max-w-full overflow-auto whitespace-pre-wrap rounded-[var(--radius-md)] border border-[var(--rule)] bg-[var(--surface-tint)] p-4 font-mono text-xs leading-relaxed text-[var(--ink)] [overflow-wrap:anywhere]">
          {brief.content}
        </pre>
      </>}
    </div>
  )
}
