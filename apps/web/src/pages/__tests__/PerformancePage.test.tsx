import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
vi.mock('../featureCompletion/ReassignmentsPanel', () => ({ ReassignmentsPanel: () => null }))
vi.mock('../featureCompletion/ReportsPanels', () => ({ ReportsPanels: () => null }))
import { PerformancePage } from '../PerformancePage'

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const emptyPayload = {
  kpis: {
    totalLeads: 0,
    totalCalls: 0,
    connectedCalls: 0,
    interestedStudents: 0,
    conversions: 0,
  },
  counsellorPerformance: [],
  dailyCallsTrend: [],
  leadStatusBreakdown: [],
  campaignPerformance: [],
  counsellors: [],
  campaigns: [],
  insights: [],
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('PerformancePage API behavior', () => {
  it('shows the empty state when the API returns no performance data', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(emptyPayload))

    render(<PerformancePage apiMode canManage />)

    expect(await screen.findByTestId('performance-empty-state')).toBeTruthy()
  })

  it('shows an API error and successfully retries', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ error: 'Temporary API failure' }, 500))
      .mockResolvedValueOnce(jsonResponse(emptyPayload))

    render(<PerformancePage apiMode canManage />)

    expect(await screen.findByTestId('performance-error-state')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /try again/i }))

    expect(await screen.findByTestId('performance-empty-state')).toBeTruthy()
    expect(fetchSpy).toHaveBeenCalledTimes(2)
  })

  it('rejects an invalid date range without sending another API request', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(emptyPayload))

    render(<PerformancePage apiMode canManage />)
    await screen.findByTestId('performance-empty-state')

    fireEvent.change(screen.getByLabelText('Start Date'), { target: { value: '2026-12-20' } })
    fireEvent.change(screen.getByLabelText('End Date'), { target: { value: '2026-12-01' } })
    fireEvent.click(screen.getByTestId('pf-apply-filters'))

    expect(screen.getByText('Start Date must be on or before End Date.')).toBeTruthy()
    expect(fetchSpy).toHaveBeenCalledTimes(1)
  })

  it('shows personal scope and hides CSV export for counsellors', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(emptyPayload))

    render(<PerformancePage apiMode canManage={false} />)

    await waitFor(() => {
      expect(screen.getByText('Personal Scope')).toBeTruthy()
    })

    expect(screen.queryByTestId('pf-header-export')).toBeNull()
  })

  it('shows CSV export for managers', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(emptyPayload))

    render(<PerformancePage apiMode canManage />)

    expect(await screen.findByTestId('pf-header-export')).toBeTruthy()
  })
})

