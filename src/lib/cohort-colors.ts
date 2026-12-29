import { COHORT_PALETTE } from '@/styles/palette'

export const cohortColors = COHORT_PALETTE.map((day) =>
  `light-dark(${day}, color-mix(in srgb, ${day} 52%, var(--ink)))`
)
