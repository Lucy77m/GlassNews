import { useLayer } from '@/lib/layer-stack'
import { useRequestScope } from '@/lib/use-request-scope'
import { useEffect, useEffectEvent, useState } from 'react'
import { Keyboard, RotateCcw } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { cn } from '@/lib/utils'
import { formatAcceleratorForDisplay, validateAccelerator } from '@/settings/defaults'
import { DEFAULT_CAPTURE_SHORTCUT } from '@/settings/schema'
import { useI18n } from '@/i18n/useI18n'

type ShortcutRecorderProps = {
  accelerator: string
  /** What this shortcut returns to; every action has its own. */
  defaultAccelerator?: string
  error?: string
  onCommit: (accelerator: string) => Promise<{ ok: boolean; error?: string }>
}

function eventToAccelerator(event: KeyboardEvent): string | null {
  const key = event.key
  const ignoredModifiers = new Set(['Control', 'Shift', 'Alt', 'Meta'])
  if (ignoredModifiers.has(key)) return null

  const parts: string[] = []
  if (event.ctrlKey || event.metaKey) parts.push('CommandOrControl')
  if (event.altKey) parts.push('Alt')
  if (event.shiftKey) parts.push('Shift')

  let main = key
  if (key === ' ') main = 'Space'
  else if (key.length === 1) main = key.toUpperCase()
  else if (key.startsWith('Arrow')) main = key.replace('Arrow', '')

  parts.push(main)
  return parts.join('+')
}

export function ShortcutRecorder({ accelerator, defaultAccelerator = DEFAULT_CAPTURE_SHORTCUT, error, onCommit }: ShortcutRecorderProps) {
  const { t } = useI18n()
  const [recording, setRecording] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)
  const displayTokens = formatAcceleratorForDisplay(accelerator, isMac)
    .split(isMac ? ' ' : ' + ')
    .filter(Boolean)

  const requests = useRequestScope()
  const commitShortcut = async (next: string) => {
    const current = requests.begin()
    setRecording(false)
    setLocalError(null)
    setSaving(true)
    try {
      const res = await onCommit(next)
      if (current() && !res.ok) setLocalError(res.error || t('settings.saveFailed'))
    } catch {
      if (current()) setLocalError(t('settings.saveFailed'))
    } finally {
      requests.finish(setSaving, current)
    }
  }
  const commitRecordedShortcut = useEffectEvent(commitShortcut)

  useLayer(recording, () => {
    setRecording(false)
    setLocalError(null)
  }, { kind: 'inline', covers: false })
  useEffect(() => {
    if (!recording) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') return
      event.preventDefault()
      event.stopPropagation()

      const next = eventToAccelerator(event)
      if (!next) return

      const check = validateAccelerator(next)
      if (!check.valid) {
        setLocalError(check.reason ?? t('settings.pleaseUseModifierKeyLetter'))
        return
      }

      void commitRecordedShortcut(next)
    }

    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [recording, t])

  const activeError = localError ?? error
  const isDefault = accelerator === defaultAccelerator

  return (
    <div className="flex flex-col items-end gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <div
          className={cn(
            'gn-meta inline-flex h-8 items-center gap-1 rounded-[var(--r-sm)] border px-3 tabular-nums',
            recording
              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'border-[var(--rule)] bg-[var(--surface-subtle)] text-[var(--ink)]',
          )}
        >
          {recording ? (
            <span className="font-medium">{t('settings.pleasePressTheNewKey')}</span>
          ) : (
            displayTokens.map((token, idx) => (
              <span key={`${token}-${idx}`} className="inline-flex items-center gap-1">
                {idx > 0 && <span className="text-[var(--ink-subtle)]">+</span>}
                <kbd className="gn-kbd">{token}</kbd>
              </span>
            ))
          )}
        </div>

        <EditorialButton
          variant={recording ? 'primary' : 'secondary'}
          size="sm"
          disabled={saving}
          icon={<Keyboard size={14} />}
          onClick={() => {
            setLocalError(null)
            setRecording((prev) => !prev)
          }}
        >
          {recording ? t('settings.waitForKeyPress') : t('settings.record')}
        </EditorialButton>

        {!isDefault && (
          <EditorialButton
            variant="secondary"
            size="sm"
            disabled={saving}
            icon={<RotateCcw size={14} />}
            onClick={() => void commitShortcut(defaultAccelerator)}
          >{t('common.restoreDefault')}</EditorialButton>
        )}
      </div>

      {activeError && <p role="alert" className="gn-field-error">{activeError}</p>}
    </div>
  )
}
