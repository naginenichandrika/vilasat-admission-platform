import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { ErrorBoundary } from '../ErrorBoundary'

function Flaky({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) throw new Error('Something broke')
  return <p>Page content</p>
}

// React rethrows render errors through a window error event in development.
// Prevent jsdom from printing those intentional test errors as uncaught.
function silenceExpectedError(event: ErrorEvent) {
  event.preventDefault()
}

describe('ErrorBoundary', () => {
  beforeAll(() => window.addEventListener('error', silenceExpectedError))
  afterAll(() => window.removeEventListener('error', silenceExpectedError))

  it('renders children when nothing throws', () => {
    render(<ErrorBoundary><Flaky shouldThrow={false} /></ErrorBoundary>)
    expect(screen.getByText('Page content')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows a fallback message and recovers when Try again is clicked', () => {
    let shouldThrow = true
    function RecoversAfterRetry() {
      if (shouldThrow) throw new Error('Temporary render failure')
      return <p>Recovered content</p>
    }
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    render(<ErrorBoundary><RecoversAfterRetry /></ErrorBoundary>)

    expect(screen.getByRole('alert')).toHaveTextContent('Temporary render failure')
    expect(consoleError).toHaveBeenCalled()

    shouldThrow = false
    fireEvent.click(screen.getByRole('button', { name: /try again/i }))

    expect(screen.getByText('Recovered content')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('uses the supplied title in the fallback', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    render(<ErrorBoundary title="Vilasat could not start"><Flaky shouldThrow /></ErrorBoundary>)
    expect(screen.getByRole('alert')).toHaveTextContent('Vilasat could not start')
  })
})
