import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

// Source-level contracts cover both the public entry and its extracted implementations.
const modules: Record<string, string[]> = {
  'src/views/pulse/PulseView.tsx': [
    'usePulseNavigation.ts',
    'usePulseRail.tsx',
    'PulseDetail.tsx',
    'PulseTopicBody.tsx',
    'PulseTopicSummary.tsx',
  ],
  'src/views/channels/ChannelsView.tsx': [
    'useChannelOverview.ts',
    'useChannelFeed.ts',
    'ChannelRow.tsx',
    'channel-controls.tsx',
    'ChannelRailControls.tsx',
  ],
  'src/views/github/GitHubView.tsx': ['GitHubRepositoryRail.tsx'],
  'src/components/modals/QuickCaptureModal.tsx': [
    'CaptureActions.tsx',
    'CaptureFields.tsx',
    'CaptureTarget.tsx',
    'useCapturePanel.ts',
  ],
  'electron/translation-service.ts': [
    'translation-cache.ts',
    'translation-deepl.ts',
    'translation-llm.ts',
    'translation-prompts.ts',
    'translation-text.ts',
    'translation-types.ts',
  ],
  'electron/ipc/r22-discussions-ipc.ts': [
    'domains/discussions-ipc.ts',
  ],
  'electron/ipc/r23-experience-ipc.ts': [
    'domains/capture-ipc.ts',
  ],
}

export function readModuleSource(entry: string) {
  return [entry, ...(modules[entry] ?? []).map(file => join(dirname(entry), file))]
    .map(file => readFileSync(join(process.cwd(), file), 'utf8'))
    .join('\n')
}
