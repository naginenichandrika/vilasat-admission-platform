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
