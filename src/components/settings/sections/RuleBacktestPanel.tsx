import { useRef, useState } from 'react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { SelectField } from '@/components/common/Field'
import type { AutomationRuleConditions } from '@/contracts/automation'
import { BACKTEST_BROAD_RATIO, BACKTEST_DAYS, type BacktestDays, type RuleBacktestResult, type RuleBacktestSample } from '@/contracts/r35'
import { useI18n } from '@/i18n/useI18n'
import { getR35Bridge } from '@/platform/r35-bridge'

export type BacktestDraft = { conditions: AutomationRuleConditions; mute: boolean }

const isEmpty = ({ matchMode: _mode, excludeKeywords: _exclude, ...conditions }: AutomationRuleConditions) =>
  Object.values(conditions).every((value) => value === undefined || (Array.isArray(value) && value.length === 0))
const signatureOf = (draft: BacktestDraft | null, days: BacktestDays) => JSON.stringify([draft, days])

type RunState = { signature: string; result?: RuleBacktestResult; error?: 'form' | 'empty' | 'failed' }

/** 用本机保留的话题试跑正在编辑的规则；只读，不触发任何动作。`draft` 为 null 表示表单有填错的数字。 */
export function RuleBacktestPanel({ ruleId, draft }: { ruleId: string; draft: BacktestDraft | null }) {
  const { t } = useI18n()
  const bridge = getR35Bridge()
  const [days, setDays] = useState<BacktestDays>(7)
  const [running, setRunning] = useState(false)
  const [state, setState] = useState<RunState | null>(null)
  const latest = useRef(0)
  if (!bridge) return null

  const signature = signatureOf(draft, days)
  const run = async () => {
    const ticket = ++latest.current
    if (!draft || isEmpty(draft.conditions)) {
      setState({ signature, error: draft ? 'empty' : 'form' })
      return
    }
    setRunning(true)
    const result = await bridge.backtestRule({ ruleId, conditions: draft.conditions, actions: { mute: draft.mute }, days }).catch(() => null)
    if (ticket !== latest.current) return
    setRunning(false)
    setState(result ? { signature, result } : { signature, error: 'failed' })
  }

  return (
    <section aria-label={t('r35.backtest.title')} data-testid="rule-backtest" className="space-y-3 border-t border-[var(--rule)] pt-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <SelectField label={t('r35.backtest.title')} value={String(days)} onChange={(value) => setDays(BACKTEST_DAYS.find((item) => String(item) === value) ?? 7)}
          options={BACKTEST_DAYS.map((value) => ({ value: String(value), label: t('r35.backtest.range', { days: value }) }))} />
        <EditorialButton size="md" disabled={running} onClick={() => void run()}>{t(running ? 'r35.backtest.running' : 'r35.backtest.run')}</EditorialButton>
      </div>
      <p className="gn-meta text-[var(--ink-muted)]">{t('r35.backtest.hint')}</p>
      <div role="status" className="space-y-3">
        {state && state.signature !== signature && <p className="gn-caption text-[var(--ink-muted)]">{t('r35.backtest.stale')}</p>}
        {state?.error && state.signature === signature && <p className="gn-field-error">{t(`r35.backtest.${state.error}`)}</p>}
        {state?.result && state.signature === signature && <BacktestReport result={state.result} />}
      </div>
    </section>
  )
}

function BacktestReport({ result }: { result: RuleBacktestResult }) {
  const { t, locale } = useI18n()
  const { matched, total, newlyMuted, daily, samples, overlaps, estimated, oldestKept, days } = result
  if (total === 0) return <p className="gn-ui text-[var(--ink)]">{t('r35.backtest.noData')}</p>
  const day = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString(locale, { month: 'numeric', day: 'numeric' })
  const peak = Math.max(1, ...daily.map(({ count }) => count))
  const short = oldestKept !== undefined && Date.parse(oldestKept) > Date.now() - days * 86_400_000
  const notes = [
    matched === 0 && t('r35.backtest.narrow'),
    matched / total > BACKTEST_BROAD_RATIO && t('r35.backtest.broad'),
    newlyMuted !== undefined && matched > 0 && t('r35.backtest.muted', { count: newlyMuted }),
    estimated.length > 0 && t('r35.backtest.estimated', { names: estimated.map((kind) => t(`r35.backtest.hit.${kind}`)).join('、') }),
    short && t('r35.backtest.oldest', { date: new Date(oldestKept).toLocaleDateString(locale) }),
  ].filter((note) => note !== false)
  return (
    <>
      <p className="gn-ui font-semibold text-[var(--ink)]">
        {t('r35.backtest.summary', { matched, total, percent: Math.round((matched / total) * 100) })}
      </p>
      {notes.map((note) => <p key={note} className="gn-caption text-[var(--ink-muted)]">{note}</p>)}
      {matched > 0 && (
        <figure className="gn-backtest-days">
          <figcaption className="gn-meta text-[var(--ink-muted)]">{t('r35.backtest.daily')}</figcaption>
          <ol>
            {daily.map(({ date, count }) => (
              <li key={date} title={`${day(date)} · ${count}`}>
                <span className="sr-only">{`${day(date)}: ${count}`}</span>
                <span aria-hidden data-empty={count === 0 || undefined} style={{ height: `${Math.max(4, (count / peak) * 100)}%` }} />
              </li>
            ))}
          </ol>
          <p aria-hidden className="gn-meta flex justify-between text-[var(--ink-muted)]"><span>{day(daily[0]!.date)}</span><span>{day(daily.at(-1)!.date)}</span></p>
        </figure>
      )}
      {samples.length > 0 && (
        <div>
          <h3 className="gn-meta text-[var(--ink-muted)]">{t(newlyMuted === undefined ? 'r35.backtest.samples' : 'r35.backtest.mutedSamples')}</h3>
          <ul className="divide-y divide-[var(--rule)]">{samples.map((sample) => <BacktestSample key={sample.id} sample={sample} />)}</ul>
        </div>
      )}
      {overlaps.length > 0 && (
        <p className="gn-caption text-[var(--ink-muted)] [overflow-wrap:anywhere]">
          {t('r35.backtest.overlap')}{overlaps.map(({ name, count }) => `「${name}」${count}`).join('、')}
        </p>
      )}
    </>
  )
}

function BacktestSample({ sample: { headline, hits } }: { sample: RuleBacktestSample }) {
  const { t } = useI18n()
  return (
    <li className="py-1.5">
      <p className="gn-ui text-[var(--ink)] [overflow-wrap:anywhere]">{headline}</p>
      <p className="gn-meta text-[var(--ink-muted)]">
        {hits.map(({ kind, words }) => t(`r35.backtest.hit.${kind}`) + (words ?? []).map((word) => `「${word}」`).join('')).join(' · ')}
      </p>
    </li>
  )
}
