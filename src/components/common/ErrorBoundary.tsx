import { Component, type ErrorInfo, type ReactNode } from 'react'
import { getPlatformAdapter } from '@/platform'
import { ContentState } from './ContentState'
import { EditorialButton } from './EditorialButton'
import { tr } from '@/i18n/runtime'

type ErrorBoundaryProps = {
  children: ReactNode
  /** Optional scope label so the user knows which surface failed (e.g. "主界面", "设置浮层"). */
  scope?: string
  onHome?: ()=>void
  /**
   * 兜底界面布局：`inline`（默认，跟随父级流式布局）或 `overlay`
   * （浮层专用：固定全屏居中，确保崩溃提示不会被浮层容器裁剪或吞掉点击）。
   */
  layout?: 'inline' | 'overlay'
}

type ErrorBoundaryState = {
  failed: boolean
  message?: string
  stack?: string
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { failed: false }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      failed: true,
      message: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    }
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error(`界面渲染失败${this.props.scope ? ` · ${this.props.scope}` : ''}`, error, info.componentStack) // i18n-exempt: developer console diagnostics
  }

  private reload = () => {
    if (typeof window !== 'undefined') window.location.reload()
  }

  private closeWindow = () => {
    void getPlatformAdapter().desktop?.closeWindow()
  }

  render() {
    if (!this.state.failed) return this.props.children

    if (this.props.onHome) {
      const retry=()=>this.setState({failed:false})
      return <ContentState title={tr('common.theCurrentInterfaceCannotBe')} kind="error" action={<>
        <EditorialButton onClick={retry}>{tr('r24.retry')}</EditorialButton>
        <EditorialButton onClick={()=>void navigator.clipboard.writeText('GlassNews / view-render-failure / '+this.props.scope)}>{tr('r24.copy')}</EditorialButton>
        <EditorialButton onClick={()=>{this.props.onHome?.();retry()}}>{tr('r24.home')}</EditorialButton>
      </>}>{this.state.message}</ContentState>
    }
    const adapter = getPlatformAdapter()
    const canCloseWindow = Boolean(adapter.desktop && adapter.capabilities.hasWindowControls)

    const fallback = (
      <ContentState
        title={this.props.scope ? tr('common.isTemporarilyUnavailable', { scope: this.props.scope }) : tr('common.theCurrentInterfaceCannotBe')}
        kind="error"
        action={
          <>
            <EditorialButton variant="primary" onClick={this.reload}>{tr('common.reloadApp')}</EditorialButton>
            {canCloseWindow && (
              <EditorialButton variant="secondary" onClick={this.closeWindow}>{tr('common.closeWindow')}</EditorialButton>
            )}
          </>
        }
      >
        <p>{tr('common.youCanReloadTheApp')}</p>
        {this.state.message && (
          <details className="mt-3 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] p-3">
            <summary className="gn-meta cursor-pointer text-[var(--ink-muted)]">{tr('common.errorDetails')}</summary>
            <pre className="gn-meta mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words text-[var(--ink-subtle)]">
              {this.state.message}
              {this.state.stack ? `\n${this.state.stack}` : ''}
            </pre>
          </details>
        )}
      </ContentState>
    )

    if (this.props.layout === 'overlay') {
      return (
        <div className="fixed inset-0 z-[70] flex items-center justify-center overflow-auto bg-[var(--canvas)]/97 p-8">
          {fallback}
        </div>
      )
    }

    return fallback
  }
}
