import type { DesktopSettingsV1 } from '@/settings/schema'
import { CustomRssSubscriptions, type CustomRssSubscriptionsProps } from './CustomRssSubscriptions'
import { SourceKeywordFilters } from './SourceKeywordFilters'
import { SourceRefreshTools } from './SourceRefreshTools'

export function CustomRssAndToolsPanel({
  settings, onToast, onRefresh, ...subscriptions
}: CustomRssSubscriptionsProps & {
  settings: DesktopSettingsV1
  onToast: (message: string) => void
  onRefresh?: () => Promise<unknown>
}) {
  const sources = settings.sources
  return (
    <>
      <SourceKeywordFilters sources={sources} />
      <SourceRefreshTools sources={sources} onRefresh={onRefresh} onToast={onToast} />
      <CustomRssSubscriptions sources={sources} {...subscriptions} />
    </>
  )
}
