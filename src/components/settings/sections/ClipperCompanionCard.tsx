import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { Copy, FolderOpen, KeyRound } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { DeepLinkProtocolStatus } from '@/contracts/r23'
import {
  CLIPPER_BRIDGE_DEFAULT_PORT,
  CLIPPER_BRIDGE_PORT_MAX,
  CLIPPER_BRIDGE_PORT_MIN,
  sanitizeClipperBridgePort,
  type ClipperBridgeActionResult,
  type ClipperBridgeConfigureInput,
  type ClipperBridgeStatus,
  type ClipperBridgeTokenResult,
  type R37Bridge,
} from '@/contracts/r37'
import { getR37Bridge } from '@/platform/r37-bridge'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import type { ToastFn } from '@/lib/toast-store'
import { useI18n } from '@/i18n/useI18n'
import { EditorialToggle } from '../controls/EditorialToggle'

type ClipperBridgeApi = R37Bridge['clipperBridge']
type Translate = ReturnType<typeof useI18n>['t']

/** 只复制不执行的浏览器剪藏书签：附带当前页链接、标题与有界划词摘录，交由用户确认后再导入。 */
export const CLIP_BOOKMARKLET =
  "javascript:(function(){var p='glassnews://clip?url='+encodeURIComponent(location.href)+'&title='+encodeURIComponent(document.title);var s=String(window.getSelection?window.getSelection():'').replace(/[\\s\\u0000-\\u001f\\u007f]+/g,' ').trim().slice(0,1200);if(s)p+='&quote='+encodeURIComponent(s);location.href=p;})()"

function protocolText(t: Translate, protocolStatus: DeepLinkProtocolStatus | null): string {
  if (!protocolStatus) return t('r37.companion.protocolUnknown')
  if (protocolStatus.portable) return t('r37.companion.protocolPortable')
  return t(protocolStatus.registered ? 'r37.companion.protocolRegistered' : 'r37.companion.protocolUnregistered')
}

function loadBridgeStatus(
  bridge: ClipperBridgeApi | undefined,
  onLoaded: (next: ClipperBridgeStatus) => void,
): () => void {
  if (!bridge) return () => {}
  let active = true
  void bridge
    .status()
    .then((next) => {
      if (active && next) onLoaded(next)
    })
    .catch(() => {})
  return () => {
    active = false
  }
}

function configureBridgeAction(
  bridge: ClipperBridgeApi | undefined,
  busy: boolean,
  input: ClipperBridgeConfigureInput,
  t: Translate,
  onToast: ToastFn,
  onApplied: (next: ClipperBridgeStatus) => void,
  setBusy: (next: boolean) => void,
): void {
  if (!bridge || busy) return
  setBusy(true)
  void bridge
    .configure(input)
    .then((next) => {
      if (!next) return
      onApplied(next)
      if (next.lastError) onToast(next.lastError, 'error')
    })
    .catch(() => onToast(t('r37.companion.bridgeUpdateFailed'), 'error'))
    .finally(() => setBusy(false))
}

function copyTokenAction(
  bridge: ClipperBridgeApi | undefined,
  busy: boolean,
  t: Translate,
  onToast: ToastFn,
  setNotice: (next: string) => void,
  setStatus: Dispatch<SetStateAction<ClipperBridgeStatus | null>>,
  setBusy: (next: boolean) => void,
): void {
  if (!bridge || busy) return
  setBusy(true)
  setNotice('')
  void bridge
    .copyToken()
    .then((result: ClipperBridgeTokenResult) => {
      if (result.ok) {
        onToast(t(result.generated ? 'r37.companion.tokenGeneratedCopied' : 'r37.companion.tokenCopied'), 'success')
        setNotice(t('r37.companion.tokenCopiedNotice'))
        setStatus((prev) => (prev ? { ...prev, tokenConfigured: true } : prev))
      } else {
        onToast(t('r37.companion.tokenCopyFailed'), 'error')
      }
    })
    .catch(() => onToast(t('r37.companion.tokenCopyFailed'), 'error'))
    .finally(() => setBusy(false))
}

