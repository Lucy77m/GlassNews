import './bootstrap-platform'
import './mobile-fonts.css'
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
