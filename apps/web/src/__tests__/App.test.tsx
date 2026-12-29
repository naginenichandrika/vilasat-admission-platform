import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

// App tests exercise the local demo mode explicitly and must not depend on a
// developer's .env or CI environment having VITE_API_BASE_URL unset.
vi.mock('../apiClient', () => ({
  API_MODE: false,
  IS_MOCK_QUERY: false,
  API_BASE_URL: '',
  apiRequest: vi.fn(() => {
    throw new Error('apiRequest must not be called in local demo mode')
  }),
  apiDownload: vi.fn(() => {
    throw new Error('apiDownload must not be called in local demo mode')
  }),
}))

import App from '../App'

const SESSION_KEY = 'vilasat-local-session-v1'

function seedSession(role: 'Admin' | 'Counselor', name: string, email: string) {
  window.localStorage.setItem(SESSION_KEY, JSON.stringify({
    role,
    organizationId: 'org-demo',
    name,
    email,
  }))
}

beforeEach(() => {
  window.location.hash = ''
})

afterEach(() => {
  window.location.hash = ''
})

describe('App shell', () => {
  it('shows the sign-in screen when no local session exists', async () => {
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
  })

  it('lazy-loads the Students page when opened directly in demo mode', async () => {
    seedSession('Admin', 'Ananya Sharma', 'admin@vilasat.ai')
    window.location.hash = '#/students'

    render(<App />)

    expect(await screen.findByRole('heading', { name: 'Students Management' }, { timeout: 5000 })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Students' })).toBeInTheDocument()
  })

  it('loads a lazy page when navigating from the sidebar', async () => {
    seedSession('Admin', 'Ananya Sharma', 'admin@vilasat.ai')

    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Students' }))

    expect(await screen.findByRole('heading', { name: 'Students Management' })).toBeInTheDocument()
  })

  it('keeps counselor navigation restricted when a forbidden page hash is opened', async () => {
    seedSession('Counselor', 'Priya Nair', 'counselor@vilasat.ai')
    window.location.hash = '#/colleges'

    render(<App />)

    expect(await screen.findByRole('button', { name: 'Students' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Colleges' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Colleges' })).not.toBeInTheDocument()
  })

  it('does not show the subscription page and falls back to Overview for its hash', async () => {
    seedSession('Admin', 'Ananya Sharma', 'admin@vilasat.ai')
    window.location.hash = '#/plans'

    render(<App />)

    expect(await screen.findByRole('heading', { name: /Welcome, Ananya Sharma/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Plans & usage' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Plans & usage' })).not.toBeInTheDocument()
  })

  it('allows a demo test call without selecting a subscription plan', async () => {
    seedSession('Admin', 'Ananya Sharma', 'admin@vilasat.ai')

    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Test a call' }))

    expect(await screen.findByRole('dialog', { name: 'Test a call' })).toBeInTheDocument()
    expect(screen.queryByText(/Choose a calling plan/)).not.toBeInTheDocument()
  })

  it('hides platform administration navigation and routes for organization owners', async () => {
    seedSession('Admin', 'Ananya Sharma', 'admin@vilasat.ai')
    window.location.hash = '#/organizations'

    render(<App />)

    expect(await screen.findByRole('heading', { name: /Welcome, Ananya Sharma/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Organizations' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Payments' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Revenue' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Operations' })).not.toBeInTheDocument()
    expect(screen.queryByText('Platform')).not.toBeInTheDocument()
  })

  it('offers organization registration in local demo mode', async () => {
    render(<App />)

    expect(await screen.findByRole('button', { name: /Register your organization/ })).toBeInTheDocument()
  })

  it('does not accept the retired demo Super Admin account', async () => {
    render(<App />)

    fireEvent.change(await screen.findByLabelText('Work email'), { target: { value: 'superadmin@vilasat.ai' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'demo-access' } })
    fireEvent.click(screen.getByRole('button', { name: /Enter workspace/ }))

    expect(await screen.findByText(/No active demo account matches this email/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Organizations' })).not.toBeInTheDocument()
  })

  it('signs out of the local demo session and returns to the sign-in screen', async () => {
    seedSession('Admin', 'Ananya Sharma', 'admin@vilasat.ai')

    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /sign out/i }))

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(window.localStorage.getItem(SESSION_KEY)).toBeNull()
  })
})