function rotateTokenAction(
  bridge: ClipperBridgeApi | undefined,
  busy: boolean,
  t: Translate,
  onToast: ToastFn,
  setNotice: (next: string) => void,
  setStatus: Dispatch<SetStateAction<ClipperBridgeStatus | null>>,
  setBusy: (next: boolean) => void,
): void {
  if (!bridge || busy) return
  setBusy(true)
  setNotice('')
  void bridge
    .rotateToken()
    .then((result: ClipperBridgeTokenResult) => {
      if (result.ok) {
        onToast(t('r37.companion.tokenRotated'), 'success')
        setStatus((prev) => (prev ? { ...prev, tokenConfigured: true } : prev))
      } else {
        onToast(t('r37.companion.tokenRotateFailed'), 'error')
      }
    })
    .catch(() => onToast(t('r37.companion.tokenRotateFailed'), 'error'))
    .finally(() => setBusy(false))
}

function openExtensionDirAction(
  bridge: ClipperBridgeApi | undefined,
  busy: boolean,
  t: Translate,
  onToast: ToastFn,
  setNotice: (next: string) => void,
  setBusy: (next: boolean) => void,
): void {
  if (!bridge || busy) return
  setBusy(true)
  setNotice('')
  void bridge
    .openExtensionDir()
    .then((result: ClipperBridgeActionResult) => {
      if (result.ok) {
        onToast(t('r37.companion.extensionDirOpened'), 'success')
        if (result.path) setNotice(result.path)
      } else {
        onToast(
          t(result.error === 'extension_dir_missing'
            ? 'r37.companion.extensionDirMissing'
            : 'r37.companion.extensionDirFailed'),
          'error',
        )
      }
    })
    .catch(() => onToast(t('r37.companion.extensionDirFailed'), 'error'))
    .finally(() => setBusy(false))
}

function resolvePortDraft(draft: string): { port: number; valid: boolean } {
  const port = Number(draft)
  return {
    port,
    valid: Number.isInteger(port) && port >= CLIPPER_BRIDGE_PORT_MIN && port <= CLIPPER_BRIDGE_PORT_MAX,
  }
}

function bridgeStatusLabel(t: Translate, status: ClipperBridgeStatus | null, running: boolean): string {
  return running && status?.url ? t('r37.companion.bridgeRunning', { url: status.url }) : t('r37.companion.bridgeStopped')
}

function tokenStateLabel(t: Translate, configured: boolean): string {
  return t('r37.companion.tokenState', {
    state: configured ? t('r37.companion.tokenConfigured') : t('r37.companion.tokenNotConfigured'),
  })
}

function ExtensionHelpSection({
  bridge,
  protocolStatus,
  onToast,
}: {
  bridge: ClipperBridgeApi | undefined
  protocolStatus: DeepLinkProtocolStatus | null
  onToast: ToastFn
}) {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  const openExtensionDir = () => {
    openExtensionDirAction(bridge, busy, t, onToast, setNotice, setBusy)
  }

  return (
    <div className="mt-3 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper)]/85 px-3 py-2.5">
      <p className="gn-caption font-medium text-[var(--ink)]">{t('r37.companion.extensionTitle')}</p>
      <p className="gn-meta mt-1 text-[var(--ink-muted)]" role="status" data-r37-protocol-status>
        {t('r37.companion.protocolLabel')}: {protocolText(t, protocolStatus)}
      </p>
      <ul className="gn-meta mt-1.5 list-disc space-y-1 pl-4 text-[var(--ink-muted)]">
        <li>{t('r37.companion.chromiumSteps')}</li>
        <li>{t('r37.companion.firefoxSteps')}</li>
      </ul>
      <div className="mt-2">
        <EditorialButton
          variant="secondary"
          size="sm"
          icon={<FolderOpen size={14} />}
          disabled={!bridge || busy}
          onClick={openExtensionDir}
          data-clip-companion-action="open-dir"
        >
          {t('r37.companion.openExtensionDir')}
        </EditorialButton>
      </div>
      {notice && <p role="status" className="gn-meta mt-1.5 break-all text-[var(--ink-muted)]">{notice}</p>}
    </div>
  )
}

