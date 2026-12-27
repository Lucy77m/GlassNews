import { ipcMain } from 'electron'
import { sanitizeAutomationSettings } from '../../../src/contracts/automation-settings'
import { BACKTEST_DAYS, type RuleBacktestInput, type RuleBacktestResult } from '../../../src/contracts/r35'
import { getDatabase } from '../../backend/database'
import { backtestRule } from '../../backend/rule-backtest'
import { asRecord } from '../../desktop-settings'
import { readStoredSettings } from '../../settings-service'
import type { MainIpcContext } from '../types'

export function parseBacktestInput(raw: unknown): RuleBacktestInput | null {
  const rec = asRecord(raw)
  const days = BACKTEST_DAYS.find((value) => value === rec.days)
  const [rule] = sanitizeAutomationSettings({ rules: [{ name: 'backtest', conditions: rec.conditions, actions: rec.actions }] }).rules
  if (!days || !rule) return null
  return {
    days, conditions: rule.conditions, actions: { mute: rule.actions.mute },
    ...(typeof rec.ruleId === 'string' && rec.ruleId ? { ruleId: rec.ruleId.slice(0, 80) } : {}),
  }
}

/** R35 仅此一个只读通道，由 registerTrustedIpc 统一校验调用方。 */
export function registerR35SignalIpc(_ctx: MainIpcContext): void {
  ipcMain.handle('r35:rule-backtest', (_event, raw: unknown): RuleBacktestResult | null => {
    const input = parseBacktestInput(raw)
    return input && backtestRule(getDatabase(), input, sanitizeAutomationSettings(asRecord(readStoredSettings()).automation).rules)
  })
}
