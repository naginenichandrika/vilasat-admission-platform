import { Component, type ErrorInfo, type ReactNode } from 'react'
import { AlertTriangle, RotateCcw } from 'lucide-react'

interface ErrorBoundaryProps {
  children: ReactNode
  title?: string
}

interface ErrorBoundaryState {
  error: Error | null
}

/**
 * Prevents a rendering error in one page or lazy chunk from blanking the whole
 * application. Navigation resets the boundary via its React key.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Page failed to render.', error, info.componentStack)
  }

  private reset = () => this.setState({ error: null })

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="empty-state error-boundary" role="alert">
        <AlertTriangle size={26} />
        <strong>{this.props.title ?? 'This section could not be displayed'}</strong>
        <span>{this.state.error.message || 'An unexpected error occurred while rendering this page.'}</span>
        <button type="button" className="button button-secondary" onClick={this.reset}>
          <RotateCcw size={15} /> Try again
        </button>
      </div>
    )
  }
}