function LoopbackBridgeSection({
  settings,
  bridge,
  onToast,
}: {
  settings: DesktopSettingsV1
  bridge: ClipperBridgeApi | undefined
  onToast: ToastFn
}) {
  const { t } = useI18n()
  const storedPort = sanitizeClipperBridgePort(
    settings.desktop.clipperBridge?.port ?? CLIPPER_BRIDGE_DEFAULT_PORT,
    CLIPPER_BRIDGE_DEFAULT_PORT,
  )
  const [status, setStatus] = useState<ClipperBridgeStatus | null>(null)
  const [portDraft, setPortDraft] = useState(String(storedPort))
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    return loadBridgeStatus(bridge, (next) => {
      setStatus(next)
      setPortDraft(String(next.port))
    })
  }, [bridge])

  const enabled = status?.enabled ?? settings.desktop.clipperBridge?.enabled ?? false
  const running = status?.running === true
  const tokenConfigured = status?.tokenConfigured === true
  const { port: parsedPort, valid: portValid } = resolvePortDraft(portDraft)
  const controlsDisabled = !bridge || busy
  const invalidPort = () =>
    onToast(t('r37.companion.portInvalid', { min: CLIPPER_BRIDGE_PORT_MIN, max: CLIPPER_BRIDGE_PORT_MAX }), 'error')

  const applyConfigure = (patch: ClipperBridgeConfigureInput) => {
    setNotice('')
    configureBridgeAction(bridge, busy, patch, t, onToast, (next) => {
      setStatus(next)
      setPortDraft(String(next.port))
      updateSettings((prev) => ({
        ...prev,
        desktop: {
          ...prev.desktop,
          clipperBridge: { enabled: next.enabled, port: next.port },
        },
      }))
    }, setBusy)
  }

  const toggleBridge = (nextEnabled: boolean) => {
    if (nextEnabled && !portValid) {
      invalidPort()
      return
    }
    applyConfigure({ enabled: nextEnabled, ...(portValid ? { port: parsedPort } : {}) })
  }

  const applyPort = () => {
    if (!portValid) {
      invalidPort()
      return
    }
    applyConfigure({ enabled, port: parsedPort })
  }

  const copyToken = () => {
    copyTokenAction(bridge, busy, t, onToast, setNotice, setStatus, setBusy)
  }

  const rotateToken = () => {
    rotateTokenAction(bridge, busy, t, onToast, setNotice, setStatus, setBusy)
  }

  return (
    <div className="mt-2.5 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper)]/85 px-3 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="gn-caption font-medium text-[var(--ink)]">{t('r37.companion.loopbackTitle')}</p>
          <p className="gn-meta mt-0.5 text-[var(--ink-muted)]">{t('r37.companion.loopbackDesc')}</p>
        </div>
        <EditorialToggle
          ariaLabel={t('r37.companion.loopbackTitle')}
          checked={enabled}
          disabled={controlsDisabled}
          onChange={toggleBridge}
        />
      </div>

      <div className="mt-2.5 flex flex-wrap items-end gap-2">
        <label htmlFor="gn-r37-bridge-port" className="gn-meta font-medium text-[var(--ink-muted)]">
          {t('r37.companion.portLabel')}
        </label>
        <input
          id="gn-r37-bridge-port"
          type="number"
          min={CLIPPER_BRIDGE_PORT_MIN}
          max={CLIPPER_BRIDGE_PORT_MAX}
          value={portDraft}
          onChange={(event) => setPortDraft(event.target.value)}
          aria-invalid={!portValid}
          className="gn-input gn-caption h-8 w-28"
        />
        <EditorialButton
          variant="secondary"
          size="sm"
          disabled={controlsDisabled || !portValid}
          onClick={applyPort}
          data-clip-companion-action="apply-port"
        >
          {t('r37.companion.applyPort')}
        </EditorialButton>
      </div>

      <div className="mt-2 space-y-1">
        <p className="gn-meta text-[var(--ink-muted)]" role="status" data-r37-bridge-status>
          {bridgeStatusLabel(t, status, running)}
        </p>
        {status?.lastError && (
          <p role="alert" className="gn-meta text-[var(--vermilion)]">{status.lastError}</p>
        )}
        <p className="gn-meta text-[var(--ink-muted)]" data-r37-token-state>
          {tokenStateLabel(t, tokenConfigured)}
        </p>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <EditorialButton
          variant="secondary"
          size="sm"
          icon={<Copy size={14} />}
          disabled={controlsDisabled}
          onClick={copyToken}
          data-clip-companion-action="copy-token"
        >
          {t('r37.companion.copyToken')}
        </EditorialButton>
        <EditorialButton
          variant="danger"
          size="sm"
          icon={<KeyRound size={14} />}
          disabled={controlsDisabled}
          onClick={rotateToken}
          data-clip-companion-action="rotate-token"
        >
          {t('r37.companion.rotateToken')}
        </EditorialButton>
      </div>
      <p className="gn-meta mt-1.5 text-[var(--ink-subtle)]">{t('r37.companion.rotateHint')}</p>
      {notice && <p role="status" className="gn-meta mt-1.5 break-all text-[var(--ink-muted)]">{notice}</p>}
    </div>
  )
}

