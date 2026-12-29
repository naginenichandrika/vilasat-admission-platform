import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { SchedulePage } from '../SchedulePage'

describe('SchedulePage validation rules', () => {
  it('validates organization settings and blocks saving invalid times, timezone, days, or negative numbers', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    render(<SchedulePage apiMode={false} canManage={true} />)

    await screen.findByText(/organization defaults/i)

    // Invalid timezone, empty/inverted calling & workday times, negative numbers, invalid retry intervals, and 0 working days
    fireEvent.change(screen.getByLabelText(/^timezone$/i), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText(/workday start/i), { target: { value: '18:00' } })
    fireEvent.change(screen.getByLabelText(/workday end/i), { target: { value: '09:00' } })
    fireEvent.change(screen.getByLabelText(/calling window start/i), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText(/calling window end/i), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText(/report interval/i), { target: { value: '-10' } })
    fireEvent.change(screen.getByLabelText(/maximum call attempts/i), { target: { value: '0' } })
    fireEvent.change(screen.getByLabelText(/retry intervals/i), { target: { value: '30, -5' } })
    fireEvent.change(screen.getByLabelText(/calls connected/i), { target: { value: '-1' } })

    for (const day of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']) {
      fireEvent.click(screen.getByLabelText(day))
    }

    fireEvent.click(screen.getByRole('button', { name: /save organization settings/i }))

    expect(await screen.findByText(/timezone is required/i)).toBeInTheDocument()
    expect(screen.getByText(/workday end time must be later than start time/i)).toBeInTheDocument()
    expect(screen.getByText(/calling window start time is required/i)).toBeInTheDocument()
    expect(screen.getByText(/calling window end time is required/i)).toBeInTheDocument()
    expect(screen.getByText(/select at least one working day/i)).toBeInTheDocument()
    expect(screen.getByText(/non-negative report interval/i)).toBeInTheDocument()
    expect(screen.getByText(/maximum call attempts must be between 1 and 10/i)).toBeInTheDocument()
    expect(screen.getByText(/retry intervals must be positive numbers/i)).toBeInTheDocument()
    expect(screen.getByText(/weight must be a non-negative number/i)).toBeInTheDocument()
    expect(screen.queryByText(/organization settings saved/i)).not.toBeInTheDocument()
    expect(fetchSpy).not.toHaveBeenCalled()

    // Inverted calling window check
    fireEvent.change(screen.getByLabelText(/calling window start/i), { target: { value: '17:00' } })
    fireEvent.change(screen.getByLabelText(/calling window end/i), { target: { value: '16:00' } })
    fireEvent.click(screen.getByRole('button', { name: /save organization settings/i }))
    expect(await screen.findByText(/calling window end time must be later than start time/i)).toBeInTheDocument()

    // Restore valid values and verify successful save
    fireEvent.change(screen.getByLabelText(/^timezone$/i), { target: { value: 'Asia/Kolkata' } })
    fireEvent.change(screen.getByLabelText(/workday start/i), { target: { value: '09:30' } })
    fireEvent.change(screen.getByLabelText(/workday end/i), { target: { value: '18:30' } })
    fireEvent.change(screen.getByLabelText(/calling window start/i), { target: { value: '09:30' } })
    fireEvent.change(screen.getByLabelText(/calling window end/i), { target: { value: '18:00' } })
    fireEvent.change(screen.getByLabelText(/report interval/i), { target: { value: '60' } })
    fireEvent.change(screen.getByLabelText(/maximum call attempts/i), { target: { value: '3' } })
    fireEvent.change(screen.getByLabelText(/retry intervals/i), { target: { value: '30, 120' } })
    fireEvent.change(screen.getByLabelText(/calls connected/i), { target: { value: '10' } })
    fireEvent.click(screen.getByLabelText('Mon'))

    fireEvent.click(screen.getByRole('button', { name: /save organization settings/i }))
    expect(await screen.findByText(/organization settings saved to local demo storage/i)).toBeInTheDocument()
  })

  it('validates team schedule times, working days, and break windows within working hours', async () => {
    render(<SchedulePage apiMode={false} canManage={true} />)

    await screen.findByText('Priya Nair')
    const editButtons = screen.getAllByRole('button', { name: /^edit$/i })
    fireEvent.click(editButtons[0])

    const dialog = await screen.findByRole('dialog', { name: /schedule · priya nair/i })
    const modal = within(dialog)

    // Missing start/end and 0 working days
    fireEvent.change(modal.getByLabelText(/^start$/i), { target: { value: '' } })
    fireEvent.change(modal.getByLabelText(/^end$/i), { target: { value: '' } })
    for (const day of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']) {
      fireEvent.click(modal.getByLabelText(day))
    }
    fireEvent.click(modal.getByRole('button', { name: /save schedule/i }))

    expect(modal.getByText(/working start time is required/i)).toBeInTheDocument()
    expect(modal.getByText(/working end time is required/i)).toBeInTheDocument()
    expect(modal.getByText(/select at least one working day/i)).toBeInTheDocument()

    // Break outside working hours & end before start
    fireEvent.click(modal.getByLabelText('Mon'))
    fireEvent.change(modal.getByLabelText(/^start$/i), { target: { value: '10:00' } })
    fireEvent.change(modal.getByLabelText(/^end$/i), { target: { value: '18:00' } })
    fireEvent.change(modal.getByLabelText(/^break start$/i), { target: { value: '09:00' } })
    fireEvent.change(modal.getByLabelText(/^break end$/i), { target: { value: '18:30' } })
    fireEvent.click(modal.getByRole('button', { name: /save schedule/i }))

    expect(modal.getByText(/break start must be within working hours/i)).toBeInTheDocument()
    expect(modal.getByText(/break end must be within working hours/i)).toBeInTheDocument()

    // Break end earlier than break start
    fireEvent.change(modal.getByLabelText(/^break start$/i), { target: { value: '14:00' } })
    fireEvent.change(modal.getByLabelText(/^break end$/i), { target: { value: '13:00' } })
    fireEvent.click(modal.getByRole('button', { name: /save schedule/i }))
    expect(modal.getByText(/break end must be later than break start/i)).toBeInTheDocument()

    // Valid break & working hours save cleanly
    fireEvent.change(modal.getByLabelText(/^break start$/i), { target: { value: '13:00' } })
    fireEvent.change(modal.getByLabelText(/^break end$/i), { target: { value: '13:45' } })
    fireEvent.click(modal.getByRole('button', { name: /save schedule/i }))

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(await screen.findByText('Counsellor schedule saved.')).toBeInTheDocument()
    expect(screen.getByText('10:00–18:00')).toBeInTheDocument()
  })

  it('validates custom-hours start and end times inside ExceptionsPanel', async () => {
    render(<SchedulePage apiMode={false} canManage={true} />)

    await screen.findByText('Priya Nair')
    const exceptionButtons = screen.getAllByRole('button', { name: /^exceptions$/i })
    fireEvent.click(exceptionButtons[0])

    const dialog = await screen.findByRole('dialog', { name: /exceptions · priya nair/i })
    const modal = within(dialog)

    fireEvent.change(modal.getByLabelText(/^kind$/i), { target: { value: 'custom_hours' } })
    fireEvent.click(modal.getByRole('button', { name: /add exception/i }))

    expect(modal.getByText(/custom hours start time is required/i)).toBeInTheDocument()
    expect(modal.getByText(/custom hours end time is required/i)).toBeInTheDocument()
    expect(modal.getByText(/no exceptions recorded/i)).toBeInTheDocument()

    // End before start
    fireEvent.change(modal.getByLabelText(/^start$/i), { target: { value: '15:00' } })
    fireEvent.change(modal.getByLabelText(/^end$/i), { target: { value: '11:00' } })
    fireEvent.click(modal.getByRole('button', { name: /add exception/i }))
    expect(modal.getByText(/custom hours end time must be later than start time/i)).toBeInTheDocument()

    // Valid custom hours
    fireEvent.change(modal.getByLabelText(/^start$/i), { target: { value: '10:00' } })
    fireEvent.change(modal.getByLabelText(/^end$/i), { target: { value: '14:00' } })
    fireEvent.click(modal.getByRole('button', { name: /add exception/i }))

    expect(await modal.findByText('10:00–14:00')).toBeInTheDocument()
  })

  it('adds team schedules for eligible counsellors, prevents duplicates, displays readable days/breaks/timezone, and supports delete & revert with confirmation', async () => {
    render(<SchedulePage apiMode={false} canManage={true} />)

    await screen.findByText('Priya Nair')
    expect(screen.getByText('Kiran Rao')).toBeInTheDocument()

    // Add schedule for Kiran Rao
    fireEvent.click(screen.getByRole('button', { name: /add team schedule/i }))
    let addDialog = await screen.findByRole('dialog', { name: /add team schedule/i })
    let addModal = within(addDialog)

    const counsellorSelect = addModal.getByLabelText(/^counsellor$/i)
    expect(counsellorSelect).toHaveTextContent('Priya Nair')
    expect(counsellorSelect).toHaveTextContent('Kiran Rao')

    fireEvent.change(counsellorSelect, { target: { value: 'team-kiran' } })
    fireEvent.change(addModal.getByLabelText(/^start$/i), { target: { value: '09:30' } })
    fireEvent.change(addModal.getByLabelText(/^end$/i), { target: { value: '18:00' } })
    fireEvent.change(addModal.getByLabelText(/^break start$/i), { target: { value: '13:00' } })
    fireEvent.change(addModal.getByLabelText(/^break end$/i), { target: { value: '13:30' } })
    fireEvent.change(addModal.getByLabelText(/effective from/i), { target: { value: '2026-12-20' } })
    fireEvent.click(addModal.getByRole('button', { name: /save schedule/i }))

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(await screen.findByText('Team schedule added.')).toBeInTheDocument()

    // Formatted display checks (Mon-Sat, break, timezone, effective date)
    expect(screen.getByText('09:30–18:00')).toBeInTheDocument()
    expect(screen.getByText(/break 13:00–13:30 · tz asia\/kolkata/i)).toBeInTheDocument()
    expect(screen.getByText('Mon, Tue, Wed, Thu, Fri, Sat')).toBeInTheDocument()
    expect(screen.getByText(/from /i)).toBeInTheDocument()

    // Duplicate prevention: Kiran Rao should no longer be offered in Add Team Schedule
    fireEvent.click(screen.getByRole('button', { name: /add team schedule/i }))
    addDialog = await screen.findByRole('dialog', { name: /add team schedule/i })
    addModal = within(addDialog)
    expect(addModal.getByLabelText(/^counsellor$/i)).not.toHaveTextContent('Kiran Rao')
    expect(addModal.getByLabelText(/^counsellor$/i)).toHaveTextContent('Priya Nair')

    // Add schedule for Priya Nair too
    fireEvent.change(addModal.getByLabelText(/^counsellor$/i), { target: { value: 'team-priya' } })
    fireEvent.change(addModal.getByLabelText(/^start$/i), { target: { value: '10:00' } })
    fireEvent.change(addModal.getByLabelText(/^end$/i), { target: { value: '19:00' } })
    fireEvent.click(addModal.getByRole('button', { name: /save schedule/i }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    // Opening Add again should inform that all counsellors already have schedules
    fireEvent.click(screen.getByRole('button', { name: /add team schedule/i }))
    expect(await screen.findByText(/all active counsellors already have a team schedule override/i)).toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^close$/i }))

    // Delete Kiran's schedule with confirmation & keep counsellor record intact
    const kiranRow = screen.getByText('Kiran Rao').closest('tr')!
    fireEvent.click(within(kiranRow).getByRole('button', { name: /^delete$/i }))
    const deleteDialog = await screen.findByRole('dialog', { name: /delete schedule · kiran rao/i })
    expect(within(deleteDialog).getByText(/without deleting their counsellor account or profile/i)).toBeInTheDocument()
    fireEvent.click(within(deleteDialog).getByRole('button', { name: /confirm delete/i }))

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(await screen.findByText(/deleted team schedule for kiran rao/i)).toBeInTheDocument()
    expect(screen.getByText('Kiran Rao')).toBeInTheDocument()
    expect(screen.getByText('kiran@vilasat.ai')).toBeInTheDocument()
    expect(within(screen.getByText('Kiran Rao').closest('tr')!).getAllByText('Organization default').length).toBeGreaterThan(0)

    // Revert Priya's schedule to organization default with confirmation
    const priyaRow = screen.getByText('Priya Nair').closest('tr')!
    fireEvent.click(within(priyaRow).getByRole('button', { name: /revert to default/i }))
    const revertDialog = await screen.findByRole('dialog', { name: /revert to default · priya nair/i })
    fireEvent.click(within(revertDialog).getByRole('button', { name: /confirm revert/i }))

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(await screen.findByText(/reverted priya nair to organization default schedule/i)).toBeInTheDocument()
    expect(within(screen.getByText('Priya Nair').closest('tr')!).getAllByText('Organization default').length).toBeGreaterThan(0)
  })

  it('guards unsupported delete and revert endpoints in API mode while allowing Add via PUT', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = String(input)
      if (url.includes('/v1/settings')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              settings: {
                organizationId: 'org-1',
                timezone: 'Asia/Kolkata',
                workingDays: [1, 2, 3, 4, 5],
                workdayStart: '09:30',
                workdayEnd: '18:30',
                breakStart: null,
                breakEnd: null,
                outsideHoursPolicy: 'read_only',
                reportIntervalMinutes: 60,
                autoAssignmentMode: 'automatic',
                maxCallAttempts: 3,
                retryIntervalsMinutes: [30, 120],
                callingWindowStart: '09:30',
                callingWindowEnd: '18:00',
                leaderboardVisibility: 'all',
                scoringWeights: { callsConnected: 10 },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
      }
      if (url.includes('/v1/team/schedules')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              schedules: [
                {
                  userId: 'u1',
                  fullName: 'Priya Nair',
                  email: 'priya@vilasat.ai',
                  role: 'counselor',
                  active: true,
                  scheduleId: 's1',
                  timezone: 'Asia/Kolkata',
                  workingDays: [1, 2, 3, 4, 5],
                  startTime: '09:00',
                  endTime: '17:00',
                  breakStart: '13:00',
                  breakEnd: '13:30',
                  effectiveFrom: '2026-12-10',
                  effectiveTo: null,
                },
                {
                  userId: 'u2',
                  fullName: 'Kiran Rao',
                  email: 'kiran@vilasat.ai',
                  role: 'counselor',
                  active: true,
                  scheduleId: null,
                  timezone: null,
                  workingDays: null,
                  startTime: null,
                  endTime: null,
                  breakStart: null,
                  breakEnd: null,
                  effectiveFrom: null,
                  effectiveTo: null,
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
      }
      if (url.includes('/v1/team/u2/schedule') && init?.method === 'PUT') {
        return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
      }
      if (url.includes('/v1/me/access')) {
        return Promise.resolve(
          new Response(JSON.stringify({ allowed: true, reason: 'within_hours', policy: 'read_only', localTime: '10:00' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      }
      return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }))
    })

    render(<SchedulePage apiMode={true} canManage={true} />)
    await screen.findByText(/deleting or reverting a team schedule override requires demo mode/i)

    const priyaRow = screen.getByText('Priya Nair').closest('tr')!
    expect(within(priyaRow).getByRole('button', { name: /revert to default/i })).toBeDisabled()
    expect(within(priyaRow).getByRole('button', { name: /^delete$/i })).toBeDisabled()

    // Adding a schedule in API mode uses existing PUT /v1/team/:userId/schedule
    fireEvent.click(screen.getByRole('button', { name: /add team schedule/i }))
    const addDialog = await screen.findByRole('dialog', { name: /add team schedule/i })
    expect(within(addDialog).getByLabelText(/^counsellor$/i)).toHaveValue('u2')
    fireEvent.click(within(addDialog).getByRole('button', { name: /save schedule/i }))

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(fetchSpy.mock.calls.some(([u, req]) => String(u).includes('/v1/team/u2/schedule') && req?.method === 'PUT')).toBe(true)
    expect(fetchSpy.mock.calls.some(([, req]) => req?.method === 'DELETE')).toBe(false)
  })

  it('hides organization and team management for counsellors without manage permission and supports exception actions + API failure alert', async () => {
    // 1. Role visibility when canManage={false}
    const { unmount } = render(<SchedulePage apiMode={false} canManage={false} />)
    await screen.findByText(/your current access:/i)
    expect(screen.queryByText(/organization defaults/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /team schedules/i })).not.toBeInTheDocument()
    unmount()

    // 2. ExceptionsPanel: open via a team member row, validate empty date then add holiday exception
    const { unmount: unmountExceptions } = render(<SchedulePage apiMode={false} canManage={true} />)
    await screen.findByRole('heading', { name: /team schedules/i })
    fireEvent.click(screen.getAllByRole('button', { name: /exceptions/i })[0])

    const exDialog = await screen.findByRole('dialog')
    const dateInput = exDialog.querySelector('#exception-date') as HTMLInputElement
    const kindSelect = exDialog.querySelector('#exception-kind') as HTMLSelectElement
    const noteInput = exDialog.querySelector('#exception-note') as HTMLInputElement

    fireEvent.change(dateInput, { target: { value: '' } })
    fireEvent.click(within(exDialog).getByRole('button', { name: /add exception/i }))
    expect(await within(exDialog).findByText(/date is required/i)).toBeInTheDocument()

    fireEvent.change(dateInput, { target: { value: '2026-12-26' } })
    fireEvent.change(kindSelect, { target: { value: 'holiday' } })
    fireEvent.change(noteInput, { target: { value: 'Boxing Day Holiday' } })
    fireEvent.click(within(exDialog).getByRole('button', { name: /add exception/i }))

    expect(await within(exDialog).findByText('Boxing Day Holiday')).toBeInTheDocument()
    unmountExceptions()

    // 3. API Mode PATCH /v1/settings failure shows role="alert" and does not show success toast
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url.includes('/v1/settings') && init?.method === 'PATCH') {
        return new Response(JSON.stringify({ error: 'Unable to update working hours' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.includes('/v1/settings')) {
        return new Response(
          JSON.stringify({
            settings: {
              organizationId: 'org-1',
              timezone: 'Asia/Kolkata',
              workingDays: [1, 2, 3, 4, 5],
              workdayStart: '09:30',
              workdayEnd: '18:30',
              breakStart: null,
              breakEnd: null,
              outsideHoursPolicy: 'read_only',
              reportIntervalMinutes: 60,
              autoAssignmentMode: 'automatic',
              maxCallAttempts: 3,
              retryIntervalsMinutes: [30, 120],
              callingWindowStart: '09:30',
              callingWindowEnd: '18:00',
              leaderboardVisibility: 'all',
              scoringWeights: { callsConnected: 10 },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.includes('/v1/team/schedules')) {
        return new Response(JSON.stringify({ schedules: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      if (url.includes('/v1/me/access')) {
        return new Response(
          JSON.stringify({ allowed: true, reason: 'within_hours', policy: 'read_only', localTime: '10:00' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ exceptions: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    })

    render(<SchedulePage apiMode={true} canManage={true} />)
    await screen.findByText(/organization defaults/i)
    fireEvent.click(screen.getByRole('button', { name: /save organization settings/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/unable to update working hours/i)
    expect(screen.queryByText(/organization settings saved/i)).not.toBeInTheDocument()
  })

  it('renders empty state with retry when API returns null settings and empty team, and surfaces inline exception errors', async () => {
    let settingsRecovered = false
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url.includes('/v1/settings')) {
        return new Response(
          JSON.stringify({
            settings: settingsRecovered
              ? {
                organizationId: 'org-1',
                timezone: 'Asia/Kolkata',
                workingDays: [1, 2, 3, 4, 5],
                workdayStart: '09:30',
                workdayEnd: '18:30',
                breakStart: '13:30',
                breakEnd: '14:15',
                outsideHoursPolicy: 'read_only',
                reportIntervalMinutes: 60,
                autoAssignmentMode: 'automatic',
                maxCallAttempts: 3,
                retryIntervalsMinutes: [30, 120],
                callingWindowStart: '09:30',
                callingWindowEnd: '18:00',
                leaderboardVisibility: 'all',
                scoringWeights: { callsConnected: 10 },
              }
              : null,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.includes('/v1/team/schedules')) {
        return new Response(
          JSON.stringify({
            schedules: settingsRecovered
              ? [
                {
                  userId: 'u-1',
                  fullName: 'Priya Nair',
                  email: 'priya@vilasat.ai',
                  active: true,
                  timezone: 'Asia/Kolkata',
                  workingDays: [1, 2, 3, 4, 5],
                  startTime: '09:30',
                  endTime: '18:30',
                  breakStart: '13:30',
                  breakEnd: '14:15',
                  effectiveFrom: '2026-12-01',
                  effectiveTo: null,
                },
              ]
              : [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.includes('/v1/me/access')) {
        return new Response(
          JSON.stringify({ allowed: true, reason: 'within_hours', policy: 'read_only', localTime: '10:00' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.includes('/schedule-exceptions') && init?.method === 'POST') {
        return new Response(JSON.stringify({ error: 'Exception conflict on selected date' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ exceptions: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    })

    render(<SchedulePage apiMode={true} canManage={true} />)
    expect(await screen.findByText(/organization settings unavailable/i)).toBeInTheDocument()
    expect(screen.getByText(/no counsellor accounts yet/i)).toBeInTheDocument()

    // Retry loads settings & counsellor schedule cleanly
    settingsRecovered = true
    fireEvent.click(screen.getByRole('button', { name: /try again/i }))
    expect(await screen.findByText(/organization defaults/i)).toBeInTheDocument()
    expect(await screen.findByText('Priya Nair')).toBeInTheDocument()

    // Exceptions modal empty state + inline error notice on failure
    fireEvent.click(screen.getByRole('button', { name: /^exceptions$/i }))
    const dialog = await screen.findByRole('dialog', { name: /exceptions/i })
    expect(await within(dialog).findByText(/no exceptions recorded/i)).toBeInTheDocument()

    fireEvent.click(within(dialog).getByRole('button', { name: /add exception/i }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/exception conflict on selected date/i)
  })

  it('handles partial /v1/me/access payloads safely without runtime replaceAll crash', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = String(input)
      if (url.includes('/v1/settings')) return Promise.resolve(new Response(JSON.stringify({ settings: null }), { status: 200 }))
      if (url.includes('/v1/team/schedules')) return Promise.resolve(new Response(JSON.stringify({ schedules: [] }), { status: 200 }))
      if (url.includes('/v1/me/access')) {
        return Promise.resolve(new Response(JSON.stringify({ allowed: false }), { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }))
    })

    render(<SchedulePage apiMode={true} canManage={true} />)
    expect(await screen.findByText(/your current access: blocked \(restricted\) · policy standard/i)).toBeInTheDocument()
  })
})
