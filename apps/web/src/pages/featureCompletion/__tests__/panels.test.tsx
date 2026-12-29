import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { StudentImportDialog } from '../StudentImportPanel'
import { ReassignmentsPanel } from '../ReassignmentsPanel'
import { ReportsPanels } from '../ReportsPanels'
import { IntegrationsExtendedPanels } from '../IntegrationsExtendedPanels'
import { CampaignInterestPanel } from '../CampaignInterestPanel'
import { NotificationsBell } from '../NotificationsBell'
import { StudentEngagementPanel } from '../StudentEngagementPanel'

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function mockFetch(handler: (url: string, init: RequestInit | undefined) => Response | Promise<Response>) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    return Promise.resolve(handler(String(input), init ?? undefined))
  })
}

function callsFor(spy: ReturnType<typeof mockFetch>, fragment: string) {
  return spy.mock.calls.filter(([input]) => String(input).includes(fragment))
}

describe('StudentImportDialog', () => {
  it('uploads a CSV file to the API and shows job summary, issues and recent jobs', async () => {
    const job = {
      id: 'job-1',
      organizationId: 'org-1',
      fileName: 'leads.csv',
      format: 'csv',
      totalRows: 2,
      createdRows: 1,
      duplicateRows: 0,
      errorRows: 1,
      status: 'completed',
      result: {
        issues: [{ row: 3, field: 'Phone', value: '123', message: 'Phone number is invalid.' }],
      },
      createdBy: 'user-1',
      createdAt: '2026-12-22T10:00:00.000Z',
    }
    const spy = mockFetch((url, init) => {
      if (url.includes('/v1/students/import/jobs')) return jsonResponse({ jobs: [] })
      if (url.includes('/v1/students/import') && init?.method === 'POST') {
        return jsonResponse({ job, message: 'Import finished with some rows skipped.' }, 201)
      }
      return jsonResponse({})
    })
    const onClose = vi.fn()
    const onImported = vi.fn()

    const { container } = render(<StudentImportDialog onClose={onClose} onImported={onImported} />)

    const input = container.querySelector('#student-import-file') as HTMLInputElement
    const csv = 'Full name,Phone,City\nAnanya Reddy,+919876543210,Hyderabad\nBad Row,123,Pune\n'
    const file = new File([csv], 'leads.csv', { type: 'text/csv' })
    // jsdom in this test environment lacks File.text(); browsers provide it.
    if (typeof file.text !== 'function') {
      Object.defineProperty(file, 'text', { value: async () => csv })
    }
    fireEvent.change(input, { target: { files: [file] } })

    fireEvent.click(screen.getByTestId('student-import-submit'))

    expect(await screen.findByText('Import finished with some rows skipped.')).toBeInTheDocument()
    expect(screen.getByText(/2 rows: 1 imported, 0 duplicates, 1 error\./)).toBeInTheDocument()
    expect(screen.getByTestId('student-import-issues')).toHaveTextContent('Phone number is invalid.')

    const postCall = callsFor(spy, '/v1/students/import').find(([, init]) => init?.method === 'POST')
    expect(postCall).toBeTruthy()
    const sent = JSON.parse(String(postCall?.[1]?.body))
    expect(sent).toEqual({ format: 'csv', fileName: 'leads.csv', content: csv })
    expect(onImported).toHaveBeenCalledTimes(1)
  })
})

