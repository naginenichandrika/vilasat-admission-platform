import { useCallback, useEffect, useState } from 'react'
import { Activity, Bell, Play, RefreshCw } from 'lucide-react'
import { apiRequest } from '../apiClient'
import {
  ApiRequired, ErrorNotice, Loading, Notice, PageHeader, Badge,
  errorMessage, formatDateTime, isoDateDaysAgo, isoDateToday, toIsoRangeDate,
} from './common'

interface Totals {
  callsAttempted: number
  callsConnected: number
  missedCalls: number
  interestedStudents: number
  notInterestedStudents: number
  followUpsCompleted: number
  followUpsPending: number
  appointments: number
  qualifiedLeads: number
  admissions: number
  minutesUsed: number
}

interface Overview {
  from: string
  to: string
  totals: Totals
  counsellors: Array<Totals & { counsellorId: string; name: string; email: string; active: boolean }>
}

interface LeaderboardEntry {
  counsellorId: string
  name: string
  email: string | null
  score: number
  rank: number
  workload: number
  callsAttempted: number
  callsConnected: number
  interestedStudents: number
  followUpsCompleted: number
  appointments: number
  admissions: number
}

interface Leaderboard {
  from: string
  to: string
  leaderboard: LeaderboardEntry[]
  totals: Totals
}

interface Trends {
  calls: Array<{ day: string; attempted: number; connected: number }>
  interests: Array<{ day: string; interested: number; notInterested: number }>
}

interface HourlyReport {
  id: string
  periodStart: string
  periodEnd: string
  metrics: Record<string, number>
  generatedAt: string
}

interface Notification {
  id: string
  type: string
  title: string
  body: string
  data: Record<string, unknown> | null
  readAt: string | null
  createdAt: string
}

interface AccessState {
  allowed: boolean
  reason: string
  policy: string
  localTime: string | null
}

