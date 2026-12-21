import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { apiRequest } from '../../apiClient'
import { resolveStudentName } from '../studentProfileHelpers'
import {
  localAddCommunicationMessage,
  localGetStudentDetail,
  localListStudents,
  localResetStudents,
} from '../studentsLocalStore'
import { StudentDetailsDrawer, type DrawerDetailModel } from '../StudentDetailsDrawer'
import { StudentsPage } from '../StudentsPage'

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const sampleStudentPayload = {
  id: 'stu-test-1',
  studentCode: 'STU-001',
  firstName: 'Ananya',
  lastName: 'Reddy',
  phone: '9876543210',
  email: 'ananya@example.com',
  city: 'Hyderabad',
  preferredCourse: 'B.Tech CSE',
  status: 'Interested',
  counsellorId: 'c1',
  counsellorName: 'Kiran Rao',
  createdAt: '2026-12-01T10:00:00Z',
}

describe('F01: resolveStudentName helper', () => {
  it('prefers fullName and full_name, falls back to first/last variants, and handles empty values safely', () => {
    expect(resolveStudentName({ fullName: 'Rahul Kumar', firstName: 'Ignored' })).toBe('Rahul Kumar')
    expect(resolveStudentName({ full_name: 'Priya Sharma', first_name: 'Ignored' })).toBe('Priya Sharma')
    expect(resolveStudentName({ firstName: 'Ananya', lastName: 'Reddy' })).toBe('Ananya Reddy')
    expect(resolveStudentName({ first_name: 'Vikram', last_name: 'Patel' })).toBe('Vikram Patel')
    expect(resolveStudentName({ firstName: '   ', lastName: 'Nair' })).toBe('Nair')
    expect(resolveStudentName({ fullName: '  ', firstName: '', lastName: '' })).toBe('Unnamed student')
    expect(resolveStudentName(null)).toBe('Unnamed student')
  })
})

describe('F07: apiRequest mocked fetch behaviour', () => {
  it('returns parsed JSON on success and throws structured error messages on failure', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ ok: true, count: 2 }))
      .mockResolvedValueOnce(jsonResponse({ error: 'Validation failed' }, 400))
      .mockRejectedValueOnce(new Error('Network offline'))

    await expect(apiRequest<{ ok: boolean; count: number }>('/v1/students')).resolves.toEqual({ ok: true, count: 2 })
    await expect(apiRequest('/v1/students')).rejects.toThrow('Validation failed')
    await expect(apiRequest('/v1/students')).rejects.toThrow(/Could not connect to the API/i)
    expect(fetchSpy).toHaveBeenCalledTimes(3)
  })
})

describe('F07: local demo storage behaviour', () => {
  it('reads, searches firstName/lastName, and persists communication messages in localStorage', () => {
    localResetStudents()
    const listed = localListStudents({ q: '', status: 'all', limit: 50, offset: 0 })
    expect(listed.students.length).toBeGreaterThan(0)

    const target = listed.students[0]
    localAddCommunicationMessage(target.id, {
      content: 'Demo scholarship update',
      channel: 'Email',
      sender: 'Counsellor',
      status: 'Sent',
    })

    const detail = localGetStudentDetail(target.id)
    expect(detail.communicationMessages.some((m) => m.content === 'Demo scholarship update')).toBe(true)

    const filtered = localListStudents({ q: target.fullName.split(' ')[0], status: 'all', limit: 50, offset: 0 })
    expect(filtered.students.some((s) => s.id === target.id)).toBe(true)
  })
})

