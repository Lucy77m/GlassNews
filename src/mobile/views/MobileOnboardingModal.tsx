import { MobileModalDialog } from './MobileModalDialog'
import { useState } from 'react'
import { Globe, Languages, ShieldCheck, Sparkles } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { UiLocale } from '@/i18n'
import { PAPER_THEMES } from '@/styles/palette'
import type { MobileSettings } from '@/mobile/storage'
import type { MobileTranslateFn } from './time-format'

/* i18n-exempt-start: native language endonyms for locale switcher */
const ONBOARDING_LOCALES: Array<{ id: UiLocale; label: string }> = [
  { id: 'zh-CN', label: '简体中文' },
  { id: 'en-US', label: 'English' },
  { id: 'ja-JP', label: '日本語' },
  { id: 'ko-KR', label: '한국어' },
]
/* i18n-exempt-end */

export interface MobileOnboardingModalProps {
  settings: MobileSettings
  t: MobileTranslateFn
  onUpdateSettings: (patch: Partial<MobileSettings>) => Promise<void>
}

/**
 * Stage A4 W5 — two-step first-launch onboarding:
 * 1) language + live 5-paper preview; 2) network mode + Zero-AI First explanation.
 * Skippable at any time; legacy libraries are auto-marked complete by the storage migration.
 */