describe('PerformancePage Regression Suite', () => {
  it('renders KPI cards, charts, counsellor table, date/filter controls, and validates invalid date ranges in Demo Mode', async () => {
    render(<PerformancePage apiMode={false} canManage={true} />)

    await screen.findByTestId('kpi-total-leads')
    expect(screen.getByTestId('kpi-total-calls')).toBeInTheDocument()
    expect(screen.getByTestId('kpi-connected-calls')).toBeInTheDocument()
    expect(screen.getByTestId('kpi-interested-students')).toBeInTheDocument()
    expect(screen.getByTestId('kpi-conversions')).toBeInTheDocument()

    expect(screen.getByTestId('chart-daily-calls')).toBeInTheDocument()
    expect(screen.getByTestId('chart-lead-status')).toBeInTheDocument()
    expect(screen.getByTestId('chart-campaign-performance')).toBeInTheDocument()
    expect(screen.getByTestId('counsellor-performance-table')).toBeInTheDocument()
    expect(screen.getByTestId('performance-insights')).toBeInTheDocument()

    // Invalid date range shows validation error
    fireEvent.change(screen.getByLabelText(/^start date$/i), { target: { value: '2026-12-25' } })
    fireEvent.change(screen.getByLabelText(/^end date$/i), { target: { value: '2026-12-10' } })
    fireEvent.click(screen.getByTestId('pf-apply-filters'))
    expect(await screen.findByRole('alert')).toHaveTextContent(/start date must be on or before end date/i)

    // Reset restores valid window & clears error
    fireEvent.click(screen.getByTestId('pf-reset-filters'))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await screen.findByText(/filters reset to default 30-day window/i)
  })

  it('shows API error state and Retry recovery when API performance endpoint fails', async () => {
    let shouldFail = true
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = String(input)
      if (!url.includes('/api/performance')) {
        return Promise.resolve(
          new Response(JSON.stringify({ requests: [], counts: {}, reports: [], reasons: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      }
      if (shouldFail) {
        return Promise.resolve(
          new Response(JSON.stringify({ error: 'Performance API unavailable' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            source: 'api',
            filtersApplied: { startDate: '2026-11-17', endDate: '2026-12-17', counsellorId: 'all', campaignId: 'all' },
            kpis: {
              totalLeads: 10,
              totalCalls: 8,
              connectedCalls: 6,
              interestedStudents: 4,
              conversions: 2,
              totalLeadsDeltaPct: null,
              totalCallsDeltaPct: null,
              connectedCallsDeltaPct: null,
              interestedDeltaPct: null,
              conversionsDeltaPct: null,
            },
            dailyCallsTrend: [],
            leadStatusBreakdown: [],
            campaignPerformance: [],
            counsellorPerformance: [
              {
                counsellorId: 'c1',
                counsellorName: 'Priya Nair',
                callsCompleted: 8,
                interestedLeads: 4,
                followUps: 2,
                conversionRate: 25,
                admissions: 2,
                callMinutes: 40,
              },
            ],
            counsellors: [],
            campaigns: [],
            insights: [],
            lastUpdated: '2026-12-17T10:00:00.000Z',
            isDemoData: false,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
    })

    render(<PerformancePage apiMode={true} canManage={true} />)
    const errBox = await screen.findByTestId('performance-error-state')
    expect(errBox).toHaveTextContent('Performance API unavailable')

    // Successful retry clears error
    shouldFail = false
    fireEvent.click(screen.getByRole('button', { name: /try again/i }))
    await waitFor(() => {
      expect(screen.queryByTestId('performance-error-state')).not.toBeInTheDocument()
    })
    expect(await screen.findByText('Priya Nair')).toBeInTheDocument()
  })

  it('supports counsellor/campaign filters, refresh notification, personal scope badge for non-managers, and API empty state', async () => {
    const { unmount } = render(<PerformancePage apiMode={false} canManage={false} />)

    await screen.findByTestId('kpi-total-leads')
    expect(screen.getByText(/personal scope/i)).toBeInTheDocument()

    // Filter by counsellor & campaign
    const counsellorSelect = document.querySelector('#pf-counsellor-select') as HTMLSelectElement
    const campaignSelect = document.querySelector('#pf-campaign-select') as HTMLSelectElement
    expect(counsellorSelect).toBeTruthy()
    expect(campaignSelect).toBeTruthy()
    if (counsellorSelect.options.length > 1) {
      fireEvent.change(counsellorSelect, { target: { value: counsellorSelect.options[1].value } })
    }
    if (campaignSelect.options.length > 1) {
      fireEvent.change(campaignSelect, { target: { value: campaignSelect.options[1].value } })
    }
    fireEvent.click(screen.getByTestId('pf-apply-filters'))

    // Wait for the filter reload micro-delay to finish so Refresh button is enabled again
    await waitFor(() => {
      expect(screen.getByTestId('pf-header-refresh')).toBeEnabled()
    })

    // Refresh triggers confirmation message
    fireEvent.click(screen.getByTestId('pf-header-refresh'))
    expect(await screen.findByText(/performance metrics refreshed/i)).toBeInTheDocument()

    unmount()

    // API Mode empty state
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = String(input)
      if (!url.includes('/api/performance')) {
        return Promise.resolve(
          new Response(JSON.stringify({ requests: [], counts: {}, reports: [], reasons: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            source: 'api',
            filtersApplied: { startDate: '2026-11-18', endDate: '2026-12-18', counsellorId: 'all', campaignId: 'all' },
            kpis: {
              totalLeads: 0,
              totalCalls: 0,
              connectedCalls: 0,
              interestedStudents: 0,
              conversions: 0,
              totalLeadsDeltaPct: null,
              totalCallsDeltaPct: null,
              connectedCallsDeltaPct: null,
              interestedDeltaPct: null,
              conversionsDeltaPct: null,
            },
            dailyCallsTrend: [],
            leadStatusBreakdown: [],
            campaignPerformance: [],
            counsellorPerformance: [],
            counsellors: [],
            campaigns: [],
            insights: [],
            lastUpdated: '2026-12-18T10:00:00.000Z',
            isDemoData: false,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
    })

    render(<PerformancePage apiMode={true} canManage={true} />)
    expect(await screen.findByTestId('performance-empty-state')).toBeInTheDocument()
    expect(screen.getByText(/no performance metrics found/i)).toBeInTheDocument()
    expect(screen.getByTestId('pf-header-export')).toBeDisabled()
  })

  it('exports performance CSV for Admin/Admission Manager (canManage=true) and hides Export CSV for Counsellor (canManage=false)', async () => {
    const { unmount } = render(<PerformancePage apiMode={false} canManage={false} />)
    await screen.findByTestId('kpi-total-leads')
    expect(screen.queryByTestId('pf-header-export')).not.toBeInTheDocument()
    unmount()

    let capturedBlob: Blob | null = null
    const createObjectURLSpy = vi.fn((blob: Blob) => {
      capturedBlob = blob
      return 'blob:mock-performance-csv'
    })
    const revokeObjectURLSpy = vi.fn()
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: createObjectURLSpy })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: revokeObjectURLSpy })
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)

    render(<PerformancePage apiMode={false} canManage={true} />)
    await screen.findByTestId('kpi-total-leads')

    const exportBtn = screen.getByTestId('pf-header-export')
    expect(exportBtn).toBeEnabled()
    fireEvent.click(exportBtn)

    await waitFor(() => {
      expect(createObjectURLSpy).toHaveBeenCalledTimes(1)
    })
    expect(anchorClickSpy).toHaveBeenCalledTimes(1)
    expect(await screen.findByText(/exported performance report/i)).toBeInTheDocument()
    expect(capturedBlob).not.toBeNull()
    const csvText = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result ?? ''))
      reader.onerror = () => reject(reader.error)
      reader.readAsText(capturedBlob!)
    })
    expect(csvText).toContain('"Section","Name","Range Start","Range End"')
    expect(csvText).toContain('"Summary KPIs","Workspace Totals"')

    // Export failure displays error alert safely
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: vi.fn(() => {
        throw new Error('Blob allocation failed')
      }),
    })
    fireEvent.click(screen.getByTestId('pf-header-export'))
    expect(await screen.findByRole('alert')).toHaveTextContent(/unable to export performance report: blob allocation failed/i)
  })
})