describe('F01–F04 & F06: StudentsPage API & UI state flows', () => {
  it('shows loading state then renders firstName/lastName student rows and handles empty results', async () => {
    let resolveList!: (value: Response) => void
    const pendingList = new Promise<Response>((resolve) => {
      resolveList = resolve
    })

    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = String(input)
      if (url.includes('/v1/students')) return pendingList
      if (url.includes('/v1/colleges')) return Promise.resolve(jsonResponse({ colleges: [] }))
      if (url.includes('/v1/assignable-counsellors')) return Promise.resolve(jsonResponse({ counsellors: [] }))
      if (url.includes('/v1/integrations/status')) return Promise.resolve(jsonResponse({ adapters: {} }))
      return Promise.resolve(jsonResponse({}))
    })

    render(<StudentsPage apiMode={true} canManage={true} />)
    expect(screen.getByText(/loading student records/i)).toBeInTheDocument()

    resolveList(
      jsonResponse({
        students: [sampleStudentPayload],
        total: 1,
        summary: { total: 1, interested: 1, followUp: 0, notAnswered: 0 },
      }),
    )

    expect(await screen.findByText('Ananya Reddy')).toBeInTheDocument()
  })

  it('shows empty state when server returns zero students', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = String(input)
      if (url.includes('/v1/students')) {
        return Promise.resolve(
          jsonResponse({ students: [], total: 0, summary: { total: 0, interested: 0, followUp: 0, notAnswered: 0 } }),
        )
      }
      if (url.includes('/v1/colleges')) return Promise.resolve(jsonResponse({ colleges: [] }))
      if (url.includes('/v1/assignable-counsellors')) return Promise.resolve(jsonResponse({ counsellors: [] }))
      return Promise.resolve(jsonResponse({ adapters: {} }))
    })

    render(<StudentsPage apiMode={true} canManage={true} />)
    expect(await screen.findByText('No matching students found')).toBeInTheDocument()
  })

  it('shows API error with Retry, recovers on retry, and does not emit false success toast on failed refresh', async () => {
    let failStudents = false
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = String(input)
      if (url.includes('/v1/students')) {
        if (failStudents) {
          return Promise.resolve(jsonResponse({ error: 'Students API timeout' }, 503))
        }
        return Promise.resolve(
          jsonResponse({
            students: [sampleStudentPayload],
            total: 1,
            summary: { total: 1, interested: 1, followUp: 0, notAnswered: 0 },
          }),
        )
      }
      if (url.includes('/v1/colleges')) return Promise.resolve(jsonResponse({ colleges: [] }))
      if (url.includes('/v1/assignable-counsellors')) return Promise.resolve(jsonResponse({ counsellors: [] }))
      return Promise.resolve(jsonResponse({ adapters: {} }))
    })

    render(<StudentsPage apiMode={true} canManage={true} />)
    expect(await screen.findByText('Ananya Reddy')).toBeInTheDocument()

    failStudents = true
    fireEvent.click(screen.getByRole('button', { name: /refresh/i }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Students API timeout')
    expect(screen.queryByText(/student records and summary counts refreshed/i)).not.toBeInTheDocument()

    failStudents = false
    fireEvent.click(screen.getByRole('button', { name: /try again/i }))
    await waitFor(() => {
      expect(screen.queryByText('Students API timeout')).not.toBeInTheDocument()
    })
  })

  it('shows non-blocking metadata warning with Retry when colleges or counsellors fail to load', async () => {
    let failMeta = true
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = String(input)
      if (url.includes('/v1/students')) {
        return Promise.resolve(
          jsonResponse({
            students: [sampleStudentPayload],
            total: 1,
            summary: { total: 1, interested: 1, followUp: 0, notAnswered: 0 },
          }),
        )
      }
      if (url.includes('/v1/colleges')) {
        return failMeta
          ? Promise.resolve(jsonResponse({ error: 'Colleges down' }, 500))
          : Promise.resolve(jsonResponse({ colleges: [{ id: 'col-1', name: 'NIT Warangal', city: 'Warangal', state: 'Telangana', courses: [] }] }))
      }
      if (url.includes('/v1/assignable-counsellors')) {
        return Promise.resolve(jsonResponse({ counsellors: [] }))
      }
      return Promise.resolve(jsonResponse({ adapters: {} }))
    })

    render(<StudentsPage apiMode={true} canManage={true} />)
    expect(await screen.findByText('Ananya Reddy')).toBeInTheDocument()
    expect(await screen.findByText(/could not load colleges/i)).toBeInTheDocument()

    failMeta = false
    fireEvent.click(screen.getByRole('button', { name: /try again/i }))
    await waitFor(() => {
      expect(screen.queryByText(/could not load colleges/i)).not.toBeInTheDocument()
    })
  })
})

describe('F06: StudentDetailsDrawer accessibility', () => {
  const detail: DrawerDetailModel = {
    student: {
      id: 'stu-acc-1',
      firstName: 'Kiran',
      lastName: 'Varma',
      phone: '9876500001',
      status: 'New',
      consent: true,
    },
    preferences: [],
    assignment: null,
    interactions: [],
    followUps: [],
    messages: [],
    communicationMessages: [],
    notes: [],
  }

  it('supports Escape close, dialog semantics at narrow widths, and alert roles on validation errors', () => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('max-width: 1180px'),
        media: query,
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false,
      })),
    })

    const onClose = vi.fn()
    render(
      <StudentDetailsDrawer
        detail={detail}
        apiMode={false}
        canManage={true}
        colleges={[]}
        counsellors={[]}
        courseOptions={['B.Tech CSE']}
        countryOptions={['India']}
        languageOptions={['English']}
        onClose={onClose}
        onOpenFullProfile={() => undefined}
        onOpenOutcome={() => undefined}
        onOpenAssign={() => undefined}
        onOpenReject={() => undefined}
        onReactivate={() => undefined}
        onRecordConsent={async () => undefined}
        onCompleteFollowUp={async () => undefined}
        onRefresh={async () => true}
        onNotify={() => undefined}
        onError={() => undefined}
      />,
    )

    const dialog = screen.getByRole('dialog', { name: /kiran varma/i })
    expect(dialog).toHaveAttribute('aria-modal', 'true')

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('tab', { name: /^notes/i }))
    fireEvent.click(screen.getByRole('button', { name: /save note/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/enter a note before saving/i)
  })
})
