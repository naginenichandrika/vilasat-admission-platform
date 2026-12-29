import { useCallback, useEffect, useState } from 'react'
import { BarChart3, CalendarDays, CheckCircle2, Clock, FileBarChart, RefreshCw, ThumbsDown, Timer } from 'lucide-react'
import { apiRequest } from '../../apiClient'
import {
  Badge,
  EmptyPanel,
  ErrorNotice,
  Loading,
  Notice,
  errorMessage,
  formatDateTime,
  isoDateDaysAgo,
  isoDateToday,
  toIsoRangeDate,
} from '../common'
import {
  buildReportQuery,
  reportMetricEntries,
  type DailyReport,
  type HourlyReport,
  type ReasonsReport,
  type SummaryReviewStatus,
} from './featureCompletionModel'

interface ReviewQueueRow {
  id: string
  studentId: string
  studentName: string | null
  phone: string | null
  summary: string
  interestLevel: string | null
  budgetConcern: boolean | null
  admissionTimeline: string | null
  followUpRecommendation: string | null
  rejectionReason: string | null
  source: string | null
  reviewStatus: SummaryReviewStatus
  reviewNote: string | null
  editCount: number
  createdAt: string
}

interface DailyRunResponse {
  generated: boolean
  report: DailyReport
}

function MetricsGrid({ metrics }: { metrics: Record<string, unknown> | null | undefined }) {
  const entries = reportMetricEntries(metrics)
  if (entries.length === 0) return <p className="muted" style={{ fontSize: 12, margin: 0 }}>No metrics recorded.</p>
  return (
    <div className="form-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8 }}>
      {entries.map((entry) => (
        <div key={entry.key} className="setting-card" style={{ padding: '8px 10px' }}>
          <div className="muted" style={{ fontSize: 11 }}>{entry.label}</div>
          <strong>{entry.value}</strong>
        </div>
      ))}
    </div>
  )
}

/**
 * API-mode scheduled reporting workspace: daily & hourly report runs,
 * rejection reason breakdown and the AI summary review queue. Admin-only
 * controls backed by server-enforced ADMIN_ROLES.
 */
