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

  it('signs out of Demo Owner cleanly, keeps #/login accessible across refresh, and switches to Counsellor role', async () => {
    window.location.hash = '#/overview'
    const { unmount } = render(<App />)

    // 1. Sign in as Ananya Sharma (Organization Owner)
    fireEvent.click(await screen.findByRole('button', { name: /admin ananya/i }))
    expect(await screen.findByText(/welcome, ananya sharma/i)).toBeInTheDocument()
    expect(localStorage.getItem('vilasat-local-session-v1')).toContain('Admin')

    // 2. Sign out of local demo
    fireEvent.click(screen.getByRole('button', { name: /ananya sharma/i }))
    expect(await screen.findByRole('heading', { name: /^sign in$/i })).toBeInTheDocument()
    expect(localStorage.getItem('vilasat-local-session-v1')).toBeNull()
    expect(window.location.hash).toBe('#/login')

    // 3. Navigating to #/login stays on Login page without bouncing to #/overview
    window.location.hash = '#/login'
    fireEvent(window, new HashChangeEvent('hashchange'))
    expect(screen.getByRole('heading', { name: /^sign in$/i })).toBeInTheDocument()
    expect(window.location.hash).toBe('#/login')

    // 4. Refreshing after sign-out does not restore the previous owner session
    unmount()
    render(<App />)
    expect(await screen.findByRole('heading', { name: /^sign in$/i })).toBeInTheDocument()
    expect(screen.queryByText(/welcome, ananya sharma/i)).not.toBeInTheDocument()

    // 5. Switch to Counsellor role (Priya Nair)
    fireEvent.click(screen.getByRole('button', { name: /counsellor priya/i }))
    expect(await screen.findByRole('heading', { name: /welcome, priya nair/i })).toBeInTheDocument()
    expect(localStorage.getItem('vilasat-local-session-v1')).toContain('Counselor')
    expect(screen.queryByRole('button', { name: /^colleges$/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^integrations$/i })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^students$/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^performance$/i })).toBeInTheDocument()
  })
})
