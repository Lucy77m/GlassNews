import { useMemo, useState } from 'react'
import { Copy, Download, FileCode, FolderOutput, Send } from 'lucide-react'
import type { DossierEvidencePacket, DossierPlatform } from '@/contracts/dossier'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { buildCreatorBrief } from '@/lib/creator-briefs'
import { useI18n } from '@/i18n/useI18n'
import { getDossierBridge } from '@/platform/dossier-bridge'
import { EditorialButton } from '@/components/common/EditorialButton'
import { cn } from '@/lib/utils'

interface DossierCreatorPanelProps {
  packet: DossierEvidencePacket
  platform: DossierPlatform
  onChangePlatform: (platform: DossierPlatform) => void
  settings?: DesktopSettingsV1
  onToast?: (message: string) => void
}

const PLATFORMS: DossierPlatform[] = ['wechat', 'bilibili', 'xiaohongshu', 'research']

export function DossierCreatorPanel({
  packet,
  platform,
  onChangePlatform,
  settings,
  onToast,
}: DossierCreatorPanelProps) {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)

  const brief = useMemo(() => buildCreatorBrief(packet, platform), [packet, platform])

  const platformLabel = (p: DossierPlatform) => {
    if (p === 'wechat') return t('dossier.platformWechat')
    if (p === 'bilibili') return t('dossier.platformBilibili')
    if (p === 'xiaohongshu') return t('dossier.platformXiaohongshu')
    return t('dossier.platformResearch')
  }

  const handleCopyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(brief.content)
      onToast?.(t('dossier.copiedSuccess'))
    } catch {
      const bridge = getDossierBridge()
      if (bridge) {
        await bridge.writeRichClipboard({ html: '', text: brief.content })
        onToast?.(t('dossier.copiedSuccess'))
      }
    }
  }

  const handleCopyWechatHtml = async () => {
    const bridge = getDossierBridge()
    if (!brief.safeHtml) return
    if (bridge) {
      const res = await bridge.writeRichClipboard({
        html: brief.safeHtml,
        text: brief.content,
      })
      if (res.ok) onToast?.(t('dossier.copiedSuccess'))
      return
    }
    await navigator.clipboard.writeText(brief.safeHtml)
    onToast?.(t('dossier.copiedSuccess'))
  }

  const handleSaveAs = async () => {
    const bridge = getDossierBridge()
    if (!bridge) return
    const isHtml = platform === 'wechat' && Boolean(brief.safeHtml)
    const res = await bridge.saveTextFile({
      title: packet.dossier.title,
      content: isHtml ? (brief.safeHtml ?? brief.content) : brief.content,
      suggestedFilename: `${packet.dossier.title}-${platform}.${isHtml ? 'html' : 'md'}`,
      filterName: isHtml ? 'WeChat HTML' : 'Markdown',
      extensions: isHtml ? ['html'] : ['md'],
    })
    if (res.ok) onToast?.(t('dossier.savedSuccess'))
  }

  const handleExportVault = async () => {
    const bridge = getDossierBridge()
    if (!bridge || busy) return
    setBusy(true)
    try {
      const res = await bridge.exportVault(packet.dossier.id, brief.content)
      if (res.ok) {
        onToast?.(`${t('dossier.exportedVault')}${res.relativePath ? ` (${res.relativePath})` : ''}`)
      } else if (res.error) {
        onToast?.(res.error)
      }
    } finally {
      setBusy(false)
    }
  }

  const handleExportSiyuan = async () => {
    const bridge = getDossierBridge()
    if (!bridge || busy) return
    setBusy(true)
    try {
      const res = await bridge.siyuanExportDossier({
        dossierId: packet.dossier.id,
        markdown: brief.content,
      })
      if (res.ok) {
        onToast?.(`${t('dossier.exportedSiyuan')}${res.docPath ? ` (${res.docPath})` : ''}`)
      } else if (res.error) {
        onToast?.(res.error)
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {PLATFORMS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => onChangePlatform(p)}
              className={cn(
                'rounded-[var(--radius-sm)] border px-2.5 py-1 text-xs transition-colors',
                platform === p
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                  : 'border-[var(--hairline)] bg-[var(--paper-soft)] text-[var(--ink-secondary)] hover:text-[var(--ink)]',
              )}
            >
              {platformLabel(p)}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {platform === 'wechat' && (
            <EditorialButton size="sm" variant="primary" onClick={() => void handleCopyWechatHtml()}>
              <FileCode className="h-3.5 w-3.5" />
              <span>{t('dossier.copyWechatHtml')}</span>
            </EditorialButton>
          )}
          <EditorialButton size="sm" onClick={() => void handleCopyMarkdown()}>
            <Copy className="h-3.5 w-3.5" />
            <span>{t('dossier.copyMarkdown')}</span>
          </EditorialButton>
          <EditorialButton size="sm" onClick={() => void handleSaveAs()}>
            <Download className="h-3.5 w-3.5" />
            <span>{t('dossier.saveFile')}</span>
          </EditorialButton>
          <EditorialButton size="sm" onClick={() => void handleExportVault()} disabled={busy}>
            <FolderOutput className="h-3.5 w-3.5" />
            <span>{t('dossier.exportVault')}</span>
          </EditorialButton>
          {settings?.vault.siyuan?.enabled && (
            <EditorialButton size="sm" onClick={() => void handleExportSiyuan()} disabled={busy}>
              <Send className="h-3.5 w-3.5" />
              <span>{t('dossier.exportSiyuan')}</span>
            </EditorialButton>
          )}
        </div>
      </div>

      {platform === 'wechat' && (
        <p className="rounded-[var(--radius-sm)] border border-[var(--hairline)] bg-[var(--paper-soft)] px-3 py-1.5 text-xs text-[var(--ink-muted)]">
          {t('dossier.wechatPreviewNote')}
        </p>
      )}

      <pre className="gn-dossier-code-preview max-h-[56vh] overflow-auto whitespace-pre-wrap rounded-[var(--radius-md)] border border-[var(--hairline)] bg-[var(--paper-soft)] p-4 font-mono text-xs leading-relaxed text-[var(--ink)]">
        {brief.content}
      </pre>
    </div>
  )
}
