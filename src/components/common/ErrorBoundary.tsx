import { Component, type ErrorInfo, type ReactNode } from 'react'
import { getPlatformAdapter } from '@/platform'
import { ContentState } from './ContentState'
import { EditorialButton } from './EditorialButton'

type ErrorBoundaryProps = {
  children: ReactNode
  /** Optional scope label so the user knows which surface failed (e.g. "主界面", "设置浮层"). */
  scope?: string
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
    console.error(`界面渲染失败${this.props.scope ? ` · ${this.props.scope}` : ''}`, error, info.componentStack)
  }

  private reload = () => {
    if (typeof window !== 'undefined') window.location.reload()
  }

  private closeWindow = () => {
    void getPlatformAdapter().desktop?.closeWindow()
  }

  render() {
    if (!this.state.failed) return this.props.children

    const adapter = getPlatformAdapter()
    const canCloseWindow = Boolean(adapter.desktop && adapter.capabilities.hasWindowControls)

    const fallback = (
      <ContentState
        title={this.props.scope ? `${this.props.scope}暂时无法显示` : '当前界面暂时无法显示'}
        error
        action={
          <>
            <EditorialButton variant="primary" onClick={this.reload}>
              重新载入应用
            </EditorialButton>
            {canCloseWindow && (
              <EditorialButton variant="secondary" onClick={this.closeWindow}>
                关闭窗口
              </EditorialButton>
            )}
          </>
        }
      >
        <p>可以重新载入应用，或通过导航切换到其他视图。</p>
        {this.state.message && (
          <details className="mt-3 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] p-3">
            <summary className="gn-meta cursor-pointer text-[var(--ink-muted)]">错误详情</summary>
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
