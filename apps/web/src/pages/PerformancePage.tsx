import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  BarChart3,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  Filter,
  Info,
  Lightbulb,
  Megaphone,
  Phone,
  PhoneCall,
  PieChart,
  RefreshCw,
  RotateCcw,
  Star,
  Trophy,
  Users,
} from 'lucide-react'
import {
  EmptyPanel,
  ErrorNotice,
  Notice,
  errorMessage,
  formatDateTime,
} from './common'
import {
  buildPerformanceQueryUrl,
  defaultPerformanceFilters,
  fetchPerformanceFromApi,
  localGetPerformanceDashboard,
  type CampaignPerformanceRow,
  type DailyCallTrendPoint,
  type LeadStatusSlice,
  type PerformanceDashboardData,
  type PerformanceFilterParams,
} from './performanceLocalStore'
import { ReportsPanels } from './featureCompletion/ReportsPanels'
import { ReassignmentsPanel } from './featureCompletion/ReassignmentsPanel'
import { apiDownload } from '../apiClient'

function niceScaleMax(rawMax: number): number {
  if (rawMax <= 0) return 10
  if (rawMax <= 10) return Math.ceil(rawMax / 2) * 2
  const magnitude = 10 ** Math.floor(Math.log10(rawMax))
  const normalized = rawMax / magnitude
  const step = normalized <= 1.5 ? 1.5 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10
  return Math.ceil(step * magnitude)
}

function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0] ?? '')
    .join('')
    .toUpperCase() || 'CN'
}

function counsellorAvatarTone(name: string): string {
  const tones = ['pf-av-blue', 'pf-av-purple', 'pf-av-amber', 'pf-av-teal', 'pf-av-rose']
  let hash = 0
  for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) | 0
  return tones[Math.abs(hash) % tones.length]
}

function KpiSparkline({ stroke }: { stroke: string }) {
  return (
    <svg className="pf-sparkline" viewBox="0 0 110 32" aria-hidden="true">
      <path
        d="M2 27 C16 25, 22 18, 34 20 C46 22, 54 12, 68 15 C80 18, 92 7, 108 5"
        fill="none"
        stroke={stroke}
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M2 27 C16 25, 22 18, 34 20 C46 22, 54 12, 68 15 C80 18, 92 7, 108 5 L108 32 L2 32 Z"
        fill={stroke}
        opacity="0.1"
      />
    </svg>
  )
}

