import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import {
  localAddScheduleException,
  localSaveScheduleSettings,
  localSaveTeamSchedule,
} from '../scheduleLocalStore'
import {
  localAssignCounsellor,
  localListStudents,
  localResetStudents,
} from '../studentsLocalStore'
import {
  localEvaluateWorkingHoursAssignment,
  localListIntegrationActivities,
  localListPendingAssignments,
  localListRecentAssignments,
  localListWebhookEvents,
  localRetryPendingAssignment,
  localRetryWebhookEvent,
  localSimulateMetaLead,
} from '../integrationsLocalStore'
import { IntegrationsPage } from '../IntegrationsPage'

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('IntegrationsPage Final QA Suite', () => {
  it('Feature 1: Integration Health Monitor displays accurate statuses, runs simulated checks honestly, and persists status changes', () => {
    const { unmount } = render(<IntegrationsPage apiMode={false} canManage={true} />)

    const monitor = screen.getByTestId('integration-health-monitor')
    expect(within(monitor).getByText('Meta Lead Ads (Demo)')).toBeInTheDocument()
    expect(within(monitor).getByText('WhatsApp Cloud API (Mock)')).toBeInTheDocument()
    expect(within(monitor).getByText('Cloud Telephony (Mock)')).toBeInTheDocument()
    expect(within(monitor).getByText('Mock credentials only — real provider webhook not connected.')).toBeInTheDocument()

    // Status pills reflect exact connection state
    const metaRow = within(monitor).getByText('Meta Lead Ads (Demo)').closest('tr')!
    expect(within(metaRow).getByText('connected', { selector: 'span' })).toHaveClass('sm-pill-green')

    const waRow = within(monitor).getByText('WhatsApp Cloud API (Mock)').closest('tr')!
    expect(within(waRow).getByText('disconnected', { selector: 'span' })).toHaveClass('sm-pill-amber')

    const telRow = within(monitor).getByText('Cloud Telephony (Mock)').closest('tr')!
    expect(within(telRow).getByText('error', { selector: 'span' })).toHaveClass('sm-pill-red')

    // Single integration Check Status updates notice honestly (no live connectivity claim)
    fireEvent.click(within(waRow).getByRole('button', { name: /check status/i }))
    const singleNotice = screen.getByText(/simulated health check for whatsapp cloud api \(mock\): status is disconnected/i, {
      selector: '[role="status"]',
    })
    expect(singleNotice).toHaveTextContent(/no live provider connection/i)

    // Check All Status updates all integrations
    fireEvent.click(within(monitor).getByRole('button', { name: /check all status/i }))
    expect(
      screen.getByText(/simulated health check completed for 3 demo integrations/i, { selector: '[role="status"]' }),
    ).toBeInTheDocument()

    // Changing status dropdown updates pill and persists across remount
    fireEvent.change(within(waRow).getByLabelText(/status for whatsapp cloud api \(mock\)/i), {
      target: { value: 'archived' },
    })

    unmount()
    render(<IntegrationsPage apiMode={false} canManage={true} />)
    const remountedWaRow = within(screen.getByTestId('integration-health-monitor'))
      .getByText('WhatsApp Cloud API (Mock)')
      .closest('tr')!
    expect(within(remountedWaRow).getByText('archived', { selector: 'span' })).toHaveClass('sm-pill-gray')
  })

  it('Feature 1 (API Mode): handles loading, empty, error, and Retry recovery without false success toasts', async () => {
    let resolveIntegrations!: (res: Response) => void
    let failRequest = false

    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = String(input)
      if (failRequest) {
        return Promise.resolve(jsonResponse({ error: 'Integrations service down' }, 503))
      }
      if (url.includes('/v1/integrations/status')) {
        return Promise.resolve(jsonResponse({ adapters: {}, providers: {} }))
      }
      if (url.includes('/v1/integrations')) {
        return new Promise<Response>((resolve) => {
          resolveIntegrations = resolve
        })
      }
      return Promise.resolve(jsonResponse({}))
    })

    render(<IntegrationsPage apiMode={true} canManage={true} />)
    expect(screen.getByText(/checking providers/i)).toBeInTheDocument()

    resolveIntegrations(jsonResponse({ integrations: [] }))
    expect(await screen.findByText(/no integrations configured for this organization/i)).toBeInTheDocument()
    expect(screen.getByText(/no adapter status was returned/i)).toBeInTheDocument()

    // Error state on refresh + Try again recovery
    failRequest = true
    fireEvent.click(screen.getAllByRole('button', { name: /^refresh$/i })[0])
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Integrations service down')

    failRequest = false
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = String(input)
      if (url.includes('/v1/integrations/status')) {
        return Promise.resolve(jsonResponse({ adapters: {}, providers: {} }))
      }
      return Promise.resolve(jsonResponse({ integrations: [] }))
    })
    fireEvent.click(screen.getByRole('button', { name: /try again/i }))
    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })
  })

  it('Feature 2 & Feature 3: filters Webhook Event Logs accurately, retries only the targeted Failed event, and persists after refresh', () => {
    const { unmount } = render(<IntegrationsPage apiMode={false} canManage={true} />)

    const logsPanel = screen.getByTestId('webhook-event-logs')
    expect(within(logsPanel).getByText('5 of 5 events')).toBeInTheDocument()
    expect(within(logsPanel).getByText('crm.lead.synced')).toBeInTheDocument()
    expect(within(logsPanel).getByText('telephony.call.completed')).toBeInTheDocument()
    expect(within(logsPanel).getByText('whatsapp.message.queued')).toBeInTheDocument()

    // Filter by Failed status
    fireEvent.change(within(logsPanel).getByLabelText(/filter webhook events by status/i), {
      target: { value: 'Failed' },
    })
    expect(within(logsPanel).getByText('2 of 5 events')).toBeInTheDocument()
    expect(within(logsPanel).getAllByRole('button', { name: /retry/i })).toHaveLength(2)

    // Combine search query with Failed filter
    fireEvent.change(within(logsPanel).getByLabelText(/search webhook events/i), {
      target: { value: 'Telephony' },
    })
    expect(within(logsPanel).getByText('1 of 5 events')).toBeInTheDocument()
    expect(within(logsPanel).getByText('telephony.call.completed')).toBeInTheDocument()

    // Non-matching search displays empty filter state
    fireEvent.change(within(logsPanel).getByLabelText(/search webhook events/i), {
      target: { value: 'nonexistent.webhook' },
    })
    expect(within(logsPanel).getByText('0 of 5 events')).toBeInTheDocument()
    expect(within(logsPanel).getByText(/no webhook events match your current filters/i)).toBeInTheDocument()

    // Reset filters and retry ONLY telephony.call.completed (evt-demo-3)
    fireEvent.change(within(logsPanel).getByLabelText(/search webhook events/i), { target: { value: '' } })
    fireEvent.change(within(logsPanel).getByLabelText(/filter webhook events by status/i), { target: { value: 'All' } })

    const telephonyRow = within(logsPanel).getByText('telephony.call.completed').closest('tr')!
    expect(within(telephonyRow).getByText('Failed')).toBeInTheDocument()
    fireEvent.click(within(telephonyRow).getByRole('button', { name: /retry/i }))

    expect(screen.getByText(/simulated retry succeeded for telephony\.call\.completed \(telephony\)/i).closest('[role="status"]')).toBeInTheDocument()
    expect(within(telephonyRow).getByText('Processed')).toBeInTheDocument()
    expect(within(telephonyRow).queryByRole('button', { name: /retry/i })).not.toBeInTheDocument()

    // Other failed event (meta.leadgen / evt-demo-4) stays Failed
    const storedAfterRetry = localListWebhookEvents()
    expect(storedAfterRetry.find((e) => e.id === 'evt-demo-3')?.status).toBe('Processed')
    expect(storedAfterRetry.find((e) => e.id === 'evt-demo-4')?.status).toBe('Failed')

    // Non-Failed events throw clear error if retried directly
    expect(() => localRetryWebhookEvent('evt-demo-3')).toThrow(/only failed webhook events can be retried/i)

    // Persists across remount
    unmount()
    render(<IntegrationsPage apiMode={false} canManage={true} />)
    const remountedTelephonyRow = within(screen.getByTestId('webhook-event-logs'))
      .getByText('telephony.call.completed')
      .closest('tr')!
    expect(within(remountedTelephonyRow).getByText('Processed')).toBeInTheDocument()
  })

  it('Feature 4: Integration Activity Timeline orders events newest-first, logs retries/checks/leads, and handles empty state', () => {
    render(<IntegrationsPage apiMode={false} canManage={true} />)

    // Verify seeded timeline is newest-first
    const initialActivities = localListIntegrationActivities()
    expect(initialActivities.map((a) => a.title)).toEqual([
      'Message Queued',
      'Event Processed',
      'Lead Created',
      'Webhook Received',
    ])

    // Trigger retry on first Failed event and confirm newest activity is at the very top
    const logsPanel = screen.getByTestId('webhook-event-logs')
    const failedButtons = within(logsPanel).getAllByRole('button', { name: /retry/i })
    fireEvent.click(failedButtons[0])

    const timeline = screen.getByTestId('integration-activity-timeline')
    const titles = Array.from(timeline.querySelectorAll('.sm-timeline-head strong')).map((el) => el.textContent)
    expect(titles[0]).toBe('Failed Event Retried')
    expect(titles.slice(1)).toEqual([
      'Message Queued',
      'Event Processed',
      'Lead Created',
      'Webhook Received',
    ])

    // Verify timestamps in store are strictly non-increasing (newest first)
    const afterRetry = localListIntegrationActivities()
    for (let i = 1; i < afterRetry.length; i += 1) {
      expect(Date.parse(afterRetry[i - 1].occurredAt)).toBeGreaterThanOrEqual(Date.parse(afterRetry[i].occurredAt))
    }
  })

  it('Feature 4 empty state: displays empty timeline message when no activities are stored', () => {
    window.localStorage.setItem('vilasat-local-integration-activities-v1-org-demo', JSON.stringify([]))
    render(<IntegrationsPage apiMode={false} canManage={true} />)

    const timeline = screen.getByTestId('integration-activity-timeline')
    expect(within(timeline).getByText(/no demo integration activities recorded yet/i)).toBeInTheDocument()
  })

  it('validates IntegrationForm JSON config, enforces canManage visibility, and runs Meta Simulator auto-assignment & deduplication', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-18T11:00:00+05:30'))
    try {
      // 1. Role visibility: canManage={false} hides admin panels
      const { unmount } = render(<IntegrationsPage apiMode={false} canManage={false} />)
      expect(screen.queryByTestId('integration-health-monitor')).not.toBeInTheDocument()
      expect(screen.queryByTestId('meta-lead-simulator')).not.toBeInTheDocument()
      unmount()

      render(<IntegrationsPage apiMode={false} canManage={true} />)

      // 2. IntegrationForm modal validation & creation
      fireEvent.click(screen.getByRole('button', { name: /add integration/i }))
      const dialog = await screen.findByRole('dialog', { name: /add integration/i })
      const saveBtn = within(dialog).getByRole('button', { name: /save integration/i })
      expect(saveBtn).toBeDisabled()

      fireEvent.change(within(dialog).getByLabelText(/^name$/i), { target: { value: 'Zoho CRM Demo' } })
      expect(saveBtn).toBeEnabled()

      // Invalid JSON shows validation error
      fireEvent.change(within(dialog).getByLabelText(/non-secret configuration/i), { target: { value: '{invalid json' } })
      fireEvent.click(saveBtn)
      expect(await within(dialog).findByRole('alert')).toHaveTextContent(/configuration must be valid json/i)

      // Valid JSON saves integration and records Activity Timeline entry
      fireEvent.change(within(dialog).getByLabelText(/non-secret configuration/i), {
        target: { value: '{"accountId":"demo-zoho"}' },
      })
      fireEvent.click(saveBtn)

      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: /add integration/i })).not.toBeInTheDocument()
      })
      expect(within(screen.getByTestId('integration-health-monitor')).getByText('Zoho CRM Demo')).toBeInTheDocument()
      expect(within(screen.getByTestId('integration-activity-timeline')).getByText(/integration added/i)).toBeInTheDocument()

      // 3. Meta Lead Simulator auto-assigns to available counsellor & deduplicates identical phone
      const simPanel = screen.getByTestId('meta-lead-simulator')
      fireEvent.change(within(simPanel).getByLabelText(/full name/i), { target: { value: 'Meera Krishnan' } })
      fireEvent.change(within(simPanel).getByLabelText(/phone/i), { target: { value: '+919988776655' } })
      fireEvent.click(within(simPanel).getByRole('button', { name: /simulate lead/i }))

      expect(await within(simPanel).findByText(/auto-assigned to/i)).toBeInTheDocument()

      // Submitting identical phone (after simulator resets inputs) triggers deduplication notice
      fireEvent.change(within(simPanel).getByLabelText(/full name/i), { target: { value: 'Meera Krishnan' } })
      fireEvent.change(within(simPanel).getByLabelText(/phone/i), { target: { value: '+919988776655' } })
      fireEvent.click(within(simPanel).getByRole('button', { name: /simulate lead/i }))
      expect(await within(simPanel).findByText(/deduplicated/i)).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('Working Hours + Integrations Demo Mode Connection', () => {
  function resetDemoState() {
    window.localStorage.clear()
    localResetStudents()
    localSaveScheduleSettings({
      timezone: 'Asia/Kolkata',
      workingDays: [1, 2, 3, 4, 5, 6],
      workdayStart: '09:30',
      workdayEnd: '18:30',
      breakStart: '13:30',
      breakEnd: '14:15',
      autoAssignmentMode: 'automatic',
    })
  }

  it('assigns an available counsellor within working hours using lowest-workload rule', () => {
    resetDemoState()
    const inHours = new Date('2026-12-18T11:00:00+05:30') // Friday 11:00 IST

    const result = localSimulateMetaLead({
      externalId: 'meta-avail-1',
      fullName: 'Available Lead',
      phone: '+919111110001',
      at: inHours,
    })

    expect(result.duplicate).toBe(false)
    expect(result.queuedPending).toBe(false)
    expect(result.assignedCounsellorId).toBeTruthy()
    expect(result.assignedCounsellorName).toBeTruthy()
    expect(localListPendingAssignments()).toHaveLength(0)

    const activities = localListIntegrationActivities()
    expect(activities.some((a) => a.type === 'counsellor_assigned' && a.title === 'Counsellor Auto-Assigned')).toBe(true)
  })

  it('skips a counsellor on leave or holiday exception and assigns the remaining eligible counsellor', () => {
    resetDemoState()
    const inHours = new Date('2026-12-18T11:00:00+05:30') // Friday 2026-12-18 IST

    // Put Priya Nair on approved leave today -> Kiran Rao must receive the lead
    localAddScheduleException('team-priya', {
      exceptionDate: '2026-12-18',
      kind: 'leave',
      note: 'Annual leave',
    })

    const evalLeave = localEvaluateWorkingHoursAssignment(inHours)
    const priyaEval = evalLeave.evaluations.find((e) => e.counsellorId === 'team-priya')
    expect(priyaEval?.eligible).toBe(false)
    expect(priyaEval?.reasonCode).toBe('on_leave')

    const res1 = localSimulateMetaLead({
      externalId: 'meta-leave-1',
      fullName: 'Skip Leave Lead',
      phone: '+919111110002',
      at: inHours,
    })
    expect(res1.assignedCounsellorId).toBe('team-kiran')
    expect(res1.assignedCounsellorName).toBe('Kiran Rao')

    // Put Kiran on holiday too -> no eligible counsellor left -> queued
    localAddScheduleException('team-kiran', {
      exceptionDate: '2026-12-18',
      kind: 'holiday',
      note: 'Regional holiday',
    })
    const res2 = localSimulateMetaLead({
      externalId: 'meta-holiday-2',
      fullName: 'Both Unavailable Lead',
      phone: '+919111110003',
      at: inHours,
    })
    expect(res2.assignedCounsellorId).toBeNull()
    expect(res2.queuedPending).toBe(true)
  })

  it('skips a counsellor currently on scheduled break while respecting individual schedule overrides', () => {
    resetDemoState()
    const breakTime = new Date('2026-12-18T13:45:00+05:30') // Friday 13:45 IST (inside org break 13:30-14:15)

    // Give Kiran Rao an individual override with an earlier break (12:00-12:30), leaving Priya Nair on default org break
    localSaveTeamSchedule('team-kiran', {
      timezone: 'Asia/Kolkata',
      workingDays: [1, 2, 3, 4, 5, 6],
      startTime: '09:00',
      endTime: '18:00',
      breakStart: '12:00',
      breakEnd: '12:30',
      effectiveFrom: '2026-12-01',
    })

    const evaluation = localEvaluateWorkingHoursAssignment(breakTime)
    expect(evaluation.evaluations.find((e) => e.counsellorId === 'team-priya')?.reasonCode).toBe('on_break')
    expect(evaluation.evaluations.find((e) => e.counsellorId === 'team-kiran')?.eligible).toBe(true)

    const result = localSimulateMetaLead({
      externalId: 'meta-break-1',
      fullName: 'Break Window Lead',
      phone: '+919111110004',
      at: breakTime,
    })
    expect(result.assignedCounsellorId).toBe('team-kiran')
    expect(result.assignedCounsellorName).toBe('Kiran Rao')
  })

  it('handles outside working hours, non-working days, and manual autoAssignmentMode by queueing instead of assigning', () => {
    resetDemoState()
    const afterHours = new Date('2026-12-18T20:15:00+05:30') // Friday 20:15 IST (outside 09:30-18:30)

    const afterHoursResult = localSimulateMetaLead({
      externalId: 'meta-outside-1',
      fullName: 'After Hours Lead',
      phone: '+919111110005',
      at: afterHours,
    })
    expect(afterHoursResult.assignedCounsellorId).toBeNull()
    expect(afterHoursResult.queuedPending).toBe(true)
    expect(afterHoursResult.assignmentReason).toMatch(/outside working hours/i)

    // Individual override active on Sunday assigns only the eligible override counsellor
    const sunday = new Date('2026-12-20T11:00:00+05:30') // Sunday
    localSaveTeamSchedule('team-priya', {
      timezone: 'Asia/Kolkata',
      workingDays: [7],
      startTime: '10:00',
      endTime: '16:00',
      breakStart: null,
      breakEnd: null,
      effectiveFrom: '2026-12-01',
    })
    const sundayResult = localSimulateMetaLead({
      externalId: 'meta-sunday-1',
      fullName: 'Sunday Override Lead',
      phone: '+919111110006',
      at: sunday,
    })
    expect(sundayResult.assignedCounsellorId).toBe('team-priya')

    // Manual assignment mode blocks automatic assignment even during working hours
    localSaveScheduleSettings({ autoAssignmentMode: 'manual' })
    const manualModeResult = localSimulateMetaLead({
      externalId: 'meta-manual-1',
      fullName: 'Manual Mode Lead',
      phone: '+919111110007',
      at: new Date('2026-12-18T11:00:00+05:30'),
    })
    expect(manualModeResult.assignedCounsellorId).toBeNull()
    expect(manualModeResult.queuedPending).toBe(true)
    expect(manualModeResult.assignmentReason).toMatch(/manual/i)
  })

  it('saves unavailable leads to Pending Queue in the UI and retries successfully once availability changes without duplicate leads', async () => {
    resetDemoState()
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      // Simulate outside working hours (20:15 IST) in the UI
      vi.setSystemTime(new Date('2026-12-18T20:15:00+05:30'))

      render(<IntegrationsPage apiMode={false} canManage={true} />)
      const simPanel = screen.getByTestId('meta-lead-simulator')
      fireEvent.change(within(simPanel).getByLabelText(/full name/i), { target: { value: 'Queued Queue Lead' } })
      fireEvent.change(within(simPanel).getByLabelText(/phone/i), { target: { value: '+919222220001' } })
      fireEvent.click(within(simPanel).getByRole('button', { name: /simulate lead/i }))

      expect(await within(simPanel).findByText(/pending assignment queue/i)).toBeInTheDocument()

      const queueSection = screen.getByTestId('pending-assignment-queue')
      expect(within(queueSection).getByText('Queued Queue Lead')).toBeInTheDocument()
      expect(within(queueSection).getByText('Pending')).toBeInTheDocument()

      const studentCountAfterCreate = localListStudents({ q: 'Queued Queue Lead', status: 'all', limit: 20, offset: 0 }).students.length
      expect(studentCountAfterCreate).toBe(1)

      // Advance clock into working hours and click Retry Assignment in the UI
      vi.setSystemTime(new Date('2026-12-18T11:00:00+05:30'))
      fireEvent.click(within(queueSection).getByRole('button', { name: /retry assignment/i }))

      expect(await within(queueSection).findByText('Assigned')).toBeInTheDocument()
      // Same student was updated, no duplicate student created
      const matchingStudents = localListStudents({ q: 'Queued Queue Lead', status: 'all', limit: 20, offset: 0 }).students
      expect(matchingStudents).toHaveLength(1)
      expect(matchingStudents[0].assignedCounselorId).toBeTruthy()
      expect(within(screen.getByTestId('integration-activity-timeline')).getByText(/pending lead assigned on retry/i)).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('prevents duplicate lead creation and duplicate assignment across duplicate webhooks and repeated retries', () => {
    resetDemoState()
    const afterHours = new Date('2026-12-18T20:15:00+05:30')
    const inHours = new Date('2026-12-18T11:00:00+05:30')

    // 1. Initial lead queued outside hours
    const first = localSimulateMetaLead({
      externalId: 'meta-dup-1',
      fullName: 'Dedup Retry Lead',
      phone: '+919333330001',
      at: afterHours,
    })
    expect(first.pendingQueueId).toBeTruthy()

    // 2. Duplicate webhook with identical phone must NOT create a second student or queue entry
    const dupWebhook = localSimulateMetaLead({
      externalId: 'meta-dup-2',
      fullName: 'Dedup Retry Lead',
      phone: '+919333330001',
      at: inHours,
    })
    expect(dupWebhook.duplicate).toBe(true)
    expect(dupWebhook.studentId).toBe(first.studentId)
    expect(localListPendingAssignments()).toHaveLength(1)
    expect(localListStudents({ q: '+919333330001', status: 'all', limit: 20, offset: 0 }).students).toHaveLength(1)

    // 3. First retry assigns cleanly
    const retry1 = localRetryPendingAssignment(first.pendingQueueId!, inHours)
    expect(retry1.assigned).toBe(true)
    expect(retry1.duplicatePrevented).toBe(false)
    const assignmentCountAfterFirstRetry = localListRecentAssignments().length

    // 4. Repeating retry on already-assigned queue entry must prevent duplicate assignment
    const retry2 = localRetryPendingAssignment(first.pendingQueueId!, inHours)
    expect(retry2.assigned).toBe(false)
    expect(retry2.duplicatePrevented).toBe(true)
    expect(localListRecentAssignments().length).toBe(assignmentCountAfterFirstRetry)

    // 5. Also verify manual assignment in Students Dashboard prevents duplicate assignment on queue retry
    const second = localSimulateMetaLead({
      externalId: 'meta-dup-3',
      fullName: 'Manual Assign Sync Lead',
      phone: '+919333330002',
      at: afterHours,
    })
    localAssignCounsellor(second.studentId!, 'team-priya')
    const manualSyncRetry = localRetryPendingAssignment(second.pendingQueueId!, inHours)
    expect(manualSyncRetry.assigned).toBe(false)
    expect(manualSyncRetry.duplicatePrevented).toBe(true)
    expect(manualSyncRetry.queueItem.status).toBe('Assigned')
    expect(manualSyncRetry.queueItem.assignedCounsellorId).toBe('team-priya')
  })

  it('renders actionable EmptyPanel states with Clear filters recovery for filtered webhook events', async () => {
    render(<IntegrationsPage apiMode={false} canManage={true} />)

    const logsPanel = await screen.findByTestId('webhook-event-logs')
    const searchInput = within(logsPanel).getByLabelText(/search webhook events/i)
    fireEvent.change(searchInput, { target: { value: 'nonexistent-webhook-xyz' } })

    expect(await within(logsPanel).findByText(/no matching webhook events/i)).toBeInTheDocument()
    const clearBtn = within(logsPanel).getByRole('button', { name: /clear filters/i })
    fireEvent.click(clearBtn)

    await waitFor(() => {
      expect(within(logsPanel).queryByText(/no matching webhook events/i)).not.toBeInTheDocument()
    })

    const queuePanel = screen.getByTestId('pending-assignment-queue')
    expect(within(queuePanel).getByText(/no pending leads in queue/i)).toBeInTheDocument()
  })
})