export function PerformancePage({ apiMode, canManage }: { apiMode: boolean; canManage: boolean }) {
  const [from, setFrom] = useState(isoDateDaysAgo(30))
  const [to, setTo] = useState(isoDateToday())
  const [overview, setOverview] = useState<Overview | null>(null)
  const [leaderboard, setLeaderboard] = useState<Leaderboard | null>(null)
  const [leaderboardNote, setLeaderboardNote] = useState<string | null>(null)
  const [trends, setTrends] = useState<Trends | null>(null)
  const [hourly, setHourly] = useState<HourlyReport[]>([])
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [unread, setUnread] = useState(0)
  const [access, setAccess] = useState<AccessState | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!apiMode) return
    setLoading(true)
    setError(null)
    const range = `from=${from}&to=${encodeURIComponent(toIsoRangeDate(to))}`
    try {
      const overviewResult = await apiRequest<Overview>(canManage ? `/v1/reports/overview?${range}` : `/v1/reports/me?${range}`)
      setOverview(overviewResult)
      try {
        const board = await apiRequest<Leaderboard>(`/v1/reports/leaderboard?${range}`)
        setLeaderboard(board)
        setLeaderboardNote(board.leaderboard.length === 0 ? 'No completed call activity in this period.' : null)
      } catch (boardError) {
        setLeaderboard(null)
        setLeaderboardNote(errorMessage(boardError))
      }
      if (canManage) {
        const [trendResult, hourlyResult] = await Promise.all([
          apiRequest<Trends>(`/v1/reports/trends?${range}`),
          apiRequest<{ reports: HourlyReport[] }>('/v1/reports/hourly?limit=24'),
        ])
        setTrends(trendResult)
        setHourly(hourlyResult.reports)
      }
      const notificationResult = await apiRequest<{ notifications: Notification[]; unread: number }>('/v1/notifications?limit=20')
      setNotifications(notificationResult.notifications)
      setUnread(notificationResult.unread)
      const accessResult = await apiRequest<AccessState>('/v1/me/access').catch(() => null)
      setAccess(accessResult)
    } catch (loadError) {
      setError(errorMessage(loadError))
    } finally {
      setLoading(false)
    }
  }, [apiMode, canManage, from, to])

  useEffect(() => { void load() }, [load])

  const toast = useCallback((value: string) => {
    setMessage(value)
    window.setTimeout(() => setMessage(null), 6000)
  }, [])

  async function markRead(id: string) {
    try {
      await apiRequest(`/v1/notifications/${id}/read`, { method: 'PATCH', body: JSON.stringify({}) })
      setNotifications((current) => current.map((item) => item.id === id ? { ...item, readAt: new Date().toISOString() } : item))
      setUnread((current) => Math.max(0, current - 1))
    } catch (readError) {
      setError(errorMessage(readError))
    }
  }

  async function markAllRead() {
    try {
      await apiRequest('/v1/notifications/read-all', { method: 'POST', body: JSON.stringify({}) })
      setNotifications((current) => current.map((item) => ({ ...item, readAt: item.readAt ?? new Date().toISOString() })))
      setUnread(0)
      toast('All notifications marked read.')
    } catch (readError) {
      setError(errorMessage(readError))
    }
  }

  async function runHourly() {
    try {
      const result = await apiRequest<{ generated: boolean; reason?: string }>('/v1/reports/hourly/run', {
        method: 'POST',
        body: JSON.stringify({ lookBack: 2 }),
      })
      toast(result.generated ? 'Hourly report generated and notifications sent to managers.' : result.reason ?? 'Report already exists for this interval.')
      const hourlyResult = await apiRequest<{ reports: HourlyReport[] }>('/v1/reports/hourly?limit=24')
      setHourly(hourlyResult.reports)
    } catch (runError) {
      setError(errorMessage(runError))
    }
  }

  if (!apiMode) return <><PageHeader eyebrow="Operational reporting" title="Performance" description="Live metrics, rankings, hourly reports and notifications." /><ApiRequired /></>

  const totals = overview?.totals

  return (
    <>
      <PageHeader
        eyebrow="Operational reporting"
        title="Performance"
        description="Metrics are computed from recorded call attempts, interactions and follow-ups. There is no manual KPI entry, so the numbers reflect what actually happened."
        actions={<>
          <input aria-label="From date" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
          <input aria-label="To date" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
          <button type="button" className="button button-secondary" onClick={() => void load()}><RefreshCw size={15} />Refresh</button>
          {canManage && <button type="button" className="button button-primary" onClick={() => void runHourly()}><Play size={15} />Run hourly report</button>}
        </>}
      />

      {message && <Notice kind="success">{message}</Notice>}
      {error && <ErrorNotice message={error} onRetry={() => void load()} />}
      {access && !access.allowed && (
        <Notice kind="warning">
          Working hours: access is currently {access.reason.replaceAll('_', ' ')} in the {access.policy.replaceAll('_', ' ')} policy.
          The API will reject writes outside your schedule.
        </Notice>
      )}
      {loading && <Loading label="Computing performance…" />}

      {totals && (
        <div className="kpi-grid">
          <Kpi label="Calls attempted" value={totals.callsAttempted} sub={`${totals.callsConnected} connected`} />
          <Kpi label="Interested students" value={totals.interestedStudents} sub={`${totals.notInterestedStudents} not interested`} />
          <Kpi label="Follow-ups completed" value={totals.followUpsCompleted} sub={`${totals.followUpsPending} pending or missed`} />
          <Kpi label="Appointments" value={totals.appointments} sub={`${totals.admissions} admissions`} />
          <Kpi label="Call minutes" value={totals.minutesUsed} sub="recorded duration" />
        </div>
      )}

      <section className="panel">
        <div className="section-head">
          <h2><Activity size={18} /> Leaderboard</h2>
          <span className="muted">{from} → {to}</span>
        </div>
        {leaderboardNote && <Notice kind="info">{leaderboardNote}</Notice>}
        <div className="table-wrap">
          <table>
            <thead><tr><th>Rank</th><th>Counsellor</th><th>Score</th><th>Calls</th><th>Connected</th><th>Interested</th><th>Follow-ups</th><th>Admissions</th></tr></thead>
            <tbody>
              {(leaderboard?.leaderboard ?? []).map((entry) => (
                <tr key={entry.counsellorId}>
                  <td>#{entry.rank}</td>
                  <td><strong>{entry.name}</strong><span className="lead-phone">{entry.email ?? ''}</span></td>
                  <td><strong>{entry.score.toFixed(2)}</strong></td>
                  <td>{entry.callsAttempted}</td>
                  <td>{entry.callsConnected}</td>
                  <td>{entry.interestedStudents}</td>
                  <td>{entry.followUpsCompleted}</td>
                  <td>{entry.admissions}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {leaderboard && leaderboard.leaderboard.length === 0 && <p className="muted" style={{ padding: 16 }}>No ranked activity for this period.</p>}
        </div>
        <p className="field-hint">Rates are smoothed toward the team average, so a counsellor with two lucky calls cannot outrank consistent work. Weights are configurable under Working hours.</p>
      </section>

      {canManage && trends && (
        <div className="detail-grid">
          <section className="panel">
            <div className="section-head"><h2>Daily calls</h2></div>
            <SimpleBars rows={trends.calls.map((row) => ({ label: row.day.slice(5), primary: row.attempted, secondary: row.connected }))} />
          </section>
          <section className="panel">
            <div className="section-head"><h2>Daily interest</h2></div>
            <SimpleBars rows={trends.interests.map((row) => ({ label: row.day.slice(5), primary: row.interested, secondary: row.notInterested }))} />
          </section>
        </div>
      )}

      <div className="detail-grid">
        <section className="panel">
          <div className="section-head"><h2>Hourly reports</h2></div>
          {hourly.length === 0 && <p className="muted" style={{ padding: 16 }}>No reports generated yet. The scheduler creates them idempotently when jobs are enabled.</p>}
          {hourly.map((report) => (
            <div key={report.id} className="preference-row">
              <div>
                <strong>{formatDateTime(report.periodStart)} → {formatDateTime(report.periodEnd)}</strong>
                <span className="muted">
                  {Number(report.metrics.callsAttempted ?? 0)} calls · {Number(report.metrics.callsConnected ?? 0)} connected ·{' '}
                  {Number(report.metrics.interestedStudents ?? 0)} interested · {Number(report.metrics.followUpsCompleted ?? 0)} follow-ups
                </span>
              </div>
              <span className="muted">{formatDateTime(report.generatedAt)}</span>
            </div>
          ))}
        </section>

        <section className="panel">
          <div className="section-head">
            <h2><Bell size={18} /> Notifications {unread > 0 && <Badge value={`${unread} new`} />}</h2>
            <button type="button" className="button button-secondary button-small" onClick={() => void markAllRead()}>Mark all read</button>
          </div>
          {notifications.length === 0 && <p className="muted" style={{ padding: 16 }}>No notifications.</p>}
          {notifications.map((notification) => (
            <div key={notification.id} className="preference-row">
              <div>
                <strong>{notification.title}</strong>
                <span className="muted">{notification.body}</span>
              </div>
              {notification.readAt
                ? <span className="muted">{formatDateTime(notification.createdAt)}</span>
                : <button type="button" className="button button-secondary button-small" onClick={() => void markRead(notification.id)}>Mark read</button>}
            </div>
          ))}
        </section>
      </div>

      {overview && (
        <section className="panel" style={{ marginTop: 16 }}>
          <div className="section-head"><h2>Team detail</h2><span className="muted">Server-aggregated</span></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Counsellor</th><th>Calls</th><th>Connected</th><th>Missed</th><th>Interested</th><th>Follow-ups completed</th><th>Pending</th><th>Admissions</th><th>Minutes</th></tr></thead>
              <tbody>
                {overview.counsellors.map((row) => (
                  <tr key={row.counsellorId}>
                    <td><strong>{row.name}</strong><span className="lead-phone">{row.active ? row.email : `${row.email} (inactive)`}</span></td>
                    <td>{row.callsAttempted}</td><td>{row.callsConnected}</td><td>{row.missedCalls}</td>
                    <td>{row.interestedStudents}</td><td>{row.followUpsCompleted}</td><td>{row.followUpsPending}</td>
                    <td>{row.admissions}</td><td>{row.minutesUsed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  )
}

function Kpi({ label, value, sub }: { label: string; value: number; sub: string }) {
  return (
    <div className="kpi-card">
      <div className="kpi-head"><span className="kpi-icon"><Activity size={16} /></span>{label}</div>
      <div className="kpi-value">{value.toLocaleString('en-IN')}</div>
      <div className="kpi-sub">{sub}</div>
    </div>
  )
}

function SimpleBars({ rows }: { rows: Array<{ label: string; primary: number; secondary: number }> }) {
  if (rows.length === 0) return <p className="muted" style={{ padding: 16 }}>No activity for this period.</p>
  const max = Math.max(1, ...rows.map((row) => Math.max(row.primary, row.secondary)))
  return (
    <div className="bar-chart" style={{ padding: '16px 16px 8px' }}>
      {rows.map((row) => (
        <div key={row.label} className="bar-column" title={`${row.label}: ${row.primary} attempted, ${row.secondary} connected/interested`}>
          <div className="bar" style={{ height: `${Math.max(4, (row.primary / max) * 100)}%` }} />
          <div className="bar bar-today" style={{ height: `${Math.max(2, (row.secondary / max) * 100)}%`, opacity: 0.55 }} />
          <span>{row.label}</span>
        </div>
      ))}
    </div>
  )
}
