import Switch from '@/components/liquid-glass/controls/Switch'
import { resolveEffectivePaperTheme } from '@/settings/apply'
import { useSettings } from '@/settings/store'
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
  const accentColor = getPaperPalette(resolveEffectivePaperTheme(settings)).accent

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
