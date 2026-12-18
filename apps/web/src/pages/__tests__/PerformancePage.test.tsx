import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { PerformancePage } from '../PerformancePage'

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
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'Performance API unavailable' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    render(<PerformancePage apiMode={true} canManage={true} />)
    const errBox = await screen.findByTestId('performance-error-state')
    expect(errBox).toHaveTextContent('Performance API unavailable')

    // Successful retry clears error
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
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
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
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

    render(<PerformancePage apiMode={true} canManage={true} />)
    expect(await screen.findByTestId('performance-empty-state')).toBeInTheDocument()
    expect(screen.getByText(/no performance metrics found/i)).toBeInTheDocument()
  })
})
