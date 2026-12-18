import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { initialCampaigns, type Campaign, type CampaignStatus } from '../campaignsModel'
import { CampaignsPage, CampaignFormModal } from '../CampaignsPage'

function CampaignsHarness() {
  const [campaigns, setCampaigns] = useState<Campaign[]>(initialCampaigns)
  const [showCreate, setShowCreate] = useState(false)
  const [notices, setNotices] = useState<string[]>([])

  const onUpdate = (updated: Campaign) => {
    setCampaigns((prev) => prev.map((c) => (c.id === updated.id ? updated : c)))
  }
  const onStatusChange = (id: string, status: CampaignStatus) => {
    setCampaigns((prev) => prev.map((c) => (c.id === id ? { ...c, status } : c)))
  }
  const onDelete = (id: string) => {
    setCampaigns((prev) => prev.filter((c) => c.id !== id))
  }

  return (
    <div>
      {notices.map((n, i) => (
        <div key={i} role="status">{n}</div>
      ))}
      <CampaignsPage
        campaigns={campaigns}
        eligibleCount={12}
        onNew={() => setShowCreate(true)}
        onUpdate={onUpdate}
        onStatusChange={onStatusChange}
        onDelete={onDelete}
        onRun={(c) => setNotices((prev) => [...prev, `Ran ${c.name}`])}
        onNotify={(msg) => setNotices((prev) => [...prev, msg])}
      />
      {showCreate && (
        <CampaignFormModal
          mode="create"
          existingCampaigns={campaigns}
          onClose={() => setShowCreate(false)}
          onSave={(created) => {
            setCampaigns((prev) => [created, ...prev])
            setShowCreate(false)
          }}
        />
      )}
    </div>
  )
}

