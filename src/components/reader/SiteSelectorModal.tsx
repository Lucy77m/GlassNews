import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useDialogFocus } from '@/lib/use-dialog-focus'
import { useI18n } from '@/i18n/useI18n'
import { validSelector } from '@/settings/site-selectors'
import { flushSettings, updateSettings } from '@/settings/store'

export async function saveSiteRule(host: string, value: string) {
  updateSettings(prev => {
    const customSiteSelectors = { ...prev.reading.customSiteSelectors }
    if (value) customSiteSelectors[host] = value.trim()
    else delete customSiteSelectors[host]
    return { ...prev, reading: { ...prev.reading, customSiteSelectors } }
  })
  await flushSettings()
}

export function SiteSelectorModal({ host, initial, full, onClose, onSave }: {
  host: string; initial?: string; full: boolean; onClose: () => void; onSave: (rule: string) => Promise<void>
}) {
  const { t } = useI18n()
  const ref = useRef<HTMLDivElement>(null)
  useDialogFocus(ref, onClose)
  const [value, setValue] = useState(initial ?? '')
  const [busy, setBusy] = useState(false)
  const valid = validSelector(value) && !full
  return createPortal(
    <div className="fixed inset-0 z-[200] grid place-items-center bg-[var(--scrim)]">
      <div ref={ref} role="dialog" aria-modal="true" aria-label={t('r33.selector')} tabIndex={-1}
        className="w-96 max-w-full space-y-4 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper)] p-5 text-[var(--ink)] shadow-lg">
        <label className="block">{t('r33.selector')} · {host}
          <input className="mt-3 w-full rounded border border-[var(--rule)] p-2" value={value}
            placeholder=".article-body" aria-invalid={!valid} onChange={event => setValue(event.target.value)} />
        </label>
        {!valid && <p role="status">{t(full ? 'r33.limit' : 'r33.invalid')}</p>}
        <div className="flex justify-end gap-4">
          <button type="button" onClick={onClose}>{t('common.cancel')}</button>
          <button type="button" disabled={!valid || busy} onClick={() => {
            setBusy(true)
            void onSave(value).finally(() => setBusy(false))
          }}>{t('common.save')}</button>
        </div>
      </div>
    </div>, document.body)
}