function BookmarkletSection({ onToast }: { onToast: ToastFn }) {
  const { t } = useI18n()
  const [copied, setCopied] = useState(false)

  const copyBookmarklet = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
      await navigator.clipboard.writeText(CLIP_BOOKMARKLET)
      setCopied(true)
      onToast(t('r23.deeplink.bookmarkletCopied'), 'success')
    } catch {
      onToast(t('r23.deeplink.bookmarkletCopyFailed'), 'error')
    }
  }

  return (
    <div className="mt-2.5 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper)]/85 px-3 py-2.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="gn-caption font-semibold text-[var(--ink)]">{t('r23.deeplink.bookmarkletTitle')}</p>
          <p className="gn-meta mt-0.5 text-[var(--ink-muted)]">{t('r37.companion.bookmarkletDesc')}</p>
        </div>
        <EditorialButton
          variant="secondary"
          size="sm"
          icon={<Copy size={14} />}
          onClick={() => void copyBookmarklet()}
          data-clip-companion-action="copy-bookmarklet"
        >
          {t('r23.deeplink.bookmarkletCopy')}
        </EditorialButton>
      </div>
      <code className="mt-2 block max-h-24 overflow-y-auto break-all rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface)] px-2.5 py-2 gn-meta font-mono text-[var(--ink)]">
        {CLIP_BOOKMARKLET}
      </code>
      {copied && (
        <p role="status" className="gn-meta mt-1.5 text-[var(--ink-muted)]">
          {t('r23.deeplink.bookmarkletCopied')}
        </p>
      )}
    </div>
  )
}

/**
 * R37 设置页伴侣引导：协议状态、Chromium/Firefox 离线加载说明与扩展目录、
 * 默认关闭的本机回环接收端（127.0.0.1）开关/端口/口令，以及升级后的划词书签。
 */
export function ClipperCompanionCard({
  settings,
  protocolStatus,
  onToast,
}: {
  settings: DesktopSettingsV1
  protocolStatus: DeepLinkProtocolStatus | null
  onToast: ToastFn
}) {
  const { t } = useI18n()
  const [bridge] = useState(() => getR37Bridge()?.clipperBridge)

  return (
    <section
      aria-label={t('r37.companion.title')}
      data-settings-anchor="diagnostics-clipper-companion"
      className="gn-clip-companion mt-2 mb-4 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)] p-3.5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="gn-caption font-semibold text-[var(--ink)]">{t('r37.companion.title')}</p>
          <p className="gn-meta mt-0.5 text-[var(--ink-muted)]">{t('r37.companion.desc')}</p>
        </div>
        {!bridge && (
          <span className="gn-meta text-[var(--ink-subtle)]">{t('r37.companion.desktopOnlyHint')}</span>
        )}
      </div>

      <ExtensionHelpSection bridge={bridge} protocolStatus={protocolStatus} onToast={onToast} />
      <LoopbackBridgeSection settings={settings} bridge={bridge} onToast={onToast} />
      <BookmarkletSection onToast={onToast} />
    </section>
  )
}
