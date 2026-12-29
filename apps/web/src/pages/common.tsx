import { Component, useEffect, type ErrorInfo, type ReactNode } from 'react'
import { X } from 'lucide-react'

export function PageHeader({ eyebrow, title, description, actions }: {
  eyebrow: string
  title: string
  description: string
  actions?: ReactNode
}) {
  return (
    <section className="page-intro">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {actions && <div className="intro-actions">{actions}</div>}
    </section>
  )
}

export function ApiRequired() {
  return (
    <div className="empty-state">
      <strong>Server-backed mode is required</strong>
      <span>
        This screen reads operational data from the API. Set <code>VITE_API_BASE_URL</code> and sign in to an
        organization account. The local browser demo cannot show students, colleges, schedules or performance
        because those records live in the database, not in browser storage.
      </span>
    </div>
  )
}

export function Notice({ kind = 'info', children }: { kind?: 'info' | 'warning' | 'success' | 'error'; children: ReactNode }) {
  return (
    <div
      className={`notice notice-${kind}`}
      role={kind === 'error' ? 'alert' : 'status'}
      aria-live={kind === 'error' ? 'assertive' : 'polite'}
    >
      {children}
    </div>
  )
}

export function ErrorNotice({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="notice notice-error" role="alert">
      <span>{message}</span>
      {onRetry && <button type="button" className="button button-secondary button-small" onClick={onRetry}>Try again</button>}
    </div>
  )
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return <div className="notice notice-info" role="status">{label}</div>
}

export function Dialog({ title, subtitle, onClose, wide, children }: {
  title: string
  subtitle?: string
  onClose: () => void
  wide?: boolean
  children: ReactNode
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div className="modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <section className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
          <button className="icon-button" type="button" aria-label="Close dialog" onClick={onClose}><X size={17} /></button>
        </div>
        <div className="modal-body">{children}</div>
      </section>
    </div>
  )
}

export function EmptyPanel({
  title,
  detail,
  action,
}: {
  title: string
  detail: string
  action?: ReactNode
}) {
  return (
    <div className="empty-state">
      <strong>{title}</strong>
      <span>{detail}</span>
      {action && <div style={{ marginTop: 10 }}>{action}</div>}
    </div>
  )
}

const STATUS_TONES: Record<string, string> = {
  Interested: 'badge-green', Admitted: 'badge-green', Eligible: 'badge-green', Completed: 'badge-green',
  connected: 'badge-green', answered: 'badge-green', active: 'badge-green', sent: 'badge-green',
  'Callback requested': 'badge-gold', 'Follow-up': 'badge-gold', Contacted: 'badge-blue', Scheduled: 'badge-blue',
  scheduled: 'badge-blue', pending: 'badge-blue', queued: 'badge-blue', in_progress: 'badge-blue',
  New: 'badge-blue', draft: 'badge-gray', none: 'badge-gray', cancelled: 'badge-gray', archived: 'badge-gray',
  'Not interested': 'badge-red', 'Not Interested': 'badge-red', 'Opted out': 'badge-red', Unresolved: 'badge-red',
  'Not Answered': 'badge-purple', failed: 'badge-red', missed: 'badge-red', no_answer: 'badge-purple', error: 'badge-red',
  paused: 'badge-gold', unresolved: 'badge-gold', suppressed: 'badge-gold', holiday: 'badge-gold',
}

export function toneFor(status: string | null | undefined): string {
  return STATUS_TONES[status ?? ''] ?? 'badge-gray'
}

export function Badge({ value }: { value: string | null | undefined }) {
  if (!value) return null
  return <span className={`badge ${toneFor(value)}`}>{value.replaceAll('_', ' ')}</span>
}

export function formatMoney(paise: number | null | undefined): string {
  if (paise === null || paise === undefined) return '—'
  return `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export function toIsoRangeDate(value: string): string {
  return `${value}T23:59:59.999Z`
}

export function isoDateToday(): string {
  return new Date().toISOString().slice(0, 10)
}

export function isoDateDaysAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'The request failed.'
}

export class DashboardErrorBoundary extends Component<
  { children: ReactNode; resetKey?: string | number; title?: string },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode; resetKey?: string | number; title?: string }) {
    super(props)
    this.state = { hasError: false, message: '' }
  }

  static getDerivedStateFromError(error: unknown): { hasError: boolean; message: string } {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'Unexpected display error.',
    }
  }

  componentDidUpdate(prevProps: { resetKey?: string | number }) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, message: '' })
    }
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('Dashboard render failure:', error, info.componentStack)
  }

  render() {
    if (!this.state.hasError) return this.props.children
    return (
      <div className="panel" style={{ marginTop: 12 }}>
        <ErrorNotice
          message={`${this.props.title ?? 'This section failed to load.'} ${this.state.message}`.trim()}
          onRetry={() => this.setState({ hasError: false, message: '' })}
        />
      </div>
    )
  }
}