export function PerformancePage({ apiMode, canManage }: { apiMode: boolean; canManage: boolean }) {
  const [draftFilters, setDraftFilters] = useState<PerformanceFilterParams>(() => defaultPerformanceFilters())
  const [appliedFilters, setAppliedFilters] = useState<PerformanceFilterParams>(() => defaultPerformanceFilters())
  const [validationError, setValidationError] = useState<string | null>(null)

  const [data, setData] = useState<PerformanceDashboardData | null>(null)
  const [loading, setLoading] = useState<boolean>(true)
  const [exporting, setExporting] = useState<boolean>(false)
  const exportLockRef = useRef<boolean>(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const requestSeqRef = useRef(0)

  const showNotice = useCallback((msg: string) => {
    setNotice(msg)
    window.setTimeout(() => {
      setNotice((curr) => (curr === msg ? null : curr))
    }, 4500)
  }, [])

  const loadDashboard = useCallback(async (filtersToRun: PerformanceFilterParams, showToastOnDone = false) => {
    const reqId = ++requestSeqRef.current
    setLoading(true)
    setError(null)

    try {
      if (!apiMode) {
        // Brief micro-delay lets loading skeletons render smoothly without hurting UX
        await new Promise((resolve) => window.setTimeout(resolve, 90))
        if (requestSeqRef.current !== reqId) return
        const mockResult = localGetPerformanceDashboard(filtersToRun)
        setData(mockResult)
      } else {
        const controller = new AbortController()
        const apiResult = await fetchPerformanceFromApi(filtersToRun, controller.signal)
        if (requestSeqRef.current !== reqId) return
        setData(apiResult)
      }
      if (showToastOnDone) {
        showNotice('Performance metrics refreshed.')
      }
    } catch (loadErr) {
      if (requestSeqRef.current !== reqId) return
      setError(errorMessage(loadErr))
      if (apiMode) {
        setData(null)
      }
    } finally {
      if (requestSeqRef.current === reqId) {
        setLoading(false)
      }
    }
  }, [apiMode, showNotice])

  useEffect(() => {
    void loadDashboard(appliedFilters, false)
  }, [appliedFilters, loadDashboard])

  function handleApplyFilters() {
    if (draftFilters.startDate && draftFilters.endDate && draftFilters.startDate > draftFilters.endDate) {
      setValidationError('Start Date must be on or before End Date.')
      return
    }
    setValidationError(null)
    setAppliedFilters({ ...draftFilters })
  }

  function handleResetFilters() {
    const defaults = defaultPerformanceFilters()
    setValidationError(null)
    setDraftFilters(defaults)
    setAppliedFilters(defaults)
    showNotice('Filters reset to default 30-day window.')
  }

  function handleRefresh() {
    if (draftFilters.startDate && draftFilters.endDate && draftFilters.startDate > draftFilters.endDate) {
      setValidationError('Start Date must be on or before End Date.')
      return
    }
    setValidationError(null)
    void loadDashboard(appliedFilters, true)
  }

  const counsellorOptions = useMemo(() => data?.counsellors ?? [], [data?.counsellors])
  const campaignOptions = useMemo(() => data?.campaigns ?? [], [data?.campaigns])

  const isEmpty = Boolean(
    !loading
    && !error
    && data
    && data.kpis.totalLeads === 0
    && data.kpis.totalCalls === 0
    && data.counsellorPerformance.length === 0,
  )

  async function handleExportCsv() {
    if (!canManage || exportLockRef.current || exporting || loading) return
    if (!apiMode && (!data || isEmpty)) {
      setError('No performance metrics available to export.')
      return
    }
    exportLockRef.current = true
    setExporting(true)
    setError(null)
    try {
      if (apiMode) {
        const params = new URLSearchParams({ from: appliedFilters.startDate, to: appliedFilters.endDate })
        const { blob, filename } = await apiDownload(`/v1/reports/export?${params.toString()}`)
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = filename
        document.body.appendChild(link)
        link.click()
        document.body.removeChild(link)
        URL.revokeObjectURL(url)
        showNotice('Performance CSV exported from the server.')
        return
      }
      if (!data) {
        setError('No performance metrics available to export.')
        return
      }
      const csvEscape = (value: string | number) => `"${String(value).replaceAll('"', '""')}"`
      const headers = [
        'Section',
        'Name',
        'Range Start',
        'Range End',
        'Total Leads',
        'Total Calls',
        'Connected Calls',
        'Interested',
        'Conversions',
        'Conversion Rate (%)',
      ]
      const rows: (string | number)[][] = [
        [
          'Summary KPIs',
          'Workspace Totals',
          appliedFilters.startDate,
          appliedFilters.endDate,
          data.kpis.totalLeads,
          data.kpis.totalCalls,
          data.kpis.connectedCalls,
          data.kpis.interestedStudents,
          data.kpis.conversions,
          data.kpis.totalLeads > 0 ? Math.round((data.kpis.conversions / data.kpis.totalLeads) * 1000) / 10 : 0,
        ],
        ...data.counsellorPerformance.map((row) => [
          'Counsellor',
          row.counsellorName,
          appliedFilters.startDate,
          appliedFilters.endDate,
          '',
          row.callsCompleted,
          '',
          row.interestedLeads,
          row.admissions,
          row.conversionRate,
        ]),
        ...data.campaignPerformance.map((row) => [
          'Campaign',
          row.campaignName,
          appliedFilters.startDate,
          appliedFilters.endDate,
          row.leads,
          row.calls,
          '',
          '',
          row.conversions,
          row.leads > 0 ? Math.round((row.conversions / row.leads) * 1000) / 10 : 0,
        ]),
      ]
      const csvContent = [headers.map(csvEscape).join(','), ...rows.map((r) => r.map(csvEscape).join(','))].join('\r\n')
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `vilasat-performance-${appliedFilters.startDate}-to-${appliedFilters.endDate}.csv`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      URL.revokeObjectURL(url)
      showNotice(`Exported performance report (${rows.length} rows) to CSV.`)
    } catch (exportErr) {
      setError(`Unable to export performance report: ${errorMessage(exportErr)}`)
    } finally {
      exportLockRef.current = false
      setExporting(false)
    }
  }

  const expectedApiPath = useMemo(() => buildPerformanceQueryUrl(appliedFilters), [appliedFilters])

  return (
    <div className="pf-page" data-testid="performance-dashboard">
      {/* Header Row */}
      <header className="pf-header">
        <div className="pf-header-left">
          <span className="pf-header-icon" aria-hidden="true">
            <BarChart3 size={22} />
          </span>
          <div>
            <div className="pf-title-row">
              <h1 className="pf-title">Performance Dashboard</h1>
              {!apiMode && <span className="pf-demo-badge">Demo Data</span>}
              {!canManage && <span className="pf-scope-badge">Personal Scope</span>}
            </div>
            <p className="pf-subtitle">
              Track your counselling performance and conversion metrics
            </p>
          </div>
        </div>

        <div className="pf-header-actions">
          {canManage && (
            <button
              type="button"
              className="sm-btn sm-btn-outline"
              onClick={() => void handleExportCsv()}
              disabled={loading || exporting || !data || isEmpty}
              aria-busy={exporting}
              data-testid="pf-header-export"
            >
              <Download size={15} />
              <span>{exporting ? 'Exporting…' : 'Export CSV'}</span>
            </button>
          )}
          <button
            type="button"
            className="sm-btn sm-btn-outline"
            onClick={handleRefresh}
            disabled={loading}
            data-testid="pf-header-refresh"
          >
            <RefreshCw size={15} className={loading ? 'pf-spin' : ''} />
            <span>{loading ? 'Refreshing…' : 'Refresh'}</span>
          </button>
        </div>
      </header>

      {notice && <Notice kind="success">{notice}</Notice>}

      {/* Filters Toolbar */}
      <section className="pf-filter-card" aria-label="Performance filters">
        <div className="pf-filter-group pf-date-range">
          <Calendar size={15} className="pf-filter-icon" />
          <label className="pf-filter-field">
            <span className="sr-only">Start Date</span>
            <input
              type="date"
              aria-label="Start Date"
              value={draftFilters.startDate}
              onChange={(e) => setDraftFilters((prev) => ({ ...prev, startDate: e.target.value }))}
            />
          </label>
          <span className="pf-date-sep" aria-hidden="true">→</span>
          <label className="pf-filter-field">
            <span className="sr-only">End Date</span>
            <input
              type="date"
              aria-label="End Date"
              value={draftFilters.endDate}
              onChange={(e) => setDraftFilters((prev) => ({ ...prev, endDate: e.target.value }))}
            />
          </label>
        </div>

        <div className="pf-filter-group">
          <label htmlFor="pf-counsellor-select" className="pf-select-label">
            Counsellor:
          </label>
          <select
            id="pf-counsellor-select"
            aria-label="Counsellor filter"
            value={draftFilters.counsellorId}
            onChange={(e) => setDraftFilters((prev) => ({ ...prev, counsellorId: e.target.value }))}
          >
            <option value="all">All Counsellors</option>
            {counsellorOptions.map((c) => (
              <option key={c.id} value={c.id}>{c.label}</option>
            ))}
          </select>
        </div>

        <div className="pf-filter-group">
          <label htmlFor="pf-campaign-select" className="pf-select-label">
            Campaign:
          </label>
          <select
            id="pf-campaign-select"
            aria-label="Campaign filter"
            value={draftFilters.campaignId}
            onChange={(e) => setDraftFilters((prev) => ({ ...prev, campaignId: e.target.value }))}
          >
            <option value="all">All Campaigns</option>
            {campaignOptions.map((c) => (
              <option key={c.id} value={c.id}>{c.label}</option>
            ))}
          </select>
        </div>

        <div className="pf-filter-actions">
          <button
            type="button"
            className="sm-btn sm-btn-primary"
            onClick={handleApplyFilters}
            disabled={loading}
            data-testid="pf-apply-filters"
          >
            <Filter size={14} />
            <span>Apply Filters</span>
          </button>
          <button
            type="button"
            className="sm-btn sm-btn-outline"
            onClick={handleResetFilters}
            disabled={loading}
            data-testid="pf-reset-filters"
          >
            <RotateCcw size={14} />
            <span>Reset</span>
          </button>
        </div>
      </section>

      {validationError && <ErrorNotice message={validationError} />}

      {/* API Error State (Never silently replaced with mock data) */}
      {error && (
        <div className="pf-error-box" data-testid="performance-error-state">
          <ErrorNotice
            message={error}
            onRetry={() => void loadDashboard(appliedFilters, false)}
          />
          {apiMode && (
            <div className="pf-api-hint">
              <strong>Backend integration required:</strong> Prepared request target is{' '}
              <code>GET {expectedApiPath}</code>. Implement that endpoint (or switch to local demo mode via{' '}
              <code>?mock=1</code>) to load server metrics.
            </div>
          )}
        </div>
      )}

      {/* Loading Skeleton State */}
      {loading && <PerformanceSkeleton />}

      {/* Empty State */}
      {isEmpty && (
        <div className="pf-empty-card" data-testid="performance-empty-state">
          <EmptyPanel
            title="No performance metrics found"
            detail="No leads or call activity matched your selected date range, counsellor, or campaign filters."
          />
          <div className="pf-empty-actions">
            <button type="button" className="sm-btn sm-btn-primary" onClick={handleResetFilters}>
              <RotateCcw size={14} /> Reset Filters
            </button>
            <button type="button" className="sm-btn sm-btn-outline" onClick={handleRefresh}>
              <RefreshCw size={14} /> Refresh
            </button>
          </div>
        </div>
      )}

      {/* Main Dashboard Content */}
      {!loading && !error && data && !isEmpty && (
        <>
          {/* 5 Performance KPI Cards */}
          <section className="pf-kpi-grid" aria-label="Performance KPI cards">
            <PerformanceKpiCard
              testId="kpi-total-leads"
              label="Total Leads"
              value={data.kpis.totalLeads}
              deltaPct={data.kpis.totalLeadsDeltaPct}
              tone="blue"
              sparkStroke="#2563eb"
              icon={<Users size={18} />}
            />
            <PerformanceKpiCard
              testId="kpi-total-calls"
              label="Total Calls"
              value={data.kpis.totalCalls}
              deltaPct={data.kpis.totalCallsDeltaPct}
              tone="purple"
              sparkStroke="#7c3aed"
              icon={<Phone size={18} />}
            />
            <PerformanceKpiCard
              testId="kpi-connected-calls"
              label="Connected Calls"
              value={data.kpis.connectedCalls}
              deltaPct={data.kpis.connectedCallsDeltaPct}
              tone="green"
              sparkStroke="#16a34a"
              icon={<CheckCircle2 size={18} />}
            />
            <PerformanceKpiCard
              testId="kpi-interested-students"
              label="Interested Students"
              value={data.kpis.interestedStudents}
              deltaPct={data.kpis.interestedDeltaPct}
              tone="amber"
              sparkStroke="#d97706"
              icon={<Star size={18} />}
            />
            <PerformanceKpiCard
              testId="kpi-conversions"
              label="Conversions"
              value={data.kpis.conversions}
              deltaPct={data.kpis.conversionsDeltaPct}
              tone="teal"
              sparkStroke="#0d9488"
              icon={<Trophy size={18} />}
            />
          </section>

          {/* 3 Charts Row */}
          <section className="pf-charts-grid" aria-label="Performance analytics charts">
            <article className="pf-card" data-testid="chart-daily-calls">
              <div className="pf-card-head">
                <h3><PhoneCall size={16} className="pf-icon-blue" /> Daily Calls Trend</h3>
                <span className="pf-legend-inline">
                  <span className="pf-dot pf-dot-blue" /> Calls
                </span>
              </div>
              <DailyCallsBarChart rows={data.dailyCallsTrend} />
            </article>

            <article className="pf-card" data-testid="chart-lead-status">
              <div className="pf-card-head">
                <h3><PieChart size={16} className="pf-icon-blue" /> Lead Status</h3>
                <span className="pf-card-meta">5-stage distribution</span>
              </div>
              <LeadStatusDonutChart
                slices={data.leadStatusBreakdown}
                totalLeads={data.kpis.totalLeads}
              />
            </article>

            <article className="pf-card" data-testid="chart-campaign-performance">
              <div className="pf-card-head">
                <h3><Megaphone size={16} className="pf-icon-blue" /> Campaign Performance</h3>
                <div className="pf-legend-pair">
                  <span className="pf-legend-inline"><span className="pf-dot pf-dot-blue" /> Leads</span>
                  <span className="pf-legend-inline"><span className="pf-dot pf-dot-green" /> Conversions</span>
                </div>
              </div>
              <CampaignGroupedBarChart rows={data.campaignPerformance} />
            </article>
          </section>

          {/* Bottom Row: Counsellor Performance Table + Performance Insights */}
          <section className="pf-bottom-grid">
            <article className="pf-card pf-table-card" data-testid="counsellor-performance-table">
              <div className="pf-card-head">
                <h3><Trophy size={16} className="pf-icon-blue" /> Counsellor Performance</h3>
                <span className="pf-card-meta">
                  {data.filtersApplied.startDate} to {data.filtersApplied.endDate}
                </span>
              </div>

              <div className="pf-table-wrap">
                <table className="pf-table">
                  <thead>
                    <tr>
                      <th>Counsellor Name</th>
                      <th>Calls Completed</th>
                      <th>Interested Leads</th>
                      <th>Follow-ups</th>
                      <th>Conversion Rate</th>
                      <th>Admissions</th>
                      <th>Call Minutes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.counsellorPerformance.map((row) => (
                      <tr key={row.counsellorId}>
                        <td>
                          <div className="pf-counsellor-cell">
                            <span className={`pf-avatar ${counsellorAvatarTone(row.counsellorName)}`}>
                              {initialsOf(row.counsellorName)}
                            </span>
                            <strong>{row.counsellorName}</strong>
                          </div>
                        </td>
                        <td>{row.callsCompleted.toLocaleString('en-IN')}</td>
                        <td>{row.interestedLeads.toLocaleString('en-IN')}</td>
                        <td>{row.followUps.toLocaleString('en-IN')}</td>
                        <td>
                          <span className="pf-rate-pill" data-testid={`conv-rate-${row.counsellorId}`}>
                            {row.conversionRate.toFixed(1)}%
                          </span>
                        </td>
                        <td>{row.admissions.toLocaleString('en-IN')}</td>
                        <td>{row.callMinutes.toLocaleString('en-IN')} min</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </article>

            <aside className="pf-card pf-insights-card" data-testid="performance-insights">
              <div className="pf-card-head">
                <h3><Lightbulb size={16} className="pf-icon-amber" /> Performance Insights</h3>
              </div>

              <ul className="pf-insights-list">
                {data.insights.map((line, index) => (
                  <li key={index}>
                    <CheckCircle2 size={15} className="pf-insight-check" />
                    <span>{line}</span>
                  </li>
                ))}
                {data.insights.length === 0 && (
                  <li>
                    <Activity size={15} className="pf-icon-blue" />
                    <span>Metrics reflect live query parameters from GET /api/performance.</span>
                  </li>
                )}
              </ul>

              <div className="pf-insights-footer">
                <div className="pf-updated-meta">
                  <Info size={14} className="pf-icon-blue" />
                  <span>
                    <Clock size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                    Last updated: {formatDateTime(data.lastUpdated)}
                  </span>
                </div>
                <button
                  type="button"
                  className="sm-btn sm-btn-outline sm-btn-sm"
                  onClick={handleRefresh}
                  disabled={loading}
                  data-testid="pf-insights-refresh"
                >
                  <RefreshCw size={13} /> Refresh
                </button>
              </div>
            </aside>
          </section>
        </>
      )}

      <ReassignmentsPanel apiMode={apiMode} canManage={canManage} />
      <ReportsPanels apiMode={apiMode} canManage={canManage} />
    </div>
  )
}

function PerformanceKpiCard({
  testId,
  label,
  value,
  deltaPct,
  tone,
  sparkStroke,
  icon,
}: {
  testId: string
  label: string
  value: number
  deltaPct: number | null
  tone: 'blue' | 'purple' | 'green' | 'amber' | 'teal'
  sparkStroke: string
  icon: React.ReactNode
}) {
  return (
    <div className="pf-kpi-card" data-testid={testId}>
      <div className="pf-kpi-top">
        <span className={`pf-kpi-icon pf-kpi-icon-${tone}`}>{icon}</span>
        <span className="pf-kpi-label">{label}</span>
      </div>
      <div className="pf-kpi-mid">
        <strong className="pf-kpi-value">{value.toLocaleString('en-IN')}</strong>
        {deltaPct !== null && (
          <span className={`pf-delta ${deltaPct >= 0 ? 'up' : 'down'}`}>
            {deltaPct >= 0 ? '↑' : '↓'} {Math.abs(deltaPct)}%
          </span>
        )}
      </div>
      <KpiSparkline stroke={sparkStroke} />
    </div>
  )
}

function DailyCallsBarChart({ rows }: { rows: DailyCallTrendPoint[] }) {
  if (rows.length === 0) {
    return <p className="pf-chart-empty">No call volume recorded in this range.</p>
  }
  const maxRaw = Math.max(1, ...rows.map((r) => r.calls))
  const scaleMax = niceScaleMax(maxRaw)
  const ticks = [scaleMax, Math.round(scaleMax * 0.66), Math.round(scaleMax * 0.33), 0]

  return (
    <div className="pf-bar-chart-wrap" role="img" aria-label="Daily Calls Trend Bar Chart">
      <div className="pf-y-axis" aria-hidden="true">
        {ticks.map((t) => <span key={t}>{t}</span>)}
      </div>
      <div className="pf-bars-area">
        <div className="pf-bars-grid-lines" aria-hidden="true">
          {ticks.map((t) => <span key={t} />)}
        </div>
        <div
          className="pf-bars-cols"
          style={{ gridTemplateColumns: `repeat(${rows.length}, minmax(22px, 1fr))` }}
        >
          {rows.map((row) => {
            const heightPct = Math.max(4, Math.round((row.calls / scaleMax) * 100))
            return (
              <div
                key={row.date}
                className="pf-bar-item"
                title={`${row.label}: ${row.calls} calls (${row.connected} connected)`}
              >
                <span className="pf-bar-top-val">{row.calls}</span>
                <div className="pf-bar-track">
                  <div className="pf-bar-fill" style={{ height: `${heightPct}%` }} />
                </div>
                <span className="pf-bar-xlabel">{row.label}</span>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function LeadStatusDonutChart({
  slices,
  totalLeads,
}: {
  slices: LeadStatusSlice[]
  totalLeads: number
}) {
  const radius = 50
  const circumference = 2 * Math.PI * radius
  const totalCount = slices.reduce((sum, s) => sum + s.count, 0)

  let offsetAcc = 0
  const segments = totalCount > 0
    ? slices
      .filter((s) => s.count > 0)
      .map((s) => {
        const len = (s.count / totalCount) * circumference
        const dashOffset = -offsetAcc
        offsetAcc += len
        return { ...s, len, dashOffset }
      })
    : []

  return (
    <div className="pf-donut-wrap">
      <div className="pf-donut-svg-box">
        <svg viewBox="0 0 132 132" className="pf-donut-svg" role="img" aria-label="Lead Status Donut Chart">
          <circle className="pf-donut-track" cx="66" cy="66" r={radius} />
          {segments.map((seg) => (
            <circle
              key={seg.key}
              className="pf-donut-seg"
              cx="66"
              cy="66"
              r={radius}
              stroke={seg.color}
              strokeDasharray={`${seg.len} ${circumference - seg.len}`}
              strokeDashoffset={seg.dashOffset}
            >
              <title>{`${seg.label}: ${seg.count} (${seg.percentage}%)`}</title>
            </circle>
          ))}
        </svg>
        <div className="pf-donut-center">
          <strong data-testid="donut-total-leads">{totalLeads.toLocaleString('en-IN')}</strong>
          <span>Total Leads</span>
        </div>
      </div>

      <ul className="pf-donut-legend">
        {slices.map((s) => (
          <li key={s.key} title={`${s.label}: ${s.count} leads`}>
            <span className="pf-legend-label">
              <span className="pf-dot" style={{ backgroundColor: s.color }} />
              {s.label}
            </span>
            <strong>{s.percentage}%</strong>
          </li>
        ))}
      </ul>
    </div>
  )
}

function CampaignGroupedBarChart({ rows }: { rows: CampaignPerformanceRow[] }) {
  if (rows.length === 0) {
    return <p className="pf-chart-empty">No campaign leads in this range.</p>
  }
  const visibleRows = rows.slice(0, 5)
  const maxVal = Math.max(1, ...visibleRows.map((r) => Math.max(r.leads, r.conversions)))
  const scaleMax = niceScaleMax(maxVal)
  const ticks = [scaleMax, Math.round(scaleMax * 0.66), Math.round(scaleMax * 0.33), 0]

  return (
    <div className="pf-bar-chart-wrap" role="img" aria-label="Campaign Performance Comparison Chart">
      <div className="pf-y-axis" aria-hidden="true">
        {ticks.map((t) => <span key={t}>{t}</span>)}
      </div>
      <div className="pf-bars-area">
        <div className="pf-bars-grid-lines" aria-hidden="true">
          {ticks.map((t) => <span key={t} />)}
        </div>
        <div
          className="pf-grouped-cols"
          style={{ gridTemplateColumns: `repeat(${visibleRows.length}, minmax(64px, 1fr))` }}
        >
          {visibleRows.map((row) => {
            const leadsPct = Math.max(row.leads > 0 ? 5 : 0, Math.round((row.leads / scaleMax) * 100))
            const convPct = Math.max(row.conversions > 0 ? 5 : 0, Math.round((row.conversions / scaleMax) * 100))
            return (
              <div
                key={row.campaignId}
                className="pf-grouped-item"
                title={`${row.campaignName}: ${row.leads} leads, ${row.conversions} conversions`}
              >
                <div className="pf-grouped-pair">
                  <div className="pf-pair-col">
                    <span className="pf-bar-top-val">{row.leads}</span>
                    <div className="pf-pair-track">
                      <div className="pf-bar-fill pf-fill-leads" style={{ height: `${leadsPct}%` }} />
                    </div>
                  </div>
                  <div className="pf-pair-col">
                    <span className="pf-bar-top-val">{row.conversions}</span>
                    <div className="pf-pair-track">
                      <div className="pf-bar-fill pf-fill-conv" style={{ height: `${convPct}%` }} />
                    </div>
                  </div>
                </div>
                <span className="pf-grouped-label" title={row.campaignName}>
                  {row.campaignName}
                </span>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function PerformanceSkeleton() {
  return (
    <div className="pf-skeleton-wrap" data-testid="performance-loading-skeleton" aria-busy="true" aria-label="Loading performance dashboard">
      <div className="pf-kpi-grid">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="pf-kpi-card pf-skel-card">
            <div className="pf-skel-line pf-w60" />
            <div className="pf-skel-line pf-skel-lg pf-w40" />
            <div className="pf-skel-line pf-w80" />
          </div>
        ))}
      </div>
      <div className="pf-charts-grid">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="pf-card pf-skel-chart">
            <div className="pf-skel-line pf-w50" />
            <div className="pf-skel-block" />
          </div>
        ))}
      </div>
      <div className="pf-card pf-skel-table">
        <div className="pf-skel-line pf-w40" />
        <div className="pf-skel-line pf-w100" />
        <div className="pf-skel-line pf-w100" />
        <div className="pf-skel-line pf-w80" />
      </div>
    </div>
  )
}
