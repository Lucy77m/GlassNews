export const summaryTitles = {
  reading: 'r29.context.readingOverview',
  automation: 'r29.context.automationOverview',
  agent: 'r29.context.agentOverview',
} as const
export type SummarySection = keyof typeof summaryTitles