describe('ReassignmentsPanel', () => {
  it('renders nothing unless API mode and manage permission are both on', () => {
    const spy = mockFetch(() => jsonResponse({}))
    const { container: first } = render(<ReassignmentsPanel apiMode={false} canManage={true} />)
    const { container: second } = render(<ReassignmentsPanel apiMode={true} canManage={false} />)
    expect(first).toBeEmptyDOMElement()
    expect(second).toBeEmptyDOMElement()
    expect(spy).not.toHaveBeenCalled()
  })

  it('approves a pending request and requires a note to reject', async () => {
    const request = {
      id: 'req-1',
      organizationId: 'org-1',
      studentId: 'stu-1',
      studentName: 'Ananya Reddy',
      fromCounsellorId: 'c1',
      fromCounsellorName: 'Kiran Rao',
      toCounsellorId: 'c2',
      toCounsellorName: 'Priya Nair',
      status: 'pending',
      triggerReason: 'follow_up_threshold_reached',
      selectionReason: 'least loaded',
      followUpCount: 3,
      requestedBy: 'system',
      decidedBy: null,
      decidedAt: null,
      decisionNote: null,
      appliedAt: null,
      createdAt: '2026-12-22T10:00:00.000Z',
      updatedAt: '2026-12-22T10:00:00.000Z',
    }
    const spy = mockFetch((url, init) => {
      if (url.includes('/v1/reassignments?')) return jsonResponse({ requests: [request], counts: { pending: 1 } })
      if (url.includes('/v1/reassignments/req-1/approve') && init?.method === 'POST') {
        return jsonResponse({ request: { ...request, status: 'applied' } })
      }
      return jsonResponse({})
    })

    render(<ReassignmentsPanel apiMode={true} canManage={true} />)
    expect(await screen.findByText('Ananya Reddy')).toBeInTheDocument()
    expect(screen.getByText(/Kiran Rao/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /^reject$/i }))
    expect(await screen.findByText(/add a short note explaining the rejection/i)).toBeInTheDocument()
    expect(spy.mock.calls.some(([input]) => String(input).includes('/reject'))).toBe(false)

    fireEvent.change(screen.getByLabelText(/decision note for ananya reddy/i), { target: { value: 'Wrong load balance' } })
    fireEvent.click(screen.getByRole('button', { name: /^reject$/i }))
    await waitFor(() => {
      const call = spy.mock.calls.find(([input]) => String(input).includes('/v1/reassignments/req-1/reject'))
      expect(call).toBeTruthy()
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({ note: 'Wrong load balance' })
    })
  })
})

