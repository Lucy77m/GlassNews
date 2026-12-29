import { useCallback, useEffect, useState } from 'react'
import { Clock, Mail, Plus, Save, Send, Trash2 } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { SelectField, TextField } from '@/components/common/Field'
import { ListState } from '@/components/common/PaneState'
import type { BriefingScheduleSlot, SmtpSettings } from '@/contracts/r21'
import { isClockTime, isMailAddress } from '@/lib/form-checks'
import { useUnsavedGuard } from '@/lib/unsaved-guard'
import { getR21Bridge } from '@/platform/r21-bridge'
import { updateSettings, useSettings } from '@/settings/store'
import { useI18n } from '@/i18n/useI18n'
import type { I18nKey } from '@/i18n'
import { cn } from '@/lib/utils'
import { CheckField } from '../../SettingsDialog'

const DAY_KEYS: I18nKey[] = [
  'r21.schedule.day0',
  'r21.schedule.day1',
  'r21.schedule.day2',
  'r21.schedule.day3',
  'r21.schedule.day4',
  'r21.schedule.day5',
  'r21.schedule.day6',
]

const EMPTY_SMTP: SmtpSettings = {
  enabled: false,
  host: '',
  port: 587,
  security: 'starttls',
  username: '',
  from: '',
  to: [],
  subjectPrefix: '[GlassNews]',
  hasPasswordConfigured: false,
}

type Notice = { text: string; failed?: boolean }

function FormNotice({ notice, dirty }: { notice: Notice | null; dirty: boolean }) {
  const { t } = useI18n()
  if (dirty && !notice?.failed) return <span className="gn-meta text-[var(--amber)]" role="status">{t('r31.watchlist.unsaved')}</span>
  if (!notice) return null
  return <span className={cn('gn-meta', notice.failed ? 'text-[var(--vermilion)]' : 'text-[var(--ink-muted)]')} role={notice.failed ? 'alert' : 'status'}>{notice.text}</span>
}

