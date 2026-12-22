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

    expect(await screen.findByRole('heading', { name: 'Students Management' })).toBeInTheDocument()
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

  it('signs out of the local demo session and returns to the sign-in screen', async () => {
    seedSession('Admin', 'Ananya Sharma', 'admin@vilasat.ai')

    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /sign out/i }))

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(window.localStorage.getItem(SESSION_KEY)).toBeNull()
  })
})