describe('ReportsPanels', () => {
  it('loads reports, runs a daily report and reviews a draft summary', async () => {
    const report = {
      id: 'daily-1',
      reportDate: '2026-12-21',
      metrics: { totalCalls: 12, connectedCalls: 7 },
      generatedAt: '2026-12-21T18:30:00.000Z',
    }
    const spy = mockFetch((url, init) => {
      if (url.includes('/v1/reports/daily/run') && init?.method === 'POST') {
        return jsonResponse({ generated: true, report }, 201)
      }
      if (url.includes('/v1/reports/daily?')) return jsonResponse({ reports: [report] })
      if (url.includes('/v1/reports/hourly?')) return jsonResponse({ reports: [] })
      if (url.includes('/v1/reports/reasons?')) {
        return jsonResponse({
          total: 2,
          confirmed: 2,
          suggested: 0,
          reasons: [{ reason: 'Too expensive', count: 2, confirmed: 2, suggested: 0, share: 1 }],
        })
      }
      if (url.includes('/v1/reports/review-queue?')) {
        return jsonResponse({
          summaries: [{
            id: 'sum-1',
            studentId: 'stu-1',
            studentName: 'Ananya Reddy',
            phone: '+919876543210',
            summary: 'Parent asked for fee breakup.',
            interestLevel: 'high',
            budgetConcern: true,
            admissionTimeline: 'June 2027',
            followUpRecommendation: 'Send hostel fee details',
            rejectionReason: null,
            source: 'transcript',
            reviewStatus: 'draft',
            reviewNote: null,
            editCount: 0,
            createdAt: '2026-12-22T10:00:00.000Z',
          }],
          counts: { draft: 1, reviewed: 0, rejected: 0 },
        })
      }
      if (url.includes('/v1/summaries/sum-1') && init?.method === 'PATCH') {
        return jsonResponse({ summary: { id: 'sum-1', reviewStatus: 'reviewed' } })
      }
      return jsonResponse({})
    })

    render(<ReportsPanels apiMode={true} canManage={true} />)
    expect(await screen.findByText('Too expensive')).toBeInTheDocument()
    expect(screen.getByText('Parent asked for fee breakup.')).toBeInTheDocument()
    expect(screen.getAllByText(/Total Calls/i).length).toBeGreaterThan(0)

    fireEvent.click(screen.getByTestId('run-daily-report'))
    expect(await screen.findByText(/daily report for 2026-12-21 generated/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /mark reviewed/i }))
    await waitFor(() => {
      const call = spy.mock.calls.find(([input, init]) => String(input).includes('/v1/summaries/sum-1') && init?.method === 'PATCH')
      expect(call).toBeTruthy()
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({
        reviewStatus: 'reviewed',
        reviewNote: null,
      })
    })
  })

  it('renders nothing for non-managers', () => {
    mockFetch(() => jsonResponse({}))
    const { container } = render(<ReportsPanels apiMode={true} canManage={false} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('IntegrationsExtendedPanels', () => {
  it('syncs CRM jobs, retries failed jobs and manages WhatsApp template status', async () => {
    const template = {
      id: 'tpl-1',
      name: 'QA Interested Follow-up',
      language: 'en',
      category: 'utility',
      providerTemplateName: 'interested_followup',
      body: 'Hi {{1}}, thanks for your interest.',
      mediaUrl: null,
      variables: ['1'],
      status: 'draft',
      createdAt: '2026-12-22T10:00:00.000Z',
      updatedAt: '2026-12-22T10:00:00.000Z',
    }
    const job = {
      id: 'job-1',
      organizationId: 'org-1',
      integrationId: 'int-1',
      studentId: 'stu-1',
      studentName: 'Ananya Reddy',
      status: 'failed',
      attempts: 2,
      nextAttemptAt: '2026-12-22T10:05:00.000Z',
      lastError: 'Webhook timeout',
      externalRecordId: null,
      response: null,
      createdAt: '2026-12-22T10:00:00.000Z',
      updatedAt: '2026-12-22T10:05:00.000Z',
    }
    const spy = mockFetch((url, init) => {
      if (url.includes('/v1/integrations/crm/jobs') && init?.method !== 'POST') return jsonResponse({ jobs: [job] })
      if (url.includes('/v1/students?limit=100&status=all')) {
        return jsonResponse({ students: [{ id: 'stu-1', fullName: 'Ananya Reddy', phone: '+919876543210', status: 'interested' }] })
      }
      if (url.includes('/v1/whatsapp/templates?') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({ templates: [template] })
      }
      if (url.includes('/v1/integrations/crm/sync') && init?.method === 'POST') {
        return jsonResponse({
          queued: 1,
          integrationId: 'int-1',
          adapter: 'mock',
          live: false,
          processed: null,
          note: 'Mock CRM provider: jobs complete locally.',
        })
      }
      if (url.includes('/v1/integrations/crm/jobs/job-1/retry') && init?.method === 'POST') {
        return jsonResponse({ job: { ...job, status: 'pending' } })
      }
      if (url.includes('/v1/whatsapp/templates/tpl-1') && init?.method === 'PATCH') {
        return jsonResponse({ template: { ...template, status: 'approved' } })
      }
      return jsonResponse({})
    })

    render(<IntegrationsExtendedPanels apiMode={true} canManage={true} />)
    expect(await screen.findByText('QA Interested Follow-up')).toBeInTheDocument()
    expect(await screen.findByText('Webhook timeout')).toBeInTheDocument()
    expect(screen.getAllByText('Ananya Reddy').length).toBeGreaterThan(0)

    fireEvent.click(screen.getByTestId('crm-sync-all'))
    expect(await screen.findByText(/1 job queued via mock \(live: false\)/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /^retry$/i }))
    await waitFor(() => {
      expect(spy.mock.calls.some(([input, init]) => String(input).includes('/v1/integrations/crm/jobs/job-1/retry') && init?.method === 'POST')).toBe(true)
    })

    fireEvent.click(screen.getByRole('button', { name: /^approve$/i }))
    await waitFor(() => {
      const call = spy.mock.calls.find(([input, init]) => String(input).includes('/v1/whatsapp/templates/tpl-1') && init?.method === 'PATCH')
      expect(call).toBeTruthy()
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({ status: 'approved' })
    })
    expect(await screen.findByText(/marked approved \(owner-confirmed\)/i)).toBeInTheDocument()
  })
})

describe('CampaignInterestPanel', () => {
  it('loads campaign interest, filters and saves per-student interest', async () => {
    const row = {
      id: 'stu-1',
      fullName: 'Ananya Reddy',
      phone: '+919876543210',
      city: 'Hyderabad',
      status: 'interested',
      assignedCounselorId: null,
      counsellorName: null,
      addedAt: '2026-12-20T10:00:00.000Z',
      interestStatus: 'unknown',
      interestLevel: 'unknown',
      interestNotes: null,
      interestUpdatedAt: null,
      interestUpdatedBy: null,
    }
    const spy = mockFetch((url, init) => {
      if (url.includes('/v1/campaigns?limit=100')) {
        return jsonResponse({ campaigns: [{ id: 'camp-1', name: 'Fall Drive', status: 'active' }] })
      }
      if (url.includes('/v1/campaigns/camp-1/students?') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({
          students: [row],
          interestSummary: { total: 1, interested: 0, callbackRequested: 0, notInterested: 0, unknown: 1 },
        })
      }
      if (url.includes('/v1/campaigns/camp-1/students/stu-1/interest') && init?.method === 'PATCH') {
        return jsonResponse({ student: { ...row, interestStatus: 'interested', interestLevel: 'high' } })
      }
      if (url.includes('/v1/students?limit=100&status=all')) {
        return jsonResponse({ students: [{ id: 'stu-2', fullName: 'Rahul Kumar', phone: '+919876543211', status: 'new' }] })
      }
      if (url.includes('/v1/campaigns/camp-1/students') && init?.method === 'POST') {
        return jsonResponse({ added: 1 })
      }
      return jsonResponse({})
    })

    render(<CampaignInterestPanel apiMode={true} canManage={true} />)
    expect(await screen.findByText('Ananya Reddy')).toBeInTheDocument()
    expect(screen.getByTestId('interest-bucket-interested')).toHaveTextContent('0')

    fireEvent.change(screen.getByLabelText('Interest status for Ananya Reddy'), { target: { value: 'interested' } })
    fireEvent.change(screen.getByLabelText('Interest level for Ananya Reddy'), { target: { value: 'high' } })
    fireEvent.change(screen.getByLabelText('Interest notes for Ananya Reddy'), { target: { value: 'Asked for hostel fees' } })
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }))

    await waitFor(() => {
      const call = spy.mock.calls.find(([input, init]) => String(input).includes('/interest') && init?.method === 'PATCH')
      expect(call).toBeTruthy()
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({
        status: 'interested',
        level: 'high',
        notes: 'Asked for hostel fees',
      })
    })
    expect(await screen.findByText(/interest updated for ananya reddy/i)).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('campaign-add-students-toggle'))
    expect(await screen.findByText('Rahul Kumar')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: /add selected \(1\)/i }))
    await waitFor(() => {
      const call = spy.mock.calls.find(([input, init]) => String(input).endsWith('/v1/campaigns/camp-1/students') && init?.method === 'POST')
      expect(call).toBeTruthy()
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({ studentIds: ['stu-2'] })
    })
  })
})