/** R21：24h 可视化定时时间轴编辑器（纯 SVG + React，零玻璃宿主）。 */
export function ScheduleTimelineEditor() {
  const { t } = useI18n()
  const [slots, setSlots] = useState<BriefingScheduleSlot[]>([])
  const [saved, setSaved] = useState<BriefingScheduleSlot[]>([])
  const [notice, setNotice] = useState<Notice | null>(null)
  const [load, setLoad] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [attempt, setAttempt] = useState(0)
  const [checked, setChecked] = useState(false)
  const dirty = JSON.stringify(slots) !== JSON.stringify(saved)
  useUnsavedGuard(t('r21.schedule.title'), dirty)

  useEffect(() => {
    const bridge = getR21Bridge()
    if (!bridge) {
      setLoad('ready')
      return
    }
    let alive = true
    void bridge.briefing.getScheduleSlots().then((list) => {
      if (!alive) return
      const next = Array.isArray(list) ? list : []
      setSlots(next)
      setSaved(next)
      setLoad('ready')
    }).catch(() => { if (alive) setLoad('failed') })
    return () => { alive = false }
  }, [attempt])

  const updateSlot = useCallback((id: string, patch: Partial<BriefingScheduleSlot>) => {
    setSlots((prev) => prev.map((slot) => (slot.id === id ? { ...slot, ...patch } : slot)))
  }, [])

  const toggleDay = (slot: BriefingScheduleSlot, day: number) => {
    const days = slot.days.includes(day) ? slot.days.filter((d) => d !== day) : [...slot.days, day].sort((a, b) => a - b)
    updateSlot(slot.id, { days: days.length > 0 ? days : [day] })
  }

  const addSlot = () => {
    const id = `slot-${Date.now().toString(36)}`
    setSlots((prev) => [
      ...prev,
      { id, time: '09:00', enabled: true, kind: 'briefing', days: [1, 2, 3, 4, 5], emailEnabled: false },
    ])
  }

  const save = async () => {
    const bridge = getR21Bridge()
    if (!bridge) return
    setChecked(true)
    setNotice(null)
    if (slots.some((slot) => !isClockTime(slot.time))) return
    try {
      const res = await bridge.briefing.saveScheduleSlots(slots)
      if (!res.ok) return setNotice({ text: res.error ?? t('r21.schedule.saveFailed'), failed: true })
      const next = res.slots ?? slots
      updateSettings((prev) => ({ ...prev, briefing: { ...prev.briefing, scheduleSlots: next } }))
      setSlots(next)
      setSaved(next)
      setNotice({ text: t('r21.schedule.saved') })
    } catch {
      setNotice({ text: t('r21.schedule.saveFailed'), failed: true })
    }
  }

  return (
    <section aria-label={t('r21.schedule.title')} data-r21-schedule="" className="space-y-3 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Clock size={14} className="text-[var(--accent)]" aria-hidden />
          <div>
            <h3 className="gn-caption font-semibold text-[var(--ink)]">{t('r21.schedule.title')}</h3>
            <p className="gn-meta text-[var(--ink-muted)]">{t('r21.schedule.desc')}</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <FormNotice notice={notice} dirty={dirty} />
          <EditorialButton size="sm" icon={<Plus size={14} />} onClick={addSlot} disabled={load !== 'ready'}>{t('r21.schedule.add')}</EditorialButton>
          <EditorialButton variant="primary" size="sm" icon={<Save size={14} />} onClick={() => void save()} disabled={load !== 'ready'}>{t('r21.schedule.save')}</EditorialButton>
        </div>
      </div>

      <svg role="img" aria-label={t('r21.schedule.timeline')} viewBox="0 0 720 34" className="h-9 w-full">
        <line x1="8" y1="24" x2="712" y2="24" stroke="var(--rule-strong)" strokeWidth="1" />
        {Array.from({ length: 24 }, (_, hour) => (
          <g key={hour}>
            <line x1={8 + (hour / 24) * 704} y1="19" x2={8 + (hour / 24) * 704} y2="29" stroke="var(--rule)" strokeWidth="1" />
            {hour % 6 === 0 && (
              <text x={8 + (hour / 24) * 704} y="12" textAnchor="middle" fontSize="9" fill="var(--ink-muted)">
                {String(hour).padStart(2, '0')}
              </text>
            )}
          </g>
        ))}
        {slots.filter((s) => s.enabled).map((slot) => {
          const [hh, mm] = slot.time.split(':').map(Number)
          const minutes = (Number.isFinite(hh) ? hh : 0) * 60 + (Number.isFinite(mm) ? mm : 0)
          const x = 8 + (minutes / 1440) * 704
          return (
            <circle
              key={slot.id}
              cx={x}
              cy="24"
              r="4.5"
              fill={slot.kind === 'weekly' ? 'var(--accent)' : 'var(--ink)'}
              stroke="var(--surface)"
              strokeWidth="1.5"
            />
          )
        })}
      </svg>

      {load === 'failed' ? (
        <ListState kind="error" title={t('r31.automation.scheduleFailed')}
          action={<EditorialButton size="sm" onClick={() => { setLoad('loading'); setAttempt((value) => value + 1) }}>{t('common.retry')}</EditorialButton>}>
          {t('r31.state.localReadHint')}
        </ListState>
      ) : load === 'ready' && slots.length === 0 ? (
        <ListState kind="empty" title={t('r21.schedule.empty')} />
      ) : (
        <ul className="space-y-2">
          {slots.map((slot) => (
            <li key={slot.id} className="flex flex-wrap items-end gap-3 border-b border-[var(--rule)] pb-3 last:border-b-0">
              <TextField type="time" label={t('r21.schedule.time')} value={slot.time} onChange={(time) => updateSlot(slot.id, { time })}
                error={checked && !isClockTime(slot.time) ? t('r31.form.time') : undefined} />
              <SelectField label={t('r21.schedule.kind')} value={slot.kind} onChange={(kind) => updateSlot(slot.id, { kind })}
                options={[{ value: 'briefing', label: t('r21.schedule.kindBriefing') }, { value: 'weekly', label: t('r21.schedule.kindWeekly') }]} />
              <div className="flex items-center gap-0.5" role="group" aria-label={t('r21.schedule.days')}>
                {DAY_KEYS.map((key, day) => (
                  <button key={key} type="button" aria-pressed={slot.days.includes(day)} className="gn-view-tab" onClick={() => toggleDay(slot, day)}>{t(key)}</button>
                ))}
              </div>
              <CheckField checked={slot.enabled} onChange={(enabled) => updateSlot(slot.id, { enabled })}>{t('r21.schedule.enabled')}</CheckField>
              <CheckField checked={slot.emailEnabled} onChange={(emailEnabled) => updateSlot(slot.id, { emailEnabled })}>{t('r21.schedule.email')}</CheckField>
              <EditorialButton
                type="button"
                aria-label={t('r21.schedule.remove')}
                title={t('r21.schedule.remove')}
                variant="icon" className="ml-auto size-8"
                onClick={() => setSlots((prev) => prev.filter((item) => item.id !== slot.id))}
              >
                <Trash2 size={14} aria-hidden />
              </EditorialButton>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

const SMTP_TEXT = ['host', 'port', 'username', 'from', 'to', 'subjectPrefix'] as const
type SmtpText = typeof SMTP_TEXT[number]
type SmtpForm = Record<SmtpText, string> & Pick<SmtpSettings, 'enabled' | 'security'>

const smtpForm = (stored: SmtpSettings): SmtpForm => ({
  enabled: stored.enabled, security: stored.security, host: stored.host, port: String(stored.port), username: stored.username,
  from: stored.from, to: stored.to.join(', '), subjectPrefix: stored.subjectPrefix,
})
const recipients = (raw: string) => raw.split(/[,\s;]+/).map((value) => value.trim()).filter(Boolean).slice(0, 20)

/** An enabled setup needs server, sender and recipient; a disabled one may stay unfinished, but not wrong. */
function smtpErrors(form: SmtpForm, t: ReturnType<typeof useI18n>['t']): Partial<Record<SmtpText, string>> {
  const needed = (value: string) => form.enabled && !value.trim() ? t('r31.form.neededForMail') : undefined
  const wrongRecipient = recipients(form.to).find((address) => !isMailAddress(address))
  const port = Number(form.port)
  return {
    host: needed(form.host),
    port: Number.isInteger(port) && port >= 1 && port <= 65535 ? undefined : t('r31.form.port'),
    from: needed(form.from) ?? (form.from.trim() && !isMailAddress(form.from) ? t('r31.form.mailAddress', { value: form.from.trim() }) : undefined),
    to: needed(form.to) ?? (wrongRecipient ? t('r31.form.mailAddress', { value: wrongRecipient }) : undefined),
  }
}

/** R21：SMTP 邮件投递配置卡（密码仅经 IPC 存入 safeStorage，不写入 settings.json）。 */
export function SmtpDeliveryCard() {
  const { t } = useI18n()
  const { settings } = useSettings()
  const stored = settings.briefing.smtp ?? EMPTY_SMTP
  const [draft, setDraft] = useState<SmtpForm | null>(null)
  const [errors, setErrors] = useState<Partial<Record<SmtpText, string>>>({})
  const [password, setPassword] = useState('')
  const [notice, setNotice] = useState<Notice | null>(null)
  const [busy, setBusy] = useState(false)
  const form = draft ?? smtpForm(stored)
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(smtpForm(stored))
  useUnsavedGuard(t('r21.smtp.title'), dirty || password !== '')

  const edit = <K extends keyof SmtpForm>(key: K, value: SmtpForm[K]) => {
    setDraft({ ...form, [key]: value })
    setErrors((prev) => ({ ...prev, [key]: undefined }))
    setNotice(null)
  }
  const persist = (next: SmtpSettings) => updateSettings((prev) => ({ ...prev, briefing: { ...prev.briefing, smtp: next } }))

  const saveSettings = () => {
    const found = smtpErrors(form, t)
    setErrors(found)
    if (Object.values(found).some(Boolean)) return
    persist({
      enabled: form.enabled, security: form.security, host: form.host.trim(), port: Number(form.port), username: form.username.trim(),
      from: form.from.trim(), to: recipients(form.to), subjectPrefix: form.subjectPrefix, hasPasswordConfigured: stored.hasPasswordConfigured,
    })
    setDraft(null)
    setNotice({ text: t('r21.smtp.saved') })
  }

  /** The password and the test mail are separate from the form, so neither saves half-typed settings. */
  const run = async (action: () => Promise<Notice>, failure: string) => {
    setBusy(true)
    setNotice(null)
    try {
      setNotice(await action())
    } catch {
      setNotice({ text: failure, failed: true })
    } finally {
      setBusy(false)
    }
  }
  const bridge = getR21Bridge()
  const savePassword = () => bridge && run(async () => {
    const res = await bridge.briefing.saveSmtpSecret(password.trim())
    if (!res.ok) return { text: res.error ?? t('settings.saveFailed'), failed: true }
    setPassword('')
    persist({ ...stored, hasPasswordConfigured: true })
    return { text: t('r21.smtp.passwordSaved') }
  }, t('settings.saveFailed'))
  const clearPassword = () => bridge && run(async () => {
    await bridge.briefing.deleteSmtpSecret()
    persist({ ...stored, hasPasswordConfigured: false })
    return { text: t('r21.smtp.passwordDeleted') }
  }, t('settings.saveFailed'))
  const sendTest = () => bridge && run(async () => {
    const res = await bridge.briefing.sendEmail({ subject: t('r21.smtp.testSubject'), text: t('r21.smtp.testBody') })
    return res.ok ? { text: t('r21.smtp.testSent') } : { text: res.error ?? res.skippedReason ?? t('r21.smtp.testFailed'), failed: true }
  }, t('r21.smtp.testFailed'))

  const text = (key: SmtpText, placeholder?: string) => (
    <TextField label={t(`r21.smtp.${key}`)} value={form[key]} error={errors[key]} placeholder={placeholder}
      inputMode={key === 'port' ? 'numeric' : undefined} onChange={(value) => edit(key, value)} />
  )

  return (
    <section data-settings-anchor="automation-smtp" aria-label={t('r21.smtp.title')} data-r21-smtp="" className="space-y-4 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)] p-4">
      <div className="flex items-start gap-2">
        <Mail size={14} className="mt-1 text-[var(--ink-muted)]" aria-hidden />
        <div>
          <h3 className="gn-ui font-semibold text-[var(--ink)]">{t('r21.smtp.title')}</h3>
          <p className="gn-meta text-[var(--ink-muted)]">{t('r21.smtp.desc')}</p>
        </div>
      </div>
      <CheckField checked={form.enabled} onChange={(value) => edit('enabled', value)}>{t('r21.smtp.enabled')}</CheckField>
      <div className="grid items-start gap-3 sm:grid-cols-2">
        {text('host', 'smtp.example.com')}
        {text('port')}
        <SelectField label={t('r21.smtp.security')} value={form.security} onChange={(value) => edit('security', value)}
          options={[{ value: 'tls', label: t('r21.smtp.tls') }, { value: 'starttls', label: t('r21.smtp.starttls') }]} />
        {text('username')}
        {text('from', 'bot@example.com')}
        {text('to', 'reader@example.com')}
        {text('subjectPrefix')}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <EditorialButton variant="primary" size="md" icon={<Save size={14} />} onClick={saveSettings}>{t('r21.smtp.save')}</EditorialButton>
        <EditorialButton size="md" icon={<Send size={14} />} disabled={busy} blockedReason={dirty ? t('r31.smtp.saveFirst') : undefined}
          onClick={() => void sendTest()}>{t('r21.smtp.sendTest')}</EditorialButton>
        <FormNotice notice={notice} dirty={dirty} />
      </div>
      <div className="flex flex-wrap items-end gap-2 border-t border-[var(--rule)] pt-3">
        <TextField type="password" autoComplete="off" className="w-full max-w-[280px]" label={t('r21.smtp.password')} value={password} onChange={setPassword}
          hint={stored.hasPasswordConfigured ? t('r21.smtp.passwordConfigured') : t('r21.smtp.passwordMissing')} />
        <div className="flex gap-2 pb-6">
          <EditorialButton size="md" disabled={busy || !password.trim()} onClick={() => void savePassword()}>{t('r21.smtp.savePassword')}</EditorialButton>
          <EditorialButton size="md" variant="ghost" disabled={busy || !stored.hasPasswordConfigured} onClick={() => void clearPassword()}>{t('r21.smtp.deletePassword')}</EditorialButton>
        </div>
      </div>
    </section>
  )
}
