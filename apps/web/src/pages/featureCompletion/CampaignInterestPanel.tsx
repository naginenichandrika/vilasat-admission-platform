import { useCallback, useEffect, useState } from 'react'
import { Filter, Plus, RefreshCw, Save, Target } from 'lucide-react'
import { apiRequest } from '../../apiClient'
import { EmptyPanel, ErrorNotice, Loading, Notice, errorMessage, formatDateTime } from '../common'
import {
  CAMPAIGN_INTEREST_LEVELS,
  CAMPAIGN_INTEREST_STATUSES,
  interestStatusLabel,
  interestSummaryBuckets,
  type CampaignInterestLevel,
  type CampaignInterestStatus,
  type CampaignInterestSummary,
  type CampaignStudentRow,
} from './featureCompletionModel'

interface CampaignOption {
  id: string
  name: string
  status: string
  collegeId?: string
  collegeName?: string | null
}

interface SimpleStudent {
  id: string
  fullName: string
  phone: string
  status: string
}

interface InterestDraft {
  status: CampaignInterestStatus
  level: CampaignInterestLevel
  notes: string
}

function draftFromRow(row: CampaignStudentRow): InterestDraft {
  return {
    status: row.interestStatus ?? 'unknown',
    level: row.interestLevel ?? 'unknown',
    notes: row.interestNotes ?? '',
  }
}

/**
 * API-mode campaign interest tracker. Reads campaign students and the
 * server-computed interest summary, and updates per-student interest via
 * PATCH /v1/campaigns/:id/students/:studentId/interest. Mutation availability
 * still follows server authorization (admins/managers or the assigned
 * counsellor only).
 */
