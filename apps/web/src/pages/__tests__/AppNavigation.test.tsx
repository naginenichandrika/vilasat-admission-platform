import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import App from '../../App'

describe('Cross-Dashboard Navigation Regression Suite', () => {
  it('signs in as Demo Admin and navigates cleanly across all six enhanced dashboards without console errors', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    render(<App />)

    // Sign in via Demo Admin quick button
    const adminBtn = await screen.findByRole('button', { name: /admin ananya/i })
    fireEvent.click(adminBtn)

    // 1. Students
    fireEvent.click(await screen.findByRole('button', { name: /^students$/i }))
    expect(await screen.findByRole('heading', { name: /students management/i })).toBeInTheDocument()

    // 2. Colleges
    fireEvent.click(screen.getByRole('button', { name: /^colleges$/i }))
    expect(await screen.findByRole('heading', { name: /colleges & courses catalogue/i })).toBeInTheDocument()

    // 3. Campaigns
    fireEvent.click(screen.getByRole('button', { name: /^campaigns$/i }))
    expect(await screen.findByTestId('lead-conversion-funnel')).toBeInTheDocument()

    // 4. Performance
    fireEvent.click(screen.getByRole('button', { name: /^performance$/i }))
    expect(await screen.findByTestId('performance-dashboard')).toBeInTheDocument()

    // 5. Working Hours & Assignment
    fireEvent.click(screen.getByRole('button', { name: /working hours/i }))
    expect(await screen.findByRole('heading', { name: /working hours & assignment/i })).toBeInTheDocument()

    // 6. Integrations
    fireEvent.click(screen.getByRole('button', { name: /^integrations$/i }))
    expect(await screen.findByTestId('integration-health-monitor')).toBeInTheDocument()
    expect(screen.getByTestId('webhook-event-logs')).toBeInTheDocument()
    expect(screen.getByTestId('integration-activity-timeline')).toBeInTheDocument()

    expect(consoleErrorSpy).not.toHaveBeenCalled()
  })
})
