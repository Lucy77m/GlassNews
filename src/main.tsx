import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/newsreader/500.css'
import '@fontsource/newsreader/600.css'
import '@fontsource/newsreader/700.css'
import '@fontsource/newsreader/500-italic.css'
import '@fontsource-variable/noto-sans-sc'
import '@fontsource-variable/noto-serif-sc'
import './styles/globals.css'
import './styles/desktop/tokens.css'
import './styles/desktop/papers.css'
import './styles/desktop/marks.css'
import './styles/desktop/layout.css'
import './styles/desktop/typography.css'
import './styles/desktop/controls.css'
import './styles/desktop/states.css'
import './styles/desktop/realtime.css'
import './styles/desktop/front-page.css'
import './styles/desktop/heat.css'
import './styles/desktop/topic.css'
import './styles/desktop/reader.css'
import './styles/desktop/channels.css'
import './styles/desktop/watchlist.css'
import './styles/desktop/highlights.css'
import './styles/desktop/r34-knowledge.css'
import './styles/desktop/r35-signal.css'
import './styles/desktop/r36-library.css'
import './styles/desktop/r37-capture.css'
import './styles/desktop/ai-desk.css'
import './styles/desktop/settings.css'
import './styles/desktop/scrollbar.css'
import './styles/desktop/focus.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './app/App'
import { ErrorBoundary } from './components/common/ErrorBoundary'

import { flushAcknowledgedProgress } from './lib/progress-acknowledge'
import { installLocalDocDropZoneListener } from './lib/local-doc-drop-zone'
import { flushSettings } from './settings/store'
import { flushTranslations } from './lib/translation-store'
import { flushWorkspace } from './lib/workspace-store'

import { getPlatformAdapter } from './platform'
import { useI18n } from './i18n/useI18n'

// R37 W4：在 React 副作用注册全窗拖拽监听之前，先装好本地文档专属批量拖放区的捕获接管。
installLocalDocDropZoneListener()
const desktop = getPlatformAdapter().desktop
if (desktop?.platform === 'linux') document.documentElement.dataset.desktopOs = 'linux'

desktop?.onFlush?.(async () => {
  await Promise.all([flushSettings(), flushTranslations(), flushWorkspace(), flushAcknowledgedProgress()])
})

function AppRoot() {
  const { t } = useI18n()
  return (
    <StrictMode>
      <ErrorBoundary scope={t('common.appScope')}><App /></ErrorBoundary>
    </StrictMode>
  )
}

createRoot(document.getElementById('root')!).render(<AppRoot />)
