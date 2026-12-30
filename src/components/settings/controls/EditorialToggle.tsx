import Switch from '@/components/liquid-glass/controls/Switch'
import { currentPaper, resolveEffectivePaperTheme } from '@/settings/apply'
import { useSettings } from '@/settings/store'
import { paperSpec } from '@/styles/desk-papers'
import { getPaperPalette } from '@/styles/palette'

type EditorialToggleProps = {
  checked: boolean
  onChange: (checked: boolean) => void
  ariaLabel: string
  disabled?: boolean
}

export function EditorialToggle({
  checked,
  onChange,
  ariaLabel,
  disabled = false,
}: EditorialToggleProps) {
  const { settings } = useSettings()
  const base = resolveEffectivePaperTheme(settings)
  // On a dark paper the accent is a pale tone that would swallow the white knob, so the base paper's is kept.
  const accentColor = base === 'charcoal-ink' ? getPaperPalette(base).accent : paperSpec(currentPaper(settings.appearance)).palette.accent

  return (
    <span className="inline-flex items-center overflow-visible">
      <Switch
        label=""
        ariaLabel={ariaLabel}
        size="sm"
        color={accentColor}
        checked={checked}
        onChange={onChange}
        disabled={disabled}
      />
    </span>
  )
}
