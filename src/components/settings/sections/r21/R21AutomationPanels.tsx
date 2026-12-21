import { useCallback, useEffect, useState } from 'react'
import { Clock, Mail, Plus, Save, Send, Trash2 } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { BriefingScheduleSlot, SmtpSettings } from '@/contracts/r21'
import { getR21Bridge } from '@/platform/r21-bridge'
import { updateSettings, useSettings } from '@/settings/store'
import { useI18n } from '@/i18n/useI18n'
import type { I18nKey } from '@/i18n'

const DAY_KEYS: I18nKey[] = [
  'r21.schedule.day0',
  'r21.schedule.day1',
  'r21.schedule.day2',
  'r21.schedule.day3',
  'r21.schedule.day4',
  'r21.schedule.day5',
  'r21.schedule.day6',
]

function emptySmtp(): SmtpSettings {
  return {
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
}

/** R21：24h 可视化定时时间轴编辑器（纯 SVG + React，零玻璃宿主）。 */
export function ScheduleTimelineEditor() {
  const { t } = useI18n()
  const [slots, setSlots] = useState<BriefingScheduleSlot[]>([])
  const [status, setStatus] = useState('')
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    const bridge = getR21Bridge()
    if (!bridge) {
      setLoaded(true)
      return
    }
    void bridge.briefing
      .getScheduleSlots()
      .then((list) => setSlots(Array.isArray(list) ? list : []))
      .catch(() => setSlots([]))
      .finally(() => setLoaded(true))
  }, [])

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
    const res = await bridge.briefing.saveScheduleSlots(slots)
    if (res.ok) {
      updateSettings((prev) => ({ ...prev, briefing: { ...prev.briefing, scheduleSlots: res.slots ?? slots } }))
      setStatus(t('r21.schedule.saved'))
    } else {
      setStatus(res.error ?? t('r21.schedule.saveFailed'))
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
          <EditorialButton variant="secondary" size="sm" icon={<Plus size={12} />} onClick={addSlot}>{t('r21.schedule.add')}</EditorialButton>
          <EditorialButton variant="primary" size="sm" icon={<Save size={12} />} onClick={() => void save()}>{t('r21.schedule.save')}</EditorialButton>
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

      {loaded && slots.length === 0 ? (
        <p className="gn-caption text-[var(--ink-subtle)]">{t('r21.schedule.empty')}</p>
      ) : (
        <ul className="space-y-2">
          {slots.map((slot) => (
            <li key={slot.id} className="flex flex-wrap items-center gap-2 rounded-[var(--r-sm)] border border-[var(--rule)] px-2.5 py-2">
              <label className="gn-meta flex items-center gap-1 text-[var(--ink-muted)]">
                <span>{t('r21.schedule.time')}</span>
                <input
                  type="time"
                  aria-label={t('r21.schedule.time')}
                  value={slot.time}
                  onChange={(event) => updateSlot(slot.id, { time: event.target.value })}
                  className="gn-caption rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface)] px-1.5 py-0.5 text-[var(--ink)]"
                />
              </label>
              <label className="gn-meta flex items-center gap-1 text-[var(--ink-muted)]">
                <span>{t('r21.schedule.kind')}</span>
                <select
                  aria-label={t('r21.schedule.kind')}
                  value={slot.kind}
                  onChange={(event) => updateSlot(slot.id, { kind: event.target.value === 'weekly' ? 'weekly' : 'briefing' })}
                  className="gn-caption rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface)] px-1.5 py-0.5 text-[var(--ink)]"
                >
                  <option value="briefing">{t('r21.schedule.kindBriefing')}</option>
                  <option value="weekly">{t('r21.schedule.kindWeekly')}</option>
                </select>
              </label>
              <div className="flex items-center gap-1" role="group" aria-label={t('r21.schedule.days')}>
                {DAY_KEYS.map((key, day) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={slot.days.includes(day)}
                    className={`gn-meta cursor-pointer rounded-[var(--r-xs)] border px-1.5 py-0.5 ${slot.days.includes(day) ? 'border-[var(--accent)] text-[var(--accent)]' : 'border-[var(--rule)] text-[var(--ink-muted)]'}`}
                    onClick={() => toggleDay(slot, day)}
                  >{t(key)}</button>
                ))}
              </div>
              <label className="gn-meta flex items-center gap-1 text-[var(--ink-muted)]">
                <input type="checkbox" checked={slot.enabled} onChange={(event) => updateSlot(slot.id, { enabled: event.target.checked })} />
                {t('r21.schedule.enabled')}
              </label>
              <label className="gn-meta flex items-center gap-1 text-[var(--ink-muted)]">
                <input type="checkbox" checked={slot.emailEnabled} onChange={(event) => updateSlot(slot.id, { emailEnabled: event.target.checked })} />
                {t('r21.schedule.email')}
              </label>
              <button
                type="button"
                aria-label={t('r21.schedule.remove')}
                title={t('r21.schedule.remove')}
                className="gn-icon-btn ml-auto size-6"
                onClick={() => setSlots((prev) => prev.filter((item) => item.id !== slot.id))}
              >
                <Trash2 size={12} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {status && <p className="gn-meta text-[var(--ink-muted)]" role="status">{status}</p>}
    </section>
  )
}

/** R21：SMTP 邮件投递配置卡（密码仅经 IPC 存入 safeStorage，不写入 settings.json）。 */
export function SmtpDeliveryCard() {
  const { t } = useI18n()
  const { settings } = useSettings()
  const stored = settings.briefing.smtp ?? emptySmtp()
  const [form, setForm] = useState<SmtpSettings>(() => stored)
  const [toText, setToText] = useState(() => stored.to.join(', '))
  const [password, setPassword] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setForm(stored)
    setToText(stored.to.join(', '))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stored.host, stored.port, stored.security, stored.username, stored.from, stored.subjectPrefix, stored.enabled, stored.hasPasswordConfigured, stored.to.join(',')])

  const persist = (next: SmtpSettings) => {
    updateSettings((prev) => ({ ...prev, briefing: { ...prev.briefing, smtp: next } }))
  }

  const saveSettings = () => {
    const to = toText.split(/[,\s;]+/).map((v) => v.trim()).filter(Boolean).slice(0, 20)
    const next: SmtpSettings = { ...form, to, hasPasswordConfigured: stored.hasPasswordConfigured }
    setForm(next)
    persist(next)
    setStatus(t('r21.smtp.saved'))
  }

  const savePassword = async () => {
    const bridge = getR21Bridge()
    if (!bridge || !password.trim()) return
    setBusy(true)
    try {
      const res = await bridge.briefing.saveSmtpSecret(password.trim())
      if (res.ok) {
        setPassword('')
        setForm((prev) => ({ ...prev, hasPasswordConfigured: true }))
        persist({ ...form, to: toText.split(/[,\s;]+/).map((v) => v.trim()).filter(Boolean), hasPasswordConfigured: true })
        setStatus(t('r21.smtp.passwordSaved'))
      } else {
        setStatus(res.error ?? t('r21.smtp.testFailed'))
      }
    } finally {
      setBusy(false)
    }
  }

  const clearPassword = async () => {
    const bridge = getR21Bridge()
    if (!bridge) return
    await bridge.briefing.deleteSmtpSecret()
    setForm((prev) => ({ ...prev, hasPasswordConfigured: false }))
    persist({ ...form, to: toText.split(/[,\s;]+/).map((v) => v.trim()).filter(Boolean), hasPasswordConfigured: false })
    setStatus(t('r21.smtp.passwordDeleted'))
  }

  const sendTest = async () => {
    const bridge = getR21Bridge()
    if (!bridge) return
    setBusy(true)
    try {
      const res = await bridge.briefing.sendEmail({ subject: t('r21.smtp.testSubject'), text: t('r21.smtp.testBody') })
      setStatus(res.ok ? t('r21.smtp.testSent') : (res.error ?? res.skippedReason ?? t('r21.smtp.testFailed')))
    } finally {
      setBusy(false)
    }
  }

  const inputClass = 'gn-caption w-full rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface)] px-2 py-1 text-[var(--ink)]'

  return (
    <section data-settings-anchor="automation-smtp" aria-label={t('r21.smtp.title')} data-r21-smtp="" className="space-y-2.5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)] p-3">
      <div className="flex items-center gap-1.5">
        <Mail size={14} className="text-[var(--accent)]" aria-hidden />
        <div>
          <h3 className="gn-caption font-semibold text-[var(--ink)]">{t('r21.smtp.title')}</h3>
          <p className="gn-meta text-[var(--ink-muted)]">{t('r21.smtp.desc')}</p>
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="gn-meta space-y-1 text-[var(--ink-muted)]">
          <span className="flex items-center gap-1.5">
            <input type="checkbox" checked={form.enabled} onChange={(event) => setForm({ ...form, enabled: event.target.checked })} />
            {t('r21.smtp.enabled')}
          </span>
        </label>
        <label className="gn-meta space-y-1 text-[var(--ink-muted)]">
          <span>{t('r21.smtp.host')}</span>
          <input className={inputClass} value={form.host} onChange={(event) => setForm({ ...form, host: event.target.value })} placeholder="smtp.example.com" />
        </label>
        <label className="gn-meta space-y-1 text-[var(--ink-muted)]">
          <span>{t('r21.smtp.port')}</span>
          <input className={inputClass} type="number" value={form.port} onChange={(event) => setForm({ ...form, port: Number(event.target.value) || 587 })} />
        </label>
        <label className="gn-meta space-y-1 text-[var(--ink-muted)]">
          <span>{t('r21.smtp.security')}</span>
          <select className={inputClass} value={form.security} onChange={(event) => setForm({ ...form, security: event.target.value === 'tls' ? 'tls' : 'starttls' })}>
            <option value="tls">{t('r21.smtp.tls')}</option>
            <option value="starttls">{t('r21.smtp.starttls')}</option>
          </select>
        </label>
        <label className="gn-meta space-y-1 text-[var(--ink-muted)]">
          <span>{t('r21.smtp.username')}</span>
          <input className={inputClass} value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value })} />
        </label>
        <label className="gn-meta space-y-1 text-[var(--ink-muted)]">
          <span>{t('r21.smtp.from')}</span>
          <input className={inputClass} value={form.from} onChange={(event) => setForm({ ...form, from: event.target.value })} placeholder="bot@example.com" />
        </label>
        <label className="gn-meta space-y-1 text-[var(--ink-muted)]">
          <span>{t('r21.smtp.to')}</span>
          <input className={inputClass} value={toText} onChange={(event) => setToText(event.target.value)} placeholder="reader@example.com" />
        </label>
        <label className="gn-meta space-y-1 text-[var(--ink-muted)]">
          <span>{t('r21.smtp.subjectPrefix')}</span>
          <input className={inputClass} value={form.subjectPrefix} onChange={(event) => setForm({ ...form, subjectPrefix: event.target.value })} />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <input
          className={`${inputClass} max-w-[260px]`}
          type="password"
          autoComplete="off"
          aria-label={t('r21.smtp.password')}
          placeholder={t('r21.smtp.passwordPlaceholder')}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <EditorialButton variant="secondary" size="sm" disabled={busy || !password.trim()} onClick={() => void savePassword()}>{t('r21.smtp.savePassword')}</EditorialButton>
        <EditorialButton variant="ghost" size="sm" disabled={busy || !form.hasPasswordConfigured} onClick={() => void clearPassword()}>{t('r21.smtp.deletePassword')}</EditorialButton>
        <span className="gn-meta text-[var(--ink-muted)]">{form.hasPasswordConfigured ? t('r21.smtp.passwordConfigured') : t('r21.smtp.passwordMissing')}</span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <EditorialButton variant="primary" size="sm" icon={<Save size={12} />} onClick={saveSettings}>{t('r21.smtp.save')}</EditorialButton>
        <EditorialButton variant="secondary" size="sm" icon={<Send size={12} />} disabled={busy} onClick={() => void sendTest()}>{t('r21.smtp.sendTest')}</EditorialButton>
        {status && <span className="gn-meta text-[var(--ink-muted)]" role="status">{status}</span>}
      </div>
    </section>
  )
}
