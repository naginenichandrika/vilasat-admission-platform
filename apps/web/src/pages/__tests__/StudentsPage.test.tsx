import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { apiRequest } from '../../apiClient'
import { DashboardErrorBoundary } from '../common'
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
    const prevMatchMedia = window.matchMedia
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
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

    try {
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
    } finally {
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        writable: true,
        value: prevMatchMedia,
      })
    }
  })

  it('Demo Mode regression: searches by student name & phone, opens drawer tabs (Follow-ups/Preferences/Notes/Messages/WhatsApp), and exports CSV', async () => {
    localResetStudents()
    const createObjectURLSpy = vi.fn(() => 'blob:mock-students-csv')
    const revokeObjectURLSpy = vi.fn()
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: createObjectURLSpy })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: revokeObjectURLSpy })
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)

    render(<StudentsPage apiMode={false} canManage={true} />)

    const seededList = localListStudents({ q: '', status: 'all', limit: 20, offset: 0 })
    const sample = seededList.students[0]
    expect(await screen.findByText(sample.fullName)).toBeInTheDocument()

    // Search by phone
    const searchInput = screen.getByLabelText(/search students by name, phone, email, or counsellor/i)
    fireEvent.change(searchInput, { target: { value: sample.phone.slice(-6) } })
    expect(await screen.findByText(sample.fullName)).toBeInTheDocument()

    // Open drawer for sample student and test tabs
    fireEvent.click(screen.getByRole('row', { name: new RegExp(`open details for ${sample.fullName}`, 'i') }))
    const drawer = await screen.findByRole('complementary')
    expect(within(drawer).getByText(sample.fullName, { selector: 'h3' })).toBeInTheDocument()

    fireEvent.click(within(drawer).getByRole('tab', { name: /follow-ups/i }))
    fireEvent.click(within(drawer).getByRole('tab', { name: /preferences/i }))
    fireEvent.click(within(drawer).getByRole('tab', { name: /messages/i }))
    fireEvent.change(within(drawer).getByPlaceholderText(/message/i), { target: { value: 'Regression SMS test' } })
    fireEvent.click(within(drawer).getByRole('button', { name: /^send$/i }))
    expect(await within(drawer).findByText('Regression SMS test')).toBeInTheDocument()

    fireEvent.click(within(drawer).getByRole('tab', { name: /whatsapp/i }))
    expect(within(drawer).getAllByText(/demo mode/i).length).toBeGreaterThan(0)

    // Export CSV
    fireEvent.click(screen.getByRole('button', { name: /export csv/i }))
    expect(createObjectURLSpy).toHaveBeenCalledTimes(1)
    expect(anchorClickSpy).toHaveBeenCalled()
  })

  it('validates and saves full StudentProfileView edits and handles Assign Counsellor and Reject Student modals with failure protection', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')

    // Part 1: Demo Mode StudentProfileView Edit / Validation / Save
    localResetStudents()
    const seededList = localListStudents({ q: '', status: 'all', limit: 20, offset: 0 })
    const sample = seededList.students[0]
    const { unmount } = render(<StudentsPage apiMode={false} canManage={true} />)
    await screen.findByText(sample.fullName)

    fireEvent.click(screen.getByLabelText(new RegExp(`actions for ${sample.fullName}`, 'i')))
    fireEvent.click(await screen.findByRole('menuitem', { name: /full profile/i }))

    const profileView = await screen.findByTestId('student-profile-view')
    fireEvent.click(within(profileView).getAllByRole('button', { name: /edit profile/i })[0])

    const nameInput = await screen.findByLabelText(/full name \*/i)
    const phoneInput = screen.getByLabelText(/phone number \*/i)
    const emailInput = screen.getByLabelText(/^email$/i)

    fireEvent.change(nameInput, { target: { value: '' } })
    fireEvent.change(phoneInput, { target: { value: '123' } })
    fireEvent.change(emailInput, { target: { value: 'not-an-email' } })
    fireEvent.click(screen.getAllByRole('button', { name: /save changes/i })[0])

    expect(await screen.findByText(/please fix the highlighted validation errors before saving/i)).toBeInTheDocument()

    // Fix fields and save successfully
    fireEvent.change(nameInput, { target: { value: 'Student Profile Updated' } })
    fireEvent.change(phoneInput, { target: { value: '+91 9876543210' } })
    fireEvent.change(emailInput, { target: { value: 'student.updated@example.com' } })
    fireEvent.click(screen.getAllByRole('button', { name: /save changes/i })[0])

    expect(await screen.findByText(/student profile changes saved successfully/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /back to students list/i }))
    expect(await screen.findByText('Student Profile Updated')).toBeInTheDocument()

    // Part 2: Reject Student modal in Demo Mode
    fireEvent.click(screen.getByLabelText(/actions for student profile updated/i))
    const rejectMenuItem = screen.queryByRole('menuitem', { name: /reject/i })
    if (rejectMenuItem) {
      fireEvent.click(rejectMenuItem)
      const rejectDialog = await screen.findByRole('dialog')
      const reasonSelect = rejectDialog.querySelector('#reject-reason-select') as HTMLSelectElement
      expect(reasonSelect).toBeTruthy()
      const nonEmptyOpt = Array.from(reasonSelect.options).find((o) => o.value)
      if (nonEmptyOpt) {
        fireEvent.change(reasonSelect, { target: { value: nonEmptyOpt.value } })
      }
      fireEvent.click(within(rejectDialog).getByRole('button', { name: /confirm reject student/i }))
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      })
    }

    unmount()

    // Part 3: Mocked API Mode Assign Counsellor failure does not show false success toast
    fetchSpy.mockImplementation(async (input, init) => {
      const url = String(input)
      if (url.includes('/v1/students?') || url.endsWith('/v1/students')) {
        return jsonResponse({
          students: [sampleStudentPayload],
          total: 1,
          summary: { total: 1, interested: 1, followUp: 0, notAnswered: 0 },
        })
      }
      if (url.includes('/v1/colleges')) return jsonResponse({ colleges: [] })
      if (url.includes('/v1/assignable-counsellors')) {
        return jsonResponse({
          counsellors: [
            { id: 'c1', fullName: 'Kiran Rao', role: 'counsellor', active: true },
            { id: 'c2', fullName: 'Priya Nair', role: 'counsellor', active: true },
          ],
        })
      }
      if (url.includes('/v1/integrations/status')) return jsonResponse({ adapters: {} })
      if (url.includes('/assign') && init?.method === 'POST') {
        return jsonResponse({ error: 'Counsellor assignment service failed' }, 500)
      }
      return jsonResponse({})
    })

    render(<StudentsPage apiMode={true} canManage={true} />)
    await screen.findByText('Ananya Reddy')
    fireEvent.click(screen.getByLabelText(/actions for ananya reddy/i))
    fireEvent.click(await screen.findByRole('menuitem', { name: /assign counsellor/i }))

    const assignDialog = await screen.findByRole('dialog')
    const assignSelect = assignDialog.querySelector('#modal-assign-counsellor') as HTMLSelectElement
    fireEvent.change(assignSelect, { target: { value: 'c2' } })
    fireEvent.click(within(assignDialog).getByRole('button', { name: /assign counsellor/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/counsellor assignment service failed/i)
    expect(screen.queryByText(/counsellor assigned successfully/i)).not.toBeInTheDocument()
  })

  it('keeps College Preferences bar controls aligned and preserves Add College validation, priority, and note handling', async () => {
    localResetStudents()
    const sample = localListStudents({ q: '', status: 'all', limit: 20, offset: 0 }).students[0]

    render(<StudentsPage apiMode={false} canManage={true} />)
    await screen.findByText(sample.fullName)

    fireEvent.click(screen.getByLabelText(new RegExp(`actions for ${sample.fullName}`, 'i')))
    fireEvent.click(await screen.findByRole('menuitem', { name: /full profile/i }))

    const profileView = await screen.findByTestId('student-profile-view')
    fireEvent.click(within(profileView).getByRole('tab', { name: /college preferences/i }))

    const panel = await within(profileView).findByTestId('colleges-tab-panel')
    const bar = panel.querySelector('.sp-add-college-bar') as HTMLElement
    expect(bar).toBeTruthy()

    const collegeSelect = within(bar).getByLabelText(/college from catalogue/i) as HTMLSelectElement
    const prioritySelect = within(bar).getByLabelText(/preference priority/i) as HTMLSelectElement
    const noteInput = within(bar).getByLabelText(/note \(optional\)/i) as HTMLInputElement
    const addBtn = within(bar).getByRole('button', { name: /add college/i })

    // Submitting without choosing a college shows validation error
    fireEvent.click(addBtn)
    expect(await within(panel).findByRole('alert')).toBeInTheDocument()

    // Select an unadded college option, set priority 2 & note, and click Add College
    const availableOpt = Array.from(collegeSelect.options).find((o) => o.value && !o.text.includes('[Added]'))
    expect(availableOpt).toBeTruthy()
    fireEvent.change(collegeSelect, { target: { value: availableOpt!.value } })
    fireEvent.change(prioritySelect, { target: { value: '2' } })
    fireEvent.change(noteInput, { target: { value: 'Hostel required' } })
    fireEvent.click(addBtn)

    expect(await within(panel).findByTestId(`college-pref-row-${availableOpt!.value}`)).toBeInTheDocument()
    expect(within(panel).getByText(/hostel required/i)).toBeInTheDocument()
  })

  it('requires Full Name (rejects empty and whitespace-only values), preserves draft edits, and saves when fixed', async () => {
    localResetStudents()
    const sample = localListStudents({ q: '', status: 'all', limit: 20, offset: 0 }).students[0]
    const originalName = sample.fullName

    render(<StudentsPage apiMode={false} canManage={true} />)
    await screen.findByText(originalName)

    fireEvent.click(screen.getByLabelText(new RegExp(`actions for ${originalName}`, 'i')))
    fireEvent.click(await screen.findByRole('menuitem', { name: /full profile/i }))

    const profileView = await screen.findByTestId('student-profile-view')
    fireEvent.click(within(profileView).getAllByRole('button', { name: /edit profile/i })[0])

    const nameInput = (await screen.findByLabelText(/full name \*/i)) as HTMLInputElement
    const cityInput = screen.getByLabelText(/^city$/i) as HTMLInputElement

    // Modify City and clear Full Name completely
    fireEvent.change(cityInput, { target: { value: 'Visakhapatnam' } })
    fireEvent.change(nameInput, { target: { value: '' } })
    fireEvent.click(screen.getAllByRole('button', { name: /save changes/i })[0])

    expect(await screen.findByText(/full name is required\./i)).toBeInTheDocument()
    expect(screen.queryByText(/student profile changes saved successfully/i)).not.toBeInTheDocument()
    expect(nameInput.value).toBe('')
    expect(cityInput.value).toBe('Visakhapatnam')

    // Try saving with spaces only -> still blocked
    fireEvent.change(nameInput, { target: { value: '   ' } })
    fireEvent.click(screen.getAllByRole('button', { name: /save changes/i })[0])
    expect(await screen.findByText(/full name is required\./i)).toBeInTheDocument()
    expect(screen.queryByText(/student profile changes saved successfully/i)).not.toBeInTheDocument()
    expect(cityInput.value).toBe('Visakhapatnam')

    // Enter valid name -> saves cleanly with updated name and preserved City
    fireEvent.change(nameInput, { target: { value: 'Aarav Validated' } })
    fireEvent.click(screen.getAllByRole('button', { name: /save changes/i })[0])

    expect(await screen.findByText(/student profile changes saved successfully/i)).toBeInTheDocument()
    expect(within(profileView).getByRole('heading', { name: 'Aarav Validated' })).toBeInTheDocument()
    expect(within(profileView).getByText('Visakhapatnam')).toBeInTheDocument()
  })

  it('handles empty 204/timeout/abort API responses safely and recovers via DashboardErrorBoundary', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 204 }))
    await expect(apiRequest('/v1/ping')).resolves.toBeNull()

    fetchSpy.mockRejectedValueOnce(new DOMException('timed out', 'TimeoutError'))
    await expect(apiRequest('/v1/students')).rejects.toThrow(/timed out after 15 seconds/i)

    fetchSpy.mockRejectedValueOnce(new DOMException('aborted', 'AbortError'))
    await expect(apiRequest('/v1/students')).rejects.toThrow(/cancelled or timed out/i)

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    let shouldThrow = true
    function FlakyWidget() {
      if (shouldThrow) throw new Error('Simulated crash')
      return <div>Widget recovered</div>
    }

    render(
      <DashboardErrorBoundary title="Dashboard widget crashed.">
        <FlakyWidget />
      </DashboardErrorBoundary>,
    )

    expect(await screen.findByRole('alert')).toHaveTextContent(/dashboard widget crashed\. simulated crash/i)
    shouldThrow = false
    fireEvent.click(screen.getByRole('button', { name: /try again/i }))
    expect(await screen.findByText('Widget recovered')).toBeInTheDocument()
    consoleSpy.mockRestore()
  })

  it('calls API /v1/students/export during Export CSV and Export Selected, and reports API export failure safely', async () => {
    const capturedBlobs: Blob[] = []
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: vi.fn((blob: Blob) => {
        capturedBlobs.push(blob)
        return `blob:mock-students-${capturedBlobs.length}`
      }),
    })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: vi.fn() })
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)

    const pageOneStudent = { ...sampleStudentPayload, id: 'stu-p1', fullName: 'Page One Student', phone: '9000000001' }
    const pageTwoStudent = { ...sampleStudentPayload, id: 'stu-p2', fullName: 'Page Two Student', phone: '9000000002' }

    let failExport = false
    const exportUrls: string[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = String(input)
      if (url.includes('/v1/colleges')) return Promise.resolve(jsonResponse({ colleges: [] }))
      if (url.includes('/v1/assignable-counsellors')) return Promise.resolve(jsonResponse({ counsellors: [] }))
      if (url.includes('/v1/integrations/status')) return Promise.resolve(jsonResponse({ adapters: {} }))
      if (url.includes('/v1/students/export')) {
        exportUrls.push(url)
        if (failExport) {
          return Promise.resolve(jsonResponse({ error: 'Export stream interrupted' }, 500))
        }
        const csvBody = url.includes('ids=stu-p1')
          ? 'Student ID,Full Name\nstu-p1,Page One Student\n'
          : 'Student ID,Full Name\nstu-p1,Page One Student\nstu-p2,Page Two Student\n'
        return Promise.resolve(new Response(csvBody, {
          status: 200,
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="vilasat-students-2026-12-29.csv"',
          },
        }))
      }
      if (url.includes('/v1/students')) {
        return Promise.resolve(jsonResponse({ students: [pageOneStudent, pageTwoStudent], total: 2 }))
      }
      return Promise.resolve(jsonResponse({}))
    })

    render(<StudentsPage apiMode={true} canManage={true} />)
    expect(await screen.findByText('Page One Student')).toBeInTheDocument()

    // 1. Export CSV hits /v1/students/export
    fireEvent.click(screen.getByRole('button', { name: /^export csv$/i }))
    await waitFor(() => {
      expect(capturedBlobs).toHaveLength(1)
    })
    expect(await screen.findByText(/student csv exported from the server/i)).toBeInTheDocument()

    // 2. Export Selected passes ids query param
    fireEvent.click(screen.getByRole('checkbox', { name: /select page one student/i }))
    fireEvent.click(await screen.findByRole('button', { name: /^export selected$/i }))
    await waitFor(() => {
      expect(capturedBlobs).toHaveLength(2)
    })
    expect(exportUrls.some((u) => u.includes('ids=stu-p1'))).toBe(true)
    expect(anchorClickSpy).toHaveBeenCalledTimes(2)

    // 3. Export CSV API failure shows error notice without false success
    failExport = true
    fireEvent.click(screen.getByRole('button', { name: /^export csv$/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/export stream interrupted/i)
    expect(screen.queryByText(/student csv exported from the server/i)).not.toBeInTheDocument()
  })

  it('shows validation alert when exporting empty student results and enforces canManage=false Counsellor restrictions', async () => {
    localResetStudents()
    const createObjectURLSpy = vi.fn(() => 'blob:mock-counsellor-csv')
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: createObjectURLSpy })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: vi.fn() })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)

    render(<StudentsPage apiMode={false} canManage={false} />)
    const sample = localListStudents({ q: '', status: 'all', limit: 20, offset: 0 }).students[0]
    expect(await screen.findByText(sample.fullName)).toBeInTheDocument()

    // Counsellor (canManage=false) cannot see admin-only controls
    expect(screen.queryByRole('button', { name: /add student/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /reset data/i })).not.toBeInTheDocument()

    // Bulk action bar hides Assign and Archive for Counsellor while keeping Export Selected
    fireEvent.click(screen.getByRole('checkbox', { name: new RegExp(`select ${sample.fullName}`, 'i') }))
    const bulkBar = await screen.findByRole('region', { name: /bulk student actions/i })
    expect(within(bulkBar).queryByRole('button', { name: /^assign$/i })).not.toBeInTheDocument()
    expect(within(bulkBar).queryByRole('button', { name: /^archive$/i })).not.toBeInTheDocument()
    expect(within(bulkBar).getByRole('button', { name: /^export selected$/i })).toBeEnabled()

    // Row actions dropdown hides Assign Counsellor and Archive Record
    fireEvent.click(screen.getByLabelText(new RegExp(`actions for ${sample.fullName}`, 'i')))
    expect(screen.queryByRole('menuitem', { name: /assign counsellor/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /archive record/i })).not.toBeInTheDocument()

    // Search returning 0 rows -> clicking Export CSV reports empty-selection alert without Blob creation
    fireEvent.change(screen.getByLabelText(/search students by name, phone, email, or counsellor/i), {
      target: { value: 'nonexistent-student-xyz' },
    })
    expect(await screen.findByText(/no matching students found/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^export csv$/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/no student records match the current selection to export/i)
    expect(createObjectURLSpy).not.toHaveBeenCalled()
  })
})