export function ReportsPanels({ apiMode, canManage }: { apiMode: boolean; canManage: boolean }) {
  const active = apiMode && canManage

  // Daily reports
  const [dailyFrom, setDailyFrom] = useState(isoDateDaysAgo(6))
  const [dailyTo, setDailyTo] = useState(isoDateToday())
  const [runDate, setRunDate] = useState(isoDateToday())
  const [dailyReports, setDailyReports] = useState<DailyReport[]>([])
  const [dailyLoading, setDailyLoading] = useState(false)
  const [dailyError, setDailyError] = useState<string | null>(null)
  const [dailyMessage, setDailyMessage] = useState<string | null>(null)
  const [dailyRunning, setDailyRunning] = useState(false)

  // Hourly reports
  const [hourlyReports, setHourlyReports] = useState<HourlyReport[]>([])
  const [hourlyLoading, setHourlyLoading] = useState(false)
  const [hourlyError, setHourlyError] = useState<string | null>(null)
  const [hourlyMessage, setHourlyMessage] = useState<string | null>(null)
  const [hourlyRunning, setHourlyRunning] = useState(false)
  const [lookBack, setLookBack] = useState('1')

  // Rejection reasons
  const [reasonFrom, setReasonFrom] = useState(isoDateDaysAgo(29))
  const [reasonTo, setReasonTo] = useState(isoDateToday())
  const [reasons, setReasons] = useState<ReasonsReport | null>(null)
  const [reasonsLoading, setReasonsLoading] = useState(false)
  const [reasonsError, setReasonsError] = useState<string | null>(null)

  // Review queue
  const [queueStatus, setQueueStatus] = useState<SummaryReviewStatus>('draft')
  const [queue, setQueue] = useState<ReviewQueueRow[]>([])
  const [queueCounts, setQueueCounts] = useState<Record<string, number>>({})
  const [queueLoading, setQueueLoading] = useState(false)
  const [queueError, setQueueError] = useState<string | null>(null)
  const [queueMessage, setQueueMessage] = useState<string | null>(null)
  const [queueNotes, setQueueNotes] = useState<Record<string, string>>({})
  const [queueBusyId, setQueueBusyId] = useState<string | null>(null)

  const loadDaily = useCallback(async () => {
    if (!active) return
    setDailyLoading(true)
    setDailyError(null)
    try {
      const result = await apiRequest<{ reports: DailyReport[] }>(
        `/v1/reports/daily${buildReportQuery({ from: dailyFrom, to: dailyTo, limit: 10 })}`,
      )
      setDailyReports(result.reports ?? [])
    } catch (loadError) {
      setDailyError(errorMessage(loadError))
    } finally {
      setDailyLoading(false)
    }
  }, [active, dailyFrom, dailyTo])

  const loadHourly = useCallback(async () => {
    if (!active) return
    setHourlyLoading(true)
    setHourlyError(null)
    try {
      const result = await apiRequest<{ reports: HourlyReport[] }>('/v1/reports/hourly?limit=8')
      setHourlyReports(result.reports ?? [])
    } catch (loadError) {
      setHourlyError(errorMessage(loadError))
    } finally {
      setHourlyLoading(false)
    }
  }, [active])

  const loadReasons = useCallback(async () => {
    if (!active) return
    setReasonsLoading(true)
    setReasonsError(null)
    try {
      const params = new URLSearchParams({ from: reasonFrom, to: toIsoRangeDate(reasonTo) })
      const result = await apiRequest<ReasonsReport>(`/v1/reports/reasons?${params.toString()}`)
      setReasons(result)
    } catch (loadError) {
      setReasonsError(errorMessage(loadError))
    } finally {
      setReasonsLoading(false)
    }
  }, [active, reasonFrom, reasonTo])

  const loadQueue = useCallback(async () => {
    if (!active) return
    setQueueLoading(true)
    setQueueError(null)
    try {
      const result = await apiRequest<{
        summaries: ReviewQueueRow[]
        counts: Record<string, number>
      }>(`/v1/reports/review-queue?status=${queueStatus}&limit=25`)
      setQueue(result.summaries ?? [])
      setQueueCounts(result.counts ?? {})
    } catch (loadError) {
      setQueueError(errorMessage(loadError))
    } finally {
      setQueueLoading(false)
    }
  }, [active, queueStatus])

  useEffect(() => { void loadDaily() }, [loadDaily])
  useEffect(() => { void loadHourly() }, [loadHourly])
  useEffect(() => { void loadReasons() }, [loadReasons])
  useEffect(() => { void loadQueue() }, [loadQueue])

  if (!active) return null

  async function runDaily() {
    setDailyRunning(true)
    setDailyError(null)
    setDailyMessage(null)
    try {
      const result = await apiRequest<DailyRunResponse>('/v1/reports/daily/run', {
        method: 'POST',
        body: JSON.stringify({ date: runDate }),
      })
      setDailyMessage(
        result.generated
          ? `Daily report for ${result.report.reportDate} generated.`
          : `A daily report for ${result.report.reportDate} already existed and was returned unchanged.`,
      )
      await loadDaily()
    } catch (runError) {
      setDailyError(errorMessage(runError))
    } finally {
      setDailyRunning(false)
    }
  }

  async function runHourly() {
    setHourlyRunning(true)
    setHourlyError(null)
    setHourlyMessage(null)
    try {
      const numericLookBack = Number(lookBack)
      const result = await apiRequest<{ generated: boolean; report?: HourlyReport; reason?: string }>(
        '/v1/reports/hourly/run',
        {
          method: 'POST',
          body: JSON.stringify({ lookBack: Number.isFinite(numericLookBack) && numericLookBack >= 1 ? Math.round(numericLookBack) : 1 }),
        },
      )
      setHourlyMessage(
        result.generated && result.report
          ? `Hourly report generated for ${formatDateTime(result.report.periodStart)} – ${formatDateTime(result.report.periodEnd)}.`
          : result.reason || 'No new hourly report was generated.',
      )
      await loadHourly()
    } catch (runError) {
      setHourlyError(errorMessage(runError))
    } finally {
      setHourlyRunning(false)
    }
  }

  async function reviewSummary(summaryId: string, nextStatus: 'reviewed' | 'rejected') {
    const note = (queueNotes[summaryId] ?? '').trim()
    if (nextStatus === 'rejected' && !note) {
      setQueueError('Add a review note before rejecting an AI summary.')
      return
    }
    setQueueBusyId(summaryId)
    setQueueError(null)
    setQueueMessage(null)
    try {
      await apiRequest(`/v1/summaries/${summaryId}`, {
        method: 'PATCH',
        body: JSON.stringify({ reviewStatus: nextStatus, reviewNote: note || null }),
      })
      setQueueMessage(nextStatus === 'reviewed' ? 'Summary marked as reviewed.' : 'Summary rejected with note.')
      setQueueNotes((current) => ({ ...current, [summaryId]: '' }))
      await loadQueue()
    } catch (reviewError) {
      setQueueError(errorMessage(reviewError))
    } finally {
      setQueueBusyId(null)
    }
  }

  return (
    <div data-testid="reports-panels">
      <section className="panel" style={{ marginTop: 16 }} data-testid="daily-reports-panel">
        <div className="section-head">
          <h2><CalendarDays size={18} /> Daily performance reports</h2>
          <button type="button" className="button button-secondary button-small" onClick={() => void loadDaily()} disabled={dailyLoading}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
        <div className="form-grid" style={{ alignItems: 'end' }}>
          <div className="field">
            <label htmlFor="daily-from">From date</label>
            <input id="daily-from" type="date" value={dailyFrom} onChange={(event) => setDailyFrom(event.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="daily-to">To date</label>
            <input id="daily-to" type="date" value={dailyTo} onChange={(event) => setDailyTo(event.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="daily-run-date">Report date to (re)generate</label>
            <input id="daily-run-date" type="date" value={runDate} onChange={(event) => setRunDate(event.target.value)} />
          </div>
          <div className="field">
            <button type="button" className="button button-primary" disabled={dailyRunning} onClick={() => void runDaily()} data-testid="run-daily-report">
              {dailyRunning ? 'Generating…' : 'Generate daily report'}
            </button>
          </div>
        </div>
        <p className="field-hint">
          A scheduled job also writes daily reports when <code>DAILY_REPORT_ENABLED</code> / organization setting is on.
          Re-running an existing date returns the stored report without duplicating it.
        </p>
        {dailyMessage && <Notice kind="success">{dailyMessage}</Notice>}
        {dailyError && <ErrorNotice message={dailyError} onRetry={() => void loadDaily()} />}
        {dailyLoading && <Loading label="Loading daily reports…" />}
        {!dailyLoading && dailyReports.length === 0 && !dailyError && (
          <EmptyPanel title="No daily reports in this range" detail="Generate a report or widen the date range." />
        )}
        {dailyReports.map((report) => (
          <article key={report.id} className="setting-card" style={{ marginTop: 10 }} data-testid="daily-report-card">
            <div className="section-head" style={{ marginBottom: 8 }}>
              <h3 style={{ margin: 0 }}><FileBarChart size={15} /> {report.reportDate}</h3>
              <span className="muted" style={{ fontSize: 12 }}>Generated {formatDateTime(report.generatedAt)}</span>
            </div>
            <MetricsGrid metrics={report.metrics} />
          </article>
        ))}
      </section>

      <section className="panel" style={{ marginTop: 16 }} data-testid="hourly-reports-panel">
        <div className="section-head">
          <h2><Clock size={18} /> Hourly performance reports</h2>
          <button type="button" className="button button-secondary button-small" onClick={() => void loadHourly()} disabled={hourlyLoading}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
        <div className="form-grid" style={{ alignItems: 'end' }}>
          <div className="field">
            <label htmlFor="hourly-lookback">Look back (intervals, 1–48)</label>
            <input id="hourly-lookback" type="number" min="1" max="48" value={lookBack} onChange={(event) => setLookBack(event.target.value)} />
          </div>
          <div className="field">
            <button type="button" className="button button-primary" disabled={hourlyRunning} onClick={() => void runHourly()} data-testid="run-hourly-report">
              <Timer size={14} /> {hourlyRunning ? 'Generating…' : 'Generate hourly report'}
            </button>
          </div>
        </div>
        {hourlyMessage && <Notice kind="info">{hourlyMessage}</Notice>}
        {hourlyError && <ErrorNotice message={hourlyError} onRetry={() => void loadHourly()} />}
        {hourlyLoading && <Loading label="Loading hourly reports…" />}
        {!hourlyLoading && hourlyReports.length === 0 && !hourlyError && (
          <EmptyPanel title="No hourly reports yet" detail="Generate a report for the aligned interval, or wait for the scheduler." />
        )}
        {hourlyReports.slice(0, 3).map((report) => (
          <article key={report.id} className="setting-card" style={{ marginTop: 10 }}>
            <div className="section-head" style={{ marginBottom: 8 }}>
              <h3 style={{ margin: 0 }}>{formatDateTime(report.periodStart)} – {formatDateTime(report.periodEnd)}</h3>
              <span className="muted" style={{ fontSize: 12 }}>Generated {formatDateTime(report.generatedAt)}</span>
            </div>
            <MetricsGrid metrics={report.metrics} />
          </article>
        ))}
      </section>

      <section className="panel" style={{ marginTop: 16 }} data-testid="rejection-reasons-panel">
        <div className="section-head">
          <h2><ThumbsDown size={18} /> Rejection reasons breakdown</h2>
          <button type="button" className="button button-secondary button-small" onClick={() => void loadReasons()} disabled={reasonsLoading}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
        <div className="form-grid" style={{ alignItems: 'end' }}>
          <div className="field">
            <label htmlFor="reasons-from">From date</label>
            <input id="reasons-from" type="date" value={reasonFrom} onChange={(event) => setReasonFrom(event.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="reasons-to">To date</label>
            <input id="reasons-to" type="date" value={reasonTo} onChange={(event) => setReasonTo(event.target.value)} />
          </div>
        </div>
        {reasonsError && <ErrorNotice message={reasonsError} onRetry={() => void loadReasons()} />}
        {reasonsLoading && <Loading label="Loading rejection reasons…" />}
        {reasons && !reasonsLoading && (
          <>
            <p className="muted" style={{ fontSize: 13 }}>
              {reasons.total} rejection{reasons.total === 1 ? '' : 's'} in range · {reasons.confirmed} confirmed by counsellors ·{' '}
              {reasons.suggested} suggested from transcripts
            </p>
            {(reasons.reasons ?? []).length === 0 ? (
              <p className="muted" style={{ fontSize: 13 }}>No rejection reasons recorded in this range.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr><th>Reason</th><th>Total</th><th>Confirmed</th><th>Suggested</th><th>Share</th></tr>
                  </thead>
                  <tbody>
                    {(reasons.reasons ?? []).map((row) => (
                      <tr key={row.reason}>
                        <td><strong>{row.reason}</strong></td>
                        <td>{row.count}</td>
                        <td>{row.confirmed}</td>
                        <td>{row.suggested}</td>
                        <td>{Math.round(row.share * 1000) / 10}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
        {reasonsError && !reasonsLoading && <p className="field-hint">Adjust the range and refresh.</p>}
      </section>

      <section className="panel" style={{ marginTop: 16 }} data-testid="review-queue-panel">
        <div className="section-head">
          <h2><BarChart3 size={18} /> AI summary review queue</h2>
          <div className="in-head-actions">
            {(['draft', 'reviewed', 'rejected'] as const).map((status) => (
              <button
                key={status}
                type="button"
                className={`button button-small ${queueStatus === status ? 'button-primary' : 'button-secondary'}`}
                onClick={() => setQueueStatus(status)}
              >
                {status} ({queueCounts[status] ?? 0})
              </button>
            ))}
            <button type="button" className="button button-secondary button-small" onClick={() => void loadQueue()} disabled={queueLoading}>
              <RefreshCw size={14} /> Refresh
            </button>
          </div>
        </div>
        <p className="field-hint">
          Every AI-generated summary starts as a draft. Reviewing or rejecting records who decided and why; transcripts
          and summaries are never auto-sent to students.
        </p>
        {queueMessage && <Notice kind="success">{queueMessage}</Notice>}
        {queueError && <ErrorNotice message={queueError} onRetry={() => void loadQueue()} />}
        {queueLoading && <Loading label="Loading review queue…" />}
        {!queueLoading && queue.length === 0 && !queueError && (
          <EmptyPanel title={`No ${queueStatus} summaries`} detail="Summaries from transcribed calls appear here for human review." />
        )}
        {queue.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Student</th><th>Summary</th><th>Interest / budget</th><th>Created</th><th>Review</th>
                </tr>
              </thead>
              <tbody>
                {queue.map((row) => {
                  const busy = queueBusyId === row.id
                  return (
                    <tr key={row.id}>
                      <td>
                        <strong>{row.studentName ?? 'Unknown student'}</strong>
                        <span className="lead-phone">{row.phone ?? ''}</span>
                      </td>
                      <td style={{ maxWidth: 360 }}>
                        {row.summary}
                        {row.followUpRecommendation && (
                          <span className="lead-phone">Next step: {row.followUpRecommendation}</span>
                        )}
                        {row.reviewNote && <span className="lead-phone">Review note: {row.reviewNote}</span>}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {row.interestLevel && <Badge value={row.interestLevel} />}
                          <Badge value={row.budgetConcern === true ? 'budget concern' : row.budgetConcern === false ? 'no budget concern' : 'budget unknown'} />
                        </div>
                        {row.admissionTimeline && <span className="lead-phone">Timeline: {row.admissionTimeline}</span>}
                        {row.rejectionReason && <span className="lead-phone">Rejection: {row.rejectionReason}</span>}
                      </td>
                      <td>{formatDateTime(row.createdAt)}</td>
                      <td>
                        <div className="in-row-actions" style={{ flexWrap: 'wrap', gap: 6 }}>
                          <input
                            aria-label={`Review note for summary of ${row.studentName ?? 'student'}`}
                            placeholder="Review note (required to reject)"
                            value={queueNotes[row.id] ?? ''}
                            onChange={(event) => setQueueNotes((current) => ({ ...current, [row.id]: event.target.value }))}
                            style={{ minWidth: 170 }}
                          />
                          <button
                            type="button"
                            className="button button-primary button-small"
                            disabled={busy}
                            onClick={() => void reviewSummary(row.id, 'reviewed')}
                          >
                            <CheckCircle2 size={13} /> Mark reviewed
                          </button>
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            disabled={busy}
                            onClick={() => void reviewSummary(row.id, 'rejected')}
                          >
                            Reject
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
