import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import {
  Badge,
  errorMessage,
  formatDate,
  formatDateTime,
  formatMoney,
  isoDateDaysAgo,
  isoDateToday,
  toIsoRangeDate,
  toneFor,
} from '../pages/common'

describe('common page helpers', () => {
  it('maps known statuses to badge tones and falls back to gray', () => {
    expect(toneFor('Eligible')).toBe('badge-green')
    expect(toneFor('Callback requested')).toBe('badge-gold')
    expect(toneFor('Opted out')).toBe('badge-red')
    expect(toneFor('unknown-status')).toBe('badge-gray')
    expect(toneFor(null)).toBe('badge-gray')
  })

  it('renders Badge with underscores replaced and returns nothing for empty values', () => {
    const { rerender } = render(<Badge value="in_progress" />)
    const badge = screen.getByText('in progress')
    expect(badge).toHaveClass('badge', 'badge-blue')

    rerender(<Badge value={null} />)
    expect(screen.queryByText('in progress')).not.toBeInTheDocument()
  })

  it('formats paise as whole rupees and shows an em dash for missing values', () => {
    expect(formatMoney(1234500)).toBe('₹12,345')
    expect(formatMoney(0)).toBe('₹0')
    expect(formatMoney(null)).toBe('—')
    expect(formatMoney(undefined)).toBe('—')
  })

  it('formats dates and safely handles invalid or missing values', () => {
    expect(formatDate('2026-12-22T10:30:00Z')).toContain('22 Dec 2026')
    expect(formatDate('not-a-date')).toBe('not-a-date')
    expect(formatDate(null)).toBe('—')
    expect(formatDateTime('2026-12-22T10:30:00Z')).toContain('22 Dec')
    expect(formatDateTime(undefined)).toBe('—')
  })

  it('builds ISO date range and day-offset strings', () => {
    expect(toIsoRangeDate('2026-12-22')).toBe('2026-12-22T23:59:59.999Z')
    expect(isoDateToday()).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(isoDateDaysAgo(7)).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(isoDateDaysAgo(0)).toBe(isoDateToday())
  })

  it('extracts readable messages from errors and unknown values', () => {
    expect(errorMessage(new Error('API unavailable'))).toBe('API unavailable')
    expect(errorMessage('raw failure')).toBe('The request failed.')
    expect(errorMessage(null)).toBe('The request failed.')
  })
})