export function CampaignInterestPanel({
  apiMode,
  canManage,
}: {
  apiMode: boolean
  canManage: boolean
}) {
  const [campaigns, setCampaigns] = useState<CampaignOption[]>([])
  const [campaignId, setCampaignId] = useState('')
  const [campaignsLoading, setCampaignsLoading] = useState(false)
  const [campaignsError, setCampaignsError] = useState<string | null>(null)

  const [rows, setRows] = useState<CampaignStudentRow[]>([])
  const [summary, setSummary] = useState<CampaignInterestSummary | null>(null)
  const [rowsLoading, setRowsLoading] = useState(false)
  const [rowsError, setRowsError] = useState<string | null>(null)
  const [statusFilter, setStatusFilter] = useState<'' | CampaignInterestStatus>('')
  const [levelFilter, setLevelFilter] = useState<'' | CampaignInterestLevel>('')
  const [drafts, setDrafts] = useState<Record<string, InterestDraft>>({})
  const [savingId, setSavingId] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const [addOpen, setAddOpen] = useState(false)
  const [allStudents, setAllStudents] = useState<SimpleStudent[]>([])
  const [addSelected, setAddSelected] = useState<string[]>([])
  const [addLoading, setAddLoading] = useState(false)
  const [addBusy, setAddBusy] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)

  const loadCampaigns = useCallback(async () => {
    if (!apiMode) return
    setCampaignsLoading(true)
    setCampaignsError(null)
    try {
      const result = await apiRequest<{ campaigns: CampaignOption[] }>('/v1/campaigns?limit=100')
      const list = result.campaigns ?? []
      setCampaigns(list)
      setCampaignId((current) => {
        if (current && list.some((campaign) => campaign.id === current)) return current
        return (list.find((campaign) => campaign.status === 'active') ?? list[0])?.id ?? ''
      })
    } catch (loadError) {
      setCampaignsError(errorMessage(loadError))
    } finally {
      setCampaignsLoading(false)
    }
  }, [apiMode])

  useEffect(() => { void loadCampaigns() }, [loadCampaigns])

  const loadStudents = useCallback(async () => {
    if (!apiMode || !campaignId) return
    setRowsLoading(true)
    setRowsError(null)
    try {
      const params = new URLSearchParams({ limit: '100', offset: '0' })
      if (statusFilter) params.set('interestStatus', statusFilter)
      if (levelFilter) params.set('interestLevel', levelFilter)
      const result = await apiRequest<{
        students: CampaignStudentRow[]
        interestSummary: CampaignInterestSummary
      }>(`/v1/campaigns/${campaignId}/students?${params.toString()}`)
      const nextRows = result.students ?? []
      setRows(nextRows)
      setSummary(result.interestSummary ?? null)
      setDrafts(Object.fromEntries(nextRows.map((row) => [row.id, draftFromRow(row)])))
    } catch (loadError) {
      setRowsError(errorMessage(loadError))
    } finally {
      setRowsLoading(false)
    }
  }, [apiMode, campaignId, statusFilter, levelFilter])

  useEffect(() => { void loadStudents() }, [loadStudents])

  const loadAllStudents = useCallback(async () => {
    setAddLoading(true)
    setAddError(null)
    try {
      const result = await apiRequest<{ students: SimpleStudent[] }>('/v1/students?limit=100&status=all')
      setAllStudents(result.students ?? [])
    } catch (loadError) {
      setAddError(errorMessage(loadError))
    } finally {
      setAddLoading(false)
    }
  }, [])

  if (!apiMode) return null

  const selectedCampaign = campaigns.find((campaign) => campaign.id === campaignId) ?? null
  const inCampaign = new Set(rows.map((row) => row.id))

  async function saveInterest(row: CampaignStudentRow) {
    const draft = drafts[row.id]
    if (!draft) return
    setSavingId(row.id)
    setRowsError(null)
    setMessage(null)
    try {
      await apiRequest(`/v1/campaigns/${campaignId}/students/${row.id}/interest`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: draft.status,
          level: draft.level,
          notes: draft.notes.trim() ? draft.notes.trim() : null,
        }),
      })
      setMessage(`Interest updated for ${row.fullName}.`)
      await loadStudents()
    } catch (saveError) {
      setRowsError(errorMessage(saveError))
    } finally {
      setSavingId(null)
    }
  }

  async function addStudentsToCampaign() {
    if (addSelected.length === 0) {
      setAddError('Select at least one student.')
      return
    }
    setAddBusy(true)
    setAddError(null)
    setMessage(null)
    try {
      const result = await apiRequest<{ added: number }>(`/v1/campaigns/${campaignId}/students`, {
        method: 'POST',
        body: JSON.stringify({ studentIds: addSelected }),
      })
      setMessage(`${result.added} student${result.added === 1 ? '' : 's'} added to ${selectedCampaign?.name ?? 'campaign'}.`)
      setAddSelected([])
      setAddOpen(false)
      await loadStudents()
    } catch (addSubmitError) {
      setAddError(errorMessage(addSubmitError))
    } finally {
      setAddBusy(false)
    }
  }

  return (
    <section className="panel" style={{ marginTop: 16 }} data-testid="campaign-interest-panel">
      <div className="section-head">
        <h2><Target size={18} /> Campaign interest (server data)</h2>
        <div className="in-head-actions">
          <select
            aria-label="Select campaign"
            className="filter-select"
            value={campaignId}
            onChange={(event) => { setCampaignId(event.target.value); setMessage(null) }}
            disabled={campaignsLoading || campaigns.length === 0}
          >
            {campaigns.length === 0 && <option value="">No campaigns</option>}
            {campaigns.map((campaign) => (
              <option key={campaign.id} value={campaign.id}>
                {campaign.name} ({campaign.status})
              </option>
            ))}
          </select>
          <button type="button" className="button button-secondary button-small" onClick={() => void Promise.all([loadCampaigns(), loadStudents()])} disabled={rowsLoading}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>
      <p className="field-hint">
        Tracks per-campaign student interest stored on the server (<code>campaign_students</code>). Statuses are saved
        with audit history; the summary counts come from <code>GET /v1/campaigns/:id/students</code>.
      </p>

      {campaignsError && <ErrorNotice message={campaignsError} onRetry={() => void loadCampaigns()} />}
      {campaignsLoading && <Loading label="Loading campaigns…" />}

      {!campaignsLoading && !campaignsError && campaigns.length === 0 && (
        <EmptyPanel title="No API campaigns yet" detail="Create a campaign through the API or campaign builder, then add students to track interest here." />
      )}

      {campaignId && (
        <>
          {summary && (
            <div className="sm-summary-grid" style={{ marginBottom: 12 }} aria-label="Campaign interest summary">
              {interestSummaryBuckets(summary).map((bucket) => (
                <div key={bucket.label} className="setting-card" style={{ padding: '10px 12px' }} data-testid={`interest-bucket-${bucket.label.toLowerCase().replaceAll(' ', '-')}`}>
                  <div className="muted" style={{ fontSize: 11 }}>{bucket.label}</div>
                  <strong style={{ fontSize: 20 }}>{bucket.value}</strong>
                </div>
              ))}
            </div>
          )}

          <div className="in-row-actions" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
            <span className="muted" style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Filter size={13} /> Filters
            </span>
            <select
              aria-label="Filter by interest status"
              className="filter-select"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as '' | CampaignInterestStatus)}
            >
              <option value="">All statuses</option>
              {CAMPAIGN_INTEREST_STATUSES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
            <select
              aria-label="Filter by interest level"
              className="filter-select"
              value={levelFilter}
              onChange={(event) => setLevelFilter(event.target.value as '' | CampaignInterestLevel)}
            >
              <option value="">All levels</option>
              {CAMPAIGN_INTEREST_LEVELS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
            {canManage && (
              <button
                type="button"
                className="button button-secondary button-small"
                onClick={() => {
                  setAddOpen((open) => !open)
                  if (!addOpen) void loadAllStudents()
                }}
                data-testid="campaign-add-students-toggle"
              >
                <Plus size={14} /> {addOpen ? 'Close add students' : 'Add students'}
              </button>
            )}
          </div>

          {message && <Notice kind="success">{message}</Notice>}
          {rowsError && <ErrorNotice message={rowsError} onRetry={() => void loadStudents()} />}

          {addOpen && canManage && (
            <div className="setting-card" style={{ marginBottom: 12 }} data-testid="campaign-add-students">
              <div className="section-head">
                <h3 style={{ margin: 0 }}>Add students to {selectedCampaign?.name ?? 'campaign'}</h3>
                <button type="button" className="button button-secondary button-small" onClick={() => void loadAllStudents()} disabled={addLoading}>
                  <RefreshCw size={14} /> Reload
                </button>
              </div>
              {addError && <ErrorNotice message={addError} />}
              {addLoading && <Loading label="Loading students…" />}
              {!addLoading && allStudents.length > 0 && (
                <div style={{ maxHeight: 200, overflowY: 'auto', border: '1px solid var(--border, #e2e8f0)', borderRadius: 8, padding: 8 }}>
                  {allStudents.map((student) => {
                    const already = inCampaign.has(student.id) && !statusFilter && !levelFilter
                    return (
                      <label key={student.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '4px 6px', cursor: already ? 'default' : 'pointer', opacity: already ? 0.55 : 1 }}>
                        <input
                          type="checkbox"
                          disabled={already}
                          checked={already || addSelected.includes(student.id)}
                          onChange={() => setAddSelected((current) => current.includes(student.id) ? current.filter((id) => id !== student.id) : [...current, student.id])}
                        />
                        <span><strong>{student.fullName}</strong> <span className="muted">{student.phone} · {student.status}{already ? ' · already in campaign' : ''}</span></span>
                      </label>
                    )
                  })}
                </div>
              )}
              <div className="modal-actions">
                <button type="button" className="button button-primary button-small" disabled={addBusy || addSelected.length === 0} onClick={() => void addStudentsToCampaign()}>
                  {addBusy ? 'Adding…' : `Add selected (${addSelected.length})`}
                </button>
              </div>
            </div>
          )}

          {rowsLoading && <Loading label="Loading campaign students…" />}
          {!rowsLoading && rows.length === 0 && !rowsError && (
            <EmptyPanel
              title="No students in this campaign"
              detail={statusFilter || levelFilter ? 'No students match the selected interest filters.' : 'Add students to the campaign to start tracking interest.'}
            />
          )}

          {rows.length > 0 && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Student</th><th>Counsellor</th><th>Added</th><th>Interest status</th><th>Level</th><th>Notes</th><th>Updated</th><th>Save</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const draft = drafts[row.id] ?? draftFromRow(row)
                    const busy = savingId === row.id
                    return (
                      <tr key={row.id} data-testid={`campaign-student-${row.id}`}>
                        <td>
                          <strong>{row.fullName}</strong>
                          <span className="lead-phone">{row.phone}{row.city ? ` · ${row.city}` : ''}</span>
                        </td>
                        <td>{row.counsellorName ?? 'Unassigned'}</td>
                        <td>{formatDateTime(row.addedAt)}</td>
                        <td>
                          <select
                            aria-label={`Interest status for ${row.fullName}`}
                            className="filter-select"
                            value={draft.status}
                            onChange={(event) => setDrafts((current) => ({
                              ...current,
                              [row.id]: { ...draft, status: event.target.value as CampaignInterestStatus },
                            }))}
                          >
                            {CAMPAIGN_INTEREST_STATUSES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                          </select>
                        </td>
                        <td>
                          <select
                            aria-label={`Interest level for ${row.fullName}`}
                            className="filter-select"
                            value={draft.level}
                            onChange={(event) => setDrafts((current) => ({
                              ...current,
                              [row.id]: { ...draft, level: event.target.value as CampaignInterestLevel },
                            }))}
                          >
                            {CAMPAIGN_INTEREST_LEVELS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                          </select>
                        </td>
                        <td>
                          <input
                            aria-label={`Interest notes for ${row.fullName}`}
                            placeholder="Optional notes"
                            value={draft.notes}
                            onChange={(event) => setDrafts((current) => ({
                              ...current,
                              [row.id]: { ...draft, notes: event.target.value },
                            }))}
                            style={{ minWidth: 160 }}
                          />
                        </td>
                        <td>
                          <span className="muted" style={{ fontSize: 12 }}>
                            {row.interestUpdatedAt ? formatDateTime(row.interestUpdatedAt) : 'Never'}
                          </span>
                          <span className="lead-phone">{interestStatusLabel(row.interestStatus)}</span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="button button-primary button-small"
                            disabled={busy}
                            onClick={() => void saveInterest(row)}
                          >
                            <Save size={13} /> {busy ? 'Saving…' : 'Save'}
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  )
}