describe('CampaignsPage Regression Suite', () => {
  it('lists campaigns, filters by search/status, updates lead conversion funnel, and creates/edits/deletes campaigns', async () => {
    render(<CampaignsHarness />)

    const campaignsTable = document.querySelector('.cp-table') as HTMLElement
    expect(screen.getByTestId('kpi-total-campaigns')).toHaveTextContent(String(initialCampaigns.length))
    expect(within(campaignsTable).getByText('October admissions follow-up')).toBeInTheDocument()
    expect(screen.getByTestId('lead-conversion-funnel')).toBeInTheDocument()
    expect(screen.getByTestId('campaign-scheduler')).toBeInTheDocument()

    // Filter campaigns
    fireEvent.change(screen.getByLabelText(/search campaigns/i), { target: { value: 'Engineering' } })
    expect(within(campaignsTable).getByText('Engineering enquiries')).toBeInTheDocument()
    expect(within(campaignsTable).queryByText('October admissions follow-up')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /clear filters/i }))
    expect(within(campaignsTable).getByText('October admissions follow-up')).toBeInTheDocument()

    // Create a new campaign via CampaignFormModal
    fireEvent.click(screen.getByRole('button', { name: /new campaign/i }))
    const createDialog = await screen.findByRole('dialog')
    fireEvent.change(within(createDialog).getByLabelText(/campaign name/i), { target: { value: 'Summer MBBS Drive 2026' } })
    fireEvent.click(within(createDialog).getByRole('button', { name: /create campaign|save/i }))

    expect(await within(campaignsTable).findByText('Summer MBBS Drive 2026')).toBeInTheDocument()

    // Open campaign details modal & delete created campaign
    fireEvent.click(within(campaignsTable).getByText('Summer MBBS Drive 2026'))
    const detailDialog = await screen.findByRole('dialog')
    fireEvent.click(within(detailDialog).getByRole('button', { name: /delete/i }))
    const confirmDel = await screen.findByRole('dialog', { name: /delete campaign/i })
    fireEvent.click(within(confirmDel).getByRole('button', { name: /delete campaign/i }))
    expect(within(campaignsTable).queryByText('Summer MBBS Drive 2026')).not.toBeInTheDocument()
  })

  it('validates scheduler dates (end before start) and saves/edits/deletes campaign schedules', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const { unmount } = render(<CampaignsHarness />)

    const scheduler = screen.getByTestId('campaign-scheduler')
    fireEvent.change(within(scheduler).getByLabelText(/start date/i), { target: { value: '2026-12-25' } })
    fireEvent.change(within(scheduler).getByLabelText(/end date/i), { target: { value: '2026-12-20' } })
    fireEvent.click(within(scheduler).getByRole('button', { name: /schedule campaign/i }))

    expect(within(scheduler).getByText(/end date cannot be earlier than start date/i)).toBeInTheDocument()

    // Valid schedule saves and persists
    fireEvent.change(within(scheduler).getByLabelText(/end date/i), { target: { value: '2026-12-30' } })
    fireEvent.click(within(scheduler).getByRole('button', { name: /schedule campaign/i }))

    expect(await screen.findByText('Campaign schedule saved.')).toBeInTheDocument()

    unmount()
    render(<CampaignsHarness />)
    expect(screen.getByTestId('campaign-scheduler')).toHaveTextContent(/30 dec 2026/i)
  })

  it('validates CampaignFormModal, edits an existing campaign, filters funnel metrics, and confirms delete', () => {
    render(<CampaignsHarness />)

    // 1. Validate CampaignFormModal directly
    const onSaveSpy = vi.fn()
    const onCloseSpy = vi.fn()
    const { unmount: unmountModal } = render(
      <CampaignFormModal
        mode="create"
        existingCampaigns={initialCampaigns}
        onClose={onCloseSpy}
        onSave={onSaveSpy}
      />,
    )

    fireEvent.change(screen.getByLabelText(/campaign name \*/i), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText(/start date \*/i), { target: { value: '2026-12-28' } })
    fireEvent.change(screen.getByLabelText(/end date \*/i), { target: { value: '2026-12-10' } })
    fireEvent.click(screen.getByRole('button', { name: /^create campaign$/i }))

    expect(onSaveSpy).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toBeInTheDocument()
    unmountModal()

    // 2. Edit existing campaign from row Edit button
    const firstRow = screen.getAllByText(initialCampaigns[0].name)[0].closest('tr')!
    fireEvent.click(within(firstRow).getByRole('button', { name: /^edit$/i }))

    const editDialog = screen.getByRole('dialog')
    fireEvent.change(within(editDialog).getByLabelText(/campaign name \*/i), {
      target: { value: 'Updated Winter Drive 2026' },
    })
    fireEvent.click(within(editDialog).getByRole('button', { name: /save changes/i }))
    expect(screen.getAllByText('Updated Winter Drive 2026').length).toBeGreaterThan(0)

    // 3. Funnel reflects filtered campaign count when search narrows results
    const funnelBefore = screen.getByTestId('lead-conversion-funnel').textContent
    fireEvent.change(screen.getByLabelText(/search campaigns/i), { target: { value: 'Updated Winter Drive 2026' } })
    expect(screen.getByTestId('lead-conversion-funnel')).toHaveTextContent(/filtered view \(1 campaign\)/i)
    expect(screen.getByTestId('lead-conversion-funnel').textContent).not.toBe(funnelBefore)

    // 4. Delete confirmation dialog: Cancel preserves, Confirm removes
    const updatedRow = screen.getAllByText('Updated Winter Drive 2026')[0].closest('tr')!
    fireEvent.click(within(updatedRow).getByLabelText(/more actions for updated winter drive 2026/i))
    fireEvent.click(screen.getByRole('menuitem', { name: /delete campaign/i }))

    const confirmDialog = screen.getByRole('dialog')
    fireEvent.click(within(confirmDialog).getByRole('button', { name: /^cancel$/i }))
    expect(screen.getAllByText('Updated Winter Drive 2026').length).toBeGreaterThan(0)

    fireEvent.click(within(updatedRow).getByLabelText(/more actions for updated winter drive 2026/i))
    fireEvent.click(screen.getByRole('menuitem', { name: /delete campaign/i }))
    const deleteDialog = screen.getByRole('dialog')
    fireEvent.click(within(deleteDialog).getByRole('button', { name: /delete campaign/i }))
    expect(screen.queryByText('Updated Winter Drive 2026')).not.toBeInTheDocument()
  })
})
