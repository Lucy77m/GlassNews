import type { HighlightColor } from '@/contracts/r8'
import type { HighlightCategory } from '@/contracts/r23'
import { tr } from '@/i18n/runtime'

export const COLOR_LABELS: Record<HighlightColor, string> = {
  get amber() { return tr('common.amber') },
  get pine() { return tr('common.pineGreen') },
  get vermilion() { return tr('common.cinnabar') },
}

export const CATEGORY_LABELS: Record<HighlightCategory, string> = {
  get fact() { return tr('r23.highlight.category.fact') },
  get insight() { return tr('r23.highlight.category.insight') },
  get quote() { return tr('r23.highlight.category.quote') },
  get verify() { return tr('r23.highlight.category.verify') },
}
