import { useCallback, useEffect, useState } from 'react'
import { Check, RefreshCw, Repeat2, X } from 'lucide-react'
import { apiRequest } from '../../apiClient'
import { Badge, EmptyPanel, ErrorNotice, Loading, Notice, formatDateTime, errorMessage } from '../common'
import type { ReassignmentRequestRow, ReassignmentStatus } from './featureCompletionModel'

const FILTERS: Array<{ value: ReassignmentStatus | 'all'; label: string }> = [
  { value: 'pending', label: 'Pending' },
  { value: 'applied', label: 'Applied' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'all', label: 'All' },
]

export function ReassignmentsPanel({
  apiMode,
  canManage,
}: {
  apiMode: boolean
  canManage: boolean
}) {
  const [status, setStatus] = useState<ReassignmentStatus | 'all'>('pending')
  const [requests, setRequests] = useState<ReassignmentRequestRow[]>([])
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [busyId, setBusyId] = useState<string | null>(null)

  const active = apiMode && canManage

  const load = useCallback(async () => {
    if (!active) return
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams({ status, limit: '50' })
      const result = await apiRequest<{
        requests: ReassignmentRequestRow[]
        counts: Record<string, number>
      }>(`/v1/reassignments?${params.toString()}`)
      setRequests(result.requests ?? [])
      setCounts(result.counts ?? {})
    } catch (loadError) {
      setError(errorMessage(loadError))
    } finally {
      setLoading(false)
    }
  }, [active, status])

  useEffect(() => { void load() }, [load])

  async function decide(requestId: string, action: 'approve' | 'reject') {
    const note = (notes[requestId] ?? '').trim()
    if (action === 'reject' && !note) {
      setError('Add a short note explaining the rejection before rejecting a reassignment.')
      return
    }
    setBusyId(requestId)
    setError(null)
    setMessage(null)
    try {
      await apiRequest(`/v1/reassignments/${requestId}/${action}`, {
        method: 'POST',
        body: JSON.stringify(note ? { note } : {}),
      })
      setMessage(action === 'approve' ? 'Reassignment approved and applied.' : 'Reassignment request rejected.')
      setNotes((current) => ({ ...current, [requestId]: '' }))
      await load()
    } catch (decisionError) {
      setError(errorMessage(decisionError))
    } finally {
      setBusyId(null)
    }
  }

  if (!active) return null

  return (
    <section className="panel" style={{ marginTop: 16 }} data-testid="reassignments-panel">
      <div className="section-head">
        <h2><Repeat2 size={18} /> Auto-reassignment approvals</h2>
        <div className="in-head-actions">
          <select
            aria-label="Filter reassignment requests"
            className="filter-select"
            value={status}
            onChange={(event) => setStatus(event.target.value as ReassignmentStatus | 'all')}
          >
            {FILTERS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}{typeof counts[option.value] === 'number' ? ` (${counts[option.value]})` : ''}
              </option>
            ))}
          </select>
          <button type="button" className="button button-secondary button-small" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      <p className="field-hint">
        Created when a lead reaches the configured number of completed follow-ups and the organization mode is
        <strong> approval required</strong>. Approving assigns the selected replacement counsellor immediately.
      </p>

      {message && <Notice kind="success">{message}</Notice>}
      {error && <ErrorNotice message={error} onRetry={() => void load()} />}
      {loading && <Loading label="Loading reassignment requests…" />}

      {!loading && requests.length === 0 && !error && (
        <EmptyPanel
          title="No reassignment requests"
          detail="Requests appear here when auto-reassignment is set to approval required and a lead crosses the follow-up threshold."
        />
      )}

      {requests.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Student</th>
                <th>From → To</th>
                <th>Follow-ups</th>
                <th>Reason</th>
                <th>Status</th>
                <th>Requested</th>
                <th>Decision</th>
              </tr>
            </thead>
            <tbody>
              {requests.map((request) => {
                const pending = request.status === 'pending'
                const busy = busyId === request.id
                return (
                  <tr key={request.id}>
                    <td><strong>{request.studentName ?? request.studentId}</strong></td>
                    <td>
                      {request.fromCounsellorName ?? 'Unassigned'} → <strong>{request.toCounsellorName ?? 'Unknown'}</strong>
                    </td>
                    <td>{request.followUpCount}</td>
                    <td>
                      <span>{request.triggerReason.replaceAll('_', ' ')}</span>
                      {request.selectionReason && <span className="lead-phone">{request.selectionReason}</span>}
                    </td>
                    <td><Badge value={request.status} /></td>
                    <td>{formatDateTime(request.createdAt)}</td>
                    <td>
                      {pending ? (
                        <div className="in-row-actions" style={{ flexWrap: 'wrap', gap: 6 }}>
                          <input
                            aria-label={`Decision note for ${request.studentName ?? request.studentId}`}
                            placeholder="Note (required to reject)"
                            value={notes[request.id] ?? ''}
                            onChange={(event) => setNotes((current) => ({ ...current, [request.id]: event.target.value }))}
                            style={{ minWidth: 180 }}
                          />
                          <button
                            type="button"
                            className="button button-primary button-small"
                            disabled={busy}
                            onClick={() => void decide(request.id, 'approve')}
                          >
                            <Check size={13} /> Approve
                          </button>
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            disabled={busy}
                            onClick={() => void decide(request.id, 'reject')}
                          >
                            <X size={13} /> Reject
                          </button>
                        </div>
                      ) : (
                        <span className="muted">
                          {request.decidedAt ? formatDateTime(request.decidedAt) : '—'}
                          {request.decisionNote ? ` · ${request.decisionNote}` : ''}
                        </span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