export function MobileOnboardingModal({ settings, t, onUpdateSettings }: MobileOnboardingModalProps) {
  const [step, setStep] = useState<0 | 1>(0)
  const selectedTheme = PAPER_THEMES.find((theme) => theme.id === settings.paperTheme) ?? PAPER_THEMES[0]!
  const isDarkPreview = selectedTheme.isDark

  const finish = async () => {
    await onUpdateSettings({ onboardingCompleted: true })
  }

  return (
    <MobileModalDialog
      onDismiss={() => { if (step === 1) setStep(0); else void finish() }}
      className="gn-mobile-dialog fixed inset-0 z-50 flex h-full w-full items-end justify-center bg-black/45 p-3 sm:items-center"
      aria-label={t('mobile.a4.onboarding.title')}
      data-testid="mobile-onboarding-modal"
    >
      <div className="gn-mobile-card flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden bg-[var(--sheet)]">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--rule)] p-4">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[var(--muted)]">
              {t('mobile.a4.onboarding.step', { step: step + 1 })}
            </p>
            <h2 className="gn-mobile-masthead-title mt-0.5 text-lg font-semibold text-[var(--ink)]">
              {t('mobile.a4.onboarding.title')}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => void finish()}
            className="gn-mobile-touch shrink-0 rounded-full border border-[var(--rule-strong)] px-3.5 text-xs font-medium text-[var(--ink)]"
            data-testid="onboarding-skip"
          >
            {t('mobile.a4.onboarding.skip')}
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          {step === 0 ? (
            <>
              <div className="space-y-1">
                <h3 className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--ink)]">
                  <Languages className="h-4 w-4" />
                  <span>{t('mobile.a4.onboarding.stepLanguageTitle')}</span>
                </h3>
                <p className="text-xs leading-relaxed text-[var(--muted)]">
                  {t('mobile.a4.onboarding.stepLanguageDesc')}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {ONBOARDING_LOCALES.map((locale) => (
                  <button
                    key={locale.id}
                    type="button"
                    onClick={() => void onUpdateSettings({ locale: locale.id })}
                    aria-pressed={settings.locale === locale.id}
                    data-testid={`onboarding-locale-${locale.id}`}
                    className={cn(
                      'gn-mobile-touch rounded-lg border px-3 text-xs font-medium',
                      settings.locale === locale.id
                        ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                        : 'border-[var(--rule)] bg-[var(--canvas)] text-[var(--ink)]',
                    )}
                  >
                    {locale.label}
                  </button>
                ))}
              </div>

              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  {PAPER_THEMES.map((theme) => (
                    <button
                      key={theme.id}
                      type="button"
                      onClick={() => void onUpdateSettings({ paperTheme: theme.id })}
                      aria-pressed={settings.paperTheme === theme.id}
                      data-testid={`onboarding-paper-${theme.id}`}
                      className={cn(
                        'gn-mobile-touch flex items-center gap-2 rounded-lg border px-3 text-left text-xs font-medium',
                        settings.paperTheme === theme.id
                          ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                          : 'border-[var(--rule)] bg-[var(--canvas)] text-[var(--ink)]',
                      )}
                    >
                      <span
                        className="h-4 w-4 shrink-0 rounded-full border border-black/20"
                        style={{ backgroundColor: theme.palette.canvas }}
                      />
                      <span className="truncate">{theme.label}</span>
                    </button>
                  ))}
                </div>

                <div
                  className="rounded-xl border p-4"
                  style={{
                    backgroundColor: selectedTheme.palette.paper,
                    borderColor: selectedTheme.palette.ruleStrong,
                    color: selectedTheme.palette.ink,
                  }}
                  data-testid="onboarding-paper-preview"
                  data-dark-preview={isDarkPreview ? 'true' : 'false'}
                >
                  <p
                    className="text-xs font-medium uppercase tracking-wider"
                    style={{ color: selectedTheme.palette.inkMuted }}
                  >
                    {t('mobile.a4.onboarding.paperPreview')} · {selectedTheme.inkLabel}
                  </p>
                  <h4 className="gn-mobile-masthead-title mt-1.5 text-base font-semibold leading-snug">
                    {t('mobile.a4.onboarding.previewHeadline')}
                  </h4>
                  <p
                    className="mt-1.5 text-xs leading-relaxed"
                    style={{ color: selectedTheme.palette.inkMuted }}
                  >
                    {t('mobile.a4.onboarding.previewBody')}
                  </p>
                  <div className="mt-3 flex items-center gap-2">
                    <span
                      className="h-1.5 flex-1 rounded-full"
                      style={{ backgroundColor: selectedTheme.palette.rule }}
                    />
                    <span
                      className="h-1.5 w-10 rounded-full"
                      style={{ backgroundColor: selectedTheme.palette.ink }}
                    />
                  </div>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="space-y-1">
                <h3 className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--ink)]">
                  <Globe className="h-4 w-4" />
                  <span>{t('mobile.a4.onboarding.stepModeTitle')}</span>
                </h3>
                <p className="text-xs leading-relaxed text-[var(--muted)]">
                  {t('mobile.a4.onboarding.stepModeDesc')}
                </p>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => void onUpdateSettings({ networkMode: 'cn-direct' })}
                  aria-pressed={settings.networkMode === 'cn-direct'}
                  data-testid="onboarding-mode-cn-direct"
                  className={cn(
                    'gn-mobile-touch flex w-full flex-col items-start gap-0.5 rounded-xl border p-3 text-left',
                    settings.networkMode === 'cn-direct'
                      ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                      : 'border-[var(--rule-strong)] bg-[var(--canvas)] text-[var(--ink)]',
                  )}
                >
                  <span className="text-sm font-semibold">{t('mobile.mode.cnDirect')}</span>
                  <span
                    className={cn(
                      'text-xs',
                      settings.networkMode === 'cn-direct' ? 'opacity-85' : 'text-[var(--muted)]',
                    )}
                  >
                    {t('mobile.a4.onboarding.cnDirectDesc')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void onUpdateSettings({ networkMode: 'global' })}
                  aria-pressed={settings.networkMode === 'global'}
                  data-testid="onboarding-mode-global"
                  className={cn(
                    'gn-mobile-touch flex w-full flex-col items-start gap-0.5 rounded-xl border p-3 text-left',
                    settings.networkMode === 'global'
                      ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                      : 'border-[var(--rule-strong)] bg-[var(--canvas)] text-[var(--ink)]',
                  )}
                >
                  <span className="text-sm font-semibold">{t('mobile.mode.global')}</span>
                  <span
                    className={cn(
                      'text-xs',
                      settings.networkMode === 'global' ? 'opacity-85' : 'text-[var(--muted)]',
                    )}
                  >
                    {t('mobile.a4.onboarding.globalDesc')}
                  </span>
                </button>
              </div>

              <div
                className="space-y-1.5 rounded-xl border border-[var(--rule-strong)] bg-[var(--canvas)] p-3"
                data-testid="onboarding-zero-ai"
              >
                <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--ink)]">
                  <ShieldCheck className="h-4 w-4" />
                  <span>{t('mobile.a4.onboarding.zeroAiTitle')}</span>
                </p>
                <p className="text-xs leading-relaxed text-[var(--muted)]">
                  {t('mobile.a4.onboarding.zeroAiDesc')}
                </p>
              </div>
            </>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-[var(--rule)] p-4">
          {step === 0 ? (
            <span className="inline-flex items-center gap-1 text-xs text-[var(--muted)]">
              <Sparkles className="h-3.5 w-3.5" />
              <span>{t('mobile.a4.onboarding.step', { step: 1 })}</span>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setStep(0)}
              className="gn-mobile-touch rounded-full border border-[var(--rule-strong)] px-3.5 text-xs font-medium text-[var(--ink)]"
              data-testid="onboarding-back"
            >
              {t('mobile.a4.onboarding.back')}
            </button>
          )}
          {step === 0 ? (
            <button
              type="button"
              onClick={() => setStep(1)}
              className="gn-mobile-touch rounded-full border border-[var(--ink)] bg-[var(--ink)] px-4 text-xs font-semibold text-[var(--canvas)]"
              data-testid="onboarding-next"
            >
              {t('mobile.a4.onboarding.next')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void finish()}
              className="gn-mobile-touch rounded-full border border-[var(--ink)] bg-[var(--ink)] px-4 text-xs font-semibold text-[var(--canvas)]"
              data-testid="onboarding-start"
            >
              {t('mobile.a4.onboarding.start')}
            </button>
          )}
        </div>
      </div>
    </MobileModalDialog>
  )
}
