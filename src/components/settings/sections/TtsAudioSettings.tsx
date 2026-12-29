import { EditorialButton } from '@/components/common/EditorialButton'
import { useUnsavedGuard } from '@/lib/unsaved-guard'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { BroadsheetTtsEngine, BroadsheetTtsSettings } from '@/contracts/r20'
import { useI18n } from '@/i18n/useI18n'
import { getR20Bridge } from '@/platform/r20-bridge'
import { useSettings, updateSettings } from '@/settings/store'

const ENGINES: BroadsheetTtsEngine[] = ['system', 'local-tts', 'openai-tts', 'edge-online']
const RATES = [0.8, 1, 1.2, 1.5, 1.75, 2] as const

function engineLabelKey(engine: BroadsheetTtsEngine) {
  return `r20.tts.engine.${engine === 'local-tts' ? 'localTts' : engine === 'openai-tts' ? 'openaiTts' : engine === 'edge-online' ? 'edgeOnline' : 'system'}` as const
}

export function TtsAudioSettings() {
  const { t } = useI18n()
  const { settings } = useSettings()
  const bridge = useMemo(() => getR20Bridge(), [])
  const tts: BroadsheetTtsSettings = settings.reading.tts ?? {}
  const [localKeyInput, setLocalKeyInput] = useState('')
  const [cloudKeyInput, setCloudKeyInput] = useState('')
  const [keyStatus, setKeyStatus] = useState({ hasLocalKeyConfigured: false, hasCloudKeyConfigured: false })
  const [message, setMessage] = useState<string | null>(null)
  const [testing, setTesting] = useState(false)
  useUnsavedGuard(t('r20.tts.title'), localKeyInput !== '' || cloudKeyInput !== '')

  const refreshStatus = useCallback(async () => {
    if (!bridge) return
    try {
      const status = await bridge.tts.getStatus()
      setKeyStatus(status)
    } catch {
      // ignore status failure
    }
  }, [bridge])

  useEffect(() => {
    void refreshStatus()
  }, [refreshStatus])

  const patchTts = (patch: Partial<BroadsheetTtsSettings>) => {
    updateSettings((prev) => ({
      ...prev,
      reading: { ...prev.reading, tts: { ...(prev.reading.tts ?? {}), ...patch } },
    }))
  }

  const saveKey = async (scope: 'local' | 'cloud') => {
    if (!bridge) return
    const raw = scope === 'local' ? localKeyInput : cloudKeyInput
    const result = await bridge.tts.saveApiKey(scope, raw)
    if (result.ok) {
      setMessage(t('r20.tts.keySaved'))
      if (scope === 'local') setLocalKeyInput('')
      else setCloudKeyInput('')
      await refreshStatus()
    } else {
      setMessage(result.error ?? t('r20.tts.testFail', { error: '' }))
    }
  }

  const deleteKey = async (scope: 'local' | 'cloud') => {
    if (!bridge) return
    const result = await bridge.tts.deleteApiKey(scope)
    if (result.ok) setMessage(t('r20.tts.keyDeleted'))
    await refreshStatus()
  }

  const runTest = async () => {
    if (!bridge || testing) return
    setTesting(true)
    setMessage(null)
    try {
      const result = await bridge.tts.testConnection({ engine: tts.engine ?? 'system' })
      if (result.ok) setMessage(t('r20.tts.testOk', { latency: result.latencyMs }))
      else setMessage(t('r20.tts.testFail', { error: result.error ?? '' }))
    } catch (error) {
      setMessage(t('r20.tts.testFail', { error: error instanceof Error ? error.message : '' }))
    } finally {
      setTesting(false)
    }
  }

  const localStatus = t(keyStatus.hasLocalKeyConfigured ? 'r20.tts.configured' : 'r20.tts.notConfigured')
  const cloudStatus = t(keyStatus.hasCloudKeyConfigured ? 'r20.tts.configured' : 'r20.tts.notConfigured')

  return (
    <section data-settings-anchor="reading-tts" aria-label={t('r20.tts.title')} data-tts-settings="" className="space-y-3 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)] p-3">
      <div>
        <h3 className="gn-caption font-semibold text-[var(--ink)]">{t('r20.tts.title')}</h3>
        <p className="gn-meta mt-0.5 text-[var(--ink-muted)]">{t('r20.tts.description')}</p>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <label className="gn-meta block text-[var(--ink-muted)]">
          <span>{t('r20.tts.engine')}</span>
          <select
            className="gn-caption mt-1 w-full cursor-pointer rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper)] px-2 py-1 text-[var(--ink)]"
            value={tts.engine ?? 'system'}
            onChange={(event) => patchTts({ engine: event.target.value as BroadsheetTtsEngine })}
          >
            {ENGINES.map((engine) => (
              <option key={engine} value={engine}>{t(engineLabelKey(engine))}</option>
            ))}
          </select>
        </label>
        <label className="gn-meta block text-[var(--ink-muted)]">
          <span>{t('r20.tts.rate')}</span>
          <select
            className="gn-caption mt-1 w-full cursor-pointer rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper)] px-2 py-1 text-[var(--ink)]"
            value={tts.rate ?? 1}
            onChange={(event) => patchTts({ rate: Number(event.target.value) })}
          >
            {RATES.map((rate) => (
              <option key={rate} value={rate}>{rate}x</option>
            ))}
          </select>
        </label>
      </div>

      <fieldset className="space-y-2 rounded-[var(--r-sm)] border border-[var(--rule)] p-2.5">
        <legend className="gn-meta px-1 font-semibold text-[var(--ink-muted)]">{t('r20.tts.engine.localTts')}</legend>
        <label className="gn-meta block text-[var(--ink-muted)]">
          <span>{t('r20.tts.localBaseUrl')}</span>
          <input
            type="url"
            value={tts.localBaseUrl ?? ''}
            onChange={(event) => patchTts({ localBaseUrl: event.target.value })}
            className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper)] px-2 py-1 text-[var(--ink)]"
          />
        </label>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="gn-meta block text-[var(--ink-muted)]">
            <span>{t('r20.tts.localVoice')}</span>
            <input
              value={tts.localVoice ?? ''}
              onChange={(event) => patchTts({ localVoice: event.target.value })}
              className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper)] px-2 py-1 text-[var(--ink)]"
            />
          </label>
          <label className="gn-meta block text-[var(--ink-muted)]">
            <span>{t('r20.tts.localModel')}</span>
            <input
              value={tts.localModel ?? ''}
              onChange={(event) => patchTts({ localModel: event.target.value })}
              className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper)] px-2 py-1 text-[var(--ink)]"
            />
          </label>
        </div>
        <label className="gn-caption flex items-center gap-2 text-[var(--ink-muted)]">
          <input
            type="checkbox"
            checked={tts.allowLanLocalTts === true}
            onChange={(event) => patchTts({ allowLanLocalTts: event.target.checked })}
          />
          <span>{t('r20.tts.allowLan')}</span>
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="password"
            aria-label={t('r20.tts.localKey')}
            placeholder={t('r20.tts.localKey')}
            value={localKeyInput}
            onChange={(event) => setLocalKeyInput(event.target.value)}
            className="gn-caption min-w-0 flex-1 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper)] px-2 py-1 text-[var(--ink)]"
          />
          <EditorialButton type="button" variant="plain" className="gn-meta border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-1 text-[var(--accent)]" onClick={() => void saveKey('local')}>
            {t('r20.tts.saveKey')}
          </EditorialButton>
          <EditorialButton type="button" variant="plain" className="gn-meta border border-[var(--rule)] px-2 py-1 text-[var(--ink-muted)]" onClick={() => void deleteKey('local')}>
            {t('r20.tts.deleteKey')}
          </EditorialButton>
        </div>
        <p className="gn-meta text-[var(--ink-subtle)]">{t('r20.tts.statusLocal', { status: localStatus })}</p>
      </fieldset>

      <fieldset className="space-y-2 rounded-[var(--r-sm)] border border-[var(--rule)] p-2.5">
        <legend className="gn-meta px-1 font-semibold text-[var(--ink-muted)]">{t('r20.tts.engine.openaiTts')}</legend>
        <label className="gn-meta block text-[var(--ink-muted)]">
          <span>{t('r20.tts.cloudBaseUrl')}</span>
          <input
            type="url"
            value={tts.cloudBaseUrl ?? ''}
            onChange={(event) => patchTts({ cloudBaseUrl: event.target.value })}
            className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper)] px-2 py-1 text-[var(--ink)]"
          />
        </label>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="gn-meta block text-[var(--ink-muted)]">
            <span>{t('r20.tts.cloudVoice')}</span>
            <input
              value={tts.cloudVoice ?? ''}
              onChange={(event) => patchTts({ cloudVoice: event.target.value })}
              className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper)] px-2 py-1 text-[var(--ink)]"
            />
          </label>
          <label className="gn-meta block text-[var(--ink-muted)]">
            <span>{t('r20.tts.cloudModel')}</span>
            <input
              value={tts.cloudModel ?? ''}
              onChange={(event) => patchTts({ cloudModel: event.target.value })}
              className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper)] px-2 py-1 text-[var(--ink)]"
            />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="password"
            aria-label={t('r20.tts.cloudKey')}
            placeholder={t('r20.tts.cloudKey')}
            value={cloudKeyInput}
            onChange={(event) => setCloudKeyInput(event.target.value)}
            className="gn-caption min-w-0 flex-1 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper)] px-2 py-1 text-[var(--ink)]"
          />
          <EditorialButton type="button" variant="plain" className="gn-meta border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-1 text-[var(--accent)]" onClick={() => void saveKey('cloud')}>
            {t('r20.tts.saveKey')}
          </EditorialButton>
          <EditorialButton type="button" variant="plain" className="gn-meta border border-[var(--rule)] px-2 py-1 text-[var(--ink-muted)]" onClick={() => void deleteKey('cloud')}>
            {t('r20.tts.deleteKey')}
          </EditorialButton>
        </div>
        <p className="gn-meta text-[var(--ink-subtle)]">{t('r20.tts.statusCloud', { status: cloudStatus })}</p>
      </fieldset>

      <fieldset className="space-y-2 rounded-[var(--r-sm)] border border-[var(--rule)] p-2.5">
        <legend className="gn-meta px-1 font-semibold text-[var(--ink-muted)]">{t('r20.tts.engine.edgeOnline')}</legend>
        <p className="gn-meta text-[var(--ink-subtle)]">{t('r20.tts.edgeHint')}</p>
        <label className="gn-caption flex items-start gap-2 text-[var(--ink-muted)]">
          <input
            type="checkbox"
            checked={tts.edgeOnlineEnabled === true}
            onChange={(event) => patchTts({ edgeOnlineEnabled: event.target.checked })}
          />
          <span>{t('r20.tts.edgeEnable')}</span>
        </label>
        <label className="gn-meta block text-[var(--ink-muted)]">
          <span>{t('r20.tts.edgeVoice')}</span>
          <input
            value={tts.edgeVoice ?? ''}
            onChange={(event) => patchTts({ edgeVoice: event.target.value })}
            className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper)] px-2 py-1 text-[var(--ink)]"
          />
        </label>
      </fieldset>

      <div className="flex flex-wrap items-center gap-2">
        <EditorialButton
          type="button"
          disabled={testing}
          variant="plain" className="gn-caption border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1.5 font-medium text-[var(--accent)] disabled:opacity-60"
          onClick={() => void runTest()}
        >
          {testing ? t('r20.tts.testing') : t('r20.tts.test')}
        </EditorialButton>
        <span className="gn-meta text-[var(--ink-muted)]" role="status">{message}</span>
      </div>
    </section>
  )
}
