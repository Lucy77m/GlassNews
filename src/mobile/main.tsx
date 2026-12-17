import './bootstrap-platform'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/newsreader/500.css'
import '@fontsource/newsreader/600.css'
import '@fontsource/newsreader/700.css'
import '@fontsource/newsreader/500-italic.css'
import '../styles/globals.css'
import './mobile.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ErrorBoundary } from '@/components/common/ErrorBoundary'
import MobileApp from './MobileApp'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary scope="GlassNews Mobile">
      <MobileApp />
    </ErrorBoundary>
  </StrictMode>,
)