describe('NotificationsBell', () => {
  it('is hidden in demo mode and shows unread count/mark-all in API mode', async () => {
    const spy = mockFetch((url, init) => {
      if (url.includes('/v1/notifications?unread=true')) {
        return jsonResponse({
          notifications: [{ id: 'n1', type: 'reassignment', title: 'Reassignment pending', body: 'Details', readAt: null, createdAt: '2026-12-22T10:00:00.000Z' }],
          unread: 2,
        })
      }
      if (url.includes('/v1/notifications?limit=30')) {
        return jsonResponse({
          notifications: [
            { id: 'n1', type: 'reassignment', title: 'Reassignment pending', body: 'Details', readAt: null, createdAt: '2026-12-22T10:00:00.000Z' },
            { id: 'n2', type: 'report', title: 'Daily report ready', body: 'Report body', readAt: '2026-12-22T09:00:00.000Z', createdAt: '2026-12-22T08:00:00.000Z' },
          ],
          unread: 1,
        })
      }
      if (url.includes('/v1/notifications/read-all') && init?.method === 'POST') return jsonResponse({ read: true })
      return jsonResponse({})
    })

    const { container, unmount } = render(<NotificationsBell apiMode={false} />)
    expect(container).toBeEmptyDOMElement()
    unmount()

    render(<NotificationsBell apiMode={true} />)
    const bell = await screen.findByTestId('notifications-bell')
    expect(await screen.findByTestId('notifications-badge')).toHaveTextContent('2')

    fireEvent.click(bell)
    expect(await screen.findByText('Reassignment pending')).toBeInTheDocument()
    expect(screen.getByText('Daily report ready')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('notifications-mark-all-read'))
    await waitFor(() => {
      expect(spy.mock.calls.some(([input, init]) => String(input).includes('/v1/notifications/read-all') && init?.method === 'POST')).toBe(true)
    })
  })
})

