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
    expect(await screen.findByRole('heading', { name: /students management/i }, { timeout: 5000 })).toBeInTheDocument()

    // 2. Colleges
    fireEvent.click(screen.getByRole('button', { name: /^colleges$/i }))
    expect(await screen.findByRole('heading', { name: /colleges & courses catalogue/i }, { timeout: 5000 })).toBeInTheDocument()

    // 3. Campaigns
    fireEvent.click(screen.getByRole('button', { name: /^campaigns$/i }))
    expect(await screen.findByTestId('lead-conversion-funnel', {}, { timeout: 5000 })).toBeInTheDocument()

    // 4. Performance
    fireEvent.click(screen.getByRole('button', { name: /^performance$/i }))
    expect(await screen.findByTestId('performance-dashboard', {}, { timeout: 5000 })).toBeInTheDocument()

    // 5. Working Hours & Assignment
    fireEvent.click(screen.getByRole('button', { name: /working hours/i }))
    expect(await screen.findByRole('heading', { name: /working hours & assignment/i }, { timeout: 5000 })).toBeInTheDocument()

    // 6. Integrations
    fireEvent.click(screen.getByRole('button', { name: /^integrations$/i }))
    expect(await screen.findByTestId('integration-health-monitor', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(screen.getByTestId('webhook-event-logs')).toBeInTheDocument()
    expect(screen.getByTestId('integration-activity-timeline')).toBeInTheDocument()

    expect(consoleErrorSpy).not.toHaveBeenCalled()
  }, 25000)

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

  it('hides registration when flag is disabled, rejects platform_admin login, and blocks Plans/Platform-Admin routes & nav', async () => {
    vi.stubEnv('VITE_ENABLE_REGISTRATION', 'false')
    try {
      window.location.hash = '#/login'
      render(<App />)

      // Registration UI must stay hidden when VITE_ENABLE_REGISTRATION is disabled
      expect(await screen.findByRole('heading', { name: /^sign in$/i })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /register your organization/i })).not.toBeInTheDocument()
      expect(screen.queryByText(/super admin/i)).not.toBeInTheDocument()

      // Direct login attempt for superadmin / platform_admin must be rejected in local demo mode
      fireEvent.change(screen.getByLabelText(/work email/i), { target: { value: 'superadmin@vilasat.ai' } })
      fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'Vilasat@2026' } })
      fireEvent.click(screen.getByRole('button', { name: /enter workspace/i }))
      expect(await screen.findByRole('alert')).toHaveTextContent(/no active demo account matches this email/i)

      // Sign in as Demo Admin and verify restricted nav links do not exist & restricted hashes redirect to #/overview
      fireEvent.click(screen.getByRole('button', { name: /admin ananya/i }))
      expect(await screen.findByText(/welcome, ananya sharma/i)).toBeInTheDocument()

      for (const forbiddenLabel of [/^plans$/i, /^usage$/i, /^subscription$/i, /^payments$/i, /^revenue$/i, /^organizations$/i, /platform analytics/i, /^operations$/i]) {
        expect(screen.queryByRole('button', { name: forbiddenLabel })).not.toBeInTheDocument()
      }

      for (const forbiddenHash of ['#/plans', '#/usage', '#/subscription', '#/payments', '#/revenue', '#/organizations', '#/platform-analytics', '#/operations']) {
        window.location.hash = forbiddenHash
        fireEvent(window, new HashChangeEvent('hashchange'))
        expect(window.location.hash).toBe('#/overview')
      }
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('does not call /v1/team or PUT /v1/workspaces for admission_manager in API mode and preserves Admission manager label', async () => {
    const calledEndpoints: Array<{ method: string; path: string }> = []
    vi.resetModules()
    vi.doMock('../../apiClient', () => ({
      API_MODE: true,
      IS_MOCK_QUERY: false,
      API_BASE_URL: 'http://127.0.0.1:8080',
      apiDownload: vi.fn(),
      apiRequest: vi.fn(async (path: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET'
        calledEndpoints.push({ method, path })
        if (path === '/v1/auth/me') {
          return {
            session: {
              role: 'admission_manager',
              organizationId: 'org-alpha',
              name: 'Vikram Nair',
              email: 'manager@alpha.edu',
            },
            organization: {
              id: 'org-alpha',
              name: 'Alpha Institute',
              kind: 'College',
              city: 'Bengaluru',
              status: 'active',
              createdAt: '2026-10-01T00:00:00.000Z',
              ownerName: 'Ananya Sharma',
              ownerEmail: 'owner@alpha.edu',
            },
          }
        }
        if (path.startsWith('/v1/workspaces/')) {
          return {
            workspace: {
              leads: [],
              calls: [],
              appointments: [],
              campaigns: [],
              knowledge: [],
              compliance: {
                consentRequired: true,
                dndEnabled: true,
                callingWindow: true,
                killSwitch: false,
                recordingDisclosure: true,
              },
            },
          }
        }
        if (path.startsWith('/v1/notifications')) {
          return { notifications: [], unread: 0 }
        }
        if (path === '/v1/auth/registration-status') {
          return { enabled: false }
        }
        return {}
      }),
    }))

    try {
      const { default: ApiApp } = await import('../../App')
      window.location.hash = '#/overview'
      render(<ApiApp />)

      expect(await screen.findByText(/welcome, vikram nair/i)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /vikram nair/i })).toHaveTextContent(/admission manager/i)

      // Trigger workspace mutation (navigate to Compliance and wait past 350ms autosave debounce)
      fireEvent.click(screen.getByRole('button', { name: /^compliance$/i }))
      const toggle = await screen.findByRole('switch', { name: /require documented consent/i })
      fireEvent.click(toggle)
      await new Promise((resolve) => setTimeout(resolve, 450))

      expect(calledEndpoints.some((c) => c.path === '/v1/team')).toBe(false)
      expect(calledEndpoints.some((c) => c.method === 'PUT' && c.path.startsWith('/v1/workspaces/'))).toBe(false)
      expect(screen.queryByText(/workspace save failed|403|forbidden/i)).not.toBeInTheDocument()
    } finally {
      vi.doUnmock('../../apiClient')
      vi.resetModules()
    }
  })
})