describe('StudentEngagementPanel', () => {
  it('supports click-to-call, attaching a URL recording, truthful transcription notice and summary review', async () => {
    const spy = mockFetch((url, init) => {
      if (url.includes('/v1/calls/history')) return jsonResponse({ calls: [] })
      if (url.endsWith('/v1/calls') && init?.method === 'POST') {
        return jsonResponse({
          attemptId: 'att-1',
          providerCallId: 'sim-1',
          provider: 'mock',
          simulated: true,
          live: false,
          status: 'simulated',
          callerIdentity: '+911140000000',
          callerIdentitySource: 'explicit',
          callId: 'call-1',
          campaignId: null,
          message: 'Simulated call recorded.',
        })
      }
      if (url.includes('/v1/students/stu-1/recordings') && init?.method === 'POST') {
        return jsonResponse({
          recording: { id: 'rec-2', url: 'https://storage.example.test/call-2.mp3', status: 'available', mimeType: null, sizeBytes: null, durationSeconds: null },
          upload: null,
          note: 'Recording URL attached.',
        })
      }
      if (url.includes('/v1/recordings/rec-1/transcribe') && init?.method === 'POST') {
        return jsonResponse({
          transcription: { id: 'tr-1', status: 'failed', transcript: null, error: 'Live speech provider required' },
          ready: false,
          note: 'Mock speech provider cannot transcribe. Configure a live speech provider.',
        })
      }
      if (url.includes('/v1/summaries/sum-1') && init?.method === 'PATCH') {
        return jsonResponse({ summary: { id: 'sum-1', reviewStatus: 'reviewed' } })
      }
      return jsonResponse({ calls: [] })
    })
    const onRefresh = vi.fn(async () => true)
    const onNotify = vi.fn()
    const onError = vi.fn()

    render(
      <StudentEngagementPanel
        apiMode={true}
        studentId="stu-1"
        studentName="Ananya Reddy"
        recordings={[{
          id: 'rec-1',
          url: 'https://storage.example.test/call-1.mp3',
          status: 'available',
          mimeType: 'audio/mpeg',
          sizeBytes: 1024,
          durationSeconds: 30,
          createdAt: '2026-12-22T10:00:00.000Z',
        }]}
        transcripts={[]}
        summaries={[{
          id: 'sum-1',
          summary: 'Student asked for fee details.',
          interestLevel: 'medium',
          budgetConcern: false,
          admissionTimeline: 'June 2027',
          followUpRecommendation: 'Send brochure',
          rejectionReason: null,
          reviewStatus: 'draft',
          createdAt: '2026-12-22T10:00:00.000Z',
        }]}
        onRefresh={onRefresh}
        onNotify={onNotify}
        onError={onError}
      />,
    )

    expect(await screen.findByTestId('recording-audio-rec-1')).toHaveAttribute('src', 'https://storage.example.test/call-1.mp3')

    fireEvent.change(screen.getByLabelText('Caller identity override'), { target: { value: '+911140000000' } })
    fireEvent.click(screen.getByTestId('click-to-call'))
    expect(await screen.findByText(/no real call was placed/i)).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Attach recording URL'), { target: { value: 'https://storage.example.test/call-2.mp3' } })
    fireEvent.click(screen.getByRole('button', { name: /attach recording url/i }))
    await waitFor(() => {
      const call = spy.mock.calls.find(([input, init]) => String(input).includes('/v1/students/stu-1/recordings') && init?.method === 'POST')
      expect(call).toBeTruthy()
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({ url: 'https://storage.example.test/call-2.mp3' })
    })

    fireEvent.click(screen.getByRole('button', { name: /request transcription/i }))
    expect(await screen.findByText(/mock speech provider cannot transcribe/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /edit \/ review/i }))
    fireEvent.change(screen.getByLabelText('Review status'), { target: { value: 'reviewed' } })
    fireEvent.click(screen.getByRole('button', { name: /save summary/i }))
    await waitFor(() => {
      const call = spy.mock.calls.find(([input, init]) => String(input).includes('/v1/summaries/sum-1') && init?.method === 'PATCH')
      expect(call).toBeTruthy()
      expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
        summary: 'Student asked for fee details.',
        reviewStatus: 'reviewed',
        budgetConcern: false,
      })
    })
    expect(onError).not.toHaveBeenCalled()
  })
})
